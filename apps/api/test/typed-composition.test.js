import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { TradingError } from '../../../packages/domain/src/trading-error.ts';

async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'typed-api-composition-'));
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = runtime.service.compatibility.execute = () => {
    throw new Error('A compatibility dispatcher must not be used');
  };
  const controller = new AbortController();
  return {
    runtime,
    controller,
    context: {
      actor: 'human',
      humanSessionId: 'offline-fixture',
      traceId: 'typed-composition-trace',
      signal: controller.signal,
    },
  };
}

test('typed account composition preserves saved evidence when its source is unavailable', async (t) => {
  const { runtime, context } = await fixture(t);
  const evidence = [{ id: 'fixed-snapshot', revision: 2, asOf: null }];
  runtime.service.accounts = {
    listSnapshots: () => evidence,
    list: async (signal, actor) => {
      assert.equal(signal, context.signal);
      assert.equal(actor.actor, 'human');
      throw new TradingError('UNCONFIGURED', 'The read source is not configured.');
    },
  };
  const result = await createApiPorts(runtime).positions.accounts({}, context);
  assert.deepEqual(result.accounts, []);
  assert.equal(result.snapshots, evidence);
  assert.equal(result.unavailable.code, 'UNCONFIGURED');
  assert.equal(runtime.service.store.list('tradeIntent').length, 0);
});

test('account cancellation remains cancellation instead of an unavailable successful response', async (t) => {
  const { runtime, context, controller } = await fixture(t);
  const reason = new DOMException('Stopped', 'AbortError');
  runtime.service.accounts = {
    listSnapshots: () => [],
    list: async () => {
      controller.abort(reason);
      throw new Error('Upstream failure containing private diagnostics');
    },
  };
  await assert.rejects(
    createApiPorts(runtime).positions.accounts({}, context),
    (error) => error === reason,
  );
});

test('optional research capabilities fail explicitly while bootstrap and task registry stay available', async (t) => {
  const { runtime, context } = await fixture(t);
  runtime.service.taskRuntime.library = null;
  runtime.service.taskRuntime.strategyControls = null;
  const ports = createApiPorts(runtime);
  assert.throws(() => ports.library.listStrategies(context), {
    code: 'CAPABILITY_UNAVAILABLE',
    status: 503,
  });
  assert.throws(() => ports.library.getBacktest('missing', context), {
    code: 'CAPABILITY_UNAVAILABLE',
  });
  assert.throws(() => ports.strategyControls.list({ allowedScopes: ['portfolio'] }, context), {
    code: 'CAPABILITY_UNAVAILABLE',
  });
  assert.equal(ports.bootstrap(context).toolInventory.tradingTaskCount, 10);
  assert.equal(Object.keys(ports.tasks).length, 10);
  assert.ok(Object.keys(ports.tasks).every((name) => !/confirm|submit|approve/.test(name)));
});

test('ledger HTTP projection rejects invalid scalar data before coercion or binding writes', async (t) => {
  const { runtime, context } = await fixture(t);
  let coerced = false;
  runtime.ledger.view = () => ({
    revision: 0,
    rows: [
      {
        symbol: 'TEST',
        positionKnown: true,
        shares: {
          toString() {
            coerced = true;
            return '100';
          },
        },
        nominalTotal: 5000,
        netPremium: 200,
      },
    ],
  });
  const ports = createApiPorts(runtime);
  assert.throws(() => ports.ledgerBindings.list(context));
  assert.equal(coerced, false);
  assert.deepEqual(runtime.service.store.list('ledgerAccountBinding'), []);
});

test('ledger projection retains exact decimal strings and unknown position state', async (t) => {
  const { runtime, context } = await fixture(t);
  runtime.ledger.view = () => ({
    revision: 5,
    rows: [
      {
        symbol: 'KNOWN',
        positionKnown: true,
        shares: '100.00',
        nominalTotal: '5000.12000000',
        netPremium: '-0.01',
      },
      {
        symbol: 'UNKNOWN',
        positionKnown: false,
        shares: null,
        nominalTotal: null,
        netPremium: '17.30',
      },
    ],
  });
  const result = createApiPorts(runtime).ledgerBindings.list(context);
  assert.equal(result.ledgerRevision, 5);
  assert.equal(result.rows[0].shares, '100.00');
  assert.equal(result.rows[0].nominalCost, '5000.12000000');
  assert.equal(result.rows[0].netPremium, '-0.01');
  assert.equal(result.rows[1].positionKnown, false);
  assert.equal(result.rows[1].nominalCost, null);
  assert.equal(result.rows[1].netPremium, '17.30');
  assert.equal(result.rows[1].binding, null);
});

test('draft composition preserves trace correlation and never invokes separate human approval ports', async (t) => {
  const { runtime, context } = await fixture(t);
  const application = runtime.service.trades.application;
  const upsert = application.upsert.bind(application);
  let seen;
  application.upsert = (input, actor) => {
    seen = actor;
    return upsert(input, actor);
  };
  application.human.review = application.human.confirm = () => {
    throw Error('Drafts cannot approve');
  };
  const ports = createApiPorts(runtime);
  const draft = ports.orders.create({ fields: { symbol: 'TEST' } }, context);
  assert.equal(seen.traceId, context.traceId);
  assert.equal(seen.actor, 'human');
  assert.equal(draft.fields.symbol, 'TEST');
  assert.equal(draft.approval, undefined);
  assert.equal(runtime.service.store.require('tradeIntent', draft.id).approval, null);
  assert.equal(runtime.service.store.list('order').length, 0);
});
