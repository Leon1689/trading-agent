import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Ledger } from '../ledger.js';
import { TradingStore } from '../../trading/storage.js';
import { createLedgerEventProjector } from '../../infrastructure/src/ledger-event-projector.ts';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-corrections-'));
  const ledger = new Ledger(join(home, 'ledger.sqlite'));
  t.after(() => {
    ledger.close();
    rmSync(home, { recursive: true, force: true });
  });
  ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'AAA',
      shares: 200,
      nominalCost: 10000.01,
      openingNetPremium: -0.01,
      asOf: '2026-12-08',
      note: 'old',
      openingCoverage: {
        throughDate: '2026-11-30',
        scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
        sourceRef: 'synthetic opening',
      },
    },
  });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'trade-1',
      symbol: 'AAA',
      strategy: 'CC',
      status: 'closed',
      contracts: 1,
      openPremium: 101.01,
      buybackCost: 20.02,
      fees: 1.01,
      date: '2026-12-01',
      note: 'old trade',
    },
  });
  const input = () => ({
    revision: ledger.read().revision,
    symbol: 'AAA',
    reason: 'Correct transcribed statement',
    sourceRef: 'Explicit synthetic statement',
    correction: {
      kind: 'POSITION',
      shares: 200,
      nominalCostCents: 1000002,
      openingNetCents: -2,
      asOf: '2026-12-08',
      note: 'corrected',
    },
  });
  return { home, ledger, input };
}
const capture = (ledger) => ({
  state: ledger.read(),
  events: ledger.readEvents(),
  history: ledger.view().history,
});
const commit = (ledger, preview) =>
  ledger.saveCorrection({ ...preview.input, digest: preview.digest, humanReviewed: true });

