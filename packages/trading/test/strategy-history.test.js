import {
  historyScopes,
  settlementFixture,
  localHistoryFixture,
} from './strategy-history-fixture.js';
import { createLocalStrategyAdapter } from '../../infrastructure/src/strategy-local-history-adapter.ts';
import { observedFixture } from './strategy-record-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import { resolveConfig } from '../config.js';
import { createStrategyArenaAdapter } from '../../infrastructure/src/strategy-arena-adapters.ts';
import { seedArena, arenaAccess, arenaRange } from './arena-fixture.js';
const human = { authority: 'HUMAN_UI' };
const now = () => Date.parse('2026-12-10T00:00:00Z');
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'arena-history-'));
  const path = join(home, 'history.sqlite');
  let store = new TradingStore(path);
  const runtime = createTaskRuntime({ store, limits: resolveConfig().limits, now });
  const [version, next] = await seedArena(runtime.tasks, 2);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    version,
    next,
    get store() {
      return store;
    },
    get arena() {
      return createStrategyArenaAdapter(store);
    },
    get local() {
      return createLocalStrategyAdapter(store, now);
    },
    reopen() {
      store.close();
      store = new TradingStore(path);
    },
    import(record) {
      return this.arena.importRecord({ allowedScopes: historyScopes, record }, human);
    },
    select(row, range = null) {
      return this.arena.detail(
        { strategyId: row.strategyId, runId: row.runId, range, allowedScopes: historyScopes },
        human,
      );
    },
    history(kind = 'ACTUAL', options = {}) {
      return this.arena.history(
        {
          allowedScopes: historyScopes,
          kind,
          strategyId: version.strategyId,
          limit: 5,
          offset: 0,
          ...options,
        },
        human,
      );
    },
  };
}
function localInput(f) {
  return localHistoryFixture(f.store, f.version.versionId);
}
const save = (input, p) => ({ ...input, digest: p.digest, confirmedDedicatedAccount: true });
const mismatch = { code: 'LOCAL_HISTORY_MISMATCH' };
test('fixed history separates run kinds, checks scope before paging and detects changes between pages', async (t) => {
  const f = await setup(t);
  const record = settlementFixture(f.version.versionId);
  const rows = Array.from({ length: 8 }, (_, n) =>
    f.import({ ...record, sourceId: 'S236-original-' + n }),
  );
  f.import({ ...record, kind: 'SIMULATION' });
  f.import({
    ...record,
    sourceId: 'other',
    versionId: f.next.versionId,
    settlement: { ...record.settlement, versionId: f.next.versionId },
  });
  const page = f.history();
  assert.equal(page.total, 8);
  assert.equal(f.history('SIMULATION').total, 1);
  assert.equal(f.history('BACKTEST').total, 1);
  const page2 = f.history('ACTUAL', { offset: 5, expectedSnapshot: page.snapshot });
  assert.equal(page2.total, 8);
  assert.equal(page2.rows.length, 3);
  assert.deepEqual(
    new Set([...page.rows, ...page2.rows].map((x) => x.runId)),
    new Set(rows.map((x) => x.runId)),
  );
  assert.ok(page.rows.every((x) => x.reconciled && x.range.from === '2026-08-31'));
  assert.equal(f.history('ACTUAL', { allowedScopes: arenaAccess }).total, 0);
  assert.throws(() => f.history('ACTUAL', { allowedScopes: [] }), { code: 'SCOPE_DENIED' });
  const original = f.select(rows[0]);
  f.import({ ...record, sourceId: 'new' });
  assert.throws(() => f.history('ACTUAL', { offset: 5, expectedSnapshot: page.snapshot }), {
    code: 'ARENA_CHANGED',
  });
  f.reopen();
  assert.deepEqual(f.select(rows[0]), original);
});
test('fixed history uses one closing window for returns, cash, positions, option multipliers and signed transactions', async (t) => {
  const f = await setup(t);
  const saved = f.import(settlementFixture(f.version.versionId));
  const all = f.select(saved);
  assert.equal(all.row.dataAuthority, 'USER_IMPORTED_RECORDS');
  assert.equal(all.reconciliation.basis, 'RECORD_INTERNAL');
  assert.equal(all.trades.length, 4);
  assert.deepEqual(all.availableRange, { from: '2026-08-31', to: '2026-12-02' });
  assert.equal(all.row.performance.basis, 'CASH_FLOW_ADJUSTED');
  assert.equal(all.row.performance.cashFlowAdjustment.netCents, '10000');
  assert.ok(
    Math.abs(all.row.performance.totalReturn - ((103485 / 100000) * (132595 / 113485) - 1)) < 1e-12,
  );
  assert.equal(all.trades[1].unit, 'CONTRACTS');
  assert.equal(all.trades[1].priceCents, 125);
  assert.equal(all.trades[1].feeCents, 10);
  const short = f.select(saved, arenaRange);
  assert.equal(short.row.performance.cashFlowAdjustment.netCents, '0');
  assert.ok(Math.abs(short.row.performance.totalReturn - (132595 / 113485 - 1)) < 1e-12);
  assert.ok(Math.abs(short.row.performance.maxDrawdown - (1 - 102615 / 113485)) < 1e-12);
  assert.deepEqual(
    short.trades.map((t) => t.executionId),
    ['close', 'sell'],
  );
  assert.equal(short.trades[0].unit, 'CONTRACTS');
  assert.deepEqual(short.holdings, [{ symbol: 'TEST', quantity: 8, unit: 'SHARES' }]);
  assert.deepEqual(
    short.reconciliation.balances.map((x) => x.cashCents),
    [72485, 72615, 77595],
  );
  const early = f.select(saved, { from: '2026-09-03', to: '2026-11-02' });
  assert.equal(early.holdings[1].quantity, -1);
  assert.equal(early.holdings[1].unit, 'CONTRACTS');
  assert.equal(early.reconciliation.instruments[1].multiplier, 100);
  assert.equal(early.reconciliation.otherCash.length, 0);
  const missing = f.select(saved, { from: '2026-09-04', to: '2026-12-01' });
  assert.equal(missing.reconciliation, undefined);
  assert.equal(missing.asOf, null);
  assert.equal(missing.row.performance, null);
  assert.deepEqual(f.select(saved), all);
});
test('fixed history rejects changed cents, fills, dates, fees, cash, assignment, fractional contracts and duplicate references before writing', async (t) => {
  const f = await setup(t);
  const changes = [
    (x) => x.trades[0].feeCents++,
    (x) => x.trades[0].quantity++,
    (x) => (x.trades[0].date = x.points[0].date),
    (x) => x.settlement.executions[0].priceCents++,
    (x) => x.settlement.executions.pop(),
    (x) => (x.settlement.executions[1].executionId = 'buy'),
    (x) => (x.settlement.instruments[1].multiplier = 101),
    (x) => (x.settlement.instruments[1].expiration = '2026-11-01'),
    (x) => x.settlement.instruments.push({ ...x.settlement.instruments[1], symbol: 'duplicate' }),
    (x) => (x.settlement.sourceRef = ''),
    (x) => (x.settlement.accountLabel = 'other'),
    (x) => (x.settlement.versionId = 'unrelated'),
    (x) => (x.points[3].positions[0].quantity = 11),
    (x) => (x.points[2].positions[1].quantity = -0.5),
    (x) => (x.settlement.otherCash[1].amountCents = 20),
    (x) => (x.settlement.otherCash[0].id = 'cash1'),
    (x) => (x.settlement.otherCash[1].id = 'buy'),
    (x) => (x.settlement.otherCash[0].date = '2026-12-05'),
    (x) => {
      x.points[2].cashCents++;
      x.points[2].valueCents++;
    },
    (x) => {
      delete x.cashFlowAdjustment;
      x.cashFlows = 'UNCONFIRMED';
    },
    (x) => (x.settlement.instruments[1].standardDeliverableVerified = false),
  ];
  for (const edit of changes) {
    const record = settlementFixture(f.version.versionId);
    edit(record);
    assert.throws(
      () => f.import(record),
      (e) => e.code === 'INVALID_STRATEGY_RECORD' || e.name === 'ZodError',
      String(edit),
    );
  }
  assert.equal(f.store.list('strategyExecutionRecord').length, 0);
});
test('fixed history preserves legacy source statements and cannot upgrade their authority with a label', async (t) => {
  const f = await setup(t);
  const legacy = observedFixture(f.version.versionId);
  const a = f.import({ ...legacy, sourceLabel: 'LOCAL_PAPER', sourceId: 'local-paper-fixture' });
  const detail = f.select(a);
  assert.equal(detail.row.dataAuthority, 'USER_IMPORTED_RECORDS');
  assert.equal(detail.reconciliation, undefined);
  assert.equal(f.history('SIMULATION').rows[0].reconciled, false);
  assert.throws(() => f.import({ ...legacy, authority: 'LOCAL_PAPER_FILLS' }));
  assert.equal(f.store.list('strategyLocalOwner').length, 0);
});
test('fixed history tracks fractional equity shares exactly without rounding sub-cent settlement', async (t) => {
  const f = await setup(t);
  const r = observedFixture(f.version.versionId);
  r.trades[0].quantity = 0.125;
  r.trades[0].feeCents = 0;
  for (const p of r.points.slice(1)) p.positions[0].quantity = 0.125;
  r.settlement = {
    complete: true,
    versionId: r.versionId,
    accountLabel: r.accountLabel,
    sourceRef: 'test',
    instruments: [{ symbol: 'TEST', assetClass: 'ETF' }],
    executions: [{ executionId: r.trades[0].executionId, priceCents: 400000 }],
    otherCash: [],
  };
  assert.equal(f.select(f.import(r)).holdings[0].quantity, 0.125);
  r.settlement.executions[0].priceCents++;
  assert.throws(() => f.import(r), { code: 'INVALID_STRATEGY_RECORD' });
});
test('local strategy history reconstructs stock and contract cash from fills without changing account, orders or ledger', async (t) => {
  const f = await setup(t);
  const input = localInput(f);
  const before = () =>
    ['paperAccount', 'order', 'paperFill', 'tradeIntent', 'approval'].map((k) => f.store.list(k));
  const original = before();
  const p = f.local.preview(input, human);
  assert.equal(p.saved, false);
  assert.equal(f.store.get('strategyLocalOwner', input.accountId), null);
  assert.deepEqual(
    p.record.points.map((x) => [x.valueCents, x.cashCents]),
    [
      [100000, 100000],
      [103300, 79800],
      [106800, 79800],
    ],
  );
  assert.doesNotMatch(JSON.stringify(p), /tokenHash|confirmationToken|approved/);
  const saved = f.local.save(save(input, p), human);
  assert.equal(saved.saved, true);
  assert.equal(saved.deduplicated, false);
  assert.equal(f.local.save(save(input, p), human).deduplicated, true);
  assert.equal(f.store.list('strategyLocalOwner').length, 1);
  assert.equal(f.store.list('strategyLocalRun').length, 1);
  assert.deepEqual(before(), original);
  const detail = f.select(saved);
  assert.equal(detail.row.dataAuthority, 'LOCAL_PAPER_FILLS');
  assert.equal(detail.row.kind, 'SIMULATION');
  assert.equal(detail.asOf, '2026-12-02');
  assert.equal(detail.holdings.find((h) => h.unit === 'CONTRACTS').quantity, 1);
  assert.equal(detail.trades.length, 2);
  assert.ok(Math.abs(detail.row.performance.totalReturn - 0.068) < 1e-10);
  assert.equal(f.history('SIMULATION').total, 1);
  assert.equal(f.history('ACTUAL').total, 0);
  assert.equal(f.history('SIMULATION', { allowedScopes: ['portfolio'] }).total, 0);
  f.reopen();
  assert.deepEqual(f.select(saved), detail);
  const a = f.store.require('paperAccount', input.accountId);
  f.store.put('paperAccount', a.id, { ...a, cashCents: 1 }, a.revision);
  assert.deepEqual(f.select(saved), detail);
  assert.throws(() => f.local.save(save(input, p), human), mismatch);
});
test('local strategy history rejects reused account attribution, changed price sources and stale or cancelled reviews', async (t) => {
  const f = await setup(t);
  const req = localInput(f);
  const p = f.local.preview(req, human);
  const input = save(req, p);
  assert.throws(() => f.local.save({ ...input, digest: '0'.repeat(64) }, human), {
    code: 'LOCAL_HISTORY_CHANGED',
  });
  assert.throws(() => f.local.save({ ...input, confirmedDedicatedAccount: false }, human));
  assert.throws(() => f.local.save({ ...input, allowedScopes: arenaAccess }, human), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(() => f.local.preview({ ...req, allowedScopes: ['compute'] }, human), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(() => f.local.preview(req, { authority: 'MODEL' }), { code: 'SCOPE_DENIED' });
  assert.throws(() => f.local.save(input, { ...human, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  });
  assert.equal(f.store.list('strategyLocalOwner').length, 0);
  const changed = structuredClone(req);
  changed.valuations.points[1].marks[0].priceCents++;
  assert.throws(() => f.local.save(save(changed, p), human), { code: 'LOCAL_HISTORY_CHANGED' });
  f.local.save(input, human);
  assert.throws(() => f.local.preview({ ...req, versionId: f.next.versionId }, human), {
    code: 'LOCAL_HISTORY_ASSIGNED',
  });
  assert.throws(() => f.local.save(save(changed, f.local.preview(changed, human)), human), {
    code: 'RECORD_CONFLICT',
  });
  assert.equal(f.store.list('strategyLocalRun').length, 1);
});
test('local strategy history requires complete valuations, exact broker-free receipts and matching account positions', async (t) => {
  const f = await setup(t);
  const req = localInput(f);
  for (const edit of [
    (x) => x.revision++,
    (x) => x.valuations.points[1].marks.pop(),
    (x) => x.valuations.points[2].marks.push({ symbol: 'UNRELATED', priceCents: 1 }),
    (x) => (x.valuations.points[0].date = '2026-11-06'),
    (x) => (x.valuations.asOf = '2026-12-02T23:59:59Z'),
    (x) => (x.valuations.asOf = '2027-01-01T00:00:00Z'),
    (x) => (x.valuations.points[1].marks[0].symbol = x.valuations.points[1].marks[1].symbol),
  ]) {
    const copy = structuredClone(req);
    edit(copy);
    assert.throws(() => f.local.preview(copy, human), mismatch, String(edit));
  }
  const db = f.store.db;
  for (const change of [
    "UPDATE records SET body=json_set(body,'$.cashCents',79801) WHERE kind='paperAccount'",
    "UPDATE records SET body=json_set(body,'$.positions.TEST.quantity',9) WHERE kind='paperAccount'",
    "UPDATE records SET body=json_set(body,'$.fee','1.01') WHERE kind='paperFill'",
    "UPDATE records SET body=json_set(body,'$.price','10000.00') WHERE kind='paperFill'",
    "UPDATE records SET body=json_set(body,'$.accountId','other') WHERE kind='paperFill'",
    "UPDATE records SET body=json_set(body,'$.paidFeesCents',101) WHERE kind='order'",
  ]) {
    const before = db
      .prepare("SELECT * FROM records WHERE kind IN ('order','paperAccount','paperFill')")
      .all();
    db.exec(change);
    assert.throws(() => f.local.preview(req, human), mismatch, change);
    for (const row of before)
      db.prepare('UPDATE records SET body=? WHERE kind=? AND id=?').run(row.body, row.kind, row.id);
  }
  assert.equal(f.store.list('strategyLocalOwner').length, 0);
});
test('local strategy history rolls back ownership on audit failure and detects tampered evidence after reopening', async (t) => {
  const f = await setup(t);
  const r = localInput(f);
  const req = save(r, f.local.preview(r, human));
  const orig = f.store.append.bind(f.store);
  f.store.append = () => {
    throw new Error('unavailable');
  };
  assert.throws(() => f.local.save(req, human), /unavailable/);
  assert.equal(f.store.list('strategyLocalOwner').length, 0);
  assert.equal(f.store.list('strategyLocalRun').length, 0);
  f.store.append = orig;
  const saved = f.local.save(req, human);
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.proof.revision',1234) WHERE kind='strategyLocalRun' AND id=?",
    )
    .run(saved.runId);
  f.reopen();
  assert.throws(() => f.select(saved), { code: 'INVALID_STRATEGY_RECORD' });
});

test('fixed history ties inception to the first immutable strategy save and an exact closing value', async (t) => {
  const f = await setup(t);
  const saved = f.import(settlementFixture(f.version.versionId));
  const at = '2026-11-02T02:15:00.000Z';
  const setTime = f.store.db.prepare(
    "UPDATE records SET updated_at=? WHERE kind='taskStrategyVersion' AND id=?",
  );
  setTime.run(at, f.version.versionId);
  const detail = f.select(saved);
  assert.equal(detail.strategyCreatedAt, at);
  assert.deepEqual(detail.creationRange, arenaRange);
  assert.notDeepEqual(detail.availableRange, detail.creationRange);
  const inception = f.select(saved, detail.creationRange);
  assert.equal(inception.trades.length, 2);
  assert.equal(inception.row.performance.initialValue, 1134.85);
  setTime.run('2026-11-03T01:15:00.000Z', f.version.versionId);
  assert.equal(f.select(saved).creationRange, null);
  setTime.run('2026-12-04T01:15:00.000Z', f.version.versionId);
  assert.equal(f.select(saved).creationRange, null);
  f.store.db
    .prepare("UPDATE records SET revision=2 WHERE kind='taskStrategyVersion' AND id=?")
    .run(f.version.versionId);
  assert.equal(f.select(saved).strategyCreatedAt, null);
});

test('fixed history uses the server clock when importing simulation and actual observations', async (t) => {
  const f = await setup(t);
  const now = Date.parse('2026-12-03T00:01:00Z');
  const arena = createStrategyArenaAdapter(f.store, () => now);
  for (const kind of ['SIMULATION', 'ACTUAL']) {
    const record = settlementFixture(f.version.versionId, kind);
    const load = (asOf) =>
      arena.importRecord({ allowedScopes: historyScopes, record: { ...record, asOf } }, human);
    const before = f.store.events();
    assert.throws(() => load(new Date(now + 1).toISOString()), { code: 'INVALID_STRATEGY_RECORD' });
    assert.deepEqual(f.store.events(), before);
    assert.equal(f.history(kind).total, 0);
    const saved = load(record.asOf);
    assert.equal(f.select(saved).row.createdAt, new Date(now).toISOString());
  }
});

test('local history cannot assign a fill that predates order acceptance or has no acceptance time', async (t) => {
  const f = await setup(t);
  const input = localInput(f);
  const prior = f.local.preview(input, human);
  const db = f.store.db;
  for (const query of [
    "UPDATE records SET body=json_set(body,'$.acceptedAt','2026-11-06T15:00:00.001Z') WHERE kind='order'",
    "UPDATE records SET body=json_remove(body,'$.acceptedAt') WHERE kind='order'",
  ]) {
    db.exec(query);
    assert.throws(() => f.local.preview(input, human), mismatch);
    assert.throws(() => f.local.save(save(input, prior), human), mismatch);
    assert.equal(f.store.list('strategyLocalOwner').length, 0);
    assert.equal(f.store.list('strategyLocalRun').length, 0);
  }
});
