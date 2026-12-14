import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import { resolveConfig } from '../config.js';
import { createStrategyArenaAdapter } from '../../infrastructure/src/strategy-arena-adapters.ts';
import { arenaPerformance } from '../../domain/src/strategy-arena.ts';
import { archiveHash } from '../../infrastructure/src/trading-library-adapters.ts';
import { seedArena, arenaAccess, arenaRange } from './arena-fixture.js';
const human = { authority: 'HUMAN_UI' };
const query = {
  allowedScopes: arenaAccess,
  range: arenaRange,
  filter: 'ALL',
  returnFilter: 'ALL',
  sort: 'RETURN',
  limit: 2,
  offset: 0,
};
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'strategy-arena-'));
  const path = join(home, 'store.sqlite');
  let store = new TradingStore(path);
  const runtime = createTaskRuntime({
    store,
    now: () => Date.parse('2026-12-06T00:00:00Z'),
    limits: resolveConfig().limits,
  });
  const records = await seedArena(runtime.tasks);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    records,
    arena: createStrategyArenaAdapter(store),
    reopen() {
      store.close();
      store = new TradingStore(path);
      return createStrategyArenaAdapter(store);
    },
  };
}
test('research ranking uses a common window, deterministic pagination and scope filtering before counts', async (t) => {
  const f = await fixture(t);
  const page = f.arena.list(query, human);
  assert.equal(page.source, 'LOCAL_RESEARCH');
  assert.equal(page.total, 6);
  assert.equal(f.arena.list({ ...query, returnFilter: 'GAIN' }, human).total, 6);
  assert.equal(f.arena.list({ ...query, returnFilter: 'LOSS' }, human).total, 0);
  assert.equal(
    f.arena.list(
      { ...query, range: { from: '2026-11-06', to: '2026-11-16' }, returnFilter: 'LOSS' },
      human,
    ).total,
    6,
  );
  assert.equal(page.rows.length, 2);
  assert.equal(page.rows[0].strategyId, f.records[5].strategyId);
  assert.equal(page.rows[0].kind, 'BACKTEST');
  assert.ok(Math.abs(page.rows[0].performance.totalReturn - 0.35) < 1e-12);
  assert.equal(page.rows[0].performance.maxDrawdown, 0.25);
  const second = f.arena.list({ ...query, offset: 2, expectedSnapshot: page.snapshot }, human);
  assert.equal(second.snapshot, page.snapshot);
  assert.ok(second.rows.every((r) => !page.rows.some((a) => a.strategyId === r.strategyId)));
  const before = f.store.events();
  assert.throws(() => f.arena.list({ ...query, allowedScopes: [] }, human), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(() => f.arena.list(query, { authority: 'MODEL' }), { code: 'HUMAN_REQUIRED' });
  assert.throws(() => f.arena.list({ ...query, submit: true }, human));
  assert.deepEqual(f.store.events(), before);
  assert.throws(() =>
    f.arena.detail({ ...f.records[6], allowedScopes: arenaAccess, range: arenaRange }, human),
  );
  assert.equal(
    f.arena.list({ ...query, allowedScopes: [...arenaAccess, 'files'] }, human).total,
    7,
  );
});
test('same archived run supplies period returns, drawdown, holdings and interval trades without running a model', async (t) => {
  const f = await fixture(t);
  const { strategyId, runId } = f.records[0];
  const input = { allowedScopes: arenaAccess, strategyId, runId };
  const detail = f.arena.detail({ ...input, range: arenaRange }, human);
  assert.ok(Math.abs(detail.row.performance.totalReturn - 0.2) < 1e-12);
  assert.equal(detail.row.performance.maxDrawdown, 0.25);
  assert.deepEqual(detail.holdings, [{ symbol: 'TEST', quantity: 10, unit: 'ADJUSTED_UNITS' }]);
  assert.equal(detail.asOf, arenaRange.to);
  assert.equal(
    detail.trades.length,
    0,
    'initial close trade excluded from close-to-close interval',
  );
  assert.equal(detail.row.currency, null, 'old allocation records do not specify a currency');
  const all = f.arena.detail({ ...input, range: null }, human);
  assert.equal(all.trades.length, 1);
  assert.equal(all.trades[0].quantity, 10);
  assert.equal(all.row.performance.basis, 'INITIAL_CAPITAL');
  assert.equal(all.row.runId, detail.row.runId);
  const short = f.arena.detail(
    { ...input, range: { from: '2026-11-16', to: arenaRange.to } },
    human,
  );
  assert.ok(Math.abs(short.row.performance.totalReturn - 1 / 3) < 1e-12);
  assert.equal(short.points.length, 3);
  assert.equal(short.row.performance.maxDrawdown, 0);
  assert.deepEqual(short.holdings, detail.holdings);
  const missing = f.arena.detail(
    { ...input, range: { from: '2026-11-03', to: arenaRange.to } },
    human,
  );
  assert.equal(missing.row.performance, null);
  assert.equal(missing.asOf, null);
  assert.deepEqual(missing.holdings, []);
  assert.deepEqual(missing.trades, []);
  assert.ok(missing.row.missing);
});
test('follow is persistent, idempotent, revision checked, atomic and changes no strategy, monitor or order', async (t) => {
  const f = await fixture(t);
  const strategyId = f.records[0].strategyId;
  const tables = [
    'taskStrategyVersion',
    'taskStrategyHead',
    'taskBacktestRun',
    'taskStrategyMonitor',
    'order',
    'tradeDraft',
  ];
  const before = tables.map((kind) => f.store.list(kind));
  const initial = f.arena.list(query, human);
  const saved = f.arena.follow(
    { allowedScopes: arenaAccess, strategyId, revision: 0, followed: true },
    human,
  );
  assert.equal(saved.revision, 1);
  assert.equal(saved.followed, true);
  assert.deepEqual(
    f.arena.follow({ allowedScopes: arenaAccess, strategyId, revision: 1, followed: true }, human),
    saved,
  );
  const reopened = f.reopen();
  assert.equal(
    reopened.list({ ...query, filter: 'FOLLOWED' }, human).rows[0].strategyId,
    strategyId,
  );
  assert.equal(
    reopened.detail(
      { allowedScopes: arenaAccess, strategyId, runId: f.records[0].runId, range: null },
      human,
    ).row.followed,
    true,
  );
  assert.throws(
    () =>
      reopened.follow(
        { allowedScopes: arenaAccess, strategyId, revision: 0, followed: false },
        human,
      ),
    { code: 'VERSION_CONFLICT' },
  );
  assert.throws(
    () => reopened.list({ ...query, offset: 2, expectedSnapshot: initial.snapshot }, human),
    { code: 'ARENA_CHANGED' },
  );
  assert.equal(
    reopened.follow({ allowedScopes: arenaAccess, strategyId, revision: 1, followed: false }, human)
      .revision,
    2,
  );
  assert.equal(reopened.list({ ...query, filter: 'FOLLOWED' }, human).total, 0);
  assert.deepEqual(
    tables.map((kind) => f.store.list(kind)),
    before,
  );
  const events = f.store.events().filter((e) => e.operation === 'strategy.research.follow');
  assert.equal(events.length, 2);
  const append = f.store.append;
  f.store.append = () => {
    throw new Error('audit failed');
  };
  assert.throws(
    () =>
      reopened.follow(
        { allowedScopes: arenaAccess, strategyId, revision: 2, followed: true },
        human,
      ),
    /audit failed/,
  );
  f.store.append = append;
  assert.equal(
    reopened.detail(
      { allowedScopes: arenaAccess, strategyId, runId: f.records[0].runId, range: null },
      human,
    ).row.followRevision,
    2,
  );
});
test('archive tampering, wrong dates and invalid stored records are refused; cancellation has no effect', async (t) => {
  const f = await fixture(t);
  const abort = new AbortController();
  abort.abort();
  assert.throws(
    () =>
      f.arena.follow(
        {
          allowedScopes: arenaAccess,
          strategyId: f.records[0].strategyId,
          revision: 0,
          followed: true,
        },
        { ...human, signal: abort.signal },
      ),
    { name: 'AbortError' },
  );
  assert.equal(f.store.get('strategyResearchFollow', f.records[0].strategyId), null);
  const row = f.store.get('taskBacktestRun', f.records[0].runId);
  row.output.equityCurve[0].equity = NaN;
  assert.throws(() => f.store.put('taskBacktestRun', row.id, row, row.revision));
  row.output.equityCurve[0].equity = 999999;
  f.store.put('taskBacktestRun', row.id, row, row.revision);
  assert.throws(() => f.arena.list(query, human), /integrity/);
  row.manifest.outputHash = archiveHash(row.output);
  row.output.equityCurve.reverse();
  row.manifest.outputHash = archiveHash(row.output);
  f.store.put('taskBacktestRun', row.id, row, row.revision + 1);
  assert.throws(() => f.arena.list(query, human), { code: 'INVALID_RESEARCH_RECORD' });
});
test('performance includes initial fees only in inception window and refuses zero baseline or missing exact dates', () => {
  const points = [
    { date: '2026-11-02', value: 99, cash: 0, positions: [] },
    { date: '2026-12-02', value: 0, cash: 0, positions: [] },
  ];
  assert.equal(arenaPerformance(points, 100, null).totalReturn, -1);
  assert.equal(arenaPerformance(points, 100, null).maxDrawdown, 1);
  assert.equal(arenaPerformance([{ ...points[0], value: 0 }, points[1]], 100, arenaRange), null);
  assert.equal(arenaPerformance(points, 100, { from: '2026-11-01', to: '2026-12-02' }), null);
});
test('saved rule replay uses the actual trade symbol, native share quantities and matching execution dates', async (t) => {
  const f = await fixture(t);
  const tasks = createTaskRuntime({
    store: f.store,
    now: () => Date.parse('2026-12-06T00:00:00Z'),
    limits: resolveConfig().limits,
  }).tasks;
  const rulePlan = {
    templateId: 'BREAKOUT_HIGH',
    symbol: 'AAA',
    tradeSymbol: 'AAA',
    direction: 'LONG',
    lookbackSessions: 20,
    positionNotional: 1000,
    maxPositionNotional: 1000,
    schedule: {
      calendar: 'XNYS',
      timezone: 'America/New_York',
      frequency: 'DAILY',
      signalAt: 'SESSION_CLOSE',
      executeAt: 'NEXT_SESSION_OPEN',
    },
    risk: {
      takeProfitFraction: null,
      stopLossFraction: null,
      exitAt: 'SESSION_CLOSE',
      intrabarPolicy: null,
      maxHoldingSessions: null,
      pauseDrawdownFraction: null,
      pauseAction: 'BLOCK_NEW_ENTRIES',
      resume: 'MANUAL',
      earningsExclusionSessions: 0,
    },
    missingData: 'SKIP',
  };
  const answers = {
    name: 'Rule fixture',
    objective: 'Explicit replay',
    budget: 10000,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    horizonMonths: 12,
    maxPositionWeight: 0.1,
    rulePlan,
  };
  const strategy = await tasks.design_strategy(
    {
      intent: 'Fixture accepted values',
      answers,
      parameterSources: Object.fromEntries(Object.keys(answers).map((k) => [k, 'USER'])),
      previewOnly: false,
    },
    { allowedScopes: [...arenaAccess, 'researchWrite'] },
  );
  assert.equal(strategy.data.strategy.status, 'READY');
  const sessions = [];
  let time = Date.parse('2026-01-02T00:00:00Z');
  while (sessions.length < 23) {
    const date = new Date(time);
    if (![0, 6].includes(date.getUTCDay())) {
      const day = date.toISOString().slice(0, 10);
      sessions.push({ date: day, openAt: day + 'T14:30:00Z', closeAt: day + 'T21:00:00Z' });
    }
    time += 86400000;
  }
  const closes = [...Array(20).fill(100), 110, 120, 125];
  const ruleData = {
    currency: 'USD',
    calendarComplete: true,
    calendar: 'XNYS',
    timezone: 'America/New_York',
    sessions,
    bars: {
      AAA: closes.map((close, i) => ({
        date: sessions[i].date,
        open: close,
        high: close + 1,
        low: close - 1,
        close,
      })),
    },
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [],
    eventsComplete: true,
    source: 'Synthetic rule data only',
    asOf: '2026-12-05T23:00:00Z',
    shareMode: 'WHOLE',
    endPosition: 'MARK_TO_MARKET',
  };
  const run = await tasks.backtest_strategy(
    {
      strategyVersionId: strategy.data.strategy.id,
      ruleData,
      range: { from: sessions[20].date, to: sessions[22].date },
      capital: 10000,
      costs: { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 },
      saveRun: true,
    },
    { allowedScopes: [...arenaAccess, 'researchWrite'] },
  );
  assert.equal(run.data.runSaved, true);
  const detail = f.arena.detail(
    {
      allowedScopes: arenaAccess,
      strategyId: strategy.data.strategy.strategyId,
      runId: run.data.runId,
      range: null,
    },
    human,
  );
  assert.equal(detail.row.currency, 'USD');
  assert.equal(detail.row.dataAuthority, 'USER_SUPPLIED_RULE_DATA');
  assert.equal(detail.holdings[0].symbol, 'AAA');
  assert.equal(detail.holdings[0].unit, 'SHARES');
  assert.equal(detail.trades[0].date, run.data.result.fills[0].date);
  assert.equal(detail.holdings[0].quantity, run.data.result.equityCurve.at(-1).quantity);
  assert.equal(detail.row.performance.totalReturn, run.data.result.metrics.totalReturn);
});
