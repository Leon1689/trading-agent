import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { TradeFlow } from '../trade-flow.js';
import { resolveConfig } from '../config.js';
import { createStrategyControlsAdapter } from '../../infrastructure/src/strategy-control-adapters.ts';
import { backtestRules } from '../../domain/src/rule-backtest.ts';

const context = { allowedScopes: ['portfolio', 'compute', 'researchWrite'] };
const human = { ...context, authority: 'HUMAN_UI' };
const all = {
  authority: 'HUMAN_UI',
  allowedScopes: ['portfolio', 'compute', 'trade', 'market', 'files'],
};
const costs = { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 };
const rule = {
  templateId: 'ANALYST_UPGRADE',
  symbol: 'AAA',
  tradeSymbol: 'AAA',
  direction: 'LONG',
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
  missingData: 'BLOCK',
};
const answers = {
  name: 'Explicit research monitor',
  objective: 'Research only',
  budget: 10000,
  currency: 'USD',
  riskTolerance: 'MODERATE',
  horizonMonths: 12,
  maxPositionWeight: 0.1,
  rulePlan: rule,
};
const parameterSources = Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER']));
function data() {
  const dates = ['2026-01-02', '2026-01-05', '2026-01-06'];
  const sessions = dates.map((date) => ({
    date,
    openAt: `${date}T14:30:00Z`,
    closeAt: `${date}T21:00:00Z`,
  }));
  return {
    currency: 'USD',
    calendarComplete: true,
    calendar: 'XNYS',
    timezone: 'America/New_York',
    sessions,
    bars: { AAA: dates.map((date) => ({ date, open: 100, high: 101, low: 99, close: 100 })) },
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [
      {
        id: 'event-1',
        kind: 'ANALYST_UPGRADE',
        symbol: 'AAA',
        actor: null,
        topic: null,
        occurredAt: sessions[2].openAt,
        publishedAt: sessions[2].openAt,
        availableAt: sessions[2].openAt,
        sourceUrl: 'https://example.com/fixture',
        source: 'Synthetic test event',
        verification: 'VERIFIED',
        evidence: 'Test fixture, not real market data',
        actual: null,
        forecast: null,
        previous: null,
        openMarket: null,
        eventDate: null,
      },
    ],
    eventsComplete: true,
    source: 'Explicit synthetic test dataset',
    asOf: '2026-01-06T21:30:00Z',
    shareMode: 'WHOLE',
    endPosition: 'MARK_TO_MARKET',
  };
}
function fixture(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'strategy-controls-'));
  const path = join(directory, 'state.sqlite');
  const store = new TradingStore(path);
  let time = Date.parse('2026-01-06T22:00:00Z');
  const now = () => time;
  const config = resolveConfig(
    options.paper
      ? {
          execution: {
            mode: 'IBKR_PAPER',
            ibkr: {
              baseUrl: 'http://127.0.0.1:59999/v1/api',
              environment: 'PAPER',
              accountIds: ['DU1'],
            },
          },
        }
      : {},
  );
  const trades = options.paper
    ? new TradeFlow(store, config, {
        now,
        gateway: {
          submit() {
            assert.fail('Monitor must never submit');
          },
        },
      })
    : undefined;
  const runtime = createTaskRuntime({ store, trades, limits: config.limits, now });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const adapter = (overrides) =>
    createStrategyControlsAdapter({
      store,
      now,
      maxActiveMonitors: 10,
      leaseMs: 60000,
      maxPaperSignalAgeMs: 86400000,
      isPaperAccountAllowed: () => false,
      ...overrides,
    });
  const saveStrategy = async (changed = {}) => {
    const result = await runtime.tasks.design_strategy(
      {
        intent: 'Use these exact parameters',
        answers: { ...answers, ...changed },
        parameterSources,
        previewOnly: false,
      },
      context,
    );
    assert.equal(result.data.strategy.status, 'READY');
    return result.data.strategy;
  };
  const start = async (controls = runtime.strategyControls, more = {}, ctx = human) => {
    const strategy = await saveStrategy();
    const snapshot = controls.human.saveSnapshot(
      { name: 'Explicit test snapshot', data: data() },
      ctx,
    );
    const monitor = controls.human.start(
      {
        strategyVersionId: strategy.id,
        mode: 'LOCAL_MONITOR',
        intervalSeconds: 30,
        startDate: '2026-01-02',
        costs,
        source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: snapshot.id },
        ...more,
      },
      ctx,
    );
    return { strategy, snapshot, monitor };
  };
  return {
    store,
    path,
    runtime,
    controls: runtime.strategyControls,
    adapter,
    saveStrategy,
    start,
    advance(ms) {
      time += ms;
    },
    now,
  };
}

