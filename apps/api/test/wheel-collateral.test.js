import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

import { TradeFlow } from '../../../packages/infrastructure/src/order-host.ts';
import {
  snapshotData,
  optionFields,
  userEvidence,
} from '../../../packages/trading/test/wheel-collateral-fixture.js';

async function browserSession(runtime) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'explicit-synthetic-wheel-snapshot-token';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const request = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await request('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await request('/api/session', { headers: { cookie } })).json()).data
    .csrfToken;
  const post = (path, data) =>
    request(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return { post, get, ok };
}

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'wheel-fixed-http-'));
  const calls = { forbidden: 0, preview: 0, captures: 0 };
  let pending;
  const forbidden = async () => {
    calls.forbidden++;
    throw Error('No external calls or submission during acceptance');
  };
  const base = { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1'] };
  const boot = async () => {
    const runtime = await createStandaloneRuntime({
      home,
      runner: forbidden,
      providers: {
        readAccountIds: () => ['DU1'],
        capabilities: () => [],
        request: async (name, args) => {
          if (name === 'broker.snapshot' && pending && args.accountId === 'DU1') {
            calls.captures++;
            const value = pending;
            pending = undefined;
            return value;
          }
          return name === 'broker.accounts'
            ? {
                source: 'Synthetic accounts',
                mode: 'synthetic',
                asOf: null,
                receivedAt: new Date().toISOString(),
                data: [{ accountId: 'DU1', currency: 'USD' }],
                missing: [],
              }
            : forbidden();
        },
      },
      config: {
        scheduler: { enabled: false },
        strategyMonitoring: { enabled: false },
        orderMonitoring: { enabled: false },
        providers: { mode: 'synthetic', ibkr: base },
        execution: { mode: 'IBKR_PAPER', ibkr: { ...base, environment: 'PAPER' } },
      },
    });
    const store = runtime.service.store;
    runtime.service.trades = new TradeFlow(store, runtime.config, {
      readAccounts: () => runtime.service.providers.readAccountIds(),
      gateway: {
        preview: async () => {
          calls.preview++;
          return { source: 'synthetic', receivedAt: new Date().toISOString() };
        },
        submit: forbidden,
        reply: forbidden,
        cancel: forbidden,
      },
    });
    return runtime;
  };
  let runtime = await boot();
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const session = async () => {
    const api = await browserSession(runtime);
    await api.ok(
      await api.post('/api/session/account-selection', { revision: 0, accountId: 'DU1' }),
    );
    return api;
  };
  return {
    calls,
    ledger: () => runtime.ledger,
    store: () => runtime.service.store,
    capture: async ({ source, mode, asOf, receivedAt, data, missing }) => {
      pending = { source, mode, asOf, receivedAt, data, missing };
      const result = await runtime.service.accounts.capture({ accountId: 'DU1' });
      assert.equal(result.inputAuthority, 'SYNTHETIC_FIXTURE');
      assert.equal(result.immutable, true);
      return result;
    },
    session,
    restart: async () => {
      await runtime.close();
      runtime = await boot();
      return session();
    },
  };
}
async function denied(response, code) {
  assert.equal(response.ok, false);
  const body = await response.json();
  assert.equal(body.error.code, code, JSON.stringify(body));
  assert.doesNotMatch(
    JSON.stringify(body),
    /999999|confirmationToken|deductedReserves|private-note/,
  );
}
for (const right of ['CALL', 'PUT'])
  test(
    'W03/W04 Hono ' +
      right +
      ' freezes only a checked version, preserves review after restart and rejects substitution',
    async (t) => {
      const f = await setup(t);
      let api = await f.session();
      const source = snapshotData(new Date().toISOString());
      source.data.internalNotes = 'private-note';
      const initial = await f.capture(source);
      const draft = await api.ok(
        await api.post('/api/order-drafts', { fields: optionFields(right) }),
      );
      const row = await api.ok(
        await api.post('/api/order-drafts/' + draft.id + '/preview', { revision: draft.revision }),
      );
      const path = '/api/human/order-drafts/' + row.id + '/';
      const resources = async (revision) =>
        api.ok(await api.post(path + 'resources', { revision }));
      const before = f.store().require('tradeIntent', row.id);
      const view = (await resources(row.revision)).collateral;
      assert.equal(view.status, 'READY');
      assert.equal(view.binding.id, initial.id);
      assert.equal(view.binding.revision, initial.revision);
      assert.doesNotMatch(
        JSON.stringify(view),
        /private-note|999999|confirmationToken|brokerOrderId|clientOrderId/,
      );
      assert.deepEqual(f.store().require('tradeIntent', row.id), before);
      const review = (wheelEvidence, revision = row.revision) =>
        api.post(path + 'challenge', {
          revision,
          action: 'SUBMIT',
          wheelEvidence,
          resourceLinks: [],
        });
      const changed = userEvidence(right, view.binding);
      if (right === 'CALL') changed.position.shares = '241';
      else changed.cash.amount = '6602';
      await denied(await review(changed), 'WHEEL_SNAPSHOT_MISMATCH');
      const original = userEvidence(right, view.binding);
      const omitted = structuredClone(original);
      delete omitted.snapshotBinding;
      await denied(await review(omitted), 'WHEEL_SNAPSHOT_CHANGED');
      assert.deepEqual(f.store().require('tradeIntent', row.id), before);
      const card = await api.ok(await review(original));
      assert.deepEqual(card.order.accountResourceReview.snapshot, view.binding);
      assert.ok(card.challengeId);
      assert.equal(card.order.confirmationToken, undefined);
      if (right === 'CALL') {
        assert.deepEqual(card.order.wheelCoverage.position, {
          reservedShares: '140',
          availableShares: '100',
          proposedShares: '100',
        });
      } else {
        assert.deepEqual(card.order.wheelCoverage.cashCoverage, {
          existingAssignmentDemand: '4000',
          proposedAssignmentDemand: '5500',
          deductedExistingReserves: '3000',
          fees: '1',
          buffer: '100',
          remaining: '0',
        });
      }
      const record = f.store().require('tradeIntent', row.id);
      api = await f.restart();
      assert.deepEqual(f.store().require('tradeIntent', row.id), record);
      assert.deepEqual((await resources(card.revision)).collateral, view);
      const replacement = snapshotData(new Date().toISOString());
      assert.notEqual((await f.capture(replacement)).id, initial.id);
      await denied(await review(original, card.revision), 'WHEEL_SNAPSHOT_CHANGED');
      const unproven = structuredClone(replacement);
      unproven.data.coverage.accountAtomic = false;
      await f.capture(unproven);
      assert.deepEqual((await resources(card.revision)).collateral, {
        status: 'REVIEW_REQUIRED',
        reason: 'INCOMPLETE',
      });
      await denied(await review(original, card.revision), 'WHEEL_SNAPSHOT_INCOMPLETE');
      assert.deepEqual(f.store().require('tradeIntent', row.id), record);
      assert.deepEqual(f.calls, { forbidden: 0, preview: 1, captures: 3 });
      assert.deepEqual(f.store().paperOrders(), []);
    },
  );

