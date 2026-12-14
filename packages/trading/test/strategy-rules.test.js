import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileStrategyRule } from '../../domain/src/strategy-rules.ts';
import { backtestRules } from '../../domain/src/rule-backtest.ts';
import {
  CompiledRuleSchema,
  RuleBacktestDataSchema,
  STRATEGY_TEMPLATES,
  STRATEGY_TEMPLATE_IDS,
} from '../../contracts/src/strategy-rules.ts';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { resolveConfig } from '../config.js';

const risk = {
  takeProfitFraction: null,
  stopLossFraction: null,
  exitAt: 'SESSION_CLOSE',
  intrabarPolicy: null,
  maxHoldingSessions: null,
  pauseDrawdownFraction: null,
  pauseAction: 'BLOCK_NEW_ENTRIES',
  resume: 'MANUAL',
  earningsExclusionSessions: 0,
};
const schedule = {
  calendar: 'XNYS',
  timezone: 'America/New_York',
  frequency: 'DAILY',
  signalAt: 'SESSION_CLOSE',
  executeAt: 'NEXT_SESSION_OPEN',
};
const base = {
  templateId: 'BREAKOUT_HIGH',
  symbol: 'AAA',
  tradeSymbol: 'AAA',
  direction: 'LONG',
  lookbackSessions: 20,
  positionNotional: 1000,
  maxPositionNotional: 1000,
  schedule,
  risk,
  missingData: 'SKIP',
};
function plan(id, overrides = {}) {
  const specifics = {
    FOUNDER_POSITIVE: { actor: '@example' },
    POLITICIAN_POLICY: { actor: '@example', topic: 'tariff' },
    CEO_BUYBACK: { actor: '@example' },
    INVESTOR_ENDORSEMENT: { actor: '@example' },
    EARNINGS_BEAT: { minimumSurpriseFraction: 0.1 },
    BREAKOUT_HIGH: { lookbackSessions: 20 },
    INVERSE_SMA_BREAKDOWN: { lookbackSessions: 20, tradeSymbol: 'INV' },
    RSI_RECOVERY: { rsiPeriod: 3, rsiThreshold: 30 },
    STAGED_DIP: {
      dropFractions: [0.05, 0.1, 0.15],
      dipReference: 'FIRST_SESSION_CLOSE',
      dipReset: 'NEVER',
    },
  };
  const common = { ...base };
  delete common.lookbackSessions;
  const draft = { ...common, templateId: id, ...specifics[id], ...overrides };
  const compilation = compileStrategyRule(draft, true, 10000, 1);
  assert.deepEqual(compilation.missing, []);
  assert.deepEqual(compilation.violations, []);
  return CompiledRuleSchema.parse(compilation.rule);
}
function dataset(closes, options = {}) {
  const sessions = [];
  let date = new Date('2026-01-02T00:00:00Z');
  while (sessions.length < closes.length) {
    if (![0, 6].includes(date.getUTCDay())) {
      const day = date.toISOString().slice(0, 10);
      sessions.push({ date: day, openAt: `${day}T14:30:00Z`, closeAt: `${day}T21:00:00Z` });
    }
    date = new Date(date.getTime() + 86400000);
  }
  const bars = closes.map((close, index) => ({
    date: sessions[index].date,
    open: options.opens?.[index] ?? close,
    high: Math.max(close, options.opens?.[index] ?? close) + 1,
    low: Math.min(close, options.opens?.[index] ?? close) - 1,
    close,
  }));
  const overrides = { ...options };
  delete overrides.opens;
  return RuleBacktestDataSchema.parse({
    currency: 'USD',
    calendarComplete: true,
    calendar: 'XNYS',
    timezone: 'America/New_York',
    sessions,
    bars: { AAA: bars, INV: bars.map((row) => ({ ...row })) },
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [],
    eventsComplete: true,
    source: 'Synthetic test fixture, not market data',
    asOf: '2026-12-05T23:00:00Z',
    shareMode: 'WHOLE',
    endPosition: 'MARK_TO_MARKET',
    ...overrides,
  });
}
function replay(rule, data, overrides = {}) {
  return backtestRules({
    rule,
    data,
    range: { from: data.sessions[0].date, to: data.sessions.at(-1).date },
    capital: 10000,
    currency: 'USD',
    costBps: 10,
    annualRiskFreeRate: 0,
    periodsPerYear: 252,
    ...overrides,
  });
}
function event(kind, session, overrides = {}) {
  return {
    id: 'e1',
    kind,
    symbol: 'AAA',
    actor: '@example',
    topic: 'tariff',
    occurredAt: session.openAt,
    publishedAt: session.openAt,
    availableAt: session.openAt,
    sourceUrl: 'https://example.com/primary-evidence',
    source: 'Synthetic event fixture',
    verification: 'VERIFIED',
    evidence: 'Explicit test data; not an actual event',
    actual: 2,
    forecast: 1,
    previous: 3,
    openMarket: true,
    eventDate: null,
    ...overrides,
  };
}

