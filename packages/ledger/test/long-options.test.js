import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
import { compareLedgerEvents } from '../../domain/src/reconciliation-evidence.ts';
import { ledgerCorrectionTotals } from '../../domain/src/ledger-correction.ts';

function fixture(t, shares = 100) {
  const root = mkdtempSync(join(tmpdir(), 'cost-tests-'));
  const path = join(root, 'ledger.sqlite');
  const ledger = new Ledger(path);
  t.after(() => {
    ledger.close();
    rmSync(root, { recursive: true, force: true });
  });
  const position = {
    symbol: 'AAPL',
    shares,
    nominalCost: shares ? 20000 : 0,
    openingNetPremium: 0,
    asOf: '2025-01-02',
    openingCoverage: {
      throughDate: '2025-01-01',
      scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
      sourceRef: 'synthetic statement',
    },
  };
  ledger.change({ action: 'savePosition', revision: 0, data: position });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'short',
      symbol: 'AAPL',
      strategy: 'CSP',
      status: 'closed',
      contracts: 1,
      openPremium: '500.00',
      buybackCost: 50,
      fees: 5,
      date: '2025-01-02',
    },
  });
  const source = (eventId, accountId = 'DU1') => ({
    kind: 'HUMAN_RECONCILED',
    accountId,
    eventId,
    sourceRef: 'test receipt',
  });
  const input = (id, overrides = {}) => ({
    revision: ledger.read().revision,
    bindingRevision: 1,
    symbol: 'AAPL',
    source: source(id),
    side: 'BUY_OPEN',
    contractRef: 'synthetic AAPL option 2028-C',
    contracts: 2,
    grossCents: 30000,
    feesCents: 200,
    asOf: '2025-01-03',
    ...overrides,
  });
  const save = (p, patch = {}) =>
    ledger.saveLongOption({
      ...p.input,
      humanReviewed: true,
      actualReceiptConfirmed: true,
      digest: p.digest,
      ...patch,
    });
  const put = (id, patch) => save(ledger.previewLongOption(input(id, patch)));
  return { ledger, path, position, input, source, save, put, read: () => ledger.view().rows[0] };
}

