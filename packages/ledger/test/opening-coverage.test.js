import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Ledger } from '../ledger.js';
import { inspectOpeningCoverage } from '../../domain/src/ledger-opening-coverage.ts';
const coverage = {
  throughDate: '2026-10-10',
  scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
  sourceRef: 'reviewed-statement-1',
};
const position = {
  symbol: 'TEST',
  shares: 200,
  nominalCost: 11000,
  openingNetPremium: 500,
  asOf: '2026-10-12',
  openingCoverage: coverage,
};
const trade = {
  id: 'fill-1',
  symbol: 'TEST',
  strategy: 'CC',
  status: 'open',
  contracts: 1,
  openPremium: 100,
  buybackCost: 0,
  fees: 1,
  date: '2026-10-11',
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'opening-coverage-'));
  const path = join(dir, 'ledger.sqlite');
  const ledger = new Ledger(path);
  t.after(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    ledger,
    path,
    change: (action, data) => ledger.change({ action, data, revision: ledger.read().revision }),
  };
}
function unchanged(f, work) {
  const before = f.ledger.read();
  const events = f.ledger.readEvents();
  const history = f.ledger.view().history;
  assert.throws(work);
  assert.deepEqual(f.ledger.read(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
  assert.deepEqual(f.ledger.view().history, history);
}
test('opening cutoff is inclusive and independent of holding asOf; later cash flows count exactly once', (t) => {
  const f = fixture(t);
  f.change('savePosition', position);
  for (const date of ['2026-10-09', '2026-10-10'])
    unchanged(f, () => f.change('saveTrade', { ...trade, date }));
  f.change('saveTrade', trade);
  f.change('saveTrade', trade);
  assert.equal(f.ledger.read().trades.length, 1);
  const row = f.ledger.view().rows[0];
  assert.equal(row.netPremium, 599);
  assert.equal(row.actualPerShare, 52.005);
  assert.equal(row.openingCoverageAudit.status, 'DECLARED_NO_RECORDED_OVERLAP');
  const second = new Ledger(f.path);
  try {
    assert.deepEqual(second.view().rows, f.ledger.view().rows);
  } finally {
    second.close();
  }
});
test('a net-zero opening or trade never hides constituent historical cash flows', (t) => {
  const f = fixture(t);
  f.change('savePosition', { ...position, openingNetPremium: 0 });
  unchanged(f, () =>
    f.change('saveTrade', {
      ...trade,
      status: 'closed',
      date: coverage.throughDate,
      openPremium: 100,
      buybackCost: 99,
      fees: 1,
    }),
  );
  unchanged(f, () =>
    f.change('saveTrade', { ...trade, date: coverage.throughDate, openPremium: 0, fees: 1 }),
  );
});
test('legacy positions remain byte-for-byte readable and report unspecified coverage even at zero', (t) => {
  const f = fixture(t);
  const legacy = { ...position, openingNetPremium: 0 };
  delete legacy.openingCoverage;
  f.change('savePosition', legacy);
  const body = f.ledger.db.prepare('SELECT body FROM ledger').get().body;
  assert.equal(f.ledger.view().rows[0].openingCoverageAudit.status, 'LEGACY_UNSPECIFIED');
  assert.equal(f.ledger.view().rows[0].openingCoverage, null);
  assert.equal(f.ledger.db.prepare('SELECT body FROM ledger').get().body, body);
  f.change('saveTrade', { ...trade, date: '2026-10-09' });
  unchanged(f, () => f.change('savePosition', position));
  assert.equal(f.ledger.read().positions.TEST.openingCoverage, undefined);
});
test('malformed, ambiguous and future-relative-to-position coverage cannot enter storage', (t) => {
  const f = fixture(t);
  for (const value of [
    null,
    {},
    { ...coverage, throughDate: '2026-02-30' },
    { ...coverage, throughDate: '2026-10-13' },
    { ...coverage, sourceRef: ' ' },
    { ...coverage, scope: 'SELECTED_EVENTS' },
    { ...coverage, confirmed: true },
  ])
    unchanged(f, () => f.change('savePosition', { ...position, openingCoverage: value }));
});
test('editing older forms cannot erase declared coverage; assignment and undo retain it', (t) => {
  const f = fixture(t);
  f.change('savePosition', position);
  f.change('saveTrade', trade);
  const oldForm = { ...position, note: 'updated' };
  delete oldForm.openingCoverage;
  f.change('savePosition', oldForm);
  assert.deepEqual(f.ledger.read().positions.TEST.openingCoverage, coverage);
  unchanged(f, () => f.change('savePosition', { ...oldForm, asOf: '2026-10-09' }));
  f.change('assign', {
    tradeId: trade.id,
    strike: 60,
    multiplier: 100,
    stockFees: 1,
    assignedNominalCost: 5500,
    asOf: '2026-10-13',
  });
  assert.deepEqual(f.ledger.read().positions.TEST.openingCoverage, coverage);
  assert.equal(f.ledger.view().rows[0].netPremium, 599);
  f.change('undo');
  assert.deepEqual(f.ledger.read().positions.TEST.openingCoverage, coverage);
});
test('import overlap rolls back all symbols, revision, history and outbox while safe reimport is idempotent', (t) => {
  const source = fixture(t);
  const target = fixture(t);
  source.change('savePosition', position);
  source.change('saveTrade', trade);
  target.change('import', source.ledger.read());
  const first = target.ledger.read();
  target.change('import', source.ledger.read());
  assert.deepEqual(target.ledger.read(), first);
  const batch = structuredClone(source.ledger.read());
  batch.positions.OTHER = { ...batch.positions.TEST, symbol: 'OTHER' };
  batch.trades.push({ ...batch.trades[0], id: 'historical', date: '2026-10-10' });
  unchanged(target, () => target.change('import', batch));
  assert.equal(target.ledger.read().positions.OTHER, undefined);
  const changed = structuredClone(source.ledger.read());
  changed.positions.TEST.openingCoverage.sourceRef = 'another-statement';
  unchanged(target, () => target.change('import', changed));
  delete changed.positions.TEST.openingCoverage;
  unchanged(target, () => target.change('import', changed));
});
test('draft and approval revalidate coverage without changing confirmed facts on rejection', (t) => {
  const f = fixture(t);
  f.change('savePosition', position);
  unchanged(f, () =>
    f.change('propose', {
      requestId: 'overlap',
      action: 'saveTrade',
      data: { ...trade, date: '2026-10-10' },
    }),
  );
  f.change('propose', { requestId: 'safe', action: 'saveTrade', data: trade });
  assert.equal(f.ledger.read().trades.length, 0);
  f.ledger.change({ action: 'approve', id: 'safe', revision: f.ledger.read().revision });
  assert.equal(f.ledger.view().rows[0].netPremium, 599);
  unchanged(f, () =>
    f.ledger.change({ action: 'approve', id: 'safe', revision: f.ledger.read().revision }),
  );
});
test('pure audit isolates symbols, preserves legacy conflicts and does not mutate or certify history', () => {
  const rows = [
    {
      id: 'old',
      symbol: 'TEST',
      date: '2026-10-10',
      grossCents: 100,
      buybackCents: 0,
      feesCents: 0,
    },
    {
      id: 'other',
      symbol: 'OTHER',
      date: '2026-10-10',
      grossCents: 100,
      buybackCents: 0,
      feesCents: 0,
    },
  ];
  const before = structuredClone(rows);
  assert.deepEqual(inspectOpeningCoverage('TEST', coverage, rows), {
    status: 'RECORDED_OVERLAP',
    overlappingTradeIds: ['old'],
  });
  assert.deepEqual(rows, before);
});

test('assignment cannot precede its trade or reset holding asOf before declared coverage', (t) => {
  const f = fixture(t);
  f.change('savePosition', position);
  f.change('saveTrade', trade);
  const assignment = {
    tradeId: trade.id,
    strike: 60,
    multiplier: 100,
    stockFees: 1,
    assignedNominalCost: 5500,
  };
  for (const asOf of ['2026-10-09', '2026-10-10'])
    unchanged(f, () => f.change('assign', { ...assignment, asOf }));
});