test('all thirteen source templates compile only explicit accepted parameters without applying examples or risk defaults', () => {
  assert.equal(STRATEGY_TEMPLATES.length, 13);
  assert.deepEqual(
    STRATEGY_TEMPLATES.map((row) => row.id),
    [...STRATEGY_TEMPLATE_IDS],
  );
  assert.deepEqual(
    STRATEGY_TEMPLATES.reduce(
      (acc, row) => ({ ...acc, [row.category]: (acc[row.category] ?? 0) + 1 }),
      {},
    ),
    { KEY_VOICE: 4, MACRO: 2, COMPANY: 3, TECHNICAL: 4 },
  );
  for (const id of STRATEGY_TEMPLATE_IDS) {
    const rule = plan(id);
    assert.equal(rule.templateId, id);
    assert.equal(rule.risk.pauseDrawdownFraction, null);
    assert.equal(rule.positionNotional, 1000);
    const blank = compileStrategyRule({ templateId: id }, false, undefined, undefined);
    assert.equal(blank.rule, null);
    assert.ok(blank.missing.includes('symbol'));
    assert.ok(blank.missing.includes('acceptance'));
  }
  assert.ok(
    compileStrategyRule(
      { ...base, maxPositionNotional: 5000 },
      true,
      10000,
      0.1,
    ).violations.includes('POSITION_CAP_EXCEEDS_BUDGET_WEIGHT'),
  );
});

test('breakout excludes the signal bar, preserves requested dates and fees and executes next actual session at 09:30', () => {
  const data = dataset([...Array(20).fill(100), 110, 120, 125], {
    opens: [...Array(21).fill(100), 112, 120],
  });
  const rule = plan('BREAKOUT_HIGH', { missingData: 'BLOCK' });
  const range = { from: data.sessions[20].date, to: data.sessions[22].date };
  const result = replay(rule, data, { range, capital: 10000 });
  assert.equal(result.fills.length, 1);
  assert.equal(result.fills[0].executedAt, data.sessions[21].openAt);
  assert.equal(result.fills[0].signalAt, data.sessions[20].closeAt);
  assert.equal(result.fills[0].quantity, 8);
  assert.equal(result.fills[0].price, 112);
  assert.equal(result.fills[0].fee, 0.896);
  assert.ok(Math.abs(result.metrics.finalValue - (10000 - 896 - 0.896 + 8 * 125)) < 1e-8);
  assert.deepEqual(result.range, range);
  const changed = structuredClone(data);
  changed.sessions[21].openAt = changed.sessions[21].openAt.replace('14:30', '14:31');
  assert.throws(() => replay(rule, changed, { range }), { code: 'INVALID_SESSION_OPEN' });
});

