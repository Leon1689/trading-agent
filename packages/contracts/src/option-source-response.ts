import { z } from 'zod';
import { SupplierOptionMetricsSchema, SupplierDecimalSchema } from './option-metrics.ts';
import { metadataToken } from './option-reporting.ts';

const timestamp = z.iso.datetime({ offset: true });
const decimal = SupplierDecimalSchema.nullable();
const optionRow = z.strictObject({
  contract: z.string().max(80),
  underlying: z.string().max(24),
  expiration: z.iso.date(),
  right: z.enum(['CALL', 'PUT']),
  strike: SupplierDecimalSchema,
  bid: decimal,
  ask: decimal,
  asOf: timestamp.nullable(),
  last: decimal,
  impliedVolatility: decimal,
  greeks: SupplierOptionMetricsSchema.shape.greeks,
  greekUnits: z.literal('provider_native_units_unverified'),
  supplierMetrics: SupplierOptionMetricsSchema,
  openInterest: z.string().nullable(),
  openInterestDate: z.iso.date().nullable(),
  multiplier: z.null(),
  deliverables: z.null(),
  volume: z.null(),
  raw: z.record(z.string(), z.unknown()),
});
const response = z.strictObject({
  source: z.literal('alpaca'),
  mode: z.enum(['live', 'delayed']),
  asOf: timestamp.nullable(),
  receivedAt: timestamp,
  feed: z.enum(['indicative', 'opra']),
  missing: z.array(z.string().min(1).max(120)).max(50),
  documentation: z.literal('https://docs.alpaca.markets/us/reference/optionchain'),
  complete: z.boolean(),
  nextCursor: metadataToken.nullable(),
  data: z.array(optionRow).max(1000),
});
export function matchesOptionPage(input: Record<string, unknown>, value: unknown): boolean {
  const check = response.safeParse(value);
  if (!check.success || typeof input.symbol !== 'string') return false;
  const { data, mode, feed, complete, nextCursor, missing, asOf, receivedAt } = check.data;
  if ((mode === 'live') !== (feed === 'opra') || complete !== (nextCursor === null)) return false;
  if (
    !missing.includes('feed_subscription_not_independently_verified') ||
    !missing.includes('greek_unit_verification')
  )
    return false;
  if (
    (typeof input.limit === 'number' && data.length > input.limit) ||
    new Set(data.map((r) => r.contract)).size !== data.length
  )
    return false;
  const symbol = input.symbol.toUpperCase();
  if (
    (data
      .flatMap((r) => (r.asOf ? [r.asOf] : []))
      .sort()
      .at(-1) ?? null) !== asOf
  )
    return false;
  return data.every((row) => {
    const m = row.supplierMetrics;
    const r = m.reporting;
    if (
      !r ||
      r.contract !== row.contract ||
      r.underlying !== row.underlying ||
      row.underlying !== symbol ||
      r.strike !== row.strike ||
      r.expiry !== row.expiration ||
      r.side !== row.right
    )
      return false;
    if (
      (typeof input.from === 'string' && row.expiration < input.from) ||
      (typeof input.to === 'string' && row.expiration > input.to) ||
      (typeof input.right === 'string' && input.right.toUpperCase() !== row.right)
    )
      return false;
    if (
      m.feed !== feed ||
      m.quoteAsOf !== row.asOf ||
      Date.parse(m.receivedAt) > Date.parse(receivedAt)
    )
      return false;
    if (m.openInterest.receivedAt && Date.parse(m.openInterest.receivedAt) > Date.parse(receivedAt))
      return false;
    if (
      m.impliedVolatility !== row.impliedVolatility ||
      m.openInterest.value !== row.openInterest ||
      m.openInterest.dataDate !== row.openInterestDate
    )
      return false;
    return JSON.stringify(m.greeks) === JSON.stringify(row.greeks);
  });
}
