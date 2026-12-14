import type { RuleSchedule } from './strategy-rules.ts';
import { compileStrategyRule } from './strategy-rules.ts';
import type { CompiledRule, RuleBacktestData, RuleBar, RuleEvent } from './strategy-rules.ts';

export interface RuleBacktestInput {
  rule: CompiledRule;
  data: RuleBacktestData;
  range: { from: string; to: string };
  capital: number;
  currency: string;
  costBps: number;
  annualRiskFreeRate: number;
  periodsPerYear: number;
  benchmark?: string;
  /** Explicit human lifecycle events; never inferred or automatically scheduled. */
  manualResumeAt?: readonly string[];
}
interface Fill {
  date: string;
  executedAt: string | null;
  signalAt: string;
  action: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'CLOSE';
  symbol: string;
  quantity: number;
  price: number;
  notional: number;
  fee: number;
  reason: string;
  eventIds: string[];
  executionWindow?: { from: string; to: string };
}
interface EquityPoint {
  date: string;
  value: number;
  cash: number;
  quantity: number;
  drawdown: number;
  paused: boolean;
}
interface Signal {
  date: string;
  at: string;
  action: 'ENTER' | 'EXIT' | 'PAUSE' | 'BLOCK' | 'RESUME';
  reason: string;
  eventIds: string[];
}
interface Pending {
  action: 'ENTER' | 'EXIT';
  signalAt: string;
  reason: string;
  eventIds: string[];
  batches: number;
}
export class RuleBacktestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'RuleBacktestError';
    this.code = code;
  }
}
function demand(value: unknown, code: string, message: string): asserts value {
  if (!value) throw new RuleBacktestError(code, message);
}
function finite(value: number, label: string): number {
  demand(Number.isFinite(value), 'NONFINITE_RESULT', `${label} is not finite`);
  return value;
}
function rsi(closes: number[], period: number): (number | null)[] {
  const result: (number | null)[] = closes.map(() => null);
  let gain = 0;
  let loss = 0;
  for (let index = 1; index < closes.length; index++) {
    const change = closes[index]! - closes[index - 1]!;
    if (index <= period) {
      gain += Math.max(0, change) / period;
      loss += Math.max(0, -change) / period;
    } else {
      gain = (gain * (period - 1) + Math.max(0, change)) / period;
      loss = (loss * (period - 1) + Math.max(0, -change)) / period;
    }
    if (index >= period)
      result[index] = loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
  }
  return result;
}
function eventMatches(rule: CompiledRule, event: RuleEvent): boolean {
  if (event.verification !== 'VERIFIED') return false;
  switch (rule.templateId) {
    case 'FOUNDER_POSITIVE':
    case 'CEO_BUYBACK':
    case 'INVESTOR_ENDORSEMENT':
      return (
        event.kind === rule.templateId && event.symbol === rule.symbol && event.actor === rule.actor
      );
    case 'POLITICIAN_POLICY':
      return (
        event.kind === rule.templateId &&
        event.actor === rule.actor &&
        event.topic === rule.topic &&
        event.symbol === rule.symbol
      );
    case 'CPI_BELOW_FORECAST':
      return (
        event.kind === 'CPI' &&
        event.actual !== null &&
        event.forecast !== null &&
        event.actual < event.forecast
      );
    case 'FED_RATE_CUT':
      return (
        event.kind === 'RATE_DECISION' &&
        event.actual !== null &&
        event.previous !== null &&
        event.actual < event.previous
      );
    case 'EARNINGS_BEAT':
      return (
        event.kind === 'EARNINGS' &&
        event.symbol === rule.symbol &&
        event.actual !== null &&
        event.forecast !== null &&
        event.forecast !== 0 &&
        (event.actual - event.forecast) / Math.abs(event.forecast) >
          (rule.minimumSurpriseFraction ?? Infinity)
      );
    case 'INSIDER_BUY':
      return (
        event.kind === 'INSIDER_BUY' && event.symbol === rule.symbol && event.openMarket === true
      );
    case 'ANALYST_UPGRADE':
      return event.kind === 'ANALYST_UPGRADE' && event.symbol === rule.symbol;
    case 'BREAKOUT_HIGH':
    case 'RSI_RECOVERY':
    case 'INVERSE_SMA_BREAKDOWN':
    case 'STAGED_DIP':
      return false;
  }
}
function localClock(timestamp: string): {
  date: string;
  hour: string;
  minute: string;
  second: string;
} {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(timestamp));
  const part = (type: string): string => parts.find((row) => row.type === type)?.value ?? '';
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    hour: part('hour'),
    minute: part('minute'),
    second: part('second'),
  };
}