test('event templates evaluate actual verified point-in-time predicates, deduplicate and never act before availability', () => {
  const kinds = {
    FOUNDER_POSITIVE: 'FOUNDER_POSITIVE',
    POLITICIAN_POLICY: 'POLITICIAN_POLICY',
    CEO_BUYBACK: 'CEO_BUYBACK',
    INVESTOR_ENDORSEMENT: 'INVESTOR_ENDORSEMENT',
    CPI_BELOW_FORECAST: 'CPI',
    FED_RATE_CUT: 'RATE_DECISION',
    EARNINGS_BEAT: 'EARNINGS',
    INSIDER_BUY: 'INSIDER_BUY',
    ANALYST_UPGRADE: 'ANALYST_UPGRADE',
  };
  for (const [id, kind] of Object.entries(kinds)) {
    const data = dataset([100, 101, 102, 103]);
    const evidence = event(kind, data.sessions[1], {
      ...(kind === 'CPI' ? { actual: 1, forecast: 2 } : {}),
    });
    data.events = [evidence, evidence];
    const result = replay(plan(id), data);
    assert.equal(result.fills.length, 1, id);
    assert.equal(result.fills[0].date, data.sessions[2].date, id);
    assert.equal(result.observations.duplicateEvents, 1);
    data.events = [{ ...evidence, verification: 'UNVERIFIED' }];
    assert.equal(replay(plan(id), data).fills.length, 0);
  }
  const data = dataset([100, 101, 102, 103]);
  data.events = [
    event('CPI', data.sessions[0], {
      actual: 1,
      forecast: 2,
      availableAt: data.sessions[2].openAt,
    }),
  ];
  assert.equal(replay(plan('CPI_BELOW_FORECAST'), data).fills[0].date, data.sessions[3].date);
  data.events.push({ ...data.events[0], actual: 0 });
  assert.throws(() => replay(plan('CPI_BELOW_FORECAST'), data), { code: 'CONFLICTING_EVENT' });
});

test('RSI recovery, inverse ETF SMA cross and up to three dip batches produce different real signals', () => {
  const rsi = replay(plan('RSI_RECOVERY'), dataset([100, 90, 80, 70, 60, 80, 90]));
  assert.equal(rsi.fills.length, 1);
  assert.equal(rsi.fills[0].date, rsi.equityCurve[6].date);
  const inverse = replay(
    plan('INVERSE_SMA_BREAKDOWN', { lookbackSessions: 3 }),
    dataset([100, 100, 100, 90, 80]),
  );
  assert.equal(inverse.fills[0].symbol, 'INV');
  assert.equal(inverse.fills[0].action, 'BUY');
  const dip = replay(
    plan('STAGED_DIP', { maxPositionNotional: 3000 }),
    dataset([100, 94, 89, 84, 80, 60]),
  );
  assert.equal(dip.fills.filter((fill) => fill.positionEffect === 'OPEN').length, 3);
  assert.ok(dip.fills.reduce((sum, fill) => sum + fill.notional, 0) <= 3000);
});

test('intrabar ambiguity is explicit, costs apply to both fills, and drawdown pause cannot automatically resume', () => {
  const data = dataset([100, 110, 100, 100, 100]);
  data.events = [event('ANALYST_UPGRADE', data.sessions[0])];
  data.bars.AAA[1] = { ...data.bars.AAA[1], open: 100, low: 90, high: 115, close: 110 };
  const intradayRisk = {
    ...risk,
    takeProfitFraction: 0.1,
    stopLossFraction: 0.05,
    exitAt: 'INTRADAY',
    intrabarPolicy: 'REJECT_AMBIGUOUS',
  };
  assert.throws(() => replay(plan('ANALYST_UPGRADE', { risk: intradayRisk }), data), {
    code: 'AMBIGUOUS_INTRABAR_EXIT',
  });
  const stopped = replay(
    plan('ANALYST_UPGRADE', {
      risk: { ...intradayRisk, intrabarPolicy: 'STOP_FIRST', pauseDrawdownFraction: 0.001 },
    }),
    data,
  );
  assert.equal(stopped.fills.length, 2);
  assert.equal(stopped.fills[1].price, 95);
  assert.equal(stopped.fills[1].reason, 'INTRABAR_STOP');
  assert.ok(Math.abs(stopped.metrics.totalFees - 1.95) < 1e-10);
  assert.equal(stopped.paused, true);
  assert.equal(stopped.equityCurve.at(-1).paused, true);
});

