import { z } from 'zod';

export const STRATEGY_TEMPLATE_IDS = [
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
] as const;
export const STRATEGY_TEMPLATES = [
  {
    id: 'FOUNDER_POSITIVE',
    category: 'KEY_VOICE',
    title: '创始人正面发帖',
    sourceExample: 'Buy TSLA when @elonmusk posts positively about Tesla',
    proposed: { symbol: 'TSLA', tradeSymbol: 'TSLA', direction: 'LONG', actor: '@elonmusk' },
  },
  {
    id: 'POLITICIAN_POLICY',
    category: 'KEY_VOICE',
    title: '政治人物政策发帖',
    sourceExample: 'Short NVDA when @realDonaldTrump posts chip tariffs',
    proposed: {
      symbol: 'NVDA',
      tradeSymbol: 'NVDA',
      direction: 'SHORT',
      actor: '@realDonaldTrump',
      topic: 'chip tariffs',
    },
  },
  {
    id: 'CEO_BUYBACK',
    category: 'KEY_VOICE',
    title: 'CEO宣布回购',
    sourceExample: 'Buy [ticker] when @[CEO account] posts a buyback',
    proposed: { direction: 'LONG' },
  },
  {
    id: 'INVESTOR_ENDORSEMENT',
    category: 'KEY_VOICE',
    title: '投资人点名看好',
    sourceExample: 'Buy [ticker] when @[investor account] posts they like it',
    proposed: { direction: 'LONG' },
  },
  {
    id: 'CPI_BELOW_FORECAST',
    category: 'MACRO',
    title: 'CPI低于预期',
    sourceExample: 'Buy TQQQ if the next CPI is below forecast',
    proposed: { tradeSymbol: 'TQQQ', direction: 'LONG' },
  },
  {
    id: 'FED_RATE_CUT',
    category: 'MACRO',
    title: '美联储降息',
    sourceExample: 'Buy QQQ if the Fed cuts at its next meeting',
    proposed: { tradeSymbol: 'QQQ', direction: 'LONG' },
  },
  {
    id: 'EARNINGS_BEAT',
    category: 'COMPANY',
    title: '财报显著超预期',
    sourceExample: 'Buy NVDA if its next earnings beat big',
    proposed: { symbol: 'NVDA', tradeSymbol: 'NVDA', direction: 'LONG' },
  },
  {
    id: 'INSIDER_BUY',
    category: 'COMPANY',
    title: '内部人公开市场买入',
    sourceExample: 'Buy TSLA when Tesla execs buy it on the open market',
    proposed: { symbol: 'TSLA', tradeSymbol: 'TSLA', direction: 'LONG' },
  },
  {
    id: 'ANALYST_UPGRADE',
    category: 'COMPANY',
    title: '分析师评级上调',
    sourceExample: 'Buy AAPL when an analyst upgrades it',
    proposed: { symbol: 'AAPL', tradeSymbol: 'AAPL', direction: 'LONG' },
  },
  {
    id: 'BREAKOUT_HIGH',
    category: 'TECHNICAL',
    title: '突破前20日高点',
    sourceExample: 'Buy NVDA when it breaks its 20-day high',
    proposed: { symbol: 'NVDA', tradeSymbol: 'NVDA', direction: 'LONG', lookbackSessions: 20 },
  },
  {
    id: 'RSI_RECOVERY',
    category: 'TECHNICAL',
    title: 'RSI脱离超卖',
    sourceExample: 'Buy NVDA when RSI recovers from oversold',
    proposed: { symbol: 'NVDA', tradeSymbol: 'NVDA', direction: 'LONG' },
  },
  {
    id: 'INVERSE_SMA_BREAKDOWN',
    category: 'TECHNICAL',
    title: '跌破20日均线与反向ETF',
    sourceExample: 'Short NVDA with an inverse ETF below its 20-day average',
    proposed: { symbol: 'NVDA', direction: 'LONG', lookbackSessions: 20 },
  },
  {
    id: 'STAGED_DIP',
    category: 'TECHNICAL',
    title: '最多三批逢跌买入',
    sourceExample: 'Buy TSLA in up to 3 batches as it drops',
    proposed: { symbol: 'TSLA', tradeSymbol: 'TSLA', direction: 'LONG' },
  },
] as const;

const positive = z.number().finite().positive();
const fraction = positive.max(1);
const symbol = z.string().regex(/^[A-Z][A-Z0-9.\-]{0,23}$/);
const timestamp = z.iso.datetime({ offset: true });
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  );
export const RuleScheduleSchema = z
  .strictObject({
    calendar: z.enum(['XNYS', 'XNAS']),
    timezone: z.enum(['America/New_York', 'UTC']),
    frequency: z.enum(['DAILY', 'WEEKLY']),
    weekday: z.number().int().min(1).max(5).optional(),
    signalAt: z.literal('SESSION_CLOSE'),
    executeAt: z.enum(['NEXT_SESSION_OPEN', 'NEXT_SESSION_CLOSE']),
  })
  .refine(
    (row) => (row.frequency === 'WEEKLY' ? row.weekday !== undefined : row.weekday === undefined),
    'Weekly requires an explicit exchange-local weekday; daily must not contain one',
  );