/** Deterministic, single-instrument rule replay. It has no broker, model or persistent capabilities. */
export function backtestRules(
  input: RuleBacktestInput,
  check: () => void = () => {},
): RuleBacktestReport {
  const { rule, data, range, capital } = input;
  const resumeEvents = [...(input.manualResumeAt ?? [])].sort();
  demand(
    resumeEvents.every((value) => Number.isFinite(Date.parse(value))),
    'INVALID_RESUME_TIME',
    'Manual resume events need explicit timestamps.',
  );
  let resumeCursor = 0;
  const realDate = (value: string): boolean =>
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
  demand(
    realDate(range.from) && realDate(range.to) && range.from <= range.to,
    'INVALID_RANGE',
    'The requested range needs ordered real dates.',
  );
  const compiled = compileStrategyRule(rule, true, Math.max(capital, rule.maxPositionNotional), 1);
  demand(
    compiled.rule !== null && !compiled.violations.length,
    'INVALID_COMPILED_RULE',
    'Rule invariants must hold at the pure domain boundary.',
  );
  demand(
    Number.isFinite(input.annualRiskFreeRate) &&
      Number.isSafeInteger(input.periodsPerYear) &&
      input.periodsPerYear > 0 &&
      input.periodsPerYear <= 366,
    'INVALID_METRIC_PARAMETERS',
    'Explicit finite annualization parameters are required.',
  );
  demand(
    Array.isArray(data.sessions) && data.sessions.length >= 2 && Array.isArray(data.events),
    'INSUFFICIENT_SESSIONS',
    'A replay needs at least two actual sessions and an explicit event collection.',
  );

  demand(
    data.currency === input.currency,
    'CURRENCY_MISMATCH',
    'History, capital and strategy currency must match; no implicit FX.',
  );
  demand(
    data.calendarComplete,
    'INCOMPLETE_CALENDAR',
    'An explicit complete calendar over the supplied observation window is required.',
  );
  demand(
    rule.accepted && rule.mode === 'RESEARCH_ONLY',
    'UNACCEPTED_RULE',
    'Rule parameters must be explicitly accepted.',
  );
  demand(
    capital > 0 && Number.isFinite(capital) && input.costBps >= 0 && input.costBps <= 10000,
    'INVALID_CAPITAL_COST',
    'Explicit capital and one-way costs are required.',
  );
  demand(
    data.calendar === rule.schedule.calendar && data.timezone === rule.schedule.timezone,
    'CALENDAR_MISMATCH',
    'Calendar and timezone must match the compiled rule.',
  );
  demand(
    rule.schedule.signalAt === 'SESSION_CLOSE' &&
      ['NEXT_SESSION_OPEN', 'NEXT_SESSION_CLOSE'].includes(rule.schedule.executeAt),
    'UNSUPPORTED_SCHEDULE',
    'Only explicit close signals and next-session open/close entry timing are supported.',
  );
  demand(
    data.sessions.every(
      (session, index) =>
        realDate(session.date) &&
        session.date > (data.sessions[index - 1]?.date ?? '') &&
        Date.parse(session.openAt) < Date.parse(session.closeAt) &&
        Date.parse(session.closeAt) <= Date.parse(data.asOf),
    ),
    'INVALID_SESSIONS',
    'Sessions must be unique, ordered, completed and timestamped.',
  );
  for (const session of data.sessions) {
    const open = localClock(session.openAt);
    const close = localClock(session.closeAt);
    demand(
      open.date === session.date &&
        close.date === session.date &&
        open.hour === '09' &&
        open.minute === '30' &&
        open.second === '00' &&
        new Date(session.openAt).getMilliseconds() === 0,
      'INVALID_SESSION_OPEN',
      'US regular sessions must use the supplied 09:30 open, never an implicit 09:31.',
    );
    demand(
      ['13:00', '16:00'].includes(`${close.hour}:${close.minute}`) &&
        close.second === '00' &&
        new Date(session.closeAt).getMilliseconds() === 0,
      'INVALID_SESSION_CLOSE',
      'Explicit regular or half-day close is required.',
    );
    demand(
      ![0, 6].includes(new Date(`${session.date}T12:00:00Z`).getUTCDay()),
      'INVALID_SESSION_DAY',
      'Weekend is not a regular US trading session.',
    );
  }
  const selected = data.sessions.filter(
    (session) => session.date >= range.from && session.date <= range.to,
  );
  demand(
    selected.length >= 2,
    'INSUFFICIENT_SESSIONS',
    'Requested range needs at least two explicit sessions.',
  );
  const symbols = [
    ...new Set([rule.symbol, rule.tradeSymbol, ...(input.benchmark ? [input.benchmark] : [])]),
  ];
  const maps = new Map<string, Map<string, RuleBar>>();
  for (const symbol of symbols) {
    const bars = data.bars[symbol];
    demand(bars && bars.length >= 2, 'MISSING_HISTORY', `Missing OHLC history for ${symbol}.`);
    demand(
      bars.every(
        (bar, index) =>
          realDate(bar.date) &&
          [bar.open, bar.high, bar.low, bar.close].every(
            (value) => Number.isFinite(value) && value > 0,
          ) &&
          bar.date > (bars[index - 1]?.date ?? '') &&
          bar.low > 0 &&
          bar.high >= Math.max(bar.open, bar.close) &&
          bar.low <= Math.min(bar.open, bar.close),
      ),
      'INVALID_HISTORY',
      `History for ${symbol} must be ordered, unique and consistent.`,
    );
    const map = new Map(bars.map((bar) => [bar.date, bar]));
    demand(
      data.sessions.every((session) => map.has(session.date)),
      'MISSING_HISTORY',
      `Every supplied session requires ${symbol} OHLC; missing prices cannot be forward-filled.`,
    );
    maps.set(symbol, map);
  }
  const events = new Map<string, RuleEvent>();
  for (const event of data.events) {
    check();
    demand(
      [event.occurredAt, event.publishedAt, event.availableAt].every((value) =>
        Number.isFinite(Date.parse(value)),
      ) &&
        [event.actual, event.forecast, event.previous].every(
          (value) => value === null || Number.isFinite(value),
        ),
      'INVALID_EVENT',
      'Event timestamps and numeric observations must be valid.',
    );
    const previous = events.get(event.id);
    demand(
      !previous || JSON.stringify(previous) === JSON.stringify(event),
      'CONFLICTING_EVENT',
      'One stable event ID cannot identify different content.',
    );
    demand(
      Date.parse(event.availableAt) >= Date.parse(event.publishedAt) &&
        (event.kind === 'EARNINGS_CALENDAR' ||
          Date.parse(event.publishedAt) >= Date.parse(event.occurredAt)),
      'INVALID_EVENT_TIME',
      'An event cannot become known before publication or occurrence.',
    );
    events.set(event.id, event);
  }
  const technical = [
    'BREAKOUT_HIGH',
    'RSI_RECOVERY',
    'INVERSE_SMA_BREAKDOWN',
    'STAGED_DIP',
  ].includes(rule.templateId);
  demand(
    technical || data.eventsComplete,
    'INCOMPLETE_EVENT_HISTORY',
    'Event strategies require explicit complete historical event coverage.',
  );
  demand(
    rule.risk.earningsExclusionSessions === 0 || data.eventsComplete,
    'MISSING_EARNINGS_CALENDAR',
    'Earnings exclusion needs a complete point-in-time earnings calendar.',
  );
  const signalBars = data.sessions.map((session) => maps.get(rule.symbol)!.get(session.date)!);
  const rsiSeries = rule.rsiPeriod
    ? rsi(
        signalBars.map((bar) => bar.close),
        rule.rsiPeriod,
      )
    : [];
  const fills: Fill[] = [];
  const signals: Signal[] = [];
  const equityCurve: EquityPoint[] = [];
  const eventTimeline = [...events.values()].sort(
    (left, right) => Date.parse(left.availableAt) - Date.parse(right.availableAt),
  );
  const knownCalendar: RuleEvent[] = [];
  let eventCursor = 0;
  let cash = capital;
  let quantity = 0;
  let entryPrice = 0;
  let openedIndex = 0;
  let peak = capital;
  let riskPeak = capital;
  let paused = false;
  let pending: Pending | null = null;
  let batches = 0;
  let reference: number | null = null;
  let totalFees = 0;
  let borrowCosts = 0;
  const direction = rule.direction === 'LONG' ? 1 : -1;
  const feeRate = input.costBps / 10000;
  const realizedTrades: { date: string; pnl: number }[] = [];
  let entryCosts = 0;
  function mark(price: number): number {
    return finite(cash + quantity * price, 'equity');
  }
  function exit(
    price: number,
    date: string,
    executedAt: string | null,
    signalAt: string,
    reason: string,
    executionWindow?: { from: string; to: string },
  ): void {
    if (!quantity) return;
    const size = Math.abs(quantity);
    const fee = size * price * feeRate;
    const pnl = quantity * (price - entryPrice) - fee - entryCosts;
    cash += quantity * price - fee;
    totalFees += fee;
    fills.push({
      date,
      executedAt,
      signalAt,
      action: quantity > 0 ? 'SELL' : 'BUY',
      positionEffect: 'CLOSE',
      symbol: rule.tradeSymbol,
      quantity: size,
      price,
      notional: size * price,
      fee,
      reason,
      eventIds: [],
      ...(executionWindow ? { executionWindow } : {}),
    });
    realizedTrades.push({ date, pnl });
    quantity = 0;
    entryPrice = 0;
    entryCosts = 0;
    if (rule.templateId === 'STAGED_DIP' && rule.dipReset === 'AFTER_EXIT') {
      batches = 0;
      reference = null;
    }
  }
  function applyPending(
    planned: Pending | null,
    executionPrice: number,
    executionAt: string,
    date: string,
    index: number,
  ): void {
    if (planned?.action === 'EXIT')
      exit(executionPrice, date, executionAt, planned.signalAt, planned.reason);
    if (planned?.action === 'ENTER' && !paused) {
      const equity = mark(executionPrice);
      const existingNotional = Math.abs(quantity) * executionPrice;
      const limit = Math.max(0, rule.maxPositionNotional - existingNotional);
      let notional = Math.min(rule.positionNotional * planned.batches, limit);
      if (direction > 0) notional = Math.min(notional, cash / (1 + feeRate));
      else {
        demand(
          rule.short,
          'MISSING_BORROW_PARAMETERS',
          'Short simulation needs explicit borrow and margin parameters.',
        );
        notional = Math.min(
          notional,
          Math.max(0, equity / (rule.short.initialMarginFraction + feeRate) - existingNotional),
        );
      }
      const size =
        data.shareMode === 'WHOLE'
          ? Math.floor(notional / executionPrice)
          : notional / executionPrice;
      if (size > 0 && equity > 0) {
        const filledNotional = size * executionPrice;
        const fee = filledNotional * feeRate;
        const previousSize = Math.abs(quantity);
        entryPrice = (entryPrice * previousSize + filledNotional) / (previousSize + size);
        quantity += direction * size;
        cash -= direction * filledNotional + fee;
        entryCosts += fee;
        totalFees += fee;
        if (previousSize === 0) openedIndex = index;
        fills.push({
          date: date,
          executedAt: executionAt,
          signalAt: planned.signalAt,
          action: direction > 0 ? 'BUY' : 'SELL',
          positionEffect: 'OPEN',
          symbol: rule.tradeSymbol,
          quantity: size,
          price: executionPrice,
          notional: filledNotional,
          fee,
          reason: planned.reason,
          eventIds: planned.eventIds,
        });
        if (rule.templateId === 'STAGED_DIP') batches += planned.batches;
      } else
        signals.push({
          date: date,
          at: executionAt,
          action: 'BLOCK',
          reason: 'CAPITAL_OR_POSITION_LIMIT',
          eventIds: planned.eventIds,
        });
    }
  }
  for (let index = 0; index < data.sessions.length; index++) {
    check();
    const session = data.sessions[index]!;
    if (session.date < range.from || session.date > range.to) continue;
    const bar = maps.get(rule.tradeSymbol)!.get(session.date)!;
    const signalBar = signalBars[index]!;
    while (
      resumeCursor < resumeEvents.length &&
      Date.parse(resumeEvents[resumeCursor]!) <= Date.parse(session.openAt)
    ) {
      const resumedAt = resumeEvents[resumeCursor++]!;
      if (paused) {
        paused = false;
        riskPeak = mark(bar.open);
        signals.push({
          date: session.date,
          at: resumedAt,
          action: 'RESUME',
          reason: 'EXPLICIT_HUMAN_RESUME_AT_NEXT_SESSION',
          eventIds: [],
        });
      }
    }

    if (quantity < 0 && rule.short) {
      const previous = data.sessions[index - 1];
      const days = previous
        ? (Date.parse(session.openAt) - Date.parse(previous.openAt)) / 86_400_000
        : 0;
      const cost =
        (Math.abs(quantity) * bar.open * rule.short.annualBorrowRate * Math.max(0, days)) / 365;
      cash -= cost;
      borrowCosts += cost;
      entryCosts += cost;
    }
    const closeEntry =
      pending?.action === 'ENTER' && rule.schedule.executeAt === 'NEXT_SESSION_CLOSE'
        ? pending
        : null;
    if (!closeEntry) applyPending(pending, bar.open, session.openAt, session.date, index);
    pending = null;
    const quantityBeforeIntraday = quantity;
    if (quantity && rule.risk.exitAt === 'INTRADAY') {
      const stop =
        rule.risk.stopLossFraction === null
          ? null
          : entryPrice * (1 - direction * rule.risk.stopLossFraction);
      const take =
        rule.risk.takeProfitFraction === null
          ? null
          : entryPrice * (1 + direction * rule.risk.takeProfitFraction);
      const stopHit = stop !== null && (direction > 0 ? bar.low <= stop : bar.high >= stop);
      const takeHit = take !== null && (direction > 0 ? bar.high >= take : bar.low <= take);
      if (stopHit && takeHit)
        demand(
          rule.risk.intrabarPolicy !== 'REJECT_AMBIGUOUS',
          'AMBIGUOUS_INTRABAR_EXIT',
          'Both thresholds occurred in one bar; ordering is unknown under the selected policy.',
        );
      if (stopHit || takeHit) {
        const useStop = stopHit && (!takeHit || rule.risk.intrabarPolicy === 'STOP_FIRST');
        const trigger = useStop ? stop! : take!;
        const price = useStop
          ? direction > 0
            ? Math.min(bar.open, trigger)
            : Math.max(bar.open, trigger)
          : direction > 0
            ? Math.max(bar.open, trigger)
            : Math.min(bar.open, trigger);
        exit(
          price,
          session.date,
          null,
          session.openAt,
          useStop ? 'INTRABAR_STOP' : 'INTRABAR_TAKE_PROFIT',
          { from: session.openAt, to: session.closeAt },
        );
      }
    }
    if (closeEntry) {
      if (quantityBeforeIntraday && !quantity) {
        signals.push({
          date: session.date,
          at: session.closeAt,
          action: 'BLOCK',
          reason: 'PRIOR_POSITION_EXITED_BEFORE_CLOSE_ENTRY',
          eventIds: closeEntry.eventIds,
        });
      } else applyPending(closeEntry, bar.close, session.closeAt, session.date, index);
    }
    const equity = mark(bar.close);
    peak = Math.max(peak, equity);
    riskPeak = Math.max(riskPeak, equity);
    const riskDrawdown = riskPeak > 0 ? Math.max(0, 1 - equity / riskPeak) : 1;
    const drawdown = peak > 0 ? Math.max(0, 1 - equity / peak) : 1;
    if (
      rule.risk.pauseDrawdownFraction !== null &&
      riskDrawdown >= rule.risk.pauseDrawdownFraction &&
      !paused
    ) {
      paused = true;
      signals.push({
        date: session.date,
        at: session.closeAt,
        action: 'PAUSE',
        reason: 'DRAWDOWN_LIMIT_MANUAL_RESUME_REQUIRED',
        eventIds: [],
      });
      if (rule.risk.pauseAction === 'EXIT_NEXT_OPEN' && quantity)
        pending = {
          action: 'EXIT',
          signalAt: session.closeAt,
          reason: 'DRAWDOWN_EXIT',
          eventIds: [],
          batches: 0,
        };
    }
    if (
      quantity < 0 &&
      rule.short &&
      equity < Math.abs(quantity) * bar.close * rule.short.maintenanceMarginFraction
    ) {
      paused = true;
      pending = {
        action: 'EXIT',
        signalAt: session.closeAt,
        reason: 'MARGIN_DEFICIT_NEXT_OPEN',
        eventIds: [],
        batches: 0,
      };
    }
    if (quantity) {
      const move = direction * (bar.close / entryPrice - 1);
      const riskExit =
        rule.risk.exitAt === 'SESSION_CLOSE' &&
        ((rule.risk.stopLossFraction !== null && move <= -rule.risk.stopLossFraction) ||
          (rule.risk.takeProfitFraction !== null && move >= rule.risk.takeProfitFraction));
      if (
        riskExit ||
        (rule.risk.maxHoldingSessions !== null &&
          index - openedIndex + 1 >= rule.risk.maxHoldingSessions)
      )
        pending = {
          action: 'EXIT',
          signalAt: session.closeAt,
          reason: riskExit ? 'CLOSE_RISK_EXIT' : 'MAX_HOLDING_SESSIONS',
          eventIds: [],
          batches: 0,
        };
    }
    const previousCloseAt = data.sessions[index - 1]?.closeAt ?? session.openAt;
    const availableEvents: RuleEvent[] = [];
    while (
      eventCursor < eventTimeline.length &&
      Date.parse(eventTimeline[eventCursor]!.availableAt) <= Date.parse(session.closeAt)
    ) {
      check();
      const event = eventTimeline[eventCursor++]!;
      if (event.kind === 'EARNINGS_CALENDAR') knownCalendar.push(event);
      if (Date.parse(event.availableAt) >= Date.parse(previousCloseAt) && eventMatches(rule, event))
        availableEvents.push(event);
    }
    let enter = availableEvents.length > 0;
    let proposedBatches = 1;
    const lookback = rule.lookbackSessions ?? 0;
    if (rule.templateId === 'BREAKOUT_HIGH') {
      if (index < lookback) {
        demand(
          rule.missingData === 'SKIP',
          'INSUFFICIENT_WARMUP',
          'Breakout needs the requested prior complete sessions.',
        );
      } else
        enter =
          signalBar.close >
          Math.max(...signalBars.slice(index - lookback, index).map((row) => row.high));
    } else if (rule.templateId === 'RSI_RECOVERY') {
      const before = rsiSeries[index - 1];
      const current = rsiSeries[index];
      if (before === null || before === undefined || current === null || current === undefined)
        demand(
          rule.missingData === 'SKIP',
          'INSUFFICIENT_WARMUP',
          'RSI needs prior complete observations.',
        );
      else enter = before <= rule.rsiThreshold! && current > rule.rsiThreshold!;
    } else if (rule.templateId === 'INVERSE_SMA_BREAKDOWN') {
      if (index < lookback)
        demand(
          rule.missingData === 'SKIP',
          'INSUFFICIENT_WARMUP',
          'SMA cross needs prior complete observations.',
        );
      else {
        const before =
          signalBars.slice(index - lookback, index).reduce((sum, row) => sum + row.close, 0) /
          lookback;
        const current =
          signalBars
            .slice(index - lookback + 1, index + 1)
            .reduce((sum, row) => sum + row.close, 0) / lookback;
        enter = signalBars[index - 1]!.close >= before && signalBar.close < current;
      }
    } else if (rule.templateId === 'STAGED_DIP') {
      reference =
        reference === null
          ? signalBar.close
          : rule.dipReference === 'RUNNING_HIGH'
            ? Math.max(reference, signalBar.close)
            : reference;
      proposedBatches = (rule.dropFractions ?? [])
        .slice(batches)
        .filter((level) => signalBar.close <= reference! * (1 - level)).length;
      enter = proposedBatches > 0;
    }
    const earningsBlocked =
      rule.risk.earningsExclusionSessions > 0 &&
      knownCalendar.some((event) => {
        if (
          event.kind !== 'EARNINGS_CALENDAR' ||
          event.symbol !== rule.symbol ||
          event.verification !== 'VERIFIED' ||
          !event.eventDate ||
          Date.parse(event.availableAt) > Date.parse(session.closeAt)
        )
          return false;
        const futureDates = data.sessions
          .slice(index + 1, index + 2 + rule.risk.earningsExclusionSessions)
          .map((row) => row.date);
        return futureDates.includes(event.eventDate);
      });
    const signalDay =
      rule.schedule.frequency === 'DAILY' ||
      new Date(`${session.date}T12:00:00Z`).getUTCDay() === rule.schedule.weekday;
    if (
      enter &&
      signalDay &&
      !paused &&
      (!quantity || rule.templateId === 'STAGED_DIP') &&
      !pending
    ) {
      if (earningsBlocked)
        signals.push({
          date: session.date,
          at: session.closeAt,
          action: 'BLOCK',
          reason: 'KNOWN_EARNINGS_EXCLUSION',
          eventIds: [],
        });
      else {
        pending = {
          action: 'ENTER',
          signalAt: session.closeAt,
          reason: rule.templateId,
          eventIds: availableEvents.map((event) => event.id),
          batches: proposedBatches,
        };
        signals.push({
          date: session.date,
          at: session.closeAt,
          action: 'ENTER',
          reason: rule.templateId,
          eventIds: pending.eventIds,
        });
      }
    }
    equityCurve.push({ date: session.date, value: equity, cash, quantity, drawdown, paused });
  }
  const last = selected[selected.length - 1]!;
  if (quantity && data.endPosition === 'LIQUIDATE_AT_LAST_CLOSE') {
    const bar = maps.get(rule.tradeSymbol)!.get(last.date)!;
    exit(bar.close, last.date, last.closeAt, last.closeAt, 'EXPLICIT_END_LIQUIDATION');
    const point = equityCurve[equityCurve.length - 1]!;
    point.value = cash;
    point.cash = cash;
    point.quantity = 0;
    point.drawdown = Math.max(0, 1 - cash / peak);
  }
  const values = [capital, ...equityCurve.map((point) => point.value)];
  const returns = values
    .slice(1)
    .map((value, index) => (values[index]! > 0 ? value / values[index]! - 1 : 0));
  const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const variance =
    returns.length > 1
      ? returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1)
      : 0;
  const finalValue = equityCurve[equityCurve.length - 1]!.value;
  const benchmarkBars = input.benchmark ? maps.get(input.benchmark) : undefined;
  const benchmarkInitial = benchmarkBars?.get(selected[0]!.date)?.open;
  const benchmarkQuantity = benchmarkInitial
    ? data.shareMode === 'WHOLE'
      ? Math.floor(capital / (benchmarkInitial * (1 + feeRate)))
      : capital / (benchmarkInitial * (1 + feeRate))
    : 0;
  const benchmarkCash = benchmarkInitial
    ? capital - benchmarkQuantity * benchmarkInitial * (1 + feeRate)
    : 0;
  const benchmarkCurve = benchmarkInitial
    ? selected.map((session, index) => ({
        date: session.date,
        value:
          benchmarkCash +
          benchmarkQuantity * benchmarkBars!.get(session.date)!.close -
          (index === selected.length - 1 && data.endPosition === 'LIQUIDATE_AT_LAST_CLOSE'
            ? benchmarkQuantity * benchmarkBars!.get(session.date)!.close * feeRate
            : 0),
      }))
    : [];
  const metrics = {
    initialCapital: capital,
    finalValue,
    totalReturn: finalValue / capital - 1,
    maxDrawdown: Math.max(...equityCurve.map((point) => point.drawdown)),
    sharpe:
      variance > 0 && values.every((value) => value > 0)
        ? ((mean - input.annualRiskFreeRate / input.periodsPerYear) / Math.sqrt(variance)) *
          Math.sqrt(input.periodsPerYear)
        : null,
    totalFees,
    borrowCosts,
    completedTrades: realizedTrades.length,
    fillCount: fills.length,
    winRate: realizedTrades.length
      ? realizedTrades.filter((row) => row.pnl > 0).length / realizedTrades.length
      : null,
  };
  Object.values(metrics).forEach((value) => {
    if (value !== null) finite(value, 'metric');
  });
  return {
    mode: 'HISTORICAL_RULE_REPLAY' as const,
    submitted: false as const,
    rule,
    range,
    metrics,
    equityCurve,
    benchmarkCurve,
    fills,
    trades: realizedTrades,
    signals,
    paused,
    pendingAtEnd: pending,
    observations: {
      sessions: selected.length,
      uniqueEvents: events.size,
      duplicateEvents: data.events.length - events.size,
      unverifiedEventsIgnored: [...events.values()].filter(
        (event) => event.verification !== 'VERIFIED',
      ).length,
    },
    assumptions: {
      schedule: rule.schedule,
      entryTiming: rule.schedule.executeAt,
      signalFrequency: rule.schedule.frequency,
      weeklyHolidayPolicy:
        'Skip a closed exchange weekday; do not shift or carry an event signal to a later day',
      riskTiming:
        'Risk checks remain every session; close-based exits, margin and drawdown exits keep next-open priority regardless of entry timing',
      timestampBasis:
        'Absolute supplied timestamps; exchange session dates and weekly weekdays use America/New_York even when UTC is selected for reporting',
      manualResumeAt: resumeEvents,
      resumePolicy:
        'Only recorded human resumes take effect at the next session open; positions and cash are preserved, only the risk high-water mark resets; performance drawdown keeps its full history',
      priceBasis: data.priceBasis,
      calendar: data.calendar,
      timezone: data.timezone,
      shareMode: data.shareMode,
      endPosition: data.endPosition,
      costs:
        'One-way notional cost on every fill; benchmark uses the same entry fee, share mode and terminal liquidation policy; no undisclosed market impact',
      intrabarTiming:
        'Daily OHLC cannot establish exact intrabar timestamps; modeled threshold fills use executedAt:null and an explicit session window',
      sourceAuthority:
        'Explicit supplied dataset; external provenance has not been independently verified',
      margin:
        'Short borrow availability and margin are input research assumptions, not broker approval',
    },
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type RuleBacktestReport = {
  mode: 'HISTORICAL_RULE_REPLAY';
  submitted: false;
  rule: CompiledRule;
  range: { from: string; to: string };
  metrics: {
    initialCapital: number;
    finalValue: number;
    totalReturn: number;
    maxDrawdown: number;
    sharpe: number | null;
    totalFees: number;
    borrowCosts: number;
    completedTrades: number;
    fillCount: number;
    winRate: number | null;
  };
  equityCurve: EquityPoint[];
  benchmarkCurve: { date: string; value: number }[];
  fills: Fill[];
  trades: { date: string; pnl: number }[];
  signals: Signal[];
  paused: boolean;
  pendingAtEnd: Pending | null;
  observations: {
    sessions: number;
    uniqueEvents: number;
    duplicateEvents: number;
    unverifiedEventsIgnored: number;
  };
  assumptions: {
    schedule: RuleSchedule;
    entryTiming: 'NEXT_SESSION_OPEN' | 'NEXT_SESSION_CLOSE';
    signalFrequency: 'DAILY' | 'WEEKLY';
    weeklyHolidayPolicy: string;
    riskTiming: string;
    timestampBasis: string;
    manualResumeAt: string[];
    resumePolicy: string;
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC';
    calendar: 'XNYS' | 'XNAS';
    timezone: 'America/New_York' | 'UTC';
    shareMode: 'WHOLE' | 'FRACTIONAL';
    endPosition: 'MARK_TO_MARKET' | 'LIQUIDATE_AT_LAST_CLOSE';
    costs: string;
    intrabarTiming: string;
    sourceAuthority: string;
    margin: string;
  };
};
