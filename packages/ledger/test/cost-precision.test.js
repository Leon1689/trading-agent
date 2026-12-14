import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
import { cents, summarize, emptyLedger } from '../../domain/src/options-ledger.ts';

const position = {
  symbol: 'AAA',
  shares: 200,
  nominalCost: '11000.00',
  openingNetPremium: '500.00',
  asOf: '2026-12-09',
  note: 'synthetic precision test',
};
const trade = {
  id: 'one',
  symbol: 'AAA',
  strategy: 'CC',
  status: 'closed',
  contracts: 2,
  openPremium: '123.45',
  buybackCost: '20.10',
  fees: '1.35',
  date: '2026-12-09',
  note: 'all amounts are total USD, already confirmed',
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-precision-'));
  const ledger = new Ledger(join(home, 'ledger.sqlite'));
  t.after(() => {
    ledger.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    ledger,
    change: (action, data) => ledger.change({ action, data, revision: ledger.read().revision }),
  };
}

test('amount input preserves cents exactly and rejects all extra precision instead of rounding', () => {
  for (const [raw, want] of [
    ['1.15', 115],
    [1.15, 115],
    [' 1.15 ', 115],
    ['1', 100],
    ['0.01', 1],
    ['1000000000000', 100000000000000],
    ['-1.15', -115],
  ])
    assert.equal(cents(raw, 'test', true), want);
  for (const raw of [
    '1.00000001',
    1.00000001,
    '0.001',
    '1e2',
    'Infinity',
    NaN,
    Infinity,
    null,
    true,
    '',
    '1000000000000.01',
  ])
    assert.throws(() => cents(raw, 'test', true));
  assert.throws(() => cents('-0.01', 'test'));
});

test('W01 records total option cash once, isolates symbols and recomputes only confirmed values', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  change('savePosition', {
    ...position,
    symbol: 'BBB',
    nominalCost: '20000',
    openingNetPremium: '-10',
  });
  change('saveTrade', trade);
  const row = ledger.view().rows.find((r) => r.symbol === 'AAA');
  assert.equal(row.netPremium, 602);
  assert.equal(row.actualPerShare, 51.99);
  assert.equal(row.grossPremium, 123.45);
  assert.equal(row.buyback, 20.1);
  assert.equal(row.fees, 1.35);
  assert.equal(ledger.view().rows.find((r) => r.symbol === 'BBB').actualPerShare, 100.05);
  const before = ledger.read();
  change('propose', {
    requestId: 'future',
    action: 'saveTrade',
    data: { ...trade, id: 'future', openPremium: '9000' },
  });
  assert.equal(ledger.view().rows.find((r) => r.symbol === 'AAA').netPremium, 602);
  assert.deepEqual(ledger.read().trades, before.trades);
});

test('a sub-cent update leaves the persisted body, history and outbox byte-for-byte unchanged', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  const current = ledger.db.prepare('SELECT body FROM ledger').get().body;
  const history = ledger.db.prepare('SELECT * FROM history').all();
  const events = ledger.readEvents();
  assert.throws(() => change('saveTrade', { ...trade, fees: '1.00000001' }));
  assert.equal(ledger.db.prepare('SELECT body FROM ledger').get().body, current);
  assert.deepEqual(ledger.db.prepare('SELECT * FROM history').all(), history);
  assert.deepEqual(ledger.readEvents(), events);
});

test('aggregate overflow is rejected before commit even when every source cash amount is valid', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  const rows = Array.from({ length: 91 }, (_, i) => ({
    ...trade,
    id: `large-${i}`,
    contracts: 1,
    openPremium: '1000000000000',
    buybackCost: '0',
    fees: '0',
  }));
  const before = ledger.read();
  const history = ledger.db.prepare('SELECT * FROM history').all();
  const events = ledger.readEvents();
  assert.throws(() => change('import', { positions: {}, trades: rows }), /精确整数分范围/);
  assert.deepEqual(ledger.read(), before);
  assert.deepEqual(ledger.db.prepare('SELECT * FROM history').all(), history);
  assert.deepEqual(ledger.readEvents(), events);
});

test('legacy valid integer-cent rows are never rounded into a misleading numeric summary', () => {
  const state = emptyLedger();
  state.positions.AAA = {
    symbol: 'AAA',
    shares: 1,
    nominalCostCents: 0,
    openingNetCents: 0,
    asOf: '2026-12-09',
    note: '',
  };
  state.trades = [
    {
      id: 'a',
      symbol: 'AAA',
      grossCents: Number.MAX_SAFE_INTEGER,
      buybackCents: 0,
      feesCents: 0,
      status: 'closed',
      contracts: 1,
    },
    {
      id: 'b',
      symbol: 'AAA',
      grossCents: 2,
      buybackCents: 0,
      feesCents: 0,
      status: 'closed',
      contracts: 1,
    },
  ];
  const before = structuredClone(state);
  assert.throws(() => summarize(state), /精确整数分范围/);
  assert.deepEqual(state, before);
  state.trades.pop();
  // A multiply-by-100 round trip alone misses this JSON/decimal loss.
  assert.equal(Math.round((Number.MAX_SAFE_INTEGER / 100) * 100), Number.MAX_SAFE_INTEGER);
  assert.throws(() => summarize(state), /无法无损表示到分/);
});

