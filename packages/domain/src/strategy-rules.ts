export type StrategyTemplateId =
  | 'FOUNDER_POSITIVE'
  | 'POLITICIAN_POLICY'
  | 'CEO_BUYBACK'
  | 'INVESTOR_ENDORSEMENT'
  | 'CPI_BELOW_FORECAST'
  | 'FED_RATE_CUT'
  | 'EARNINGS_BEAT'
  | 'INSIDER_BUY'
  | 'ANALYST_UPGRADE'
  | 'BREAKOUT_HIGH'
  | 'RSI_RECOVERY'
  | 'INVERSE_SMA_BREAKDOWN'
  | 'STAGED_DIP';
export interface RuleSchedule {
  calendar: 'XNYS' | 'XNAS';
  timezone: 'America/New_York' | 'UTC';
  frequency: 'DAILY' | 'WEEKLY';
  /** Exchange-local weekday (Monday=1); a holiday is skipped, never shifted. */
  weekday?: number;
  signalAt: 'SESSION_CLOSE';
  executeAt: 'NEXT_SESSION_OPEN' | 'NEXT_SESSION_CLOSE';
}
export interface RuleRisk {
  takeProfitFraction: number | null;
  stopLossFraction: number | null;
  exitAt: 'SESSION_CLOSE' | 'INTRADAY';
  intrabarPolicy: 'STOP_FIRST' | 'TAKE_PROFIT_FIRST' | 'REJECT_AMBIGUOUS' | null;
  maxHoldingSessions: number | null;
  pauseDrawdownFraction: number | null;
  pauseAction: 'BLOCK_NEW_ENTRIES' | 'EXIT_NEXT_OPEN';
  resume: 'MANUAL';
  earningsExclusionSessions: number;
}
export interface RuleStrategyDraft {
  templateId?: StrategyTemplateId;
  symbol?: string;
  tradeSymbol?: string;
  direction?: 'LONG' | 'SHORT';
  actor?: string;
  topic?: string;
  minimumSurpriseFraction?: number;
  lookbackSessions?: number;
  rsiPeriod?: number;
  rsiThreshold?: number;
  dropFractions?: number[];
  dipReference?: 'FIRST_SESSION_CLOSE' | 'RUNNING_HIGH';
  dipReset?: 'NEVER' | 'AFTER_EXIT';
  positionNotional?: number;
  maxPositionNotional?: number;
  schedule?: RuleSchedule;
  risk?: RuleRisk;
  missingData?: 'BLOCK' | 'SKIP';
  short?: {
    annualBorrowRate: number;
    initialMarginFraction: number;
    maintenanceMarginFraction: number;
  };
}
export interface CompiledRule extends RuleStrategyDraft {
  version: 1;
  accepted: true;
  mode: 'RESEARCH_ONLY';
  templateId: StrategyTemplateId;
  symbol: string;
  tradeSymbol: string;
  direction: 'LONG' | 'SHORT';
  positionNotional: number;
  maxPositionNotional: number;
  schedule: RuleSchedule;
  risk: RuleRisk;
  missingData: 'BLOCK' | 'SKIP';
}
export interface RuleCompilation {
  rule: CompiledRule | null;
  missing: string[];
  violations: string[];
}

