import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
import { TradingStore } from '../../trading/storage.js';
import { createLedgerEventProjector } from '../../infrastructure/src/ledger-event-projector.ts';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
function fixture(t, cash = false) {
  const home = mkdtempSync(join(tmpdir(), 'correction-reversal-'));
  const path = join(home, 'ledger.sqlite');
  const ledger = new Ledger(path);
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
      note: 'original',
    },
  });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'trade1',
      symbol: 'AAA',
      strategy: 'CC',
      status: 'closed',
      contracts: 2,
      openPremium: 101.01,
      buybackCost: 20.02,
      fees: 1.01,
      date: '2026-12-01',
    },
  });
  const state = ledger.read();
  state.extra = { preserve: true };
  state.positions.AAA.extra = 'position metadata';
  state.trades[0].extra = 'trade metadata';
  ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(state));
  const correction = cash
    ? {
        kind: 'OPTION_CASH_FLOW',
        tradeId: 'trade1',
        grossCents: 10102,
        buybackCents: 2003,
        feesCents: 102,
        date: '2026-12-02',
        note: 'corrected',
      }
    : {
        kind: 'POSITION',
        shares: 100,
        nominalCostCents: 500001,
        openingNetCents: -2,
        asOf: '2026-12-09',
        note: 'corrected',
      };
  const preview = ledger.previewCorrection({
    revision: 2,
    symbol: 'AAA',
    reason: 'Original correction reason',
    sourceRef: 'Synthetic statement',
    correction,
  });
  ledger.saveCorrection({ ...preview.input, digest: preview.digest, humanReviewed: true });
  const originalEvent = ledger.readEvents().at(-1);
  const input = () => ({
    symbol: 'AAA',
    revision: ledger.read().revision,
    sourceEventId: originalEvent.eventId,
    reason: 'Undo transcription correction',
    sourceRef: 'Rechecked synthetic statement',
  });
  return { home, path, ledger, before: state, originalEvent, input };
}
const capture = (ledger) => ({
  state: ledger.read(),
  history: ledger.view().history,
  events: ledger.readEvents(),
});
const save = (ledger, preview) =>
  ledger.saveCorrectionReversal({ ...preview.input, digest: preview.digest, humanReviewed: true });

