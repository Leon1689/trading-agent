import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import {
  createTaskStrategyAdapter,
  createTaskLedgerReader,
  createTaskDocuments,
} from '../../infrastructure/src/task-record-adapters.ts';
import {
  createTaskProviderPorts,
  createTaskOrderPorts,
} from '../../infrastructure/src/task-capability-adapters.ts';

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'task-runtime-boundary-'));
  const store = new TradingStore(join(directory, 'records.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, strategies: createTaskStrategyAdapter(store) };
}
const context = { allowedScopes: ['portfolio', 'files'] };
const input = {
  fields: { budget: 1000 },
  parameterSources: { budget: 'USER' },
  requiredScopes: ['portfolio', 'files'],
  status: 'NEEDS_INPUT',
  running: false,
};

test('strategy versions and heads commit together and retain the old version after a failed update', (t) => {
  const { store, strategies } = setup(t);
  const first = strategies.saveVersion(input, context);
  const previous = store.db.prepare('SELECT kind,id,body FROM records ORDER BY kind,id').all();
  const put = store.put.bind(store);
  store.put = (kind, ...args) => {
    if (kind === 'taskStrategyHead') throw new Error('injected head persistence failure');
    return put(kind, ...args);
  };
  assert.throws(
    () =>
      strategies.saveVersion(
        { ...input, strategyId: first.strategyId, expectedVersion: 1, fields: { budget: 2000 } },
        context,
      ),
    /injected/,
  );
  assert.deepEqual(
    store.db.prepare('SELECT kind,id,body FROM records ORDER BY kind,id').all(),
    previous,
  );
  assert.equal(strategies.getVersion(first.strategyId, context).fields.budget, 1000);
});

test('strategy adapter rejects corrupt identities, scope stripping and stale calls without rewriting records', (t) => {
  const { store, strategies } = setup(t);
  const first = strategies.saveVersion(input, context);
  const rowCount = store.list('taskStrategyVersion').length;
  assert.throws(() => strategies.getVersion(first.id, { allowedScopes: ['portfolio'] }), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(
    () =>
      strategies.saveVersion(
        {
          ...input,
          strategyId: first.strategyId,
          expectedVersion: 1,
          requiredScopes: ['portfolio'],
        },
        { allowedScopes: ['portfolio'] },
      ),
    { code: 'SCOPE_DENIED' },
  );
  assert.throws(
    () =>
      strategies.saveVersion(input, {
        ...context,
        assertCurrent() {
          throw new Error('stale');
        },
      }),
    /stale/,
  );
  assert.equal(store.list('taskStrategyVersion').length, rowCount);
  const get = store.get.bind(store);
  store.get = (kind, id) => {
    const value = get(kind, id);
    return kind === 'taskStrategyHead' && value
      ? { ...value, versionId: 'someone-else:v1' }
      : value;
  };
  assert.throws(() => strategies.getVersion(first.strategyId, context), {
    code: 'RECORD_IDENTITY',
  });
  store.get = (kind, id) => {
    const value = get(kind, id);
    return kind === 'taskStrategyVersion' && value
      ? { ...value, strategyId: 'someone-else' }
      : value;
  };
  assert.throws(() => strategies.getVersion(first.id, context), { code: 'RECORD_IDENTITY' });
  assert.equal(get('taskStrategyVersion', first.id).fields.budget, 1000);
});

test('ledger projection needs current human binding, preserves decimals, and rejects malformed amounts', () => {
  const view = {
    revision: 2,
    rows: [
      {
        symbol: 'TEST',
        shares: 100,
        nominalTotal: 5000.25,
        netPremium: '120.05',
        positionKnown: true,
      },
    ],
  };
  let binding = {
    symbol: 'TEST',
    revision: 1,
    authority: 'HUMAN_UI',
    status: 'BOUND',
    ledgerRevision: 1,
    accountId: 'DU1',
    currency: 'USD',
  };
  const reader = createTaskLedgerReader({ view: () => view, getBinding: () => binding });
  assert.equal(reader.read().positions[0].accountScopeConfirmed, false);
  assert.equal(reader.read().positions[0].currency, 'UNKNOWN');
  binding = { ...binding, ledgerRevision: 2 };
  assert.deepEqual(reader.read().positions[0], {
    symbol: 'TEST',
    shares: '100',
    nominalCost: '5000.25',
    netPremium: '120.05',
    currency: 'USD',
    accountId: 'DU1',
    accountScopeConfirmed: true,
  });
  binding = { ...binding, symbol: 'OTHER' };
  assert.throws(() => reader.read(), { code: 'RECORD_IDENTITY' });
  view.rows[0].nominalTotal = null;
  assert.throws(() => reader.read());
});

test('document projection rejects substituted identities and invalid text; missing limits cannot save', async () => {
  let value = {
    id: 'wanted',
    name: 'notes.md',
    mimeType: 'text/markdown',
    content: 'local content',
    parsed: [],
  };
  let writes = 0;
  const documents = createTaskDocuments({
    require: () => value,
    put: () => {
      writes++;
    },
    list: () => [],
  });
  assert.deepEqual(await documents.read('wanted'), {
    id: 'wanted',
    name: 'notes.md',
    mimeType: 'text/markdown',
    content: 'local content',
  });
  value = { ...value, id: 'other' };
  await assert.rejects(documents.read('wanted'), { code: 'RECORD_IDENTITY' });
  assert.throws(() => documents.inspectEvents('wanted'), { code: 'RECORD_IDENTITY' });
  value = { ...value, id: 'wanted', content: 123 };
  await assert.rejects(documents.read('wanted'), { code: 'TEXT_REQUIRED' });
  assert.throws(() => documents.saveReport({ name: 'new.md', content: 'nothing' }), {
    code: 'FILES_DISABLED',
  });
  assert.equal(writes, 0);
});

test('provider and order capabilities validate results without exposing secret fields or confirmation methods', async () => {
  let response = {
    source: 'synthetic',
    asOf: null,
    data: { symbol: 'TEST', price: '10' },
    apiKey: 'host-secret',
  };
  const calls = [];
  const { market } = createTaskProviderPorts({
    request: async (...args) => {
      calls.push(args);
      return response;
    },
  });
  const quote = await market.quote({ symbol: 'TEST' }, context);
  assert.equal(JSON.stringify(quote).includes('host-secret'), false);
  assert.equal(calls[0][0], 'market.quote');
  response = { ...response, data: { apiKey: 'nested-secret' } };
  await assert.rejects(market.quote({ symbol: 'TEST' }, context));
  const draft = {
    id: 'd1',
    revision: 1,
    fields: { symbol: 'TEST' },
    approval: { tokenHash: 'private-token' },
  };
  const orders = createTaskOrderPorts(
    {
      get: () => draft,
      upsert: () => draft,
      prepare: async () => draft,
      refresh: async () => draft,
      enabled() {},
      isPaperAccountAllowed: () => false,
      contracts: { search: async () => [], options: async () => ({ contracts: [] }) },
    },
    Date.now,
  );
  assert.equal(JSON.stringify(orders.getIntent('d1', context)).includes('private-token'), false);
  assert.equal('approval' in orders.getIntent('d1', context), false);
  assert.equal('confirm' in orders, false);
  assert.equal('submit' in orders, false);
});

test('legacy host bridge never reads approval or submission capabilities while composing model tasks', () => {
  const forbidden = () => assert.fail('Execution capability reached task composition');
  const trades = {
    enabled() {},
    get: () => ({}),
    upsert: () => ({}),
    prepare: async () => ({}),
    refresh: async () => ({}),
    gateway: { search: async () => [], options: async () => ({ contracts: [] }) },
  };
  Object.defineProperties(trades, {
    confirm: { get: forbidden },
    review: { get: forbidden },
    application: { get: forbidden },
  });
  Object.defineProperty(trades.gateway, 'submit', { get: forbidden });
  const runtime = createTaskRuntime({ trades });
  assert.equal(runtime.modelTools({ allowedScopes: [] }).length, 10);
  assert.equal(Object.hasOwn(runtime, 'drafts'), false);
});