test('preview is pure; exact cents, metadata and unrelated ledger facts survive a correction and restart', (t) => {
  const f = fixture(t);
  const state = f.ledger.read();
  state.positions.AAA.custom = { original: 'retain' };
  state.trades[0].custom = ['retain'];
  state.customRoot = 'retain';
  f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(state));
  const before = capture(f.ledger);
  const preview = f.ledger.previewCorrection(f.input());
  assert.deepEqual(capture(f.ledger), before);
  assert.equal(preview.before.netOptionCashCents, 7997);
  assert.equal(preview.after.netOptionCashCents, 7996);
  assert.deepEqual(
    preview.differences.map((r) => r.field),
    ['nominalCostCents', 'openingNetCents', 'note'],
  );
  const saved = commit(f.ledger, preview);
  assert.equal(saved.revision, 3);
  const after = f.ledger.read();
  assert.deepEqual(after.positions.AAA, {
    ...state.positions.AAA,
    nominalCostCents: 1000002,
    openingNetCents: -2,
    note: 'corrected',
  });
  assert.deepEqual(after.trades, state.trades);
  assert.equal(after.customRoot, 'retain');
  const reopened = new Ledger(join(f.home, 'ledger.sqlite'));
  try {
    assert.deepEqual(reopened.read(), after);
  } finally {
    reopened.close();
  }
});
test('context paginates current symbol only and never returns unknown private metadata', (t) => {
  const f = fixture(t);
  f.ledger.change({
    action: 'saveTrade',
    revision: 2,
    data: {
      id: 'trade-2',
      symbol: 'AAA',
      strategy: 'CSP',
      status: 'expired',
      contracts: 1,
      openPremium: 1,
      buybackCost: 0,
      fees: 0,
      date: '2026-12-02',
    },
  });
  const first = f.ledger.correctionContext({ symbol: 'AAA', limit: 1 });
  assert.equal(first.total, 2);
  assert.equal(first.nextOffset, 1);
  assert.equal(first.trades[0].id, 'trade-1');
  assert.equal(first.revision, 3);
  const next = f.ledger.correctionContext({ symbol: 'AAA', limit: 1, offset: 1 });
  assert.equal(next.trades[0].id, 'trade-2');
  assert.equal(next.nextOffset, null);
  assert.deepEqual(f.ledger.correctionContext({ symbol: 'BBB' }).trades, []);
  assert.equal(f.ledger.correctionContext({ symbol: 'BBB' }).position, null);
  assert.throws(() => f.ledger.correctionContext({ symbol: 'AAA', limit: 101 }));
});
test('changed reason, amount, digest, stale revision or complete original metadata invalidate preview', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewCorrection(f.input());
  const request = { ...preview.input, digest: preview.digest, humanReviewed: true };
  const before = capture(f.ledger);
  for (const patch of [
    { reason: 'unreviewed' },
    { sourceRef: 'different' },
    { digest: '0'.repeat(64) },
    { humanReviewed: false },
    { actor: 'human' },
    { correction: { ...request.correction, openingNetCents: 0 } },
  ])
    assert.throws(() => f.ledger.saveCorrection({ ...request, ...patch }));
  assert.deepEqual(capture(f.ledger), before);
  const changed = f.ledger.read();
  changed.extra = 'metadata changed';
  f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(changed));
  assert.throws(() => commit(f.ledger, preview), { status: 409 });
  const next = f.ledger.previewCorrection(f.input());
  commit(f.ledger, next);
  assert.throws(() => commit(f.ledger, next), { status: 409 });
});
test('a preview is bound to its ledger source and cannot cross identical personal databases', (t) => {
  const a = fixture(t);
  const b = fixture(t);
  const preview = a.ledger.previewCorrection(a.input());
  assert.notEqual(a.ledger.eventSource().sourceId, b.ledger.eventSource().sourceId);
  assert.throws(() => commit(b.ledger, preview), { status: 409 });
  assert.equal(b.ledger.read().revision, 2);
});
test('correction refuses coverage overlap, zero-share costs, invalid units and fabricated record identities', (t) => {
  const f = fixture(t);
  const base = f.input();
  const before = capture(f.ledger);
  for (const patch of [
    { shares: 0 },
    { nominalCostCents: 1.5 },
    { shares: -1 },
    { shares: 1.0000001 },
    { asOf: '2026-11-29' },
    { asOf: '2026-02-30' },
    { nominalCostCents: '100' },
    { currency: 'HKD' },
  ])
    assert.throws(() =>
      f.ledger.previewCorrection({ ...base, correction: { ...base.correction, ...patch } }),
    );
  const trade = {
    kind: 'OPTION_CASH_FLOW',
    tradeId: 'trade-1',
    grossCents: 10000,
    buybackCents: 2002,
    feesCents: 101,
    date: '2026-11-30',
    note: 'corrected',
  };
  assert.throws(() => f.ledger.previewCorrection({ ...base, correction: trade }), /重叠/);
  assert.throws(() =>
    f.ledger.previewCorrection({
      ...base,
      symbol: 'BBB',
      correction: { ...trade, date: '2026-12-01' },
    }),
  );
  assert.throws(() =>
    f.ledger.previewCorrection({
      ...base,
      correction: { ...trade, date: '2026-12-01', strategy: 'CSP' },
    }),
  );
  assert.deepEqual(capture(f.ledger), before);
});
test('cash correction preserves strategy, contracts, status and assignment while changing P exactly once', (t) => {
  const f = fixture(t);
  const state = f.ledger.read();
  state.trades[0].status = 'assigned';
  state.trades[0].assignment = {
    date: '2026-12-05',
    shares: 100,
    multiplier: 100,
    strikeCents: 5000,
    stockFeesCents: 0,
    removedCostCents: 500000,
    lossTransferredCents: 0,
    beforeShares: 200,
    beforeNominalCents: 1000001,
    afterShares: 100,
    afterNominalCents: 500001,
  };
  f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(state));
  const correction = {
    kind: 'OPTION_CASH_FLOW',
    tradeId: 'trade-1',
    grossCents: 10102,
    buybackCents: 2002,
    feesCents: 102,
    date: '2026-12-01',
    note: 'fee correction',
  };
  const preview = f.ledger.previewCorrection({ ...f.input(), correction });
  assert.equal(preview.before.netOptionCashCents, preview.after.netOptionCashCents);
  commit(f.ledger, preview);
  assert.deepEqual(f.ledger.read().trades[0], {
    ...state.trades[0],
    grossCents: 10102,
    feesCents: 102,
    note: 'fee correction',
  });
  assert.deepEqual(f.ledger.read().positions, state.positions);
  assert.throws(
    () =>
      f.ledger.previewCorrection({
        ...f.input(),
        correction: { ...correction, date: '2026-12-06' },
      }),
    /交割/,
  );
  assert.throws(
    () =>
      f.ledger.previewCorrection({
        ...f.input(),
        correction: { ...f.input().correction, asOf: '2026-12-04' },
      }),
    /交割/,
  );
});
test('open option records cannot record a buyback or change status through correction', (t) => {
  const f = fixture(t);
  const state = f.ledger.read();
  state.trades[0].status = 'open';
  state.trades[0].buybackCents = 0;
  f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(state));
  assert.throws(
    () =>
      f.ledger.previewCorrection({
        ...f.input(),
        correction: {
          kind: 'OPTION_CASH_FLOW',
          tradeId: 'trade-1',
          grossCents: 10101,
          buybackCents: 1,
          feesCents: 101,
          date: '2026-12-01',
          note: '',
        },
      }),
    /平仓/,
  );
});
test('history, audit reason, state and projection are transactional; old undo retains correction evidence', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewCorrection(f.input());
  const before = capture(f.ledger);
  f.ledger.db.exec(
    "CREATE TRIGGER refuse_correction BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT,'fixture outbox failure'); END;",
  );
  assert.throws(() => commit(f.ledger, preview));
  assert.deepEqual(capture(f.ledger), before);
  f.ledger.db.exec('DROP TRIGGER refuse_correction');
  commit(f.ledger, preview);
  const event = f.ledger.readEvents().at(-1);
  assert.deepEqual(event.payload.correction, {
    kind: 'POSITION',
    symbol: 'AAA',
    tradeId: null,
    reason: preview.input.reason,
    sourceRef: preview.input.sourceRef,
    previewDigest: preview.digest,
  });
  const store = new TradingStore(join(f.home, 'business.sqlite'));
  try {
    const events = createEventRepository({ database: store.db });
    const projector = createLedgerEventProjector({ database: store.db, source: f.ledger, events });
    assert.equal(projector.flush().projected, 3);
    assert.equal(projector.flush().projected, 0);
    assert.deepEqual(events.read({ allowedScopes: [] }).events, []);
    assert.deepEqual(
      events.read({ allowedScopes: ['ledger'] }).events.at(-1).payload.correction,
      event.payload.correction,
    );
  } finally {
    store.close();
  }
  f.ledger.change({ action: 'undo', revision: 3 });
  assert.deepEqual(f.ledger.read().positions, before.state.positions);
  assert.deepEqual(f.ledger.readEvents()[2], event);
  assert.equal(f.ledger.view().history.length, 4);
});
test('cancelled operations and no-op corrections do not create history or expose a new model draft action', (t) => {
  const f = fixture(t);
  const before = capture(f.ledger);
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => f.ledger.previewCorrection(f.input(), controller.signal), {
    name: 'AbortError',
  });
  const preview = f.ledger.previewCorrection(f.input());
  assert.throws(
    () =>
      f.ledger.saveCorrection(
        { ...preview.input, digest: preview.digest, humanReviewed: true },
        controller.signal,
      ),
    { name: 'AbortError' },
  );
  assert.throws(
    () =>
      f.ledger.previewCorrection({
        ...f.input(),
        correction: { kind: 'POSITION', ...f.ledger.correctionContext({ symbol: 'AAA' }).position },
      }),
    /差异/,
  );
  assert.throws(() =>
    f.ledger.change({
      action: 'propose',
      revision: 2,
      data: { action: 'applyCorrection', data: f.input(), requestId: 'model-forgery' },
    }),
  );
  assert.deepEqual(capture(f.ledger), before);
});
