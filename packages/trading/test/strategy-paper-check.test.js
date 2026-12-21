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

test('IBKR paper comparison cross-checks original execution fields and UTC precision', () => {
  const raw = {
    sec_type: 'STK',
    conid: 12,
    conidEx: '12',
    trade_time: '20261202-12:00:00',
    trade_time_r: Date.parse(stock.asOf),
    size: '2.00000000',
    price: '12.500',
    commission: '0.0200',
    execution_id: executionId,
    symbol,
    side: 'S',
  };
  const read = (extra = {}, normalized = {}) =>
    run([{ ...stock, ...normalized, raw: { ...raw, ...extra } }]);
  assert.equal(read().matched, 1);
  assert.equal(read({ trade_time_r: Date.parse(stock.asOf) / 1000 }).matched, 1);
  for (const [extra, reason] of [
    [{ executionId: 'other' }, 'AMBIGUOUS'],
    [{ instrumentId: '99' }, 'INSTRUMENT'],
    [{ conidex: '34' }, 'INSTRUMENT'],
    [{ quantity: '2.00000001' }, 'QUANTITY'],
    [{ trade_time: '20261202-11:59:59' }, 'DATE'],
    [{ trade_time_r: Date.parse(stock.asOf) + 1 }, 'DATE'],
    [{ trade_time: '20261202-12:00:00Z' }, 'INCOMPLETE'],
    [{ trade_time_r: 1.1 }, 'INCOMPLETE'],
    [{ side: 'B' }, 'SIDE'],
  ])
    assert.equal(read(extra).exceptions[0]?.reason, reason, JSON.stringify(extra));
  assert.equal(read({}, { asOf: stock.asOf.replace('Z', '.000001Z') }).incomplete, 1);
  const shadow = { ...stock, executionId: 'other', raw: { ...raw } };
  assert.equal(run([stock, shadow]).ambiguous, 1);
  assert.equal(run([{ ...stock, raw: { ...raw, execution_id: 'another' } }]).ambiguous, 1);
});
const historyAnchor = { snapshotId: proof.id, snapshotRevision: proof.revision };
function earlier(executions, label = 'earlier', time = '2026-12-02T19:00:00Z') {
  return {
    ...proof,
    id: label,
    receivedAt: time,
    data: {
      ...proof.data,
      brokerSession: { ...proof.data.brokerSession, observedAt: time },
      executions,
    },
  };
}
const latestEmpty = earlier([], proof.id, proof.receivedAt);
function reviewHistory(snapshots, anchor = historyAnchor, record = detail) {
  return compareSavedPaper(
    record,
    { ...request, history: anchor },
    ['broker', 'compute', 'portfolio'],
    {
      selectedAccountId: accountId,
      saved: {
        listSnapshots: () => snapshots,
        getSnapshot: ({ id, accountId: owner }) => {
          assert.equal(owner, accountId);
          return snapshots.find((s) => s.id === id);
        },
      },
    },
    now,
  );
}
test('IBKR paper history is explicit and counts each execution once across overlapping captures', () => {
  const before = earlier([stock]);
  const old = earlier(
    [{ ...stock, side: 'S', quantity: '2.000', price: '12.500' }],
    'first',
    '2026-12-02T18:00:00Z',
  );
  assert.equal(compare({ snapshot: latestEmpty, headers: [before, latestEmpty] }).missing, 1);
  const past = reviewHistory([before, latestEmpty, old]);
  assert.equal(past.basis, 'SAVED_PAPER_EXECUTIONS');
  assert.equal(past.matched, 1);
  assert.equal(past.total, 1);
  assert.deepEqual(past.history, {
    snapshots: 3,
    oldestReceivedAt: old.receivedAt,
    onlyEarlier: 1,
  });
  const repeated = reviewHistory([old, proof, before]);
  assert.equal(repeated.history.onlyEarlier, 0);
  assert.equal(repeated.matched, 1);
  assert.equal(
    reviewHistory([latestEmpty, before, { ...old, accountId: 'DU2' }]).history.snapshots,
    2,
  );
  assert.equal(reviewHistory([latestEmpty]).missing, 1);
  assert.equal(reviewHistory([proof, earlier([stock, stock])]).ambiguous, 1);
  for (const change of [
    { executionId: 'abc.456.78.02' },
    { asOf: '2026-12-02T12:00:01Z' },
    { instrumentId: '13' },
    { orderRef: 'different', raw: { sec_type: 'STK', order_ref: 'conflicting' } },
    { commission: '0.03' },
    { quantity: '1' },
    { side: 'B' },
    { price: '12.55' },
  ])
    assert.equal(
      reviewHistory([proof, earlier([{ ...stock, ...change }])]).ambiguous,
      1,
      JSON.stringify(change),
    );
  assert.equal(
    reviewHistory([latestEmpty, earlier([{ ...stock, commission: '0.03' }])]).different,
    1,
  );
  assert.equal(reviewHistory([latestEmpty, earlier([{ ...stock, price: null }])]).incomplete, 1);
});
test('IBKR history blocks a changed selection, invalid latest observation, clipped fills and incomplete older evidence', () => {
  const before = earlier([stock]);
  for (const rows of [
    [proof, { ...before, id: proof.id }],
    [proof, { ...before, mode: 'synthetic' }],
    [proof, { ...before, receivedAt: proof.receivedAt }],
    [proof, { ...before, receivedAt: '2026-11-31T00:00:00Z' }],
    [proof, { ...before, missing: ['executions_truncated'] }],
    [proof, { ...before, missing: ['unattributed_executions_excluded'] }],
    [proof, { ...before, data: { ...before.data, executions: null } }],
    [
      proof,
      { ...before, data: { ...before.data, executions: [{ ...stock, raw: { acct: 'DU2' } }] } },
    ],
    [{ ...proof, missing: ['executions_unavailable:UPSTREAM_SCHEMA'] }, before],
    [{ ...proof, environment: 'LIVE' }, before],
    [{ ...proof, receivedAt: '2026-12-03T00:00:00.0001Z' }, before],
  ])
    assert.throws(() => reviewHistory(rows), { code: 'PAPER_EVIDENCE_UNAVAILABLE' });
  for (const anchor of [
    { ...historyAnchor, snapshotId: 'old' },
    { ...historyAnchor, snapshotRevision: 2 },
  ])
    assert.throws(() => reviewHistory([proof, before], anchor), {
      code: 'PAPER_EVIDENCE_UNAVAILABLE',
    });
  for (const missing of ['executions_truncated', 'unattributed_executions_excluded']) {
    assert.throws(() => compare({ snapshot: { ...proof, missing: [missing] } }), {
      code: 'PAPER_EVIDENCE_UNAVAILABLE',
    });
  }
});
test('IBKR comparison response reconciles reason subtotals and history counts', () => {
  const result = compare();
  assert.equal(
    PaperCheckResultSchema.safeParse({
      ...result,
      matched: 0,
      different: 1,
      exceptions: [{ executionId, reason: 'MISSING' }],
    }).success,
    false,
  );
  const history = reviewHistory([proof]);
  for (const change of [
    { snapshots: 0 },
    { onlyEarlier: 1 },
    { oldestReceivedAt: '2026-12-04T00:00:00Z' },
  ])
    assert.equal(
      PaperCheckResultSchema.safeParse({ ...history, history: { ...history.history, ...change } })
        .success,
      false,
    );
  assert.equal(
    PaperCheckResultSchema.safeParse({ ...history, basis: 'RECENT_PAPER_EXECUTIONS' }).success,
    false,
  );
  assert.equal(
    PaperCheckResultSchema.safeParse({ ...result, basis: 'SAVED_PAPER_EXECUTIONS' }).success,
    false,
  );
});

