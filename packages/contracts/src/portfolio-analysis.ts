import { z } from 'zod';
const numeric = (
  min: number,
  max: number,
): z.ZodPipe<
  z.ZodPipe<
    z.ZodUnion<readonly [z.ZodNumber, z.ZodString]>,
    z.ZodTransform<number, string | number>
  >,
  z.ZodNumber
> =>
  z
    .union([z.number(), z.string().trim().min(1)])
    .transform(Number)
    .pipe(z.number().finite().min(min).max(max));
const name = z.string().min(1).max(120);
const general = numeric(-1e12, 1e12);
const greeks = z
  .object({
    delta: general.nullish(),
    gamma: general.nullish(),
    thetaPerDay: general.nullish(),
    vegaPerPercentagePoint: general.nullish(),
    rhoPerPercentagePoint: general.nullish(),
  })
  .strict();
const common = z.object({
  id: name,
  symbol: name,
  currency: z.string().min(1).max(8).optional(),
  price: numeric(0, 1e9).nullish(),
  underlyingSpot: numeric(1e-8, 1e9).nullish(),
  sector: z.string().max(160).nullish(),
  greeks: greeks.nullish(),
});
export const PortfolioRiskInputSchema = z
  .object({
    currency: z.string().min(1).max(8),
    cash: general,
    positions: z
      .array(
        z.discriminatedUnion('assetClass', [
          common
            .extend({
              assetClass: z.literal('STOCK'),
              signedQuantity: general,
              multiplier: numeric(1e-8, 1e6).optional(),
            })
            .strict(),
          common
            .extend({
              assetClass: z.literal('OPTION'),
              signedQuantity: numeric(-1e6, 1e6).refine(Number.isInteger),
              multiplier: numeric(1e-8, 1e6),
            })
            .strict(),
        ]),
      )
      .max(1000),
  })
  .strict();
export const RankOptionsInputSchema = z
  .object({
    criteria: z
      .object({
        minAbsDelta: numeric(0, 1),
        maxAbsDelta: numeric(0, 1),
        maxRelativeSpread: numeric(0, 2),
        minOpenInterest: numeric(0, 1e12),
        minVolume: numeric(0, 1e12),
      })
      .strict(),
    limit: numeric(1, 100).refine(Number.isInteger),
    // Quotes retain provider metadata. It is data, never an execution capability.
    candidates: z
      .array(
        z
          .object({
            id: name,
            bid: numeric(0, 1e9).nullish(),
            ask: numeric(0, 1e9).nullish(),
            delta: numeric(-1, 1).nullish(),
            openInterest: numeric(0, 1e12).nullish(),
            volume: numeric(0, 1e12).nullish(),
          })
          .passthrough(),
      )
      .max(1000)
      .nullish(),
  })
  .strict();
export const PortfolioBacktestInputSchema = z
  .object({
    seriesKind: z.literal('ADJUSTED_TOTAL_RETURN'),
    dataFrequency: z.enum(['DAILY', 'ANNUAL']),
    rebalance: z.enum(['MONTHLY', 'ANNUAL', 'NONE']),
    initialCapital: numeric(0.01, 1e12),
    costBps: numeric(0, 1000),
    annualRiskFreeRate: numeric(-0.99, 2),
    periodsPerYear: numeric(1, 366),
    weights: z.record(name, numeric(0, 1)),
    series: z.record(
      name,
      z
        .array(z.object({ date: z.iso.date(), adjustedClose: numeric(1e-8, 1e9) }).strict())
        .max(10000),
    ),
    benchmarkSymbol: name.nullish(),
    expectedDates: z.array(z.iso.date()).max(10000).optional(),
  })
  .strict();
function validate<T>(
  schema: z.ZodType<T>,
  input: unknown,
):
  | { success: true; data: T; message?: undefined }
  | { success: false; message: string; data?: undefined } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { success: true as const, data: parsed.data };
  return {
    success: false as const,
    message: parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; '),
  };
}
export const validatePortfolioRisk = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof PortfolioRiskInputSchema>>> =>
  validate(PortfolioRiskInputSchema, input);
export const validateRankOptions = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof RankOptionsInputSchema>>> =>
  validate(RankOptionsInputSchema, input);
export const validatePortfolioBacktest = (
  input: unknown,
): ReturnType<typeof validate<z.output<typeof PortfolioBacktestInputSchema>>> =>
  validate(PortfolioBacktestInputSchema, input);