test('historical coverage, known earnings exclusions, missing borrow and currency mismatch fail explicitly', () => {
  const data = dataset([100, 110, 120, 130]);
  const rule = plan('ANALYST_UPGRADE', { risk: { ...risk, earningsExclusionSessions: 1 } });
  data.events = [
    event('ANALYST_UPGRADE', data.sessions[0]),
    event('EARNINGS_CALENDAR', data.sessions[0], {
      id: 'earnings',
      eventDate: data.sessions[1].date,
    }),
  ];
  const result = replay(rule, data);
  assert.equal(result.fills.length, 0);
  assert.ok(result.signals.some((row) => row.reason === 'KNOWN_EARNINGS_EXCLUSION'));
  assert.throws(() => replay(rule, { ...data, eventsComplete: false }), {
    code: 'INCOMPLETE_EVENT_HISTORY',
  });
  assert.throws(() => replay(rule, { ...data, currency: 'EUR' }), { code: 'CURRENCY_MISMATCH' });
  assert.throws(() => replay(rule, { ...data, calendarComplete: false }), {
    code: 'INCOMPLETE_CALENDAR',
  });
  assert.ok(
    compileStrategyRule({ ...base, direction: 'SHORT' }, true, 10000, 1).missing.includes('short'),
  );
  const short = plan('POLITICIAN_POLICY', {
    direction: 'SHORT',
    short: { annualBorrowRate: 0.05, initialMarginFraction: 0.5, maintenanceMarginFraction: 0.3 },
  });
  data.events = [event('POLITICIAN_POLICY', data.sessions[0])];
  const shortResult = replay(short, data);
  assert.equal(shortResult.fills[0].action, 'SELL');
  assert.ok(shortResult.metrics.borrowCosts > 0);
});

function runtimeFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'rule-strategy-'));
  const store = new TradingStore(join(dir, 'state.sqlite'));
  const runtime = createTaskRuntime({
    store,
    limits: resolveConfig().limits,
    now: () => Date.parse('2026-12-06T00:00:00Z'),
  });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { runtime, store };
}
const context = { allowedScopes: ['portfolio', 'compute', 'researchWrite'] };
const answers = {
  name: 'Explicit breakout',
  objective: 'Research fixed entry rules',
  budget: 10000,
  currency: 'USD',
  riskTolerance: 'MODERATE',
  horizonMonths: 12,
  maxPositionWeight: 0.1,
  rulePlan: base,
};
const sources = Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER']));

test('task preview does not save, proposals stay inactive and accepted rule versions backtest and archive exact data', async (t) => {
  const { runtime, store } = runtimeFixture(t);
  const proposal = await runtime.tasks.design_strategy(
    { intent: 'Research breakout', answers },
    context,
  );
  assert.equal(proposal.status, 'NEEDS_INPUT');
  assert.equal(proposal.data.strategy.fields.compiledRule, null);
  assert.equal(store.list('taskStrategyVersion').length, 0);
  const saved = await runtime.tasks.design_strategy(
    {
      intent: 'Use these exact accepted values',
      answers,
      parameterSources: sources,
      previewOnly: false,
    },
    context,
  );
  assert.equal(saved.data.strategy.status, 'READY');
  assert.equal(saved.data.strategy.running, false);
  const versionId = saved.data.strategy.id;
  const data = dataset([...Array(20).fill(100), 110, 120, 125]);
  const range = { from: data.sessions[20].date, to: data.sessions[22].date };
  const run = await runtime.tasks.backtest_strategy(
    {
      strategyVersionId: versionId,
      ruleData: data,
      range,
      capital: 10000,
      costs: { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 },
      saveRun: true,
    },
    context,
  );
  assert.equal(run.data.executed, true);
  assert.equal(run.data.runSaved, true);
  const archived = runtime.library.backtests.get({ id: run.data.runId }, context);
  assert.deepEqual(archived.input.ruleData, data);
  assert.deepEqual(archived.input.requested.range, range);
  assert.equal(archived.strategyVersionId, versionId);
  assert.equal(archived.dataAuthority, 'USER_SUPPLIED_RULE_DATA');
  const edited = await runtime.tasks.design_strategy(
    {
      intent: 'Use 500 per entry',
      strategyId: saved.data.strategy.strategyId,
      expectedVersion: 1,
      answers: { rulePlan: { positionNotional: 500 } },
      parameterSources: { rulePlan: 'USER' },
      previewOnly: false,
    },
    context,
  );
  assert.equal(edited.data.strategy.version, 2);
  assert.equal(edited.data.strategy.fields.compiledRule.positionNotional, 500);
  assert.equal(
    runtime.library.backtests.get({ id: run.data.runId }, context).input.rule.positionNotional,
    1000,
  );
  assert.equal(store.list('tradeIntent').length, 0);
});