test('IBKR same fill cannot silently migrate across orders between captures', () => {
  const first = { ...stock, orderRef: 'first', raw: { ...stock.raw, order_ref: 'first' } };
  const other = { ...stock, orderRef: 'second', raw: { ...stock.raw, order_ref: 'second' } };
  assert.equal(
    reviewHistory([earlier([first], proof.id, proof.receivedAt), earlier([other])]).ambiguous,
    1,
  );
  assert.equal(
    reviewHistory([earlier([first], proof.id, proof.receivedAt), earlier([first])]).matched,
    1,
  );
  assert.equal(
    reviewHistory([earlier([first], proof.id, proof.receivedAt), earlier([stock])]).matched,
    1,
  );
});

test('PAPER execution history keeps broker order IDs and client references independent across every saved alias', () => {
  const current = (patch) => earlier([{ ...stock, ...patch }], proof.id, proof.receivedAt);
  const past = (patch) => earlier([{ ...stock, ...patch }]);
  const link = {
    orderRef: 'client-a',
    raw: { ...stock.raw, order_id: 901, local_order_id: 'client-a' },
  };
  const same = { orderId: '901', raw: { ...stock.raw, orderId: 901, cOID: 'client-a' } };
  assert.equal(reviewHistory([current(link), past(same)]).matched, 1);
  assert.equal(reviewHistory([current(link), past({})]).matched, 1);
  assert.equal(
    reviewHistory([
      current({ orderId: '9007199254740993' }),
      past({ order_id: '9007199254740993' }),
    ]).matched,
    1,
  );
  for (const conflict of [
    { order_id: '902' },
    { orderId: 902 },
    { clientOrderId: 'client-b' },
    { local_order_id: 'client-b' },
    { raw: { ...stock.raw, orderId: '902' } },
    { raw: { ...stock.raw, order_id: 902 } },
    { raw: { ...stock.raw, local_order_id: 'client-b' } },
    { raw: { ...stock.raw, clientOrderId: 'client-b' } },
  ]) {
    const result = reviewHistory([current(link), past(conflict)]);
    assert.equal(result.matched, 0);
    assert.deepEqual(result.exceptions, [{ executionId, reason: 'AMBIGUOUS' }]);
    assert.equal(result.history.onlyEarlier, 0);
  }
  for (const conflict of [
    { order_id: 901, orderId: '902' },
    { orderRef: 'client-a', local_order_id: 'client-b' },
    { raw: { ...stock.raw, order_id: 901, orderId: 902 } },
    { raw: { ...stock.raw, order_ref: 'client-a', local_order_id: 'client-b' } },
    { execution_id: 'other' },
  ])
    assert.equal(run([{ ...stock, ...conflict }]).ambiguous, 1);
  const shadow = { ...stock, executionId: 'another', execution_id: executionId };
  assert.equal(run([stock, shadow]).ambiguous, 1);
  for (const patch of [
    { orderId: 1.5 },
    { order_id: Number.MAX_SAFE_INTEGER + 1 },
    { raw: { ...stock.raw, order_id: ' 901' } },
    { raw: { ...stock.raw, local_order_id: {} } },
  ])
    assert.equal(run([{ ...stock, ...patch }]).incomplete, 1);
});

