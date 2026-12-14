import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Ledger } from '../ledger.js';
const coverage = {
  throughDate: '2026-10-10',
  scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
  sourceRef: 'Explicit reviewed fixture statement',
};
const position = {
  symbol: 'AAA',
  shares: 200,
  nominalCost: 10000.01,
  openingNetPremium: -0.01,
  asOf: '2026-10-12',
  note: 'preserve me',
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'opening-editor-'));
  const path = join(dir, 'ledger.sqlite');
  const ledger = new Ledger(path);
  t.after(() => {
    ledger.close();
    rmSync(dir, { recursive: true, force: true });
  });
  ledger.change({ action: 'savePosition', revision: 0, data: position });
  const input = () => ({ symbol: 'AAA', revision: ledger.read().revision, coverage });
  return { ledger, path, input };
}
function capture(f) {
  return {
    state: f.ledger.read(),
    events: f.ledger.readEvents(),
    history: f.ledger.view().history,
  };
}
function commit(f, preview) {
  return f.ledger.saveOpeningCoverage({
    symbol: preview.symbol,
    revision: preview.revision,
    coverage: preview.after,
    digest: preview.digest,
    humanReviewed: true,
  });
}
test('coverage preview is read-only and save preserves exact amounts, all unknown metadata, trades and proposals', (t) => {
  const f = fixture(t);
  const raw = f.ledger.read();
  raw.positions.AAA.customMeta = { nested: ['historical'] };
  raw.personalMarker = 'keep';
  f.ledger.db.prepare('UPDATE ledger SET body=?').run(JSON.stringify(raw));
  const before = capture(f);
  const preview = f.ledger.previewOpeningCoverage(f.input());
  assert.deepEqual(capture(f), before);
  assert.equal(preview.before, null);
  assert.deepEqual(preview.unchanged, {
    shares: 200,
    nominalCostCents: 1000001,
    openingNetCents: -1,
    tradeCount: 0,
  });
  const saved = commit(f, preview);
  assert.equal(saved.changed, true);
  assert.equal(saved.revision, 2);
  const state = f.ledger.read();
  assert.deepEqual(state, {
    ...before.state,
    revision: 2,
    positions: {
      ...before.state.positions,
      AAA: { ...before.state.positions.AAA, openingCoverage: coverage },
    },
  });
  assert.equal(f.ledger.view().history.length, before.history.length + 1);
  assert.equal(f.ledger.readEvents().at(-1).payload.action, 'setOpeningCoverage');
  const repeated = f.ledger.previewOpeningCoverage(f.input());
  assert.equal(commit(f, repeated).changed, false);
  assert.equal(f.ledger.read().revision, 2);
  const second = new Ledger(f.path);
  try {
    assert.deepEqual(second.read(), state);
  } finally {
    second.close();
  }
});
test('coverage preview refuses inclusive overlap and cannot rewrite dates, scope, amounts or execution authority', (t) => {
  const f = fixture(t);
  f.ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'overlap',
      symbol: 'AAA',
      strategy: 'CC',
      contracts: 1,
      status: 'closed',
      openPremium: 100,
      buybackCost: 99,
      fees: 1,
      date: '2026-10-10',
    },
  });
  const before = capture(f);
  assert.throws(() => f.ledger.previewOpeningCoverage(f.input()), /重叠/);
  for (const patch of [
    { nominalCost: 100 },
    { authority: 'human' },
    { coverage: { ...coverage, throughDate: '2026-02-30' } },
    { coverage: { ...coverage, throughDate: '2026-10-13' } },
    { coverage: { ...coverage, scope: 'SOME' } },
    { coverage: { ...coverage, sourceRef: '' } },
  ])
    assert.throws(() => f.ledger.previewOpeningCoverage({ ...f.input(), ...patch }));
  assert.deepEqual(capture(f), before);
});
test('coverage shrink is refused through editor and old position form; source corrections require a fresh preview', (t) => {
  const f = fixture(t);
  commit(f, f.ledger.previewOpeningCoverage(f.input()));
  const before = capture(f);
  assert.throws(
    () =>
      f.ledger.previewOpeningCoverage({
        ...f.input(),
        coverage: { ...coverage, throughDate: '2026-10-09' },
      }),
    /缩短/,
  );
  assert.throws(
    () =>
      f.ledger.change({
        action: 'savePosition',
        revision: 2,
        data: { ...position, openingCoverage: { ...coverage, throughDate: '2026-10-09' } },
      }),
    /缩短/,
  );
  assert.deepEqual(capture(f), before);
  const preview = f.ledger.previewOpeningCoverage({
    ...f.input(),
    coverage: { ...coverage, sourceRef: 'Corrected fixture reference' },
  });
  commit(f, preview);
  assert.equal(
    f.ledger.read().positions.AAA.openingCoverage.sourceRef,
    'Corrected fixture reference',
  );
  assert.equal(f.ledger.read().positions.AAA.openingNetCents, -1);
});
test('stale or modified previews and absent human acknowledgment never change the ledger', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewOpeningCoverage(f.input());
  const request = { ...f.input(), digest: preview.digest, humanReviewed: true };
  const before = capture(f);
  for (const patch of [
    { digest: '0'.repeat(64) },
    { coverage: { ...coverage, sourceRef: 'not previewed' } },
    { humanReviewed: false },
  ])
    assert.throws(() => f.ledger.saveOpeningCoverage({ ...request, ...patch }));
  assert.deepEqual(capture(f), before);
  f.ledger.change({
    action: 'savePosition',
    revision: 1,
    data: { ...position, note: 'intervening change' },
  });
  const after = capture(f);
  assert.throws(() => commit(f, preview), { status: 409 });
  assert.deepEqual(capture(f), after);
});
test('cancellation and history storage failures roll back coverage, revision, history and event together', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewOpeningCoverage(f.input());
  const before = capture(f);
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => f.ledger.previewOpeningCoverage(f.input(), controller.signal), {
    name: 'AbortError',
  });
  assert.throws(
    () =>
      f.ledger.saveOpeningCoverage(
        { ...f.input(), digest: preview.digest, humanReviewed: true },
        controller.signal,
      ),
    { name: 'AbortError' },
  );
  assert.deepEqual(capture(f), before);
  const tables = f.ledger.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  const history = tables.find((row) => row.name === 'history');
  assert.ok(history);
  f.ledger.db.exec(
    "CREATE TRIGGER fail_editor_history BEFORE INSERT ON history BEGIN SELECT RAISE(ABORT,'explicit test write failure'); END;",
  );
  assert.throws(() => commit(f, preview));
  assert.deepEqual(capture(f), before);
});
