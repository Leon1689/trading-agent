import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createLedgerBindingAdapter } from '../../infrastructure/src/ledger-binding-adapters.ts';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';

const human = { allowedScopes: ['ledger', 'broker'], authority: 'HUMAN_UI' };
const model = { allowedScopes: ['ledger', 'broker'] };
const bindInput = {
  symbol: 'AAPL',
  ledgerRevision: 4,
  expectedBindingRevision: 0,
  accountId: 'DU1',
  currency: 'USD',
};
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'ledger-bindings-'));
  const store = new TradingStore(join(directory, 'bindings.sqlite'));
  const state = {
    revision: 4,
    rows: [
      {
        symbol: 'AAPL',
        shares: '200',
        nominalCost: '11000',
        netPremium: '500',
        positionKnown: true,
      },
    ],
    accounts: ['DU1', 'DU2'],
    reads: 0,
    changeAtRead: null,
  };
  const readLedger = () => {
    state.reads++;
    if (state.changeAtRead === state.reads) state.revision++;
    return { revision: state.revision, rows: structuredClone(state.rows) };
  };
  const binding = createLedgerBindingAdapter({
    store,
    readLedger,
    allowedAccountIds: () => state.accounts,
    createError: (code, message, status) => new TradingError(code, message, status),
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { state, store, binding };
}

test('legacy positions are unbound without an invented account or currency', (t) => {
  const { binding, store } = fixture(t);
  const result = binding.list(model);
  assert.equal(result.ledgerRevision, 4);
  assert.deepEqual(result.allowedAccountIds, ['DU1', 'DU2']);
  assert.deepEqual(result.rows[0], {
    symbol: 'AAPL',
    shares: '200',
    nominalCost: '11000',
    netPremium: '500',
    positionKnown: true,
    binding: null,
    bindingRevision: 0,
    status: 'UNBOUND',
  });
  assert.equal(store.list('ledgerAccountBinding').length, 0);
});

test('only a trusted human UI context can bind, with explicit independent scopes, account and currency', (t) => {
  const { binding, store } = fixture(t);
  assert.throws(() => binding.bind(bindInput, model), { code: 'HUMAN_REQUIRED' });
  assert.throws(
    () => binding.bind(bindInput, { authority: 'HUMAN_UI', allowedScopes: ['ledger'] }),
    { code: 'SCOPE_DENIED' },
  );
  assert.throws(() => binding.bind({ ...bindInput, authority: 'HUMAN_UI' }, model), {
    code: 'HUMAN_REQUIRED',
  });
  assert.throws(() => binding.bind({ ...bindInput, currency: undefined }, human));
  assert.throws(() => binding.bind({ ...bindInput, accountId: 'DU9' }, human), {
    code: 'ACCOUNT_SCOPE',
  });
  assert.equal(store.list('ledgerAccountBinding').length, 0);
  const result = binding.bind(bindInput, human);
  assert.equal(result.status, 'BOUND');
  assert.equal(result.bindingRevision, 1);
  assert.equal(result.binding.authority, 'HUMAN_UI');
  assert.equal(result.binding.accountId, 'DU1');
  assert.equal(store.events()[0].operation, 'ledger.binding');
});

test('bound account or currency cannot be silently overwritten and old binding revisions cannot race', (t) => {
  const { binding } = fixture(t);
  binding.bind(bindInput, human);
  assert.throws(
    () => binding.bind({ ...bindInput, expectedBindingRevision: 1, accountId: 'DU2' }, human),
    { code: 'ACCOUNT_MAPPING_CONFLICT' },
  );
  assert.throws(
    () => binding.bind({ ...bindInput, expectedBindingRevision: 1, currency: 'EUR' }, human),
    { code: 'ACCOUNT_MAPPING_CONFLICT' },
  );
  assert.throws(() => binding.bind(bindInput, human), { code: 'VERSION_CONFLICT' });
  assert.equal(binding.list(model).rows[0].binding.accountId, 'DU1');
});

test('ledger revision changes invalidate account confirmation until a human explicitly reconfirms', (t) => {
  const { binding, state } = fixture(t);
  binding.bind(bindInput, human);
  state.revision = 5;
  assert.equal(binding.list(model).rows[0].status, 'STALE');
  assert.throws(() => binding.bind({ ...bindInput, expectedBindingRevision: 1 }, human), {
    code: 'LEDGER_STALE',
  });
  const confirmed = binding.bind(
    { ...bindInput, expectedBindingRevision: 1, ledgerRevision: 5 },
    human,
  );
  assert.equal(confirmed.status, 'BOUND');
  assert.equal(confirmed.bindingRevision, 2);
  assert.equal(confirmed.binding.ledgerRevision, 5);
});

test('explicit unbind leaves a revisioned tombstone and subsequent rebind requires the tombstone revision', (t) => {
  const { binding, store } = fixture(t);
  binding.bind(bindInput, human);
  assert.throws(
    () => binding.unbind({ symbol: 'AAPL', ledgerRevision: 4, expectedBindingRevision: 1 }, model),
    { code: 'HUMAN_REQUIRED' },
  );
  const unbound = binding.unbind(
    { symbol: 'AAPL', ledgerRevision: 4, expectedBindingRevision: 1 },
    human,
  );
  assert.equal(unbound.status, 'UNBOUND');
  assert.equal(unbound.binding, null);
  assert.equal(unbound.bindingRevision, 2);
  const saved = store.require('ledgerAccountBinding', 'AAPL');
  assert.equal(saved.accountId, null);
  assert.equal(saved.currency, null);
  assert.equal(saved.status, 'UNBOUND');
  assert.throws(() => binding.bind(bindInput, human), { code: 'VERSION_CONFLICT' });
  const moved = binding.bind(
    { ...bindInput, expectedBindingRevision: 2, accountId: 'DU2', currency: 'EUR' },
    human,
  );
  assert.equal(moved.bindingRevision, 3);
  assert.equal(moved.binding.accountId, 'DU2');
});

test('ledger changes during confirmation roll back the mapping and audit atomically', (t) => {
  const { binding, state, store } = fixture(t);
  state.changeAtRead = 2;
  assert.throws(() => binding.bind(bindInput, human), { code: 'LEDGER_STALE' });
  assert.equal(store.list('ledgerAccountBinding').length, 0);
  assert.equal(store.events().length, 0);
});

test('unknown positions and stale runtime guards cannot create a binding', (t) => {
  const { binding, state, store } = fixture(t);
  state.rows[0].positionKnown = false;
  state.rows[0].shares = null;
  state.rows[0].nominalCost = null;
  assert.throws(() => binding.bind(bindInput, human), { code: 'POSITION_NOT_KNOWN' });
  assert.throws(
    () =>
      binding.bind(bindInput, {
        ...human,
        assertCurrent: () => {
          throw new TradingError('STALE_RUN', 'stale');
        },
      }),
    { code: 'STALE_RUN' },
  );
  assert.equal(store.list('ledgerAccountBinding').length, 0);
});

test('task composition only trusts active bindings at the exact ledger revision and never reads tombstones as confirmed', async (t) => {
  const { binding, state, store } = fixture(t);
  const ledger = {
    view: () => ({
      revision: state.revision,
      rows: state.rows.map((row) => ({ ...row, nominalTotal: row.nominalCost })),
    }),
  };
  let authorized = false;
  const providers = {
    readAccountIds: () => (authorized ? ['DU1'] : []),
    request: async () => ({
      source: 'test',
      asOf: '2026-12-06T00:00:00.000Z',
      receivedAt: '2026-12-06T00:00:00.000Z',
      mode: 'synthetic',
      missing: [],
      data: { accountId: 'DU1', positions: [], cash: [], coverage: { positionsComplete: true } },
    }),
  };
  const runtime = createTaskRuntime({
    store,
    ledger,
    providers,
    now: () => Date.parse('2026-12-06T00:01:00.000Z'),
  });
  const input = { symbol: 'AAPL', accountId: 'DU1' };
  const scopes = { allowedScopes: ['compute', 'broker', 'ledger'] };
  binding.bind(bindInput, human);
  const unavailable = await runtime.tasks.assess_position(input, scopes);
  assert.equal(unavailable.status, 'BLOCKED');
  assert.ok(unavailable.missing.some((row) => row.reason === 'ACCOUNT_SCOPE'));
  assert.equal(unavailable.data.ledger, null);
  assert.equal(unavailable.data.accountWheel, undefined);
  authorized = true;
  let result = await runtime.tasks.assess_position(input, scopes);
  assert.ok(result.data.snapshotId);
  assert.equal(result.data.ledger.accountScopeConfirmed, true);
  assert.equal(result.data.ledger.currency, 'USD');
  state.revision = 5;
  result = await runtime.tasks.assess_position(input, scopes);
  assert.equal(result.data.ledger.accountScopeConfirmed, false);
  assert.equal(result.data.ledger.currency, 'UNKNOWN');
  for (const field of ['nominalCost', 'netPremium', 'shares'])
    assert.equal(result.data.ledger[field], undefined);
  assert.equal(result.data.wheel, null);
  binding.unbind({ symbol: 'AAPL', ledgerRevision: 5, expectedBindingRevision: 1 }, human);
  result = await runtime.tasks.assess_position(input, scopes);
  assert.equal(result.data.ledger.accountScopeConfirmed, false);
  assert.equal(result.data.ledger.accountId, null);
});

test('opening coverage facts survive the read boundary without acquiring account or broker authority', (t) => {
  const f = fixture(t);
  f.state.rows[0].openingCoverage = {
    throughDate: '2026-10-10',
    scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
    sourceRef: 'statement-1',
  };
  f.state.rows[0].openingCoverageAudit = {
    status: 'DECLARED_NO_RECORDED_OVERLAP',
    overlappingTradeIds: [],
  };
  const row = f.binding.list(model).rows[0];
  assert.deepEqual(row.openingCoverage, f.state.rows[0].openingCoverage);
  assert.equal(row.openingCoverageAudit.status, 'DECLARED_NO_RECORDED_OVERLAP');
  assert.equal(row.status, 'UNBOUND');
  assert.equal(f.store.list('ledgerAccountBinding').length, 0);
  f.state.rows[0].openingCoverage.throughDate = '2026-02-30';
  assert.throws(() => f.binding.list(model));
});

test('a stored symbol inconsistent with its query key refuses reads and writes without repairing the original record', (t) => {
  const f = fixture(t);
  f.store.put(
    'ledgerAccountBinding',
    'AAPL',
    {
      symbol: 'MSFT',
      authority: 'HUMAN_UI',
      status: 'BOUND',
      ledgerRevision: 4,
      accountId: 'DU1',
      currency: 'USD',
      legacyMetadata: { private: 'kept verbatim' },
    },
    0,
  );
  const before = f.store.require('ledgerAccountBinding', 'AAPL');
  const audit = f.store.events();
  for (const action of [
    () => f.binding.list(model),
    () => f.binding.bind({ ...bindInput, expectedBindingRevision: 1 }, human),
    () =>
      f.binding.unbind({ symbol: 'AAPL', ledgerRevision: 4, expectedBindingRevision: 1 }, human),
  ])
    assert.throws(action, { code: 'BINDING_INVALID' });
  assert.deepEqual(f.store.require('ledgerAccountBinding', 'AAPL'), before);
  assert.deepEqual(f.store.events(), audit);
});
test('legacy bindings retain metadata and missing historical defaults while strict public reports exclude it', (t) => {
  const f = fixture(t);
  f.store.put(
    'ledgerAccountBinding',
    'AAPL',
    {
      authority: 'HUMAN_UI',
      ledgerRevision: 4,
      accountId: 'DU1',
      currency: 'USD',
      legacyMetadata: { private: 'legacy-private-data' },
    },
    0,
  );
  const before = f.store.require('ledgerAccountBinding', 'AAPL');
  const report = f.binding.list(model);
  assert.equal(report.rows[0].status, 'BOUND');
  assert.equal(report.rows[0].binding.accountId, 'DU1');
  assert.equal(JSON.stringify(report).includes('legacy-private-data'), false);
  assert.deepEqual(f.store.require('ledgerAccountBinding', 'AAPL'), before);
  const released = f.binding.unbind(
    { symbol: 'AAPL', ledgerRevision: 4, expectedBindingRevision: 1 },
    human,
  );
  assert.equal(released.ledgerRevision, 4);
  assert.equal(released.bindingRevision, 2);
  assert.equal(released.binding, null);
  assert.equal(released.status, 'UNBOUND');
});
test('duplicate symbols, impossible known positions and invalid account namespaces cannot produce actionable binding reports', (t) => {
  const f = fixture(t);
  f.state.rows.push({ ...f.state.rows[0] });
  assert.throws(() => f.binding.list(model));
  f.state.rows.pop();
  f.state.rows[0].shares = null;
  assert.throws(() => f.binding.list(model));
  f.state.rows[0].shares = '-1';
  assert.throws(() => f.binding.list(model));
  f.state.rows[0].shares = '200';
  f.state.accounts.push('DU/INVALID');
  assert.throws(() => f.binding.list(model));
  assert.equal(f.store.list('ledgerAccountBinding').length, 0);
});