test('position reversal previews exact deltas, retains metadata and original correction, and adds one durable revision', (t) => {
  const f = fixture(t);
  const before = capture(f.ledger);
  const context = f.ledger.correctionReversalContext({ symbol: 'AAA' });
  assert.equal(context.candidate.eventId, f.originalEvent.eventId);
  assert.equal(context.limitation, 'LATEST_LEDGER_CHANGE_ONLY');
  assert.equal(f.ledger.correctionReversalContext({ symbol: 'BBB' }).candidate, null);
  const preview = f.ledger.previewCorrectionReversal(f.input());
  assert.deepEqual(capture(f.ledger), before);
  assert.equal(preview.before.shares, 100);
  assert.equal(preview.after.shares, 200);
  assert.equal(preview.before.netOptionCashCents, 7996);
  assert.equal(preview.after.netOptionCashCents, 7997);
  const result = save(f.ledger, preview);
  assert.equal(result.revision, 4);
  assert.equal(result.reversedEventId, f.originalEvent.eventId);
  assert.deepEqual(f.ledger.read(), { ...f.before, revision: 4 });
  assert.deepEqual(f.ledger.readEvents()[2], f.originalEvent);
  assert.equal(
    f.ledger.readEvents()[3].payload.correctionReversal.reversedEventId,
    f.originalEvent.eventId,
  );
  assert.equal(f.ledger.view().history.length, 4);
  assert.equal(f.ledger.correctionReversalContext({ symbol: 'AAA' }).candidate, null);
  const reopened = new Ledger(f.path);
  try {
    assert.deepEqual(reopened.read(), f.ledger.read());
    assert.deepEqual(reopened.readEvents(), f.ledger.readEvents());
  } finally {
    reopened.close();
  }
});
test('option cash reversal preserves contracts, status and unrelated positions, changes P exactly once and projects immutable audit', (t) => {
  const f = fixture(t, true);
  const preview = f.ledger.previewCorrectionReversal(f.input());
  assert.equal(preview.after.netOptionCashCents - preview.before.netOptionCashCents, 1);
  save(f.ledger, preview);
  assert.deepEqual(f.ledger.read().trades, f.before.trades);
  assert.deepEqual(f.ledger.read().positions, f.before.positions);
  const store = new TradingStore(join(f.home, 'business.sqlite'));
  try {
    const events = createEventRepository({ database: store.db });
    const projector = createLedgerEventProjector({ database: store.db, source: f.ledger, events });
    assert.equal(projector.flush().projected, 4);
    assert.equal(projector.flush().projected, 0);
    assert.deepEqual(events.read({ allowedScopes: [] }).events, []);
    assert.equal(
      events.read({ allowedScopes: ['ledger'] }).events.at(-1).payload.correctionReversal
        .reversedEventId,
      f.originalEvent.eventId,
    );
  } finally {
    store.close();
  }
});
test('later unrelated changes, reversal replay, cross-source IDs and stale concurrent previews cannot restore an old snapshot', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewCorrectionReversal(f.input());
  const second = new Ledger(f.path);
  try {
    save(second, preview);
    assert.throws(() => save(f.ledger, preview), { status: 409 });
  } finally {
    second.close();
  }
  const g = fixture(t);
  const stale = g.ledger.previewCorrectionReversal(g.input());
  g.ledger.change({
    action: 'savePosition',
    revision: 3,
    data: { symbol: 'BBB', shares: 1, nominalCost: 1, openingNetPremium: 0, asOf: '2026-12-09' },
  });
  const before = capture(g.ledger);
  assert.equal(g.ledger.correctionReversalContext({ symbol: 'AAA' }).candidate, null);
  assert.throws(() => save(g.ledger, stale), { status: 409 });
  assert.throws(() => g.ledger.previewCorrectionReversal(g.input()), { status: 409 });
  assert.deepEqual(capture(g.ledger), before);
  const h = fixture(t);
  assert.throws(
    () =>
      h.ledger.previewCorrectionReversal({ ...h.input(), sourceEventId: f.originalEvent.eventId }),
    { status: 409 },
  );
});
test('changed reasons, source, digest, fields, human acknowledgement and pre-abort cannot commit a reversal', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewCorrectionReversal(f.input());
  const input = { ...preview.input, digest: preview.digest, humanReviewed: true };
  const before = capture(f.ledger);
  for (const patch of [
    { reason: 'changed' },
    { sourceRef: 'changed' },
    { digest: '0'.repeat(64) },
    { symbol: 'BBB' },
    { actor: 'human' },
    { humanReviewed: false },
    { restoreState: f.before },
  ])
    assert.throws(() => f.ledger.saveCorrectionReversal({ ...input, ...patch }));
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => f.ledger.previewCorrectionReversal(f.input(), controller.signal), {
    name: 'AbortError',
  });
  assert.throws(() => f.ledger.saveCorrectionReversal(input, controller.signal), {
    name: 'AbortError',
  });
  assert.throws(() =>
    f.ledger.change({
      action: 'propose',
      revision: 3,
      data: { action: 'reverseCorrection', data: input, requestId: 'forged' },
    }),
  );
  assert.deepEqual(capture(f.ledger), before);
});
test('mismatched full state, historical state, source audit or event identity refuse reversal even at unchanged revision', (t) => {
  for (const mutate of [
    (f) => {
      const state = f.ledger.read();
      state.extra = 'tampered';
      f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(state));
    },
    (f) => {
      const state = { ...f.before, extra: 'tampered' };
      f.ledger.db
        .prepare('UPDATE history SET before_json=? WHERE revision=3')
        .run(JSON.stringify(state));
    },
    (f) => {
      const event = structuredClone(f.originalEvent);
      event.payload.correction.reason = 'tampered';
      f.ledger.db
        .prepare('UPDATE ledger_events SET body=? WHERE revision=3')
        .run(JSON.stringify(event));
    },
    (f) => {
      const event = structuredClone(f.originalEvent);
      event.entityId = 'other';
      f.ledger.db
        .prepare('UPDATE ledger_events SET body=? WHERE revision=3')
        .run(JSON.stringify(event));
    },
  ]) {
    const f = fixture(t);
    mutate(f);
    assert.throws(() => f.ledger.previewCorrectionReversal(f.input()), { status: 409 });
    assert.equal(f.ledger.read().revision, 3);
  }
});
test('failure at state, history or outbox write rolls back reversal without losing the original correction', (t) => {
  for (const table of ['ledger', 'history', 'ledger_events']) {
    const f = fixture(t);
    const preview = f.ledger.previewCorrectionReversal(f.input());
    const before = capture(f.ledger);
    f.ledger.db.exec(
      `CREATE TRIGGER refuse_reversal BEFORE ${table === 'ledger' ? 'UPDATE' : 'INSERT'} ON ${table} BEGIN SELECT RAISE(ABORT,'synthetic rollback'); END;`,
    );
    assert.throws(() => save(f.ledger, preview));
    assert.deepEqual(capture(f.ledger), before);
    f.ledger.db.exec('DROP TRIGGER refuse_reversal');
    save(f.ledger, preview);
    assert.deepEqual(f.ledger.read(), { ...f.before, revision: 4 });
  }
});
