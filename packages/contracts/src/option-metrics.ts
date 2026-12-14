import { z } from 'zod';
import { metadataToken, OptionReportingSchema, MetricMeaningSchema } from './option-reporting.ts';

export const SupplierDecimalSchema = z
  .string()
  .max(80)
  .regex(/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i)
  .refine((value) => Number.isFinite(Number(value)));
const optionalScalar = z.union([z.string(), z.number().finite()]).nullish();
export const OptionMetadataRowSchema = z.object({
  symbol: z.string().min(1).max(80),
  root_symbol: z.string().min(1).max(24).nullish(),
  underlying_symbol: z.string().min(1).max(24),
  expiration_date: z.iso.date(),
  type: z.enum(['call', 'put']),
  strike_price: SupplierDecimalSchema.refine((value) => Number(value) > 0),
  open_interest: z
    .string()
    .regex(/^\d{1,24}$/)
    .nullish(),
  open_interest_date: z.iso.date().nullish(),
});
export const OptionMetadataSourceSchema = z.object({
  option_contracts: z.array(z.unknown()).max(1000),
  next_page_token: metadataToken.nullish(),
});
export const SupplierMetricInputSchema = z.object({
  impliedVolatility: optionalScalar,
  greeks: z
    .object({
      delta: optionalScalar,
      gamma: optionalScalar,
      theta: optionalScalar,
      vega: optionalScalar,
      rho: optionalScalar,
    })
    .nullish(),
});

/** Source values remain native. A quote timestamp is never a Greek calculation timestamp. */
export const SupplierOptionMetricsSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    reporting: OptionReportingSchema.optional(),
    meanings: MetricMeaningSchema.optional(),
    source: z.literal('alpaca'),
    derivation: z.literal('SUPPLIER_REPORTED'),
    feed: z.enum(['opra', 'indicative']),
    receivedAt: z.iso.datetime({ offset: true }),
    quoteAsOf: z.iso.datetime({ offset: true }).nullable(),
    tradeAsOf: z.iso.datetime({ offset: true }).nullable(),
    greeksAsOf: z.null(),
    ivAsOf: z.null(),
    ivUnit: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
    greekUnits: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
    impliedVolatility: SupplierDecimalSchema.refine((value) => !value.startsWith('-')).nullable(),
    greeks: z.strictObject({
      delta: SupplierDecimalSchema.nullable(),
      gamma: SupplierDecimalSchema.nullable(),
      theta: SupplierDecimalSchema.nullable(),
      vega: SupplierDecimalSchema.nullable(),
      rho: SupplierDecimalSchema.nullable(),
    }),
    openInterest: z
      .strictObject({
        value: z
          .string()
          .regex(/^\d{1,24}$/)
          .nullable(),
        dataDate: z.iso.date().nullable(),
        receivedAt: z.iso.datetime({ offset: true }).nullable(),
        unit: z.literal('CONTRACTS'),
        source: z.enum(['alpaca_contract_metadata', 'UNAVAILABLE']),
        reason: z.string().min(1).max(120).nullable(),
      })
      .refine(
        (value) =>
          value.source === 'UNAVAILABLE'
            ? value.value === null &&
              value.dataDate === null &&
              value.receivedAt === null &&
              value.reason !== null
            : value.receivedAt !== null &&
              (value.value === null ? value.reason !== null : value.reason === null),
        'Open interest authority and missing state conflict',
      ),
  })
  .refine((m) => {
    const info = m.reporting;
    if (!info) return !m.meanings;
    if (!m.meanings || info.feedRequested !== m.feed) return false;
    const oi = m.openInterest;
    if ((info.matchPage !== null) !== (oi.source === 'alpaca_contract_metadata')) return false;
    if (info.terms && info.terms.receivedAt !== oi.receivedAt) return false;
    if (oi.receivedAt && Date.parse(oi.receivedAt) < Date.parse(m.receivedAt)) return false;
    if (
      info.quoteNativeTime !== null &&
      (!m.quoteAsOf || Date.parse(info.quoteNativeTime) !== Date.parse(m.quoteAsOf))
    )
      return false;
    if (
      info.tradeNativeTime !== null &&
      (!m.tradeAsOf || Date.parse(info.tradeNativeTime) !== Date.parse(m.tradeAsOf))
    )
      return false;
    return true;
  });
export type SupplierOptionMetrics = z.infer<typeof SupplierOptionMetricsSchema>;

export const OptionResearchQuerySchema = z
  .strictObject({
    symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/),
    from: z.iso.date(),
    to: z.iso.date(),
    right: z.enum(['CALL', 'PUT']),
    limit: z.number().int().min(1).max(100),
    cursor: z
      .string()
      .min(1)
      .max(2000)
      .regex(/^[\w+=/.:~-]+$/)
      .optional(),
  })
  .refine((value) => value.from <= value.to, 'Expiration range is reversed');
export type OptionResearchQuery = z.infer<typeof OptionResearchQuerySchema>;
