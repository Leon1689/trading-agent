import { observedFixture, flowAdjustedFixture } from './strategy-record-fixture.js';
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
const scopes = [...arenaAccess, 'broker'];
const query = {
  allowedScopes: scopes,
  range: arenaRange,
  filter: 'ALL',
  returnFilter: 'ALL',
  sort: 'RETURN',
  limit: 50,
  offset: 0,
};
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'strategy-records-'));
  const path = join(home, 'store.sqlite');
  let store = new TradingStore(path);
  const runtime = createTaskRuntime({
    store,
    limits: resolveConfig().limits,
    now: () => Date.parse('2026-12-03T10:00:00Z'),
  });
  const [version] = await seedArena(runtime.tasks, 1);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    version,
    get arena() {
      return createStrategyArenaAdapter(store);
    },
    reopen() {
      store.close();
      store = new TradingStore(path);
    },
  };
}
function read(arena, result, range = null) {
  return arena.detail(
    { allowedScopes: scopes, strategyId: result.strategyId, runId: result.runId, range },
    human,
  );
}
test('imported simulation and actual records remain separate from backtests and share one fixed period source', async (t) => {
  const f = await fixture(t);
  const before = f.store.paperOrders();
  const sim = f.arena.importRecord(
    { allowedScopes: scopes, record: observedFixture(f.version.versionId) },
    human,
  );
  const actual = f.arena.importRecord(
    { allowedScopes: scopes, record: observedFixture(f.version.versionId, 'ACTUAL') },
    human,
  );
  assert.notEqual(sim.runId, actual.runId);
  for (const kind of ['BACKTEST', 'SIMULATION', 'ACTUAL']) {
    const result = f.arena.list({ ...query, kind }, human);
    assert.equal(result.total, 1);
    assert.equal(result.rows[0].kind, kind);
  }
  const detail = read(f.arena, sim);
  assert.equal(detail.row.dataAuthority, 'USER_IMPORTED_RECORDS');
  assert.equal(detail.row.performance.basis, 'CLOSE_TO_CLOSE');
  assert.ok(Math.abs(detail.row.performance.totalReturn - 0.1) < 1e-12);
  assert.equal(detail.row.performance.maxDrawdown, 0.25);
  assert.equal(detail.trades[0].executionId, 'SYNTHETIC-EXEC-1');
  assert.equal(detail.trades[0].fee, 0.05);
  assert.deepEqual(detail.holdings, [{ symbol: 'TEST', quantity: 10, unit: 'SHARES' }]);
  assert.equal(detail.asOf, '2026-12-02');
  const short = read(f.arena, sim, { from: '2026-11-06', to: '2026-11-16' });
  assert.equal(short.row.performance.totalReturn, -0.25);
  assert.equal(short.trades.length, 0, 'start close excludes that day trade');
  assert.equal(short.points.length, 2);
  assert.equal(short.asOf, '2026-11-16');
  assert.deepEqual(f.store.paperOrders(), before);
  f.reopen();
  assert.deepEqual(read(f.arena, sim), detail);
});
test('source identity is idempotent and immutable; changed content requires a new source version', async (t) => {
  const f = await fixture(t);
  const record = observedFixture(f.version.versionId);
  const first = f.arena.importRecord({ allowedScopes: scopes, record }, human);
  const events = f.store.events();
  assert.equal(f.arena.importRecord({ allowedScopes: scopes, record }, human).deduplicated, true);
  assert.deepEqual(f.store.events(), events);
  assert.throws(
    () =>
      f.arena.importRecord(
        { allowedScopes: scopes, record: { ...record, sourceLabel: 'changed' } },
        human,
      ),
    { code: 'RECORD_CONFLICT' },
  );
  assert.equal(read(f.arena, first).sources[0].label, '合成验收记录 · SYNTHETIC-ACCOUNT');
});
test('human authority, strategy visibility and independent actual-data scope are enforced before writes and counts', async (t) => {
  const f = await fixture(t);
  const record = observedFixture(f.version.versionId, 'ACTUAL');
  const input = { allowedScopes: scopes, record };
  assert.throws(() => f.arena.importRecord(input, { authority: 'MODEL' }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.throws(() => f.arena.importRecord({ ...input, allowedScopes: arenaAccess }, human), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(
    () =>
      f.arena.importRecord(
        { ...input, record: { ...record, versionId: 'UNKNOWN-VERSION' } },
        human,
      ),
    { code: 'STRATEGY_RESEARCH_NOT_FOUND' },
  );
  const saved = f.arena.importRecord(input, human);
  assert.equal(
    f.arena.list({ ...query, allowedScopes: arenaAccess, kind: 'ACTUAL' }, human).total,
    0,
  );
  assert.throws(
    () =>
      f.arena.detail(
        {
          allowedScopes: arenaAccess,
          strategyId: saved.strategyId,
          runId: saved.runId,
          range: null,
        },
        human,
      ),
    { code: 'STRATEGY_RESEARCH_NOT_FOUND' },
  );
});
test('unknown or present external cash flow suppresses metrics but retains the same source holdings, trades and observed values', async (t) => {
  const f = await fixture(t);
  for (const cashFlows of ['UNCONFIRMED', 'PRESENT']) {
    const record = { ...observedFixture(f.version.versionId), sourceId: cashFlows, cashFlows };
    const saved = f.arena.importRecord({ allowedScopes: scopes, record }, human);
    const detail = read(f.arena, saved);
    assert.equal(detail.row.performance, null);
    assert.deepEqual(detail.range, arenaRange);
    assert.match(detail.row.missing, /现金流/);
    assert.equal(detail.points.length, 4);
    assert.equal(detail.trades.length, 1);
    assert.equal(detail.holdings.length, 1);
    assert.equal(
      f.arena.list({ ...query, kind: 'SIMULATION', returnFilter: 'GAIN' }, human).total,
      0,
    );
  }
});
test('missing exact end date never reuses stale holdings; zero baseline never becomes zero return', async (t) => {
  const f = await fixture(t);
  const record = observedFixture(f.version.versionId);
  record.points[0].cashCents = record.points[0].valueCents = 0;
  const saved = f.arena.importRecord({ allowedScopes: scopes, record }, human);
  assert.equal(read(f.arena, saved).row.performance, null);
  const detail = read(f.arena, saved, { from: '2026-11-02', to: '2026-11-20' });
  assert.equal(detail.row.performance, null);
  assert.equal(detail.asOf, null);
  assert.deepEqual(detail.holdings, []);
  assert.equal(detail.trades.length, 1);
  assert.equal(detail.points.length, 3);
});
test('malformed monetary totals, dates, duplicates and forged authority fail without saved state', async (t) => {
  const f = await fixture(t);
  const base = observedFixture(f.version.versionId);
  const changes = [
    (r) => {
      r.points[1].valueCents++;
    },
    (r) => {
      r.points[1].valueCents = 1.5;
    },
    (r) => {
      r.points[1].cashCents = Number.MAX_SAFE_INTEGER + 1;
    },
    (r) => {
      r.points[1].positions.push({ ...r.points[1].positions[0] });
    },
    (r) => {
      r.points[1].positions[0].marketValueCents *= -1;
    },
    (r) => {
      r.points[1].date = r.points[0].date;
    },
    (r) => {
      r.points.reverse();
    },
    (r) => {
      r.trades.push({ ...r.trades[0] });
    },
    (r) => {
      r.trades[0].date = '2026-11-01';
    },
    (r) => {
      r.asOf = '2026-12-02T00:00:00Z';
    },
    (r) => {
      r.dataAuthority = 'BROKER_VERIFIED';
    },
    (r) => {
      r.submit = true;
    },
    (r) => {
      r.kind = 'BACKTEST';
    },
  ];
  const events = f.store.events();
  for (const change of changes) {
    const record = structuredClone(base);
    change(record);
    assert.throws(() => f.arena.importRecord({ allowedScopes: scopes, record }, human));
  }
  assert.equal(f.arena.list({ ...query, kind: 'SIMULATION' }, human).total, 0);
  assert.deepEqual(f.store.events(), events);
});
test('record and audit roll back together, abort writes nothing, and corrupted persisted content fails closed', async (t) => {
  const f = await fixture(t);
  const record = observedFixture(f.version.versionId);
  const input = { allowedScopes: scopes, record };
  const append = f.store.append;
  f.store.append = () => {
    throw new Error('synthetic audit failure');
  };
  assert.throws(() => f.arena.importRecord(input, human), /synthetic audit failure/);
  f.store.append = append;
  assert.equal(f.arena.list({ ...query, kind: 'SIMULATION' }, human).total, 0);
  assert.throws(() => f.arena.importRecord(input, { ...human, signal: AbortSignal.abort() }));
  const saved = f.arena.importRecord(input, human);
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body, '$.record.cashFlows', 'PRESENT') WHERE kind=? AND id=?",
    )
    .run('strategyExecutionRecord', saved.runId);
  assert.throws(() => read(f.arena, saved), { code: 'INVALID_STRATEGY_RECORD' });
});

test('attested end-boundary flows produce linked returns and adjusted drawdown, retain raw facts and survive reopen', async (t) => {
  const f = await fixture(t);
  const record = flowAdjustedFixture(f.version.versionId);
  const saved = f.arena.importRecord({ allowedScopes: scopes, record }, human);
  const before = { events: f.store.events(), orders: f.store.paperOrders() };
  const detail = read(f.arena, saved);
  const perf = detail.row.performance;
  assert.equal(perf.basis, 'CASH_FLOW_ADJUSTED');
  // Independent simple ratios: (1600-500)/1000 * (1020+100)/1600 * 1224/1020 = .924.
  assert.ok(Math.abs(perf.totalReturn + 0.076) < 1e-12);
  assert.ok(Math.abs(perf.maxDrawdown - 0.3) < 1e-12);
  assert.equal(perf.initialValue, 1000);
  assert.equal(perf.finalValue, 1224);
  assert.deepEqual(perf.cashFlowAdjustment, {
    timing: 'BEFORE_END_VALUATION',
    sourceRef: 'SYNTHETIC-FLOW-SOURCE',
    count: 2,
    netCents: '40000',
  });
  assert.deepEqual(detail.cashFlowAdjustment, record.cashFlowAdjustment);
  assert.deepEqual(
    detail.points.map((p) => p.value),
    [1000, 1600, 1020, 1224],
  );
  assert.equal(detail.trades[0].fee, 0.05);
  assert.equal(
    f.arena.list({ ...query, kind: 'SIMULATION', returnFilter: 'GAIN' }, human).total,
    0,
    'raw growth is not investment gain',
  );
  const rows = f.arena.list({ ...query, kind: 'SIMULATION', returnFilter: 'LOSS' }, human).rows;
  assert.deepEqual(rows[0].performance, perf);
  const sub = read(f.arena, saved, { from: '2026-11-06', to: '2026-12-02' });
  assert.ok(Math.abs(sub.row.performance.totalReturn + 0.16) < 1e-12);
  assert.equal(sub.row.performance.cashFlowAdjustment.netCents, '-10000');
  assert.deepEqual(sub.cashFlowAdjustment.flows, [record.cashFlowAdjustment.flows[1]]);
  assert.equal(sub.trades.length, 0);
  const last = read(f.arena, saved, { from: '2026-11-16', to: '2026-12-02' });
  assert.ok(Math.abs(last.row.performance.totalReturn - 0.2) < 1e-12);
  assert.equal(last.row.performance.cashFlowAdjustment.count, 0);
  assert.equal(last.row.performance.cashFlowAdjustment.netCents, '0');
  assert.deepEqual(last.cashFlowAdjustment.flows, []);
  assert.deepEqual({ events: f.store.events(), orders: f.store.paperOrders() }, before);
  assert.equal(f.arena.importRecord({ allowedScopes: scopes, record }, human).deduplicated, true);
  const changed = structuredClone(record);
  changed.cashFlowAdjustment.flows[0].amountCents--;
  assert.throws(() => f.arena.importRecord({ allowedScopes: scopes, record: changed }, human), {
    code: 'RECORD_CONFLICT',
  });
  f.reopen();
  assert.deepEqual(read(f.arena, saved), detail);
});

test('contributions and withdrawals with no investment change are neutral, including multiple opposite flows on one boundary', async (t) => {
  const f = await fixture(t);
  const record = flowAdjustedFixture(f.version.versionId);
  for (const [i, valueCents] of [100000, 150000, 100000, 100000].entries()) {
    record.points[i] = { ...record.points[i], valueCents, cashCents: valueCents, positions: [] };
  }
  record.cashFlowAdjustment.flows[1].amountCents = -50000;
  record.cashFlowAdjustment.flows.push(
    { id: 'END-IN', date: '2026-12-02', amountCents: 9007199254740991 },
    { id: 'END-OUT', date: '2026-12-02', amountCents: -9007199254740991 },
  );
  const saved = f.arena.importRecord({ allowedScopes: scopes, record }, human);
  const detail = read(f.arena, saved);
  assert.equal(detail.row.performance.totalReturn, 0);
  assert.equal(detail.row.performance.maxDrawdown, 0);
  assert.equal(detail.row.performance.cashFlowAdjustment.netCents, '0');
  assert.equal(detail.cashFlowAdjustment.flows.length, 4);
});

test('ambiguous, incomplete, duplicated or impossible external flow declarations fail before writes', async (t) => {
  const f = await fixture(t);
  const base = flowAdjustedFixture(f.version.versionId);
  const mutations = [
    (r) => {
      r.cashFlows = 'NONE_CONFIRMED';
    },
    (r) => {
      r.cashFlows = 'UNCONFIRMED';
    },
    (r) => {
      r.cashFlowAdjustment.complete = false;
    },
    (r) => {
      delete r.cashFlowAdjustment.complete;
    },
    (r) => {
      r.cashFlowAdjustment.timing = 'INTRADAY';
    },
    (r) => {
      r.cashFlowAdjustment.sourceRef = '';
    },
    (r) => {
      r.cashFlowAdjustment.flows = [];
    },
    (r) => {
      r.cashFlowAdjustment.flows.push({ ...r.cashFlowAdjustment.flows[1] });
    },
    (r) => {
      r.cashFlowAdjustment.flows.reverse();
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].date = '2026-11-02';
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].date = '2026-11-05';
    },
    (r) => {
      r.cashFlowAdjustment.flows[1].date = '2026-12-03';
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].amountCents = 160001;
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].amountCents = 0;
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].amountCents = 0.01;
    },
    (r) => {
      r.cashFlowAdjustment.flows[0].amountCents = Number.MAX_SAFE_INTEGER + 1;
    },
    (r) => {
      r.cashFlowAdjustment.brokerVerified = true;
    },
  ];
  const before = f.store.events();
  for (const mutate of mutations) {
    const record = structuredClone(base);
    mutate(record);
    assert.throws(() => f.arena.importRecord({ allowedScopes: scopes, record }, human));
  }
  assert.deepEqual(f.store.list('strategyExecutionRecord'), []);
  assert.deepEqual(f.store.events(), before);
});