test('carry short premiums, long purchases and sales, fees and partial expiry through reload and reconciliation', (t) => {
  const f = fixture(t);
  assert.equal(f.read().actualPerShare, 195.55);
  const p = f.ledger.previewLongOption(f.input('buy'));
  assert.equal(p.before.netOptionCashCents, 44500);
  assert.equal(p.after.netOptionCashCents, 14300);
  assert.equal(p.cash.brokerBalanceChanged, false);
  assert.equal(f.read().netPremium, 445);
  f.save(p);
  assert.equal(f.read().actualPerShare, 198.57);
  f.put('sale', { side: 'SELL_CLOSE', contracts: 1, grossCents: 40000, feesCents: 300 });
  assert.deepEqual(f.read().longOptions, {
    buys: 300,
    sales: 400,
    net: 95,
    fees: 5,
    contracts: 1,
    asOf: '2025-01-03',
  });
  f.put('expire', { side: 'EXPIRE', contracts: 1, grossCents: 0, feesCents: 0 });
  assert.equal(f.read().longOptions.contracts, 0);
  assert.equal(f.read().netPremium, 540);
  assert.equal(f.read().fees, 10);
  assert.equal(f.read().actualPerShare, 194.6);
  assert.equal(ledgerCorrectionTotals(f.ledger.read(), 'AAPL').netOptionCashCents, 54000);
  const events = f.ledger.readEvents({ after: 2 }).map((x) => x.payload.longOption);
  assert.deepEqual(
    events.map((x) => x.netOptionCashCents),
    [-30200, 39700, 0],
  );
  const cmp = compareLedgerEvents({
    ledger: f.ledger.read(),
    bindings: [{ symbol: 'AAPL', instrumentId: '1' }],
    accountId: 'DU1',
    executions: [],
    cash: [],
    links: [],
    coverage: [],
    fail: () => Error('unexpected'),
  });
  assert.deepEqual(
    cmp.events.map((x) => [x.kind, x.side, x.netUsd]),
    [
      ['LONG_OPEN', 'BUY', '-302'],
      ['LONG_CLOSE', 'SELL', '397'],
      ['LONG_EXPIRY', 'NONE', '0'],
    ],
  );
  assert.equal(cmp.openings[0].recordedNet, '540');
  const second = new Ledger(f.path);
  try {
    assert.deepEqual(second.view(), f.ledger.view());
  } finally {
    second.close();
  }
  const raw = f.ledger.read();
  f.ledger.change({ action: 'import', revision: raw.revision, data: raw });
  assert.deepEqual(f.ledger.read(), raw);
});
test('unrealized marks are never treated as receipts, an outflow raises cost and zero shares retain P but have no per share price', (t) => {
  const f = fixture(t);
  assert.throws(() => f.ledger.previewLongOption(f.input('mark', { unrealizedProfit: 300 })));
  f.put('debit', { grossCents: 60000 });
  assert.equal(f.read().netPremium, -157);
  assert.equal(f.read().actualPerShare, 201.57);
  const empty = fixture(t, 0);
  empty.put('debit', { grossCents: 60000 });
  assert.equal(empty.read().netPremium, -157);
  assert.equal(empty.read().actualPerShare, null);
  empty.ledger.change({
    action: 'savePosition',
    revision: 3,
    data: { ...empty.position, shares: 100, nominalCost: 20000 },
  });
  assert.equal(empty.read().actualPerShare, 201.57);
});
test('one receipt, one source and one contract, with versioned human review and inclusive cutoff', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewLongOption(f.input('one'));
  for (const patch of [
    { grossCents: 1 },
    { humanReviewed: false },
    { actualReceiptConfirmed: false },
    { bindingRevision: 2 },
    { source: f.source('new') },
  ])
    assert.throws(() => f.save(p, patch));
  f.save(p);
  const before = f.ledger.read();
  assert.throws(() => f.save(p));
  for (const patch of [
    { contracts: 0 },
    { contracts: 1.1 },
    { feesCents: 0.4 },
    { asOf: '2025-01-01' },
    { asOf: '2025-01-02' },
    { asOf: '2999-10-24' },
    { grossCents: 0 },
    { side: 'SELL_CLOSE', contracts: 3 },
    { side: 'EXPIRE', grossCents: 1 },
    { side: 'SELL_CLOSE', contractRef: 'other' },
    { source: f.source('one') },
    { source: f.source('x', 'DU2') },
    { symbol: 'MSFT' },
  ])
    assert.throws(() => f.put('bad', patch));
  assert.throws(() =>
    f.ledger.previewOptionOpen({
      ...f.input('one'),
      side: undefined,
      strategy: 'CC',
      relatedTradeId: null,
      note: '',
    }),
  );
  const { side: _side, ...actual } = f.input('one');
  assert.throws(
    () => f.ledger.previewOptionOpen({ ...actual, strategy: 'CC', relatedTradeId: null, note: '' }),
    /历史/,
  );
  assert.deepEqual(f.ledger.read(), before);
  f.ledger.change({ action: 'undo', revision: 3 });
  assert.equal(f.read().netPremium, 445);
  assert.equal(f.ledger.read().longOptionEvents, undefined);
  assert.throws(() => f.put('one'), /历史/);
  assert.throws(() => f.ledger.change({ action: 'import', revision: 4, data: before }));
  assert.equal(f.ledger.read().revision, 4);
});
test('v2 export round trip, conflict rejection and no duplicate on historical undo', (t) => {
  const f = fixture(t);
  f.put('first');
  f.put('second', { side: 'SELL_CLOSE', contracts: 1, grossCents: 100, feesCents: 3 });
  const data = f.ledger.read();
  const target = fixture(t);
  target.ledger.change({ action: 'import', revision: 2, data });
  assert.deepEqual(target.read(), f.read());
  const [one, two] = data.longOptionEvents;
  const sha = target.ledger.read();
  for (const rows of [
    [one, one],
    [{ ...one, grossCents: 4 }],
    [{ ...two, source: f.source('new'), contracts: 5 }],
    [{ ...one, value: 1 }],
  ])
    assert.throws(() =>
      target.ledger.change({
        action: 'import',
        revision: 3,
        data: { ...data, longOptionEvents: rows },
      }),
    );
  assert.deepEqual(target.ledger.read(), sha);
  target.ledger.change({ action: 'undo', revision: 3 });
  assert.throws(() => target.put('first'), /历史/);
});