test('v2 export/import round-trips the full accepted cash range without reinterpreting cents as dollars', (t) => {
  const source = fixture(t);
  source.change('savePosition', {
    ...position,
    nominalCost: '1000000000000',
    openingNetPremium: '-0.01',
  });
  source.change('saveTrade', { ...trade, openPremium: '999999999999.99' });
  const target = fixture(t);
  target.change('import', source.ledger.read());
  assert.deepEqual(target.ledger.view().rows, source.ledger.view().rows);
  const broken = structuredClone(source.ledger.read());
  broken.trades[0].grossCents = 1.00000001;
  const before = target.ledger.read();
  assert.throws(() => target.change('import', broken), /整数分/);
  assert.deepEqual(target.ledger.read(), before);
});

test('unknown option cash never becomes zero in direct writes, model proposals or imports', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  const before = ledger.read();
  const events = ledger.readEvents();
  const history = ledger.view().history;
  for (const key of ['buybackCost', 'fees']) {
    for (const value of [undefined, null, '', ' ', NaN, Infinity]) {
      const row = { ...trade, [key]: value };
      for (const operation of [
        () => change('saveTrade', row),
        () => change('propose', { requestId: 'unknown-cash', action: 'saveTrade', data: row }),
        () => change('import', { positions: {}, trades: [trade, { ...row, id: 'unknown' }] }),
      ]) {
        assert.throws(operation, /买回支出|手续费/);
        assert.deepEqual(ledger.read(), before);
        assert.deepEqual(ledger.readEvents(), events);
        assert.deepEqual(ledger.view().history, history);
      }
    }
  }
  change('saveTrade', { ...trade, buybackCost: '0', fees: '0' });
  assert.equal(ledger.view().rows[0].netPremium, 623.45);
  const restored = fixture(t);
  restored.change('import', ledger.read());
  assert.deepEqual(
    restored.ledger.view().rows,
    ledger.view().rows,
    'known stored zeros remain valid',
  );
});

test('unknown stock delivery fees cannot alter N, P, Q, history or audit; explicit zero is valid', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  change('saveTrade', { ...trade, status: 'open', contracts: 1, buybackCost: '0' });
  const input = {
    tradeId: trade.id,
    strike: '60',
    multiplier: 100,
    assignedNominalCost: '5500',
    asOf: '2026-12-09',
  };
  const before = ledger.read();
  const events = ledger.readEvents();
  const history = ledger.view().history;
  for (const stockFees of [undefined, null, '', ' ', NaN, Infinity]) {
    assert.throws(() => change('assign', { ...input, stockFees }), /股票交割手续费/);
    assert.deepEqual(ledger.read(), before);
    assert.deepEqual(ledger.readEvents(), events);
    assert.deepEqual(ledger.view().history, history);
  }
  change('assign', { ...input, stockFees: '0' });
  assert.equal(ledger.view().rows[0].nominalTotal, 5500);
  assert.equal(ledger.view().rows[0].netPremium, 622.1);
  assert.equal(ledger.view().rows[0].shares, 100);
});

test('opening net cash must be explicit and legacy imports preserve its supplied signed amount', (t) => {
  const { ledger, change } = fixture(t);
  const before = ledger.view();
  for (const openingNetPremium of [undefined, null, '', ' ', NaN, Infinity]) {
    const row = { ...position, openingNetPremium };
    for (const work of [
      () => change('savePosition', row),
      () => change('propose', { requestId: 'opening', action: 'savePosition', data: row }),
      () => change('import', { positions: { AAA: row }, trades: [] }),
    ]) {
      assert.throws(work, /期初累计净权利金/);
      assert.deepEqual(ledger.view(), before);
      assert.deepEqual(ledger.readEvents(), []);
    }
  }
  change('import', {
    positions: { AAA: { ...position, openingNetPremium: '-20.15' } },
    trades: [],
  });
  assert.equal(ledger.read().positions.AAA.openingNetCents, -2015);
  assert.equal(ledger.view().rows[0].actualPerShare, 55.10075);
  const snapshot = ledger.read();
  change('import', {
    positions: { AAA: { ...position, openingNetPremium: '-20.15' } },
    trades: [],
  });
  assert.deepEqual(ledger.read(), snapshot);
  assert.throws(
    () =>
      change('import', { positions: { AAA: { ...position, openingNetPremium: '0' } }, trades: [] }),
    /冲突/,
  );
  assert.deepEqual(ledger.read(), snapshot);
});
