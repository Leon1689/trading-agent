import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStrategyTrades } from '../../domain/src/strategy-paper-check.ts';
import { compareSavedPaper } from '../../application/src/strategy-paper-check.ts';
import { PaperCheckResultSchema } from '../../contracts/src/strategy-paper-check.ts';
const executionId = 'abc.456.78.01';
const accountId = 'DU1';
const symbol = 'TEST';
const trade = {
  executionId,
  symbol,
  date: '2026-12-02',
  unit: 'SHARES',
  quantity: -2,
  priceCents: 1250,
  feeCents: 2,
};
const instrument = { assetClass: 'STOCK', symbol };
const stock = {
  accountId,
  executionId,
  instrumentId: '12',
  symbol,
  currency: 'USD',
  quantity: '2.00',
  price: '12.50',
  commission: '0.02',
  asOf: '2026-12-02T12:00:00Z',
  side: 'SLD',
  raw: { sec_type: 'STK' },
};
const receivedAt = '2026-12-03T00:00:00Z';
const now = Date.parse(receivedAt);
const run = (rows = [stock], items = [trade], asset = instrument) =>
  checkStrategyTrades(items, [asset], rows, 'USD', now);

test('strategy comparison keeps exact share and money precision without a tolerance or sign inference', () => {
  assert.equal(run().matched, 1);
  for (const [changes, reason] of [
    [{ quantity: '2.00000001' }, 'QUANTITY'],
    [{ price: '12.50000000000000001' }, 'PRICE'],
    [{ commission: '0.0201' }, 'COMMISSION'],
    [{ commission: null }, 'INCOMPLETE'],
    [{ commission: '-0.02' }, 'INCOMPLETE'],
    [{ side: 'B' }, 'SIDE'],
    [{ side: 'SHORT' }, 'INCOMPLETE'],
    [{ currency: 'CAD' }, 'CURRENCY'],
    [{ symbol: 'TEST2' }, 'INSTRUMENT'],
    [{ raw: { sec_type: 'OPT' } }, 'INSTRUMENT'],
    [{ raw: { sec_type: 'STK', ticker: 'X' } }, 'INSTRUMENT'],
    [{ raw: { sec_type: 'STK', commission_currency: 'EUR' } }, 'CURRENCY'],
    [{ raw: { sec_type: 'STK', size: 3 } }, 'QUANTITY'],
    [{ raw: { sec_type: 'STK', execution_id: 'stale' } }, 'AMBIGUOUS'],
    [{ asOf: '2026-12-01T23:59:59Z' }, 'DATE'],
    [{ asOf: '2026-12-03T00:00:01Z' }, 'INCOMPLETE'],
    [{ asOf: null }, 'INCOMPLETE'],
  ]) {
    const check = run([{ ...stock, ...changes }]);
    assert.deepEqual(check.exceptions, [{ executionId, reason }]);
    assert.equal(check.matched, 0);
  }
  assert.equal(
    run([{ ...stock, quantity: '0.00000001' }], [{ ...trade, quantity: -1e-8 }]).matched,
    1,
  );
  assert.equal(
    run([{ ...stock, price: '1000000000000.99' }], [{ ...trade, priceCents: 100000000000099 }])
      .matched,
    1,
  );
});
test('an option requires the full unambiguous contract, expiry, right, strike and multiplier', () => {
  const option = {
    assetClass: 'OPTION',
    underlying: 'TEST',
    symbol: 'alias',
    right: 'CALL',
    expiration: '2026-12-18',
    strike: '60.00',
    multiplier: 100,
  };
  const t = { ...trade, unit: 'CONTRACTS', symbol: 'alias' };
  const raw = { sec_type: 'OPT', local_symbol: 'TEST  261218C00060000', multiplier: '100' };
  const check = (custom) => run([{ ...stock, raw: { ...raw, ...custom } }], [t], option);
  assert.equal(check({}).matched, 1);
  assert.equal(check({ local_symbol: undefined }).incomplete, 1);
  assert.equal(check({ multiplier: null }).incomplete, 1);
  for (const custom of [
    { local_symbol: 'TEST261218P00060000' },
    { local_symbol: 'TEST261219C00060000' },
    { local_symbol: 'TEST261218C00060001' },
    { sec_type: 'STK' },
    { multiplier: 10 },
  ])
    assert.equal(check(custom).different, 1);
});
test('colliding and corrected IDs cannot be added together or chosen by suffix, missing is never a zero fill', () => {
  const correction = { ...stock, executionId: 'abc.456.78.02' };
  assert.equal(run([stock, stock]).ambiguous, 1);
  assert.equal(run([correction]).ambiguous, 1);
  assert.equal(run([stock, correction]).ambiguous, 1);
  assert.equal(
    run([stock], [trade, { ...trade, executionId: correction.executionId }]).ambiguous,
    2,
  );
  assert.equal(run([]).missing, 1);
  const result = run(
    [stock],
    Array.from({ length: 200 }, (_, i) => ({ ...trade, executionId: 'other-' + i })),
  );
  assert.equal(result.total, 200);
  assert.equal(result.missing, 200);
  assert.equal(result.exceptions.length, 20);
  assert.equal(result.matched, 0);
});

