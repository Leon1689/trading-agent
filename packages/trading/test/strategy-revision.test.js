import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import { resolveConfig } from '../config.js';
import { revisionAnswers, revisionSources } from './strategy-revision-fixture.js';
const ctx = { allowedScopes: ['portfolio', 'compute', 'researchWrite'] };
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'revision-test-'));
  const path = join(home, 'store.sqlite');
  let store = new TradingStore(path);
  const make = () =>
    createTaskRuntime({
      store,
      now: () => Date.parse('2026-12-08T00:00:00Z'),
      limits: resolveConfig().limits,
    });
  let runtime = make();
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get runtime() {
      return runtime;
    },
    reopen() {
      store.close();
      store = new TradingStore(path);
      runtime = make();
    },
  };
}
async function create(f, extra = {}) {
  const r = await f.runtime.tasks.design_strategy(
    {
      intent: 'Synthetic test',
      answers: revisionAnswers,
      parameterSources: revisionSources,
      previewOnly: false,
      ...extra,
    },
    ctx,
  );
  assert.equal(r.status, 'COMPLETE');
  return r.data.strategy;
}
test('fixed-version preview does not write; revisions preserve exact old bytes and references, reject stale writes and survive restart', async (t) => {
  const f = fixture(t);
  const first = await create(f);
  const old = f.store.require('taskStrategyVersion', first.id);
  const bytes = JSON.stringify(old);
  f.store.put(
    'tradeIntent',
    'historical-order',
    { strategyVersionId: first.id, synthetic: true },
    0,
  );
  const order = JSON.stringify(f.store.require('tradeIntent', 'historical-order'));
  const revision = {
    intent: 'Adjust budget',
    strategyId: first.id,
    expectedVersion: 1,
    answers: { budget: 12000 },
    parameterSources: { budget: 'USER' },
    previewOnly: true,
  };
  const preview = await f.runtime.tasks.design_strategy(revision, ctx);
  assert.equal(preview.data.strategy.persisted, false);
  assert.equal(f.store.list('taskStrategyVersion').length, 1);
  const saved = await f.runtime.tasks.design_strategy({ ...revision, previewOnly: false }, ctx);
  assert.equal(saved.data.strategy.version, 2);
  assert.equal(saved.data.strategy.running, false);
  assert.equal(f.store.list('strategyMonitor').length, 0);
  const stale = await f.runtime.tasks.design_strategy({ ...revision, previewOnly: false }, ctx);
  assert.equal(stale.status, 'BLOCKED');
  assert.ok(stale.missing.some((m) => m.field === 'VERSION_CONFLICT'));
  f.reopen();
  assert.equal(JSON.stringify(f.store.require('taskStrategyVersion', first.id)), bytes);
  assert.equal(JSON.stringify(f.store.require('tradeIntent', 'historical-order')), order);
  assert.equal(f.runtime.library.strategies.get({ id: first.id }, ctx).isLatest, false);
  assert.equal(f.runtime.library.strategies.get({ id: first.strategyId }, ctx).version, 2);
});
test('archived history remains discoverable with filtering before pagination and no revision or record erasure', async (t) => {
  const f = fixture(t);
  const a = await create(f);
  const b = await create(f);
  const privateVersion = await f.runtime.tasks.design_strategy(
    { intent: 'private', answers: { name: 'private' }, previewOnly: false },
    { allowedScopes: ['portfolio', 'files', 'researchWrite'] },
  );
  for (const strategy of [a, privateVersion.data.strategy])
    f.store.put(
      'taskStrategyArchive',
      strategy.strategyId,
      { strategyId: strategy.strategyId, archivedAt: '2026-12-08T00:00:00Z' },
      0,
    );
  assert.deepEqual(
    f.runtime.library.strategies.list({}, ctx).map((r) => r.id),
    [b.strategyId],
  );
  const rows = f.runtime.library.strategies.list({ state: 'ARCHIVED', limit: 1 }, ctx);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, a.strategyId);
  assert.ok(rows[0].archivedAt);
  assert.equal(f.runtime.library.strategies.list({ state: 'ALL' }, ctx).length, 2);
  assert.throws(() => f.runtime.library.strategies.list({ state: 'UNKNOWN' }, ctx));
  const bad = await f.runtime.tasks.design_strategy(
    {
      intent: 'revive',
      strategyId: a.id,
      expectedVersion: 1,
      answers: { budget: 11000 },
      previewOnly: false,
    },
    ctx,
  );
  assert.equal(bad.status, 'BLOCKED');
  assert.equal(f.store.list('taskStrategyVersion').length, 3);
});
test('changing SHORT to LONG removes inherited borrow settings, leaves immutable prior rule intact', async (t) => {
  const f = fixture(t);
  const answers = structuredClone(revisionAnswers);
  answers.rulePlan.direction = 'SHORT';
  answers.rulePlan.short = {
    annualBorrowRate: 0.02,
    initialMarginFraction: 0.5,
    maintenanceMarginFraction: 0.3,
  };
  const first = await create(f, { answers });
  const r = await f.runtime.tasks.design_strategy(
    {
      intent: 'Long research',
      strategyId: first.id,
      expectedVersion: 1,
      answers: { rulePlan: { direction: 'LONG' } },
      parameterSources: { rulePlan: 'USER' },
      previewOnly: false,
    },
    ctx,
  );
  assert.equal(r.status, 'COMPLETE');
  assert.equal(r.data.strategy.fields.rulePlan.short, undefined);
  assert.equal(
    f.runtime.library.strategies.get({ id: first.id }, ctx).fields.rulePlan.short.annualBorrowRate,
    0.02,
  );
});