test('rule task refuses silent allocation, missing data, extra free-text predicates and unaccepted changed budget', async (t) => {
  const { runtime } = runtimeFixture(t);
  const saved = await runtime.tasks.design_strategy(
    { intent: 'Exact rule', answers, parameterSources: sources, previewOnly: false },
    context,
  );
  const missing = await runtime.tasks.backtest_strategy(
    { strategyVersionId: saved.data.strategy.id },
    context,
  );
  assert.equal(missing.data.executed, false);
  assert.ok(missing.missing.some((item) => item.field === 'backtest.ruleData'));
  const conflict = await runtime.tasks.backtest_strategy(
    { strategyVersionId: saved.data.strategy.id, weights: { AAA: 1 } },
    context,
  );
  assert.equal(conflict.status, 'BLOCKED');
  const textRule = await runtime.tasks.design_strategy(
    {
      intent: 'Do not drop this extra condition',
      answers: { ...answers, entryRule: 'Only when volume doubles' },
      parameterSources: { ...sources, entryRule: 'USER' },
    },
    context,
  );
  assert.equal(textRule.data.strategy.fields.compiledRule, null);
  assert.ok(textRule.data.violations.includes('FREE_TEXT_RULE_REQUIRES_STRUCTURED_TRANSLATION'));
  const edit = await runtime.tasks.design_strategy(
    {
      intent: 'Proposed budget',
      strategyId: saved.data.strategy.strategyId,
      expectedVersion: 1,
      answers: { budget: 20000 },
      previewOnly: false,
    },
    context,
  );
  assert.equal(edit.data.strategy.fields.compiledRule, null);
  assert.equal(edit.data.strategy.status, 'NEEDS_INPUT');
});

test('inapplicable template parameters are rejected and future bars cannot change earlier signals or fills', () => {
  const unused = compileStrategyRule({ ...base, actor: '@ignored' }, true, 10000, 1);
  assert.ok(unused.violations.includes('UNUSED_RULE_PARAMETER:actor'));
  assert.equal(unused.rule, null);
  const data = dataset([...Array(20).fill(100), 110, 112, 115, 120]);
  const range = { from: data.sessions[20].date, to: data.sessions[22].date };
  const original = replay(plan('BREAKOUT_HIGH'), data, { range });
  const changed = structuredClone(data);
  changed.bars.AAA[23] = {
    date: changed.sessions[23].date,
    open: 10000,
    high: 10001,
    low: 9999,
    close: 10000,
  };
  const repeated = replay(plan('BREAKOUT_HIGH'), changed, { range });
  assert.deepEqual(repeated.fills, original.fills);
  assert.deepEqual(repeated.equityCurve, original.equityCurve);
  assert.deepEqual(repeated.signals, original.signals);
});

test('benchmark uses the same explicit fees and terminal policy while OHLC exits expose time uncertainty', () => {
  const data = dataset([100, 100, 100], { endPosition: 'LIQUIDATE_AT_LAST_CLOSE' });
  data.events = [event('ANALYST_UPGRADE', data.sessions[0])];
  const result = replay(plan('ANALYST_UPGRADE'), data, { benchmark: 'AAA', costBps: 100 });
  assert.ok(Math.abs(result.benchmarkCurve.at(-1).value - (10000 - 99 * 100 * 0.01 * 2)) < 1e-8);
  const intraday = dataset([100, 110, 100]);
  intraday.events = [event('ANALYST_UPGRADE', intraday.sessions[0])];
  intraday.bars.AAA[1] = { ...intraday.bars.AAA[1], open: 100, low: 94, high: 111 };
  const stopped = replay(
    plan('ANALYST_UPGRADE', {
      risk: { ...risk, exitAt: 'INTRADAY', stopLossFraction: 0.05, intrabarPolicy: 'STOP_FIRST' },
    }),
    intraday,
  );
  assert.equal(stopped.fills[1].executedAt, null);
  assert.deepEqual(stopped.fills[1].executionWindow, {
    from: intraday.sessions[1].openAt,
    to: intraday.sessions[1].closeAt,
  });
});