test('F16 captured and persisted snapshot anchors holdings, three tasks and human PAPER preview without sharing model assertions', async (t) => {
  const f = await setup(t);
  let api = await f.session();
  f.ledger().change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 240,
      nominalCost: 12000,
      openingNetPremium: 100,
      asOf: '2026-12-08',
    },
  });
  const binding = {
    symbol: 'TEST',
    accountId: 'DU1',
    currency: 'USD',
    ledgerRevision: 1,
    expectedBindingRevision: 0,
  };
  await api.ok(await api.post('/api/human/ledger-bindings', binding));
  const source = snapshotData(new Date().toISOString());
  const call = source.data.positions[1];
  call.deltaObservation = {
    instrumentId: '101',
    asOf: source.asOf,
    unit: 'PER_UNDERLYING_UNIT',
    source: 'synthetic exact option',
    value: '0.38765432',
  };
  const snapshot = await f.capture(source);
  const before = structuredClone(f.ledger().read());
  const args = { symbol: 'TEST', accountId: 'DU1', snapshotId: snapshot.id };
  const allowedScopes = ['broker', 'compute', 'ledger'];
  const task = (name, input = args, scopes = allowedScopes) =>
    api.post('/api/tasks/' + name, { input, allowedScopes: scopes });
  const read = async (...params) => api.ok(await task(...params));
  const assessment = await read('assess_position', {
    ...args,
    wheel: { position: { shares: '666', nominalCost: '1', netPremium: '999999', confirmed: true } },
  });
  const actual = assessment.data.accountWheel.holdings[0];
  assert.equal(actual.actualCostPerShare, '49.58333333');
  assert.equal(actual.delta.netDelta, '220.617284');
  assert.equal(actual.delta.legs.length, 1);
  assert.equal(actual.delta.legs[0].multiplier, '50');
  assert.equal(assessment.data.accountWheel.snapshotId, snapshot.id);
  assert.equal(assessment.submitted, false);
  assert.deepEqual(assessment.effects, []);
  for (const name of ['suggest_cc_roll', 'suggest_csp'])
    assert.deepEqual((await read(name)).data.accountWheel.holdings[0], actual);
  const brief = await read(
    'prepare_portfolio_brief',
    {
      accountIds: ['DU1'],
      snapshots: { DU1: snapshot.id },
      includeNews: false,
      includeWheel: true,
    },
    ['broker', 'ledger', 'portfolio'],
  );
  assert.deepEqual(
    brief.data.wheel[0].holdings.find((row) => row.symbol === 'TEST'),
    actual,
  );
  assert.equal((await task('assess_position', { ...args, netDelta: '999999' })).status, 400);
  assert.equal(
    (await task('assess_position', { ...args, wheel: { actualCostPerShare: '0' } })).status,
    400,
  );
  const draft = await api.ok(await api.post('/api/order-drafts', { fields: optionFields('CALL') }));
  const preview = await api.ok(
    await api.post('/api/order-drafts/' + draft.id + '/preview', { revision: draft.revision }),
  );
  const path = '/api/human/order-drafts/' + preview.id + '/';
  const resources = await api.ok(
    await api.post(path + 'resources', { revision: preview.revision }),
  );
  assert.equal(resources.collateral.binding.id, snapshot.id);
  assert.equal(resources.collateral.binding.asOf, actual.delta.asOf);
  assert.equal(resources.collateral.source, actual.delta.source);
  const saved = f.store().require('tradeIntent', preview.id);
  const evidence = userEvidence('CALL', resources.collateral.binding);
  const review = (wheelEvidence) =>
    api.post(path + 'challenge', {
      revision: preview.revision,
      action: 'SUBMIT',
      wheelEvidence,
      resourceLinks: [],
    });
  for (const extra of [
    { netDelta: '123' },
    { deltaScenario: { currency: 'USD', legs: [] } },
    { position: { ...evidence.position, actualCostPerShare: '0' } },
  ]) {
    const response = await review({ ...evidence, ...extra });
    assert.equal(response.ok, false);
    assert.deepEqual(f.store().require('tradeIntent', preview.id), saved);
  }
  const scenario = await read('assess_position', {
    ...args,
    deltaScenario: { currency: 'USD', legs: [{ instrumentId: '101', unitDelta: '0.8' }] },
  });
  assert.equal(scenario.data.accountWheel.holdings[0].deltaScenario.netDelta, '200');
  assert.equal(scenario.data.accountWheel.holdings[0].delta.netDelta, '220.617284');
  assert.deepEqual(f.store().require('tradeIntent', preview.id), saved);
  const card = await api.ok(await review(evidence));
  assert.ok(card.challengeId);
  const frozen = f.store().require('tradeIntent', preview.id);
  api = await f.restart();
  assert.deepEqual((await read('assess_position')).data.accountWheel.holdings[0], actual);
  assert.deepEqual(f.store().require('tradeIntent', preview.id), frozen);
  const noLedger = await read('assess_position', args, ['broker', 'compute']);
  assert.equal(noLedger.data.accountWheel.holdings[0].actualCostPerShare, null);
  assert.equal(noLedger.data.accountWheel.holdings[0].delta.netDelta, '220.617284');
  assert.deepEqual(f.ledger().read(), before);
  assert.equal(f.store().list('snapshot').length, 1);
  assert.deepEqual(f.calls, { forbidden: 0, preview: 1, captures: 1 });
  assert.deepEqual(f.store().paperOrders(), []);
});
