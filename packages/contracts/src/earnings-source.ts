import { z } from 'zod';
export const EarningsDay = z.iso.date();
export const EarningsSymbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
export const EarningsCursor = z.string().regex(/^ec1\.(?:[1-9]\d{0,2}|[1-3]\d{3})\.[0-9a-f]{64}$/);
export function earningsOffset(cursor?: string | null): number {
  return !cursor ? 0 : EarningsCursor.safeParse(cursor).success ? Number(cursor.split('.')[1]) : -1;
}
const time = z.string().trim().min(1).max(200);
const stamp = z.iso.datetime({ offset: true });
const currency = z.string().regex(/^[A-Z]{3}$/);
const id = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._/-]{1,100}$/);
const period = z.string().trim().min(1).max(100);
export const EarningsScheduleFields = {
  eventId: id.nullish(),
  releaseAt: time.nullish(),
  reportTime: time.nullish(),
  estimatedReportTime: time.nullish(),
  timeZone: time.nullish(),
  timezone: time.nullish(),
  isConfirmed: z.boolean().nullish(),
  confirmed: z.boolean().nullish(),
  reportPeriod: period.nullish(),
  fiscalPeriod: period.nullish(),
  currency: currency.nullish(),
  reportedCurrency: currency.nullish(),
};
export const EarningsTimingSchema = z
  .strictObject({
    eventId: id.nullable(),
    raw: time.nullable(),
    zone: time.nullable(),
    instant: stamp.nullable(),
    method: z.enum([
      'WITH_OFFSET',
      'WALL_CLOCK',
      'NO_TIME',
      'NO_ZONE',
      'LABEL',
      'AMBIGUOUS',
      'NONEXISTENT',
      'INVALID',
      'CONFLICT',
    ]),
    certainty: z.enum(['ESTIMATED', 'CONFIRMED', 'UNKNOWN', 'CONFLICT']),
    period: period.nullable(),
    currency: currency.nullable(),
  })
  .refine(
    (x) =>
      ['WITH_OFFSET', 'WALL_CLOCK'].includes(x.method) === (x.instant !== null) &&
      (!x.instant || !!x.raw) &&
      (x.method !== 'WALL_CLOCK' || !!x.zone),
  );
export const EarningsWindowSchema = z.strictObject({
  offset: z.number().int().min(0).max(3999),
  next: EarningsCursor.nullable(),
});
export const EarningsCoverageSchema = z
  .strictObject({
    from: EarningsDay,
    to: EarningsDay,
    symbols: z
      .array(EarningsSymbol)
      .min(1)
      .max(8)
      .refine((v) => new Set(v).size === v.length),
    dateBasis: z.literal('SOURCE_DATE'),
    complete: z.literal(true),
    recordCount: z.number().int().min(0).max(100),
    nextPage: z.null(),
  })
  .refine((v) => v.from <= v.to);
export const EarningsOriginSchema = z.strictObject({
  source: id,
  sourceUrl: z
    .url({ protocol: /^https$/ })
    .max(1500)
    .refine((v) => {
      const u = new URL(v);
      return !u.username && !u.password && !u.search && !u.hash;
    }),
  asOf: stamp,
  coverage: EarningsCoverageSchema,
});
export const EarningsDeclarationSchema = EarningsOriginSchema.extend({
  fileId: z.string().min(1).max(160),
  index: z.array(z.strictObject({ symbol: EarningsSymbol, date: EarningsDay })).max(100),
}).refine(
  (x) =>
    x.coverage.recordCount === x.index.length &&
    x.index.every(
      (r) =>
        x.coverage.symbols.includes(r.symbol) &&
        r.date >= x.coverage.from &&
        r.date <= x.coverage.to,
    ),
);
export type EarningsTiming = z.infer<typeof EarningsTimingSchema>;
export type EarningsDeclaration = z.infer<typeof EarningsDeclarationSchema>;