test('template change replaces incompatible old trigger fields and a canceled replay cannot archive', async (t) => {
  const { runtime, store } = runtimeFixture(t);
  const saved = await runtime.tasks.design_strategy(
    { intent: 'Exact breakout', answers, parameterSources: sources, previewOnly: false },
    context,
  );
  const replacement = { ...base, templateId: 'ANALYST_UPGRADE' };
  delete replacement.lookbackSessions;
  const edited = await runtime.tasks.design_strategy(
    {
      intent: 'Change to verified analyst upgrades',
      strategyId: saved.data.strategy.strategyId,
      expectedVersion: 1,
      answers: { rulePlan: replacement },
      parameterSources: { rulePlan: 'USER' },
      previewOnly: false,
    },
    context,
  );
  assert.equal(edited.data.strategy.fields.compiledRule.templateId, 'ANALYST_UPGRADE');
  assert.equal(edited.data.strategy.fields.compiledRule.lookbackSessions, undefined);
  const data = dataset([...Array(20).fill(100), 110, 120, 125]);
  let checks = 0;
  const controller = new AbortController();
  await assert.rejects(
    runtime.tasks.backtest_strategy(
      {
        strategyVersionId: saved.data.strategy.id,
        ruleData: data,
        range: { from: data.sessions[20].date, to: data.sessions[22].date },
        costs: { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 },
        saveRun: true,
      },
      {
        ...context,
        signal: controller.signal,
        assertCurrent() {
          checks++;
          if (checks > 5) {
            controller.abort(new DOMException('Superseded', 'AbortError'));
            controller.signal.throwIfAborted();
          }
        },
      },
    ),
    { name: 'AbortError' },
  );
  assert.equal(store.list('taskBacktestRun').length, 0);
});

test('regular-session timestamps enforce exact seconds and handle DST, half-days and weekends explicitly', () => {
  const rule = plan('ANALYST_UPGRADE');
  const data = dataset([100, 101, 102]);
  const replaceSessions = (rows) => {
    const copy = structuredClone(data);
    copy.sessions = rows;
    for (const symbol of Object.keys(copy.bars))
      copy.bars[symbol] = copy.bars[symbol].map((bar, index) => ({
        ...bar,
        date: rows[index].date,
      }));
    return copy;
  };
  const dst = replaceSessions([
    { date: '2026-03-06', openAt: '2026-03-06T14:30:00Z', closeAt: '2026-03-06T21:00:00Z' },
    { date: '2026-03-09', openAt: '2026-03-09T13:30:00Z', closeAt: '2026-03-09T20:00:00Z' },
    { date: '2026-03-10', openAt: '2026-03-10T13:30:00Z', closeAt: '2026-03-10T20:00:00Z' },
  ]);
  dst.events = [event('ANALYST_UPGRADE', dst.sessions[0])];
  assert.equal(replay(rule, dst).fills[0].executedAt, '2026-03-09T13:30:00Z');
  const halfDay = replaceSessions([
    { date: '2026-11-25', openAt: '2026-11-25T14:30:00Z', closeAt: '2026-11-25T21:00:00Z' },
    { date: '2026-11-27', openAt: '2026-11-27T14:30:00Z', closeAt: '2026-11-27T18:00:00Z' },
    { date: '2026-11-30', openAt: '2026-11-30T14:30:00Z', closeAt: '2026-11-30T21:00:00Z' },
  ]);
  halfDay.events = [event('ANALYST_UPGRADE', halfDay.sessions[1])];
  assert.equal(replay(rule, halfDay).fills[0].signalAt, '2026-11-27T18:00:00Z');
  for (const [field, code] of [
    ['openAt', 'INVALID_SESSION_OPEN'],
    ['closeAt', 'INVALID_SESSION_CLOSE'],
  ]) {
    const invalid = structuredClone(data);
    invalid.sessions[0][field] = invalid.sessions[0][field].replace(':00Z', ':59Z');
    assert.throws(() => replay(rule, invalid), { code });
  }
  const weekend = replaceSessions([
    { date: '2026-01-03', openAt: '2026-01-03T14:30:00Z', closeAt: '2026-01-03T21:00:00Z' },
    data.sessions[1],
    data.sessions[2],
  ]);
  assert.throws(() => replay(rule, weekend), { code: 'INVALID_SESSION_DAY' });
});