test('human activation, scoped data snapshots and lifecycle persist while unchanged data never emits twice', async (t) => {
  const f = fixture(t);
  assert.throws(() => f.controls.human.saveSnapshot({ name: 'test', data: data() }, context), {
    code: 'HUMAN_REQUIRED',
  });
  const { monitor } = await f.start();
  assert.equal(monitor.liveMarketData, false);
  const first = await f.controls.system.tick(context);
  assert.equal(first[0].status, 'WAITING_DATA');
  assert.equal(first[0].lastDataAsOf, data().asOf);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
  f.advance(30000);
  await f.adapter({}).system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  const current = f.controls.get({ id: monitor.id }, context);
  const paused = f.controls.human.pause(
    { id: monitor.id, expectedRevision: current.revision },
    human,
  );
  assert.equal(paused.nextCheckAt, null);
  f.advance(30000);
  assert.deepEqual(await f.controls.system.tick(context), []);
  const resumed = f.controls.human.resume(
    { id: monitor.id, expectedRevision: paused.revision },
    human,
  );
  assert.equal(resumed.resumeAt.length, 1);
  const ended = f.controls.human.end({ id: monitor.id, expectedRevision: resumed.revision }, human);
  assert.equal(ended.status, 'ENDED');
  assert.throws(
    () => f.controls.human.resume({ id: monitor.id, expectedRevision: ended.revision }, human),
    { code: 'MONITOR_ENDED' },
  );
});

test('parallel quota permits ten monitors, rejects the eleventh, and paused monitor cannot overbook on resume', async (t) => {
  const f = fixture(t);
  const monitors = [];
  for (let index = 0; index < 10; index++) monitors.push((await f.start()).monitor);
  await assert.rejects(f.start(), { code: 'MONITOR_QUOTA' });
  const paused = f.controls.human.pause({ id: monitors[0].id, expectedRevision: 1 }, human);
  await f.start();
  assert.throws(
    () => f.controls.human.resume({ id: paused.id, expectedRevision: paused.revision }, human),
    { code: 'MONITOR_QUOTA' },
  );
  const results = await f.controls.system.tick(context);
  assert.equal(results.length, 10);
  assert.equal(f.store.list('taskStrategySignal').length, 10);
});

