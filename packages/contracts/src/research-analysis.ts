import { z } from 'zod';
const symbol = z.string().regex(/^[A-Z0-9.-]{1,40}$/);
const instant = z.iso.datetime({ offset: true });
const period = z.number().int().min(1).max(2000);
const periods = z
  .array(period)
  .max(10)
  .refine((x) => new Set(x).size === x.length);
const money = z.union([z.string(), z.number().finite()]);
const text = (max: number): z.ZodString =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((s) => s.trim().length > 0);
export const TechnicalInputSchema = z
  .object({
    symbol: symbol.optional(),
    asOf: instant,
    priceBasis: z.enum(['UNADJUSTED_CLOSE', 'SPLIT_ADJUSTED_CLOSE', 'ADJUSTED_TOTAL_RETURN']),
    series: z
      .array(
        z.object({ date: z.iso.date(), close: z.number().finite().positive().max(1e12) }).strict(),
      )
      .min(1)
      .max(20000),
    smaPeriods: periods.default([20, 50]),
    emaPeriods: periods.default([12, 26]),
    rsiPeriod: period.default(14),
    macd: z
      .object({ fast: period, slow: period.min(2), signal: period })
      .strict()
      .default({ fast: 12, slow: 26, signal: 9 }),
  })
  .strict();
export const NewsInputSchema = z
  .object({
    asOf: instant,
    limit: z.number().int().min(1).max(200).default(30),
    articles: z
      .array(
        z
          .object({
            id: text(300).optional(),
            title: text(2000),
            text: z.string().max(20000).optional(),
            url: text(4000).nullish(),
            source: text(300),
            publishedAt: instant.nullish(),
            symbols: z.array(symbol).max(40).default([]),
            sector: z.string().max(200).optional(),
          })
          .strict(),
      )
      .max(2000),
  })
  .strict();
export const RebalanceInputSchema = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    asOf: instant.optional(),
    inputSource: text(300).optional(),
    cash: money,
    estimatedFeePerOrder: money,
    minimumTradeValue: money,
    positions: z
      .array(
        z.object({ symbol, quantity: z.number().int().min(0).max(1e8), price: money }).strict(),
      )
      .min(1)
      .max(200),
    targetWeights: z.record(symbol, z.number().finite().min(0).max(1)),
  })
  .strict();
const level = z
  .object({
    price: z.number().finite().min(0).max(1),
    quantity: z.number().finite().min(1e-8).max(1e9),
  })
  .strict();
export const PredictionComparisonInputSchema = z
  .object({
    asOf: instant,
    maxAgeMs: z.number().int().min(1).max(86400000),
    quantity: z.number().finite().min(1e-8).max(1e9),
    markets: z
      .array(
        z
          .object({
            id: text(160),
            platform: text(100),
            outcome: text(500),
            eventKey: text(300).optional(),
            resolutionRules: text(10000).optional(),
            asOf: instant,
            source: text(300),
            synthetic: z.boolean(),
            priceUnit: z.literal('USD_PER_CONTRACT'),
            payoutPerContract: z.literal(1),
            orderbook: z
              .object({ bids: z.array(level).max(5000), asks: z.array(level).max(5000) })
              .strict(),
            fairProbability: z.number().finite().min(0).max(1).optional(),
            feePerContract: z.number().finite().min(0).max(1),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict();
function validate<T>(
  schema: z.ZodType<T>,
  input: unknown,
  kind: string,
):
  | { success: true; data: T; code?: undefined; message?: undefined }
  | { success: false; code: string; message: string; data?: undefined } {
  const result = schema.safeParse(input);
  if (result.success) return { success: true as const, data: result.data };
  const path = result.error.issues[0]?.path ?? [];
  let code = 'INVALID_INPUT';
  if (path.includes('asOf') || path.includes('publishedAt')) code = 'INVALID_TIME';
  else if (
    path.includes('priceBasis') ||
    path.includes('priceUnit') ||
    path.includes('payoutPerContract')
  )
    code = 'UNKNOWN_PRICE_BASIS';
  else if (path.includes('synthetic')) code = 'SOURCE_REQUIRED';
  else if (path.includes('symbols') || (kind === 'technical' && path.includes('symbol')))
    code = 'INVALID_SYMBOL';
  else if (kind === 'technical' && path.includes('series')) code = 'INVALID_HISTORY';
  else if (kind === 'rebalance' && path.includes('currency')) code = 'INVALID_CURRENCY';
  else if (kind === 'rebalance' && path.includes('positions') && !path.includes('quantity'))
    code = 'INVALID_POSITIONS';
  else if (kind === 'prediction' && path.includes('orderbook')) code = 'INVALID_ORDERBOOK';
  return {
    success: false as const,
    code,
    message: result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  };
}
export const validateTechnical = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof TechnicalInputSchema>>> =>
  validate(TechnicalInputSchema, input, 'technical');
export const validateNews = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof NewsInputSchema>>> =>
  validate(NewsInputSchema, input, 'news');
export const validateRebalance = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof RebalanceInputSchema>>> =>
  validate(RebalanceInputSchema, input, 'rebalance');
export const validatePredictionComparison = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof PredictionComparisonInputSchema>>> =>
  validate(PredictionComparisonInputSchema, input, 'prediction');
