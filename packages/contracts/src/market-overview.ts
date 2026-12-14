import { z } from 'zod';

export const OverviewIndexSchema = z.enum(['^GSPC', '^DJI', '^IXIC', '^VIX']);
export const MarketOverviewInputSchema = z.strictObject({
  exchange: z.enum(['NASDAQ', 'NYSE']),
  indices: z
    .array(OverviewIndexSchema)
    .min(1)
    .max(4)
    .refine((items) => new Set(items).size === items.length),
  treasury: z
    .strictObject({ from: z.iso.date(), to: z.iso.date() })
    .refine((value) => {
      const days = (Date.parse(value.to) - Date.parse(value.from)) / 86400000;
      return days >= 0 && days < 90;
    }, 'Treasury range must contain 1 to 90 calendar dates')
    .optional(),
});
export type MarketOverviewInput = z.infer<typeof MarketOverviewInputSchema>;
const numeric = z
  .string()
  .regex(/^-?\d+(?:\.\d+)?$/)
  .refine((value) => Number.isFinite(Number(value)));
const instant = z.iso.datetime({ offset: true });
export const ObservationTimeSchema = z.strictObject({
  asOf: instant.nullable(),
  receivedAt: instant,
  feedDelaySeconds: z.number().finite().nonnegative().nullable(),
});
export const MarketOverviewSchema = z
  .strictObject({
    source: z.literal('fmp'),
    requested: MarketOverviewInputSchema,
    status: z.enum(['AVAILABLE', 'PARTIAL', 'UNAVAILABLE']),
    generatedAt: instant,
    hours: z
      .strictObject({
        exchange: z.enum(['NASDAQ', 'NYSE']),
        openingHour: z.string().nullable(),
        closingHour: z.string().nullable(),
        timezone: z.string().nullable(),
        isMarketOpen: z.boolean().nullable(),
        timing: ObservationTimeSchema,
      })
      .nullable(),
    indices: z
      .array(
        z.strictObject({
          symbol: OverviewIndexSchema,
          value: numeric.nullable(),
          change: numeric.nullable(),
          changePercentage: numeric.nullable(),
          unit: z.literal('INDEX_POINTS'),
          timing: ObservationTimeSchema,
        }),
      )
      .max(4),
    treasury: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          rates: z.record(
            z.enum([
              'month1',
              'month2',
              'month3',
              'month6',
              'year1',
              'year2',
              'year3',
              'year5',
              'year7',
              'year10',
              'year20',
              'year30',
            ]),
            numeric.nullable(),
          ),
          unit: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
          timing: ObservationTimeSchema,
        }),
      )
      .max(90),
    issues: z
      .array(z.strictObject({ component: z.string().max(80), code: z.string().max(80) }))
      .max(20),
  })
  .superRefine((report, context) => {
    const symbols = report.indices.map((row) => row.symbol);
    if (
      new Set(symbols).size !== symbols.length ||
      symbols.some((symbol) => !report.requested.indices.includes(symbol)) ||
      (report.hours !== null && report.hours.exchange !== report.requested.exchange)
    )
      context.addIssue({ code: 'custom', message: 'Overview identities differ from request' });
    const dates = report.treasury.map((row) => row.date);
    if (
      new Set(dates).size !== dates.length ||
      dates.some(
        (date) =>
          !report.requested.treasury ||
          date < report.requested.treasury.from ||
          date > report.requested.treasury.to,
      )
    )
      context.addIssue({ code: 'custom', message: 'Overview Treasury dates differ from request' });
    if (
      report.status === 'AVAILABLE' &&
      (!report.hours ||
        symbols.length !== report.requested.indices.length ||
        (report.requested.treasury && !dates.length) ||
        report.issues.length)
    )
      context.addIssue({
        code: 'custom',
        message: 'Available overview lacks requested components',
      });
  });
export type MarketOverview = z.infer<typeof MarketOverviewSchema>;