test('adjusted calculations with missing endpoints or a zero interval baseline remain unknown without hiding raw flows', async (t) => {
  const f = await fixture(t);
  const record = flowAdjustedFixture(f.version.versionId);
  const saved = f.arena.importRecord({ allowedScopes: scopes, record }, human);
  const missing = read(f.arena, saved, { from: '2026-11-06', to: '2026-11-20' });
  assert.equal(missing.row.performance, null);
  assert.equal(missing.asOf, null);
  assert.deepEqual(missing.holdings, []);
  assert.equal(missing.cashFlowAdjustment.flows.length, 1);
  const zero = structuredClone(record);
  zero.sourceId = 'ZERO-BASELINE';
  zero.points[2] = { ...zero.points[2], valueCents: 0, cashCents: 0, positions: [] };
  const zeroSaved = f.arena.importRecord({ allowedScopes: scopes, record: zero }, human);
  assert.equal(read(f.arena, zeroSaved).row.performance, null);
  assert.match(read(f.arena, zeroSaved).row.missing, /现金流调整收益保持未知/);
  const loss = structuredClone(record);
  loss.sourceId = 'TOTAL-LOSS';
  loss.points[3] = { ...loss.points[3], valueCents: 0, cashCents: 0, positions: [] };
  const lossSaved = f.arena.importRecord({ allowedScopes: scopes, record: loss }, human);
  assert.equal(read(f.arena, lossSaved).row.performance.totalReturn, -1);
  assert.equal(read(f.arena, lossSaved).row.performance.maxDrawdown, 1);
});