/** Values come only from the supplied plan; template examples are never applied as defaults. */
export function compileStrategyRule(
  draft: RuleStrategyDraft,
  accepted: boolean,
  budget: number | undefined,
  maxWeight: number | undefined,
): RuleCompilation {
  const required: (keyof RuleStrategyDraft)[] = [
    'templateId',
    'symbol',
    'tradeSymbol',
    'direction',
    'positionNotional',
    'maxPositionNotional',
    'schedule',
    'risk',
    'missingData',
  ];
  const kind = draft.templateId;
  if (
    kind &&
    ['FOUNDER_POSITIVE', 'POLITICIAN_POLICY', 'CEO_BUYBACK', 'INVESTOR_ENDORSEMENT'].includes(kind)
  )
    required.push('actor');
  if (kind === 'POLITICIAN_POLICY') required.push('topic');
  if (kind === 'EARNINGS_BEAT') required.push('minimumSurpriseFraction');
  if (kind === 'BREAKOUT_HIGH' || kind === 'INVERSE_SMA_BREAKDOWN')
    required.push('lookbackSessions');
  if (kind === 'RSI_RECOVERY') required.push('rsiPeriod', 'rsiThreshold');
  if (kind === 'STAGED_DIP') required.push('dropFractions', 'dipReference', 'dipReset');
  if (draft.direction === 'SHORT') required.push('short');
  const missing = required.filter((key) => draft[key] === undefined).map(String);
  if (!accepted) missing.push('acceptance');
  if (budget === undefined) missing.push('budget');
  if (maxWeight === undefined) missing.push('maxPositionWeight');
  const violations: string[] = [];
  const templateIds = [
    'FOUNDER_POSITIVE',
    'POLITICIAN_POLICY',
    'CEO_BUYBACK',
    'INVESTOR_ENDORSEMENT',
    'CPI_BELOW_FORECAST',
    'FED_RATE_CUT',
    'EARNINGS_BEAT',
    'INSIDER_BUY',
    'ANALYST_UPGRADE',
    'BREAKOUT_HIGH',
    'RSI_RECOVERY',
    'INVERSE_SMA_BREAKDOWN',
    'STAGED_DIP',
  ];
  if (kind !== undefined && !templateIds.includes(kind)) violations.push('UNKNOWN_TEMPLATE');
  for (const [key, value] of Object.entries({
    positionNotional: draft.positionNotional,
    maxPositionNotional: draft.maxPositionNotional,
    lookbackSessions: draft.lookbackSessions,
    rsiPeriod: draft.rsiPeriod,
    rsiThreshold: draft.rsiThreshold,
  })) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0))
      violations.push(`INVALID_NUMERIC_PARAMETER:${key}`);
  }
  if (draft.direction !== undefined && !['LONG', 'SHORT'].includes(draft.direction))
    violations.push('INVALID_DIRECTION');
  if (draft.missingData !== undefined && !['BLOCK', 'SKIP'].includes(draft.missingData))
    violations.push('INVALID_MISSING_DATA_POLICY');
  if (draft.symbol !== undefined && !/^[A-Z][A-Z0-9.\-]{0,23}$/.test(draft.symbol))
    violations.push('INVALID_SYMBOL');
  if (draft.tradeSymbol !== undefined && !/^[A-Z][A-Z0-9.\-]{0,23}$/.test(draft.tradeSymbol))
    violations.push('INVALID_TRADE_SYMBOL');
  if (
    draft.schedule &&
    (!['XNYS', 'XNAS'].includes(draft.schedule.calendar) ||
      !['America/New_York', 'UTC'].includes(draft.schedule.timezone) ||
      !['DAILY', 'WEEKLY'].includes(draft.schedule.frequency) ||
      (draft.schedule.frequency === 'WEEKLY'
        ? !Number.isInteger(draft.schedule.weekday) ||
          (draft.schedule.weekday ?? 0) < 1 ||
          (draft.schedule.weekday ?? 6) > 5
        : draft.schedule.weekday !== undefined) ||
      draft.schedule.signalAt !== 'SESSION_CLOSE' ||
      !['NEXT_SESSION_OPEN', 'NEXT_SESSION_CLOSE'].includes(draft.schedule.executeAt))
  )
    violations.push('UNSUPPORTED_SCHEDULE');
  if (draft.risk) {
    for (const value of [
      draft.risk.takeProfitFraction,
      draft.risk.stopLossFraction,
      draft.risk.pauseDrawdownFraction,
    ]) {
      if (value !== null && (!Number.isFinite(value) || value <= 0 || value > 1))
        violations.push('INVALID_RISK_FRACTION');
    }
    if (
      !['INTRADAY', 'SESSION_CLOSE'].includes(draft.risk.exitAt) ||
      !['BLOCK_NEW_ENTRIES', 'EXIT_NEXT_OPEN'].includes(draft.risk.pauseAction) ||
      draft.risk.resume !== 'MANUAL'
    )
      violations.push('UNSUPPORTED_RISK_POLICY');
    if (
      draft.risk.maxHoldingSessions !== null &&
      (!Number.isSafeInteger(draft.risk.maxHoldingSessions) || draft.risk.maxHoldingSessions < 1)
    )
      violations.push('INVALID_HOLDING_PERIOD');
    if (
      !Number.isSafeInteger(draft.risk.earningsExclusionSessions) ||
      draft.risk.earningsExclusionSessions < 0
    )
      violations.push('INVALID_EARNINGS_WINDOW');
    if (
      draft.risk.intrabarPolicy !== null &&
      !['STOP_FIRST', 'TAKE_PROFIT_FIRST', 'REJECT_AMBIGUOUS'].includes(draft.risk.intrabarPolicy)
    )
      violations.push('UNSUPPORTED_INTRABAR_POLICY');
  }
  if (
    draft.short &&
    (!Number.isFinite(draft.short.annualBorrowRate) ||
      draft.short.annualBorrowRate < 0 ||
      ![draft.short.initialMarginFraction, draft.short.maintenanceMarginFraction].every(
        (value) => Number.isFinite(value) && value > 0 && value <= 1,
      ))
  )
    violations.push('INVALID_BORROW_PARAMETERS');
  if (
    draft.dropFractions &&
    (draft.dropFractions.length < 1 ||
      draft.dropFractions.length > 3 ||
      !draft.dropFractions.every((value) => Number.isFinite(value) && value > 0 && value < 1))
  )
    violations.push('INVALID_DIP_LEVELS');
  if (
    draft.dipReference !== undefined &&
    !['FIRST_SESSION_CLOSE', 'RUNNING_HIGH'].includes(draft.dipReference)
  )
    violations.push('INVALID_DIP_REFERENCE');
  if (draft.dipReset !== undefined && !['NEVER', 'AFTER_EXIT'].includes(draft.dipReset))
    violations.push('INVALID_DIP_RESET');

  const conditional: (keyof RuleStrategyDraft)[] = [
    'actor',
    'topic',
    'minimumSurpriseFraction',
    'lookbackSessions',
    'rsiPeriod',
    'rsiThreshold',
    'dropFractions',
    'dipReference',
    'dipReset',
    'short',
  ];
  for (const key of conditional) {
    if (draft[key] !== undefined && !required.includes(key))
      violations.push(`UNUSED_RULE_PARAMETER:${key}`);
  }
  if (
    draft.positionNotional !== undefined &&
    draft.maxPositionNotional !== undefined &&
    draft.positionNotional > draft.maxPositionNotional
  )
    violations.push('ENTRY_EXCEEDS_POSITION_CAP');
  if (
    draft.maxPositionNotional !== undefined &&
    budget !== undefined &&
    maxWeight !== undefined &&
    draft.maxPositionNotional > budget * maxWeight
  )
    violations.push('POSITION_CAP_EXCEEDS_BUDGET_WEIGHT');
  if (draft.risk?.exitAt === 'INTRADAY' && draft.risk.intrabarPolicy === null)
    missing.push('risk.intrabarPolicy');
  if (draft.risk?.exitAt === 'SESSION_CLOSE' && draft.risk.intrabarPolicy !== null)
    violations.push('INTRABAR_POLICY_NOT_APPLICABLE');
  if (
    kind === 'INVERSE_SMA_BREAKDOWN' &&
    (draft.symbol === draft.tradeSymbol || draft.direction !== 'LONG')
  )
    violations.push('INVERSE_ETF_REQUIRES_DISTINCT_LONG_INSTRUMENT');
  if (kind === 'STAGED_DIP' && draft.direction !== 'LONG')
    violations.push('STAGED_DIP_REQUIRES_LONG_DIRECTION');
  if (
    draft.dropFractions?.some(
      (value, index) => index > 0 && value <= (draft.dropFractions?.[index - 1] ?? 0),
    )
  )
    violations.push('DIP_LEVELS_MUST_INCREASE');
  if (draft.short && draft.short.maintenanceMarginFraction > draft.short.initialMarginFraction)
    violations.push('MAINTENANCE_EXCEEDS_INITIAL_MARGIN');
  if (
    missing.length ||
    violations.length ||
    !kind ||
    !draft.symbol ||
    !draft.tradeSymbol ||
    !draft.direction ||
    draft.positionNotional === undefined ||
    draft.maxPositionNotional === undefined ||
    !draft.schedule ||
    !draft.risk ||
    !draft.missingData
  )
    return { rule: null, missing, violations };
  return {
    rule: {
      ...draft,
      templateId: kind,
      symbol: draft.symbol,
      tradeSymbol: draft.tradeSymbol,
      direction: draft.direction,
      positionNotional: draft.positionNotional,
      maxPositionNotional: draft.maxPositionNotional,
      schedule: draft.schedule,
      risk: draft.risk,
      missingData: draft.missingData,
      version: 1,
      accepted: true,
      mode: 'RESEARCH_ONLY',
    },
    missing,
    violations,
  };
}