const detail = {
  row: { kind: 'SIMULATION', currency: 'USD', dataAuthority: 'USER_IMPORTED_RECORDS' },
  reconciliation: { accountLabel: accountId, instruments: [instrument] },
  trades: [trade],
};
const proof = {
  id: 'local',
  revision: 1,
  accountId,
  immutable: true,
  mode: 'live',
  environment: 'PAPER',
  source: 'ibkr',
  accessMode: 'READ_ONLY',
  inputAuthority: 'BROKER_REPORTED',
  receivedAt,
  missing: [],
  data: {
    accountId,
    brokerSession: {
      source: 'IBKR_ISERVER_ACCOUNTS',
      accountId,
      listed: true,
      selected: true,
      isPaper: true,
      observedAt: receivedAt,
    },
    positions: [],
    cash: [],
    executions: [stock],
  },
};
const request = { accountId, selectionRevision: 1 };
function compare({
  snapshot = proof,
  record = detail,
  selected = accountId,
  headers = [proof],
  signal,
} = {}) {
  return compareSavedPaper(
    record,
    request,
    ['broker', 'compute', 'portfolio'],
    {
      selectedAccountId: selected,
      signal,
      saved: { listSnapshots: () => headers, getSnapshot: () => snapshot },
    },
    now,
  );
}
test('selection, authorization, immutable source and PAPER session must agree before matching', () => {
  const check = compare();
  assert.equal(check.matched, 1);
  for (const changes of [
    { mode: 'synthetic' },
    { inputAuthority: 'UNKNOWN' },
    { source: 'other' },
    { environment: 'LIVE' },
    { immutable: false },
    { accountId: 'DU2' },
    { id: 'other' },
    { revision: 2 },
    { accessMode: undefined },
    { receivedAt: '2026-12-03T01:00:00Z' },
    { missing: ['executions_unavailable:NETWORK'] },
  ]) {
    assert.throws(() => compare({ snapshot: { ...proof, ...changes } }), {
      code: 'PAPER_EVIDENCE_UNAVAILABLE',
    });
  }
  for (const changes of [
    { executions: null },
    { executions: [{ ...stock, raw: { acctId: 'DU2' } }] },
    { executions: [{ ...stock, accountId: 'DU2' }] },
    { brokerSession: { ...proof.data.brokerSession, isPaper: false } },
    { brokerSession: { ...proof.data.brokerSession, observedAt: '2026-12-04T01:00:00Z' } },
  ]) {
    assert.throws(() => compare({ snapshot: { ...proof, data: { ...proof.data, ...changes } } }), {
      code: 'PAPER_EVIDENCE_UNAVAILABLE',
    });
  }
  assert.throws(() => compare({ selected: 'DU2' }), { code: 'SCOPE_DENIED' });
  assert.throws(() => compare({ headers: [proof, { ...proof, id: 'equal' }] }), {
    code: 'PAPER_EVIDENCE_UNAVAILABLE',
  });
  assert.throws(() => compare({ signal: AbortSignal.abort() }), { name: 'AbortError' });
  assert.equal(PaperCheckResultSchema.safeParse({ ...check, total: 2 }).success, false);
  assert.equal(PaperCheckResultSchema.safeParse({ ...check, raw: stock }).success, false);
});
test('the comparison never upgrades actual, backtest, other-account or unreconciled records', () => {
  for (const row of [
    { kind: 'ACTUAL' },
    { kind: 'BACKTEST' },
    { currency: 'EUR' },
    { dataAuthority: 'LOCAL_PAPER_FILLS' },
  ])
    assert.throws(() => compare({ record: { ...detail, row: { ...detail.row, ...row } } }), {
      code: 'PAPER_EVIDENCE_SCOPE',
    });
  for (const changes of [
    { reconciliation: undefined },
    { reconciliation: { ...detail.reconciliation, accountLabel: 'DU2' } },
    { trades: [] },
  ]) {
    assert.throws(() => compare({ record: { ...detail, ...changes } }), {
      code: 'PAPER_EVIDENCE_SCOPE',
    });
  }
});
