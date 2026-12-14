import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { RuleScheduleSchema } from '../../contracts/src/strategy-rules.ts';
import { StrategyMonitorStartSchema } from '../../contracts/src/strategy-controls.ts';
import { compileStrategyRule } from '../../domain/src/strategy-rules.ts';
import { backtestRules } from '../../domain/src/rule-backtest.ts';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { resolveConfig } from '../config.js';
import { scheduleFixture } from './strategy-schedule-fixture.js';
const context = { allowedScopes: ['portfolio', 'compute', 'researchWrite'], authority: 'HUMAN_UI' };
function replay(f) {
  const rule = compileStrategyRule(f.answers.rulePlan, true, 10000, 1).rule;
  assert.ok(rule);
  return backtestRules({
    rule,
    data: f.data,
    range: { from: f.data.sessions[0].date, to: f.data.sessions.at(-1).date },
    capital: 10000,
    currency: 'USD',
    ...f.costs,
  });
}
function monitorFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'trading-schedule-'));
  const path = join(dir, 'state.sqlite');
  let store = new TradingStore(path);
  const f = scheduleFixture({
    frequency: 'WEEKLY',
    weekday: 3,
    executeAt: 'NEXT_SESSION_CLOSE',
    timezone: 'UTC',
  });
  f.data.events[0] = {
    ...f.data.events[0],
    occurredAt: f.data.sessions.at(-1).openAt,
    publishedAt: f.data.sessions.at(-1).openAt,
    availableAt: f.data.sessions.at(-1).openAt,
  };
  let time = Date.parse(f.data.asOf) + 60000;
  const now = () => time;
  let runtime = createTaskRuntime({ store, now, limits: resolveConfig({}).limits });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    ...f,
    get store() {
      return store;
    },
    get runtime() {
      return runtime;
    },
    advance: (ms) => {
      time += ms;
    },
    restart: () => {
      store.close();
      store = new TradingStore(path);
      runtime = createTaskRuntime({ store, now, limits: resolveConfig({}).limits });
    },
  };
}
async function start(f, delay) {
  const version = (
    await f.runtime.tasks.design_strategy(
      {
        intent: 'Exact synthetic time settings',
        answers: f.answers,
        parameterSources: f.parameterSources,
        previewOnly: false,
      },
      context,
    )
  ).data.strategy;
  const snapshot = f.runtime.strategyControls.human.saveSnapshot(
    { name: 'Synthetic time data', data: f.data },
    context,
  );
  return f.runtime.strategyControls.human.start(
    {
      strategyVersionId: version.id,
      mode: 'LOCAL_MONITOR',
      intervalSeconds: 30,
      startDate: f.data.sessions[0].date,
      costs: f.costs,
      source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: snapshot.id },
      ...(delay !== undefined ? { checkDelaySeconds: delay } : {}),
    },
    context,
  );
}
test('time policy rejects incomplete weekly, weekday on daily, arbitrary clock and foreign timezone without changing old rules', () => {
  const old = scheduleFixture().answers.rulePlan.schedule;
  assert.deepEqual(RuleScheduleSchema.parse(old), old);
  for (const change of [
    { frequency: 'WEEKLY' },
    { weekday: 5 },
    { frequency: 'WEEKLY', weekday: 0 },
    { frequency: 'WEEKLY', weekday: 1.5 },
    { executeAt: '09:31' },
    { signalAt: 'SESSION_OPEN' },
    { timezone: 'Invalid/Zone' },
  ]) {
    assert.equal(RuleScheduleSchema.safeParse({ ...old, ...change }).success, false);
    const f = scheduleFixture(change);
    assert.ok(
      compileStrategyRule(f.answers.rulePlan, true, 10000, 1).violations.includes(
        'UNSUPPORTED_SCHEDULE',
      ),
    );
  }
});
test('weekly Friday closes fill at next supplied Monday open across DST, exactly 09:30 New York', () => {
  const f = scheduleFixture({ frequency: 'WEEKLY', weekday: 5 });
  const r = replay(f);
  assert.equal(r.fills.length, 1);
  assert.equal(r.fills[0].signalAt, '2026-03-06T21:00:00Z');
  assert.equal(r.fills[0].executedAt, '2026-03-09T13:30:00Z');
  assert.equal(r.fills[0].price, 120);
});
test('explicit next-close changes entry price and timestamp and never uses the signal-day close', () => {
  const f = scheduleFixture({ executeAt: 'NEXT_SESSION_CLOSE', timezone: 'UTC' });
  const r = replay(f);
  assert.equal(r.fills[0].executedAt, '2026-03-09T20:00:00Z');
  assert.equal(r.fills[0].price, 125);
  assert.equal(r.fills[0].quantity, 8);
  assert.equal(r.assumptions.schedule.timezone, 'UTC');
  assert.equal(r.assumptions.entryTiming, 'NEXT_SESSION_CLOSE');
  assert.equal(r.submitted, false);
});
test('next-close entry does not use highs/lows that occurred before the entry; later risk still exits', () => {
  const f = scheduleFixture({ executeAt: 'NEXT_SESSION_CLOSE' });
  f.answers.rulePlan.risk = {
    ...f.answers.rulePlan.risk,
    stopLossFraction: 0.1,
    exitAt: 'INTRADAY',
    intrabarPolicy: 'STOP_FIRST',
  };
  f.data.bars.AAA[2].low = 1;
  f.data.bars.AAA[3].low = 100;
  const r = replay(f);
  assert.equal(r.fills[0].date, '2026-03-09');
  assert.equal(r.fills[1].date, '2026-03-10');
  assert.equal(r.fills[1].reason, 'INTRABAR_STOP');
  assert.equal(r.fills[1].executedAt, null);
});
test('close-entry policy does not delay daily risk and explicit maximum holding exit until another weekly signal', () => {
  const f = scheduleFixture({ executeAt: 'NEXT_SESSION_CLOSE', frequency: 'WEEKLY', weekday: 5 });
  f.answers.rulePlan.risk.maxHoldingSessions = 1;
  const r = replay(f);
  assert.equal(r.fills[1].reason, 'MAX_HOLDING_SESSIONS');
  assert.equal(r.fills[1].executedAt, '2026-03-10T13:30:00Z');
});
test('closed weekly weekday is skipped and earlier event is not shifted or carried into next week', () => {
  const f = scheduleFixture({ frequency: 'WEEKLY', weekday: 5 });
  f.data.sessions.splice(1, 1);
  f.data.bars.AAA.splice(1, 1);
  f.data.events[0] = {
    ...f.data.events[0],
    occurredAt: f.data.sessions[0].openAt,
    publishedAt: f.data.sessions[0].openAt,
    availableAt: f.data.sessions[0].openAt,
  };
  assert.equal(replay(f).fills.length, 0);
});
test('half-day next-close uses supplied 13:00 session close and refuses synthetic 09:31 opening', () => {
  const f = scheduleFixture({ executeAt: 'NEXT_SESSION_CLOSE' });
  f.data.sessions[2].closeAt = '2026-03-09T17:00:00Z';
  assert.equal(replay(f).fills[0].executedAt, '2026-03-09T17:00:00Z');
  f.data.sessions[2].openAt = '2026-03-09T13:31:00Z';
  assert.throws(() => replay(f), { code: 'INVALID_SESSION_OPEN' });
});
test('calendar and timezone mismatch fails even when timestamps themselves are parseable', () => {
  const f = scheduleFixture({ timezone: 'UTC' });
  f.data.timezone = 'America/New_York';
  assert.throws(() => replay(f), { code: 'CALENDAR_MISMATCH' });
  f.data.timezone = 'UTC';
  f.data.calendar = 'XNAS';
  assert.throws(() => replay(f), { code: 'CALENDAR_MISMATCH' });
});
test('late-known event cannot leak into an earlier close signal or generate a fabricated execution', () => {
  const f = scheduleFixture({ frequency: 'WEEKLY', weekday: 5, executeAt: 'NEXT_SESSION_CLOSE' });
  f.data.events[0].availableAt = '2026-03-06T21:00:01Z';
  assert.equal(replay(f).fills.length, 0);
});
test('explicit post-close delay survives restart, never changes signal time and unchanged data emits only once', async (t) => {
  const f = monitorFixture(t);
  const original = await start(f, 300);
  const before = JSON.stringify(f.store.require('taskStrategyVersion', original.strategyVersionId));
  await f.runtime.strategyControls.system.tick(context);
  let current = f.runtime.strategyControls.get({ id: original.id }, context);
  assert.equal(current.nextCheckAt, '2026-03-11T20:05:00.000Z');
  assert.equal(current.lastSessionDate, null);
  assert.equal(f.store.list('taskStrategySignal').length, 0);
  f.restart();
  f.advance(240000);
  await f.runtime.strategyControls.system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  assert.equal(f.store.list('taskStrategySignal')[0].signalAt, '2026-03-11T20:00:00Z');
  assert.match(f.store.list('notification')[0].message, /下一交易日收盘/);
  assert.match(f.store.list('notification')[0].message, /未安排券商定时单/);
  f.advance(30000);
  await f.runtime.strategyControls.system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(
    JSON.stringify(f.store.require('taskStrategyVersion', original.strategyVersionId)),
    before,
  );
});
test('pause cancels a delayed check; resume does not grant submission or change immutable policy', async (t) => {
  const f = monitorFixture(t);
  const row = await start(f, 300);
  await f.runtime.strategyControls.system.tick(context);
  const current = f.runtime.strategyControls.get({ id: row.id }, context);
  const paused = f.runtime.strategyControls.human.pause(
    { id: row.id, expectedRevision: current.revision },
    context,
  );
  f.advance(300000);
  assert.deepEqual(await f.runtime.strategyControls.system.tick(context), []);
  assert.equal(paused.nextCheckAt, null);
  f.runtime.strategyControls.human.resume(
    { id: row.id, expectedRevision: paused.revision },
    context,
  );
  await f.runtime.strategyControls.system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
test('legacy monitor without delay remains byte-compatible and new delay boundaries reject invalid values', async (t) => {
  const f = monitorFixture(t);
  const row = await start(f);
  assert.equal(Object.hasOwn(row, 'checkDelaySeconds'), false);
  await f.runtime.strategyControls.system.tick(context);
  assert.equal(f.store.list('taskStrategySignal').length, 1);
  const input = {
    strategyVersionId: 'v1',
    mode: 'LOCAL_MONITOR',
    intervalSeconds: 30,
    startDate: '2026-03-05',
    costs: f.costs,
    source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: 's1' },
  };
  for (const delay of [-1, 1.5, 86401, NaN, '300'])
    assert.equal(
      StrategyMonitorStartSchema.safeParse({ ...input, checkDelaySeconds: delay }).success,
      false,
    );
  for (const delay of [0, 300, 86400])
    assert.equal(
      StrategyMonitorStartSchema.parse({ ...input, checkDelaySeconds: delay }).checkDelaySeconds,
      delay,
    );
});