test('PAPER_DRAFT_ONLY needs independent DU grant, produces one incomplete draft, and stale signal is blocked', async (t) => {
  const f = fixture(t, { paper: true });
  await assert.rejects(f.start(f.controls, { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU2' }, all), {
    code: 'PAPER_EXECUTION_DENIED',
  });
  const { monitor } = await f.start(
    f.controls,
    { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' },
    all,
  );
  const result = await f.controls.system.tick(all);
  const row = result.find((value) => value.id === monitor.id);
  assert.equal(row.status, 'WAITING_DATA');
  const draft = f.store.require('tradeIntent', row.lastDraftId);
  assert.equal(draft.status, 'NEEDS_INPUT');
  assert.equal(draft.fields.accountId, 'DU1');
  assert.equal(draft.fields.quantity, undefined);
  assert.equal(draft.fields.limitPrice, undefined);
  assert.equal(draft.approval, null);
  assert.match(draft.sources.at(-1).message, /"intendedAt":"NEXT_SESSION_OPEN"/);
  assert.match(draft.sources.at(-1).message, /"automaticSubmission":false/);
  assert.match(draft.sources.at(-1).message, /no broker scheduled order/);
  f.advance(30000);
  await f.controls.system.tick(all);
  assert.equal(f.store.list('tradeIntent').length, 1);
  const stale = await f.start(f.controls, { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' }, all);
  f.advance(2 * 86400000);
  await f.controls.system.tick(all);
  assert.equal(f.controls.get({ id: stale.monitor.id }, all).lastError, 'STALE_PAPER_SIGNAL');
  assert.equal(f.store.list('tradeIntent').length, 1);
});

test('leases prevent concurrent evaluation and a human pause fences a late provider result', async (t) => {
  const f = fixture(t);
  let resolve;
  let calls = 0;
  const waiting = new Promise((done) => {
    resolve = done;
  });
  const controls = f.adapter({
    providerConfigured: () => true,
    readProvider: async () => {
      calls++;
      return waiting;
    },
  });
  const { monitor } = await f.start(
    controls,
    { source: { kind: 'PROVIDER', providerId: 'test-provider' } },
    all,
  );
  const first = controls.system.tick(all);
  assert.equal(calls, 1);
  assert.deepEqual(await controls.system.tick(all), []);
  const current = controls.get({ id: monitor.id }, all);
  controls.human.pause({ id: monitor.id, expectedRevision: current.revision }, all);
  resolve({ data: data(), authority: 'PROVIDER_HISTORY' });
  await first;
  assert.equal(controls.get({ id: monitor.id }, all).status, 'PAUSED');
  assert.equal(f.store.list('taskStrategySignal').length, 0);
});

test('recovered lease can evaluate once, provider errors back off, and rewritten history is refused', async (t) => {
  const f = fixture(t);
  const { monitor } = await f.start();
  const persisted = f.store.require('taskStrategyMonitor', monitor.id);
  f.store.put(
    'taskStrategyMonitor',
    monitor.id,
    { ...persisted, runId: 'crashed-worker', leaseUntil: new Date(f.now() - 1).toISOString() },
    persisted.revision,
  );
  await f.controls.system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  const changed = data();
  changed.bars.AAA[0].close = 100.5;
  const snapshot = f.controls.human.saveSnapshot({ name: 'Revised history', data: changed }, human);
  const current = f.controls.get({ id: monitor.id }, human);
  f.controls.human.replaceSnapshot(
    { id: current.id, expectedRevision: current.revision, snapshotId: snapshot.id },
    human,
  );
  await f.controls.system.tick(context);
  const error = f.controls.get({ id: monitor.id }, context);
  assert.equal(error.status, 'ERROR');
  assert.equal(error.lastError, 'HISTORY_REVISION');
  assert.equal(Date.parse(error.nextCheckAt) - f.now(), 30000);
  f.advance(30000);
  await f.controls.system.tick(context);
  assert.equal(
    Date.parse(f.controls.get({ id: monitor.id }, context).nextCheckAt) - f.now(),
    60000,
  );
  assert.equal(f.store.list('taskStrategySignal').length, 1);
});

test('archive requires human confirmation and ended monitors while immutable versions and backtests remain readable', async (t) => {
  const f = fixture(t);
  const { strategy, monitor } = await f.start();
  const run = await f.runtime.tasks.backtest_strategy(
    {
      strategyVersionId: strategy.id,
      ruleData: data(),
      range: { from: '2026-01-02', to: '2026-01-06' },
      costs,
      saveRun: true,
    },
    context,
  );
  assert.equal(run.data.runSaved, true);
  const before = JSON.stringify(f.store.require('taskStrategyVersion', strategy.id));
  assert.throws(
    () =>
      f.controls.human.archive(
        { strategyId: strategy.strategyId, expectedVersion: 1, confirmed: true },
        context,
      ),
    { code: 'HUMAN_REQUIRED' },
  );
  assert.throws(
    () =>
      f.controls.human.archive(
        { strategyId: strategy.strategyId, expectedVersion: 1, confirmed: true },
        human,
      ),
    { code: 'MONITOR_MUST_END' },
  );
  f.controls.human.end({ id: monitor.id, expectedRevision: monitor.revision }, human);
  const archived = f.controls.human.archive(
    { strategyId: strategy.strategyId, expectedVersion: 1, confirmed: true },
    human,
  );
  assert.equal(archived.versionsPreserved, true);
  assert.equal(f.runtime.library.strategies.list({}, context).length, 0);
  assert.ok(f.runtime.library.strategies.get({ id: strategy.id }, context).archivedAt);
  assert.equal(JSON.stringify(f.store.require('taskStrategyVersion', strategy.id)), before);
  assert.equal(
    f.runtime.library.backtests.get({ id: run.data.runId }, context).strategyVersionId,
    strategy.id,
  );
  const edit = await f.runtime.tasks.design_strategy(
    {
      strategyId: strategy.strategyId,
      expectedVersion: 1,
      intent: 'Edit archived',
      answers: { name: 'Changed' },
      previewOnly: false,
    },
    context,
  );
  assert.equal(edit.status, 'BLOCKED');
  assert.equal(f.store.list('taskStrategyVersion').length, 1);
});

test('manual research resume preserves positions and overall drawdown while only resetting risk baseline', () => {
  const ruleData = data();
  ruleData.events[0] = {
    ...ruleData.events[0],
    occurredAt: ruleData.sessions[0].openAt,
    publishedAt: ruleData.sessions[0].openAt,
    availableAt: ruleData.sessions[0].openAt,
  };
  ruleData.bars.AAA[1] = {
    date: ruleData.sessions[1].date,
    open: 100,
    high: 101,
    low: 49,
    close: 50,
  };
  ruleData.bars.AAA[2] = {
    date: ruleData.sessions[2].date,
    open: 50,
    high: 51,
    low: 49,
    close: 50,
  };
  const compiled = {
    ...rule,
    risk: { ...rule.risk, pauseDrawdownFraction: 0.02 },
    version: 1,
    accepted: true,
    mode: 'RESEARCH_ONLY',
  };
  const input = {
    rule: compiled,
    data: ruleData,
    range: { from: '2026-01-02', to: '2026-01-06' },
    capital: 10000,
    currency: 'USD',
    ...costs,
  };
  const paused = backtestRules(input);
  assert.equal(paused.paused, true);
  const resumed = backtestRules({ ...input, manualResumeAt: ['2026-01-05T22:00:00Z'] });
  assert.equal(resumed.paused, false);
  assert.equal(resumed.equityCurve.at(-1).quantity, paused.equityCurve.at(-1).quantity);
  assert.equal(resumed.metrics.finalValue, paused.metrics.finalValue);
  assert.equal(resumed.metrics.maxDrawdown, paused.metrics.maxDrawdown);
  assert.ok(resumed.signals.some((signal) => signal.action === 'RESUME'));
});

test('strategy runs retain task identity through signal, notification, waiting and second-connection readback', async (t) => {
  const f = fixture(t);
  const one = await f.start();
  const two = await f.start();
  const results = await f.controls.system.tick({ ...context, traceId: 'scheduler-cycle' });
  assert.equal(new Set(results.map((row) => row.diagnostics.taskId)).size, 2);
  for (const row of results) {
    const d = row.diagnostics;
    assert.equal(d.traceId, 'scheduler-cycle');
    assert.equal(d.trigger, 'SCHEDULED');
    assert.deepEqual(d.accounts, []);
    const audits = f.store
      .events()
      .filter((event) => event.diagnostics?.taskId === d.taskId)
      .reverse();
    assert.deepEqual(
      audits.map((event) => event.status),
      ['STARTED', 'WAITING_DATA'],
    );
    assert.deepEqual(f.store.require('taskStrategySignal', row.lastSignalKey).diagnostics, d);
    assert.deepEqual(f.store.require('notification', row.lastSignalKey).diagnostics, d);
  }
  const second = new TradingStore(f.path);
  try {
    assert.deepEqual(
      second.require('taskStrategyMonitor', one.monitor.id).diagnostics,
      results.find((row) => row.id === one.monitor.id).diagnostics,
    );
  } finally {
    second.close();
  }
  f.advance(30000);
  const waiting = await f.adapter({}).system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 2);
  for (const row of waiting) {
    assert(!results.some((old) => old.diagnostics.taskId === row.diagnostics.taskId));
    assert.equal(row.diagnostics.traceId, row.diagnostics.taskId);
    assert.equal(
      f.store.events().find((event) => event.diagnostics?.taskId === row.diagnostics.taskId).status,
      'WAITING_DATA',
    );
  }
  assert.equal(f.store.require('taskStrategyMonitor', two.monitor.id).runId, null);
});

test('strategy provider receives copied correlation; cancellation and pause leave only diagnostic completion', async (t) => {
  const f = fixture(t);
  let finish;
  let observed;
  const controls = f.adapter({
    providerConfigured: () => true,
    readProvider: async (_input, received) => {
      observed = { traceId: received.traceId, taskId: received.taskId };
      received.traceId = 'source-mutation';
      received.allowedScopes.length = 0;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
  });
  const { monitor } = await f.start(
    controls,
    { source: { kind: 'PROVIDER', providerId: 'test' } },
    all,
  );
  const controller = new AbortController();
  const running = controls.system.tick({
    ...all,
    traceId: 'cancelled-cycle',
    signal: controller.signal,
  });
  const claimed = controls.get({ id: monitor.id }, all);
  assert.equal(observed.taskId, claimed.diagnostics.taskId);
  assert.equal(observed.traceId, 'cancelled-cycle');
  controller.abort(Error('private-abort-value'));
  finish({ data: data(), authority: 'PROVIDER_HISTORY' });
  await running;
  assert.deepEqual(controls.get({ id: monitor.id }, all), claimed);
  assert.equal(
    f.store.events().find((event) => event.diagnostics?.taskId === observed.taskId).status,
    'ABORTED',
  );
  f.advance(60001);
  const late = controls.system.tick(all);
  const active = controls.get({ id: monitor.id }, all);
  const paused = controls.human.pause({ id: active.id, expectedRevision: active.revision }, all);
  finish({ data: data(), authority: 'PROVIDER_HISTORY' });
  await late;
  assert.deepEqual(controls.get({ id: monitor.id }, all), paused);
  assert.equal(
    f.store.events().find((event) => event.diagnostics?.taskId === active.diagnostics.taskId)
      .status,
    'DISCARDED',
  );
  assert.equal(f.store.list('taskStrategySignal').length, 0);
  assert.equal(f.store.list('notification').length, 0);
  assert.doesNotMatch(JSON.stringify(f.store.events()), /private-abort-value|source-mutation/);
  assert(all.allowedScopes.includes('portfolio'));
});

test('strategy claim and result audit failures roll back lease, signals and drafts; malformed diagnostics never start reads', async (t) => {
  const f = fixture(t, { paper: true });
  const { monitor } = await f.start(
    f.controls,
    { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' },
    all,
  );
  const append = f.store.append.bind(f.store);
  f.store.append = (event) => {
    if (event.status === 'STARTED') throw Error('synthetic audit failure');
    append(event);
  };
  await assert.rejects(f.controls.system.tick(all), /synthetic audit failure/);
  assert.deepEqual(f.controls.get({ id: monitor.id }, all), monitor);
  f.store.append = (event) => {
    if (event.operation === 'strategy.monitor.evaluated') throw Error('private-terminal-audit');
    append(event);
  };
  const [failed] = await f.controls.system.tick(all);
  assert.equal(failed.status, 'ERROR');
  assert.equal(failed.lastError, 'STRATEGY_MONITOR_DATA_ERROR');
  assert.equal(f.store.list('taskStrategySignal').length, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.store.list('notification').length, 1);
  assert.deepEqual(f.store.list('notification')[0].diagnostics, failed.diagnostics);
  assert.deepEqual(failed.diagnostics.accounts, [
    { accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
  ]);
  assert.doesNotMatch(JSON.stringify(f.store.events()), /private-terminal-audit/);
  f.store.append = append;
  await assert.rejects(f.controls.system.tick({ ...all, traceId: 'invalid id' }));
  const before = f.store.require('taskStrategyMonitor', monitor.id);
  f.store.put(
    'taskStrategyMonitor',
    monitor.id,
    { ...before, diagnostics: { ...before.diagnostics, traceId: 42 } },
    before.revision,
  );
  const corrupt = f.store.require('taskStrategyMonitor', monitor.id);
  assert.throws(() => f.controls.get({ id: monitor.id }, all));
  await assert.rejects(f.controls.system.tick(all));
  assert.deepEqual(f.store.require('taskStrategyMonitor', monitor.id), corrupt);
});

test('PAPER monitor draft events share the run task while incomplete drafts remain unapproved', async (t) => {
  const f = fixture(t, { paper: true });
  await f.start(f.controls, { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' }, all);
  const [row] = await f.controls.system.tick(all);
  const { createEventRepository } = await import('../../infrastructure/src/event-repository.ts');
  const events = createEventRepository({ database: f.store.db }).read({
    allowedScopes: ['trade'],
    taskId: row.diagnostics.taskId,
  }).events;
  const event = events.find((item) => item.type === 'order.state.changed');
  assert.equal(event.entityId, row.lastDraftId);
  assert.equal(event.payload.traceId, row.diagnostics.traceId);
  assert.equal(event.payload.state, 'NEEDS_INPUT');
  const draft = f.store.require('tradeIntent', row.lastDraftId);
  assert.equal(event.correlationId, draft.clientOrderId);
  assert.equal(draft.approval, null);
  assert.equal(draft.fields.quantity, undefined);
});

test('strategy checks before configured delay record waiting without publishing a signal', async (t) => {
  const f = fixture(t);
  const { monitor } = await f.start(f.controls, { checkDelaySeconds: 7200 });
  const [waiting] = await f.controls.system.tick(context);
  assert.equal(waiting.id, monitor.id);
  assert.equal(waiting.status, 'WAITING_DATA');
  assert.equal(waiting.nextCheckAt, '2026-01-06T23:00:00.000Z');
  assert.equal(f.store.list('taskStrategySignal').length, 0);
  assert.deepEqual(
    f.store
      .events()
      .filter((event) => event.diagnostics?.taskId === waiting.diagnostics.taskId)
      .reverse()
      .map((event) => event.status),
    ['STARTED', 'WAITING_DATA'],
  );
  f.advance(3600000);
  const [eligible] = await f.controls.system.tick(context);
  assert.notEqual(eligible.diagnostics.taskId, waiting.diagnostics.taskId);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
});

test('revoked PAPER access pauses before evaluation, cannot resume via new data or a restart, and still permits ending', async (t) => {
  const f = fixture(t, { paper: true });
  const { monitor, snapshot } = await f.start(
    f.controls,
    { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' },
    all,
  );
  const revoked = f.adapter({ createDraft: () => assert.fail('no draft') });
  const version = ({ id, revision }) => ({ id, expectedRevision: revision });
  const swap = (row) =>
    revoked.human.replaceSnapshot({ ...version(row), snapshotId: snapshot.id }, all);
  assert.throws(() => swap(monitor), { code: 'PAPER_EXECUTION_DENIED' });
  const [blocked] = await revoked.system.tick(all);
  assert.equal(blocked.status, 'PAUSED');
  assert.equal(blocked.pausedReason, 'PAPER_EXECUTION_DENIED');
  assert.equal(blocked.nextCheckAt, null);
  assert.equal(blocked.leaseUntil, null);
  const replacement = swap(blocked);
  assert.equal(replacement.status, 'PAUSED');
  assert.equal(replacement.pausedReason, 'PAPER_EXECUTION_DENIED');
  const reloaded = f.adapter({});
  assert.throws(() => reloaded.human.resume(version(replacement), all), {
    code: 'PAPER_EXECUTION_DENIED',
  });
  assert.deepEqual(await f.controls.system.tick(all), []);
  assert.deepEqual(f.store.list('tradeIntent'), []);
  assert.deepEqual(f.store.list('taskStrategySignal'), []);
  assert.equal(reloaded.human.end(version(replacement), all).status, 'ENDED');
});
test('returning PAPER access after a forced pause needs a human resume and never duplicates an earlier draft', async (t) => {
  const f = fixture(t, { paper: true });
  await f.start(f.controls, { mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' }, all);
  const [waiting] = await f.controls.system.tick(all);
  assert.ok(waiting.lastDraftId);
  f.advance(60000);
  const [paused] = await f.adapter({}).system.tick(all);
  assert.equal(paused.status, 'PAUSED');
  const command = { id: paused.id, expectedRevision: paused.revision };
  assert.throws(() => f.controls.human.resume(command, { allowedScopes: all.allowedScopes }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.throws(() => f.controls.human.resume(command, human), { code: 'SCOPE_DENIED' });
  const resumed = f.controls.human.resume(command, all);
  assert.equal(resumed.status, 'RUNNING');
  const [after] = await f.controls.system.tick(all);
  assert.equal(after.status, 'WAITING_DATA');
  assert.equal(after.lastDraftId, waiting.lastDraftId);
  assert.equal(f.store.list('tradeIntent').length, 1);
  assert.equal(f.store.list('tradeIntent')[0].approval, null);
});

test('a concurrent archive committed before monitor startup cannot occupy quota or start a worker', async (t) => {
  const f = fixture(t);
  const strategy = await f.saveStrategy();
  const snapshot = f.controls.human.saveSnapshot({ name: 'data', data: data() }, human);
  const other = new TradingStore(f.path);
  t.after(() => other.close());
  const controls = f.adapter({ store: other });
  const begin = f.store.transaction.bind(f.store);
  f.store.transaction = (work) => {
    f.store.transaction = begin;
    controls.human.archive(
      { strategyId: strategy.strategyId, expectedVersion: 1, confirmed: true },
      human,
    );
    return begin(work);
  };
  assert.throws(
    () =>
      f.controls.human.start(
        {
          strategyVersionId: strategy.id,
          mode: 'LOCAL_MONITOR',
          intervalSeconds: 30,
          startDate: '2026-01-02',
          costs,
          source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: snapshot.id },
        },
        human,
      ),
    { code: 'STRATEGY_ARCHIVED' },
  );
  assert.deepEqual(controls.list(human), []);
  assert.deepEqual(await f.controls.system.tick(context), []);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