test('earnings surprise uses absolute negative forecast and exclusions are anchored to intended next-open entry', () => {
  const data = dataset([100, 101, 102, 103]);
  data.events = [event('EARNINGS', data.sessions[0], { actual: -0.5, forecast: -1 })];
  assert.equal(replay(plan('EARNINGS_BEAT'), data).fills.length, 1);
  data.events = [{ ...data.events[0], actual: -1.5 }];
  assert.equal(replay(plan('EARNINGS_BEAT'), data).fills.length, 0);
  const rule = plan('ANALYST_UPGRADE', { risk: { ...risk, earningsExclusionSessions: 1 } });
  data.events = [
    event('ANALYST_UPGRADE', data.sessions[0]),
    event('EARNINGS_CALENDAR', data.sessions[0], {
      id: 'calendar',
      eventDate: data.sessions[2].date,
    }),
  ];
  assert.equal(replay(rule, data).fills.length, 0);
  data.events[1].eventDate = data.sessions[3].date;
  assert.equal(replay(rule, data).fills.length, 1);
});

test('short borrow accrues only while held and a maintenance deficit schedules a single next-open cover', () => {
  const data = dataset([100, 200, 210, 220], { opens: [100, 100, 210, 220] });
  data.events = [event('POLITICIAN_POLICY', data.sessions[0])];
  const rule = plan('POLITICIAN_POLICY', {
    direction: 'SHORT',
    short: { annualBorrowRate: 0.05, initialMarginFraction: 0.5, maintenanceMarginFraction: 0.3 },
  });
  const result = replay(rule, data, { capital: 1000, costBps: 0 });
  assert.equal(result.fills.length, 2);
  assert.equal(result.fills[0].action, 'SELL');
  assert.equal(result.fills[1].action, 'BUY');
  assert.equal(result.fills[1].reason, 'MARGIN_DEFICIT_NEXT_OPEN');
  assert.equal(result.fills[1].executedAt, data.sessions[2].openAt);
  assert.ok(Math.abs(result.metrics.borrowCosts - (10 * 210 * 0.05) / 365) < 1e-10);
  assert.equal(result.paused, true);
  assert.equal(result.metrics.sharpe, null);
});

test('pure rule boundary rejects invalid dates, empty sessions, nonfinite prices and unsupported schedule values', () => {
  const rule = plan('ANALYST_UPGRADE');
  const data = dataset([100, 101, 102]);
  assert.throws(() => replay(rule, data, { range: { from: '2026-02-30', to: '2026-03-03' } }), {
    code: 'INVALID_RANGE',
  });
  assert.throws(
    () =>
      backtestRules({
        rule,
        data: { ...data, sessions: [] },
        range: { from: '2026-01-02', to: '2026-01-08' },
        capital: 10000,
        currency: 'USD',
        costBps: 0,
        annualRiskFreeRate: 0,
        periodsPerYear: 252,
      }),
    { code: 'INSUFFICIENT_SESSIONS' },
  );
  assert.throws(
    () => replay({ ...rule, schedule: { ...rule.schedule, frequency: 'WEEKLY' } }, data),
    { code: 'INVALID_COMPILED_RULE' },
  );
  const invalid = structuredClone(data);
  invalid.bars.AAA[0].close = Infinity;
  assert.throws(() => replay(rule, invalid), { code: 'INVALID_HISTORY' });
  assert.throws(() => replay({ ...rule, direction: 'UNSUPPORTED' }, data), {
    code: 'INVALID_COMPILED_RULE',
  });
});