test('rule replay report keeps fixed versions, benchmark, full fills, requested costs and immutable archive after editing', async (t) => {
  const { revisionRuleData } = await import('./strategy-revision-fixture.js');
  const { RuleBacktestReportSchema } = await import('../../contracts/src/rule-backtest-report.ts');
  const f = fixture(t);
  const answers = structuredClone(revisionAnswers);
  answers.rulePlan.lookbackSessions = 2;
  const first = await create(f, { answers });
  const input = {
    strategyVersionId: first.id,
    ruleData: revisionRuleData(),
    range: { from: '2026-01-09', to: '2026-01-30' },
    capital: 10000,
    costs: { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 },
    benchmark: 'BENCH',
    saveRun: true,
  };
  const run = await f.runtime.tasks.backtest_strategy(input, ctx);
  assert.equal(run.status, 'COMPLETE', JSON.stringify(run.missing));
  assert.equal(run.data.runSaved, true);
  const report = RuleBacktestReportSchema.parse(run.data.result);
  assert.ok(report.fills.length >= 2);
  assert.ok(report.benchmarkCurve.length > 0);
  assert.ok(report.fills.every((fill) => fill.fee === fill.notional * 0.001));
  const old = JSON.stringify(f.store.require('taskBacktestRun', run.data.runId));
  await f.runtime.tasks.design_strategy(
    {
      intent: 'change',
      strategyId: first.id,
      expectedVersion: 1,
      answers: { budget: 12500 },
      parameterSources: { budget: 'USER' },
      previewOnly: false,
    },
    ctx,
  );
  f.reopen();
  const record = f.runtime.library.backtests.get({ id: run.data.runId }, ctx);
  assert.equal(record.strategyVersionId, first.id);
  assert.deepEqual(record.input.requested.costs, input.costs);
  assert.equal(JSON.stringify(f.store.require('taskBacktestRun', run.data.runId)), old);
  const unsupported = structuredClone(input);
  unsupported.ruleData.calendarComplete = false;
  const blocked = await f.runtime.tasks.backtest_strategy(unsupported, ctx);
  assert.equal(blocked.status, 'BLOCKED');
  assert.equal(f.store.list('taskBacktestRun').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.store.list('strategyMonitor').length, 0);
});