export interface RuleBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}
export interface RuleSession {
  date: string;
  openAt: string;
  closeAt: string;
}
export interface RuleEvent {
  id: string;
  kind:
    | 'FOUNDER_POSITIVE'
    | 'POLITICIAN_POLICY'
    | 'CEO_BUYBACK'
    | 'INVESTOR_ENDORSEMENT'
    | 'CPI'
    | 'RATE_DECISION'
    | 'EARNINGS'
    | 'INSIDER_BUY'
    | 'ANALYST_UPGRADE'
    | 'EARNINGS_CALENDAR';
  symbol: string | null;
  actor: string | null;
  topic: string | null;
  occurredAt: string;
  publishedAt: string;
  availableAt: string;
  sourceUrl: string;
  source: string;
  verification: 'VERIFIED' | 'UNVERIFIED';
  evidence: string;
  actual: number | null;
  forecast: number | null;
  previous: number | null;
  openMarket: boolean | null;
  eventDate: string | null;
}
export interface RuleBacktestData {
  currency: string;
  calendarComplete: boolean;
  calendar: 'XNYS' | 'XNAS';
  timezone: 'America/New_York' | 'UTC';
  sessions: RuleSession[];
  bars: Record<string, RuleBar[]>;
  priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC';
  events: RuleEvent[];
  eventsComplete: boolean;
  source: string;
  asOf: string;
  shareMode: 'WHOLE' | 'FRACTIONAL';
  endPosition: 'MARK_TO_MARKET' | 'LIQUIDATE_AT_LAST_CLOSE';
}