test('a matching trade must also agree with explicit aliases for units, currency, price and contract terms', () => {
  const read = (fields, original = {}) =>
    run([{ ...stock, ...fields, raw: { ...stock.raw, ...original } }]);
  assert.equal(
    read({ multiplier: '1.00', size: '2', secType: 'STK', conid: 12 }, { multiplier: 1 }).matched,
    1,
  );
  for (const [patch, original, reason] of [
    [{}, { multiplier: '100' }, 'INSTRUMENT'],
    [{ multiplier: '2' }, {}, 'INSTRUMENT'],
    [{ conid: '13' }, {}, 'INSTRUMENT'],
    [{ secType: 'OPT' }, {}, 'INSTRUMENT'],
    [{ ticker: 'OTHER' }, {}, 'INSTRUMENT'],
    [{ size: '1.000001' }, {}, 'QUANTITY'],
    [{ cashCcy: 'HKD' }, {}, 'CURRENCY'],
    [{ commissionCurrency: 'EUR' }, {}, 'CURRENCY'],
    [{ trade_time_r: Date.parse(stock.asOf) + 1 }, {}, 'DATE'],
    [{ trade_time: '20261202-12:00:01' }, {}, 'DATE'],
    [{}, { price: '12.50000000000000001' }, 'PRICE'],
    [{}, { commission: '0.0200000001' }, 'COMMISSION'],
  ])
    assert.equal(
      read(patch, original).exceptions[0]?.reason,
      reason,
      JSON.stringify([patch, original]),
    );
  const option = {
    assetClass: 'OPTION',
    underlying: symbol,
    symbol: 'alias',
    right: 'CALL',
    expiration: '2026-12-18',
    strike: '60.00',
    multiplier: 100,
  };
  const item = { ...trade, unit: 'CONTRACTS', symbol: 'alias' };
  const raw = {
    sec_type: 'OPT',
    local_symbol: 'TEST  261218C00060000',
    multiplier: '100',
    right: 'C',
    putOrCall: 'CALL',
    expiry: '20261218',
    strike: '60.000',
  };
  const check = (patch, extra = {}) =>
    run([{ ...stock, ...extra, raw: { ...raw, ...patch } }], [item], option);
  assert.equal(check({}, { expiration: '2026-12-18', multiplier: 100 }).matched, 1);
  for (const patch of [
    { right: 'PUT' },
    { putOrCall: 'P' },
    { strike: '60.000001' },
    { expiry: '20261219' },
    { underlyingSymbol: 'OTHER' },
    { standardDeliverableVerified: false },
  ])
    assert.equal(check(patch).exceptions[0]?.reason, 'INSTRUMENT', JSON.stringify(patch));
  assert.equal(check({}, { multiplier: 10 }).different, 1);
});

test('PAPER history checks scopes and the current selection before reading potentially conflicting orders', () => {
  for (const missing of ['broker', 'portfolio', 'compute']) {
    const scopes = ['broker', 'portfolio', 'compute'].filter((s) => s !== missing);
    assert.throws(
      () =>
        compareSavedPaper(
          detail,
          { ...request, history: historyAnchor },
          scopes,
          {
            selectedAccountId: accountId,
            saved: {
              listSnapshots: () => assert.fail('no read'),
              getSnapshot: () => assert.fail('no read'),
            },
          },
          now,
        ),
      { code: 'SCOPE_DENIED' },
    );
  }
  const other = earlier([{ ...stock, raw: { ...stock.raw, order_id: 902, account_id: 'DU2' } }]);
  assert.throws(() => reviewHistory([proof, other]), { code: 'PAPER_EVIDENCE_UNAVAILABLE' });
});