export const RuleRiskSchema = z.strictObject({
  takeProfitFraction: fraction.nullable(),
  stopLossFraction: fraction.nullable(),
  exitAt: z.enum(['SESSION_CLOSE', 'INTRADAY']),
  intrabarPolicy: z.enum(['STOP_FIRST', 'TAKE_PROFIT_FIRST', 'REJECT_AMBIGUOUS']).nullable(),
  maxHoldingSessions: z.number().int().positive().max(10000).nullable(),
  pauseDrawdownFraction: fraction.nullable(),
  pauseAction: z.enum(['BLOCK_NEW_ENTRIES', 'EXIT_NEXT_OPEN']),
  resume: z.literal('MANUAL'),
  earningsExclusionSessions: z.number().int().min(0).max(20),
});
export const RulePlanDraftSchema = z.strictObject({
  templateId: z.enum(STRATEGY_TEMPLATE_IDS).optional(),
  symbol: symbol.optional(),
  tradeSymbol: symbol.optional(),
  direction: z.enum(['LONG', 'SHORT']).optional(),
  actor: z.string().min(1).max(200).optional(),
  topic: z.string().min(1).max(200).optional(),
  minimumSurpriseFraction: z.number().finite().nonnegative().max(100).optional(),
  lookbackSessions: z.number().int().min(2).max(500).optional(),
  rsiPeriod: z.number().int().min(2).max(500).optional(),
  rsiThreshold: positive.max(100).optional(),
  dropFractions: z.array(fraction.max(0.99)).min(1).max(3).optional(),
  dipReference: z.enum(['FIRST_SESSION_CLOSE', 'RUNNING_HIGH']).optional(),
  dipReset: z.enum(['NEVER', 'AFTER_EXIT']).optional(),
  positionNotional: positive.optional(),
  maxPositionNotional: positive.optional(),
  schedule: RuleScheduleSchema.optional(),
  risk: RuleRiskSchema.optional(),
  missingData: z.enum(['BLOCK', 'SKIP']).optional(),
  short: z
    .strictObject({
      annualBorrowRate: z.number().finite().nonnegative().max(10),
      initialMarginFraction: fraction,
      maintenanceMarginFraction: fraction,
    })
    .optional(),
});
export const CompiledRuleSchema = RulePlanDraftSchema.required({
  templateId: true,
  symbol: true,
  tradeSymbol: true,
  direction: true,
  positionNotional: true,
  maxPositionNotional: true,
  schedule: true,
  risk: true,
  missingData: true,
}).extend({ version: z.literal(1), accepted: z.literal(true), mode: z.literal('RESEARCH_ONLY') });
export const RuleBarSchema = z
  .strictObject({ date, open: positive, high: positive, low: positive, close: positive })
  .refine(
    (row) => row.low <= Math.min(row.open, row.close) && row.high >= Math.max(row.open, row.close),
    'OHLC values must be consistent',
  );
export const RuleEventSchema = z.strictObject({
  id: z.string().min(1).max(200),
  kind: z.enum([
    'FOUNDER_POSITIVE',
    'POLITICIAN_POLICY',
    'CEO_BUYBACK',
    'INVESTOR_ENDORSEMENT',
    'CPI',
    'RATE_DECISION',
    'EARNINGS',
    'INSIDER_BUY',
    'ANALYST_UPGRADE',
    'EARNINGS_CALENDAR',
  ]),
  symbol: symbol.nullable(),
  actor: z.string().nullable(),
  topic: z.string().nullable(),
  occurredAt: timestamp,
  publishedAt: timestamp,
  availableAt: timestamp,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  source: z.string().min(1).max(200),
  verification: z.enum(['VERIFIED', 'UNVERIFIED']),
  evidence: z.string().min(1).max(4000),
  actual: z.number().finite().nullable(),
  forecast: z.number().finite().nullable(),
  previous: z.number().finite().nullable(),
  openMarket: z.boolean().nullable(),
  eventDate: date.nullable(),
});
export const RuleBacktestDataSchema = z.strictObject({
  currency: z.string().regex(/^[A-Z]{3}$/),
  calendarComplete: z.boolean(),
  calendar: z.enum(['XNYS', 'XNAS']),
  timezone: z.enum(['America/New_York', 'UTC']),
  sessions: z
    .array(z.strictObject({ date, openAt: timestamp, closeAt: timestamp }))
    .min(2)
    .max(20000),
  bars: z.record(symbol, z.array(RuleBarSchema).min(2).max(20000)),
  priceBasis: z.literal('SPLIT_AND_DIVIDEND_ADJUSTED_OHLC'),
  events: z.array(RuleEventSchema).max(20000),
  eventsComplete: z.boolean(),
  source: z.string().min(1).max(1000),
  asOf: timestamp,
  shareMode: z.enum(['WHOLE', 'FRACTIONAL']),
  endPosition: z.enum(['MARK_TO_MARKET', 'LIQUIDATE_AT_LAST_CLOSE']),
});
