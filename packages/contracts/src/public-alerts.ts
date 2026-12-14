import { z } from 'zod';
import { DisclosureLookupSchema, PolicyLookupSchema, PublicEventSchema } from './public-events.ts';
import { PriceTextSchema } from './daily-sources.ts';
import { PredictionBookViewSchema } from './prediction-depth.ts';

const close = z.strictObject({
  kind: z.literal('TWSE_CLOSE'),
  code: z.string().regex(/^\d{4}$/),
  maxLagDays: z.number().int().min(0).max(31),
  thresholdText: PriceTextSchema.refine((s) => /[1-9]/.test(s)),
});
const events = z.strictObject({
  kind: z.literal('EVENTS'),
  requested: z.union([DisclosureLookupSchema, PolicyLookupSchema]),
  since: z.iso.datetime({ offset: true }),
  lookbackHours: z.number().int().min(1).max(8760),
  keyword: z.string().trim().min(1).max(100).nullable(),
});
const book = z.strictObject({
  kind: z.literal('CLOB'),
  marketId: z.string().regex(/^\d{1,30}$/),
  outcomeIndex: z.number().int().min(0).max(100),
  outcomeLabel: z.string().trim().min(1).max(500),
  side: z.enum(['ask', 'bid']),
  thresholdText: z.string().regex(/^(?:0(?:\.\d{1,28})?|1(?:\.0{1,28})?)$/),
});
export const PublicAlertTargetSchema = z.discriminatedUnion('kind', [close, events, book]);
export type PublicTarget = z.infer<typeof PublicAlertTargetSchema>;
export const publicAlertOps = [
  'market.twseStocks',
  'market.policy',
  'market.disclosures',
  'predict.orderbook',
] as const;
export function publicRoute(target: PublicTarget): {
  sourceOperation: (typeof publicAlertOps)[number];
  sourceArgs: Record<string, string | number | boolean>;
  field: string;
} {
  switch (target.kind) {
    case 'TWSE_CLOSE':
      return {
        sourceOperation: 'market.twseStocks',
        sourceArgs: { transient: true },
        field: 'row.close',
      };
    case 'EVENTS':
      return {
        sourceOperation: 'cik' in target.requested ? 'market.disclosures' : 'market.policy',
        sourceArgs: { ...target.requested },
        field: 'events.newCount',
      };
    case 'CLOB':
      return {
        sourceOperation: 'predict.orderbook',
        sourceArgs: {
          platform: 'polymarket',
          id: target.marketId,
          outcomeIndex: target.outcomeIndex,
        },
        field: target.side === 'ask' ? 'data.bestAsk' : 'data.bestBid',
      };
  }
}
export function verifiedPublicInput(v: {
  sourceOperation: string;
  sourceArgs: Record<string, unknown>;
  field: string;
  timezone?: string;
  publicTarget?: PublicTarget;
  comparator: string;
  threshold: number;
}): boolean {
  const t = v.publicTarget;
  if (!t) return !publicAlertOps.some((name) => v.sourceOperation === name);
  const route = publicRoute(t);
  return (
    !!v.timezone &&
    v.sourceOperation === route.sourceOperation &&
    v.field === route.field &&
    Object.keys(v.sourceArgs).length === Object.keys(route.sourceArgs).length &&
    Object.entries(route.sourceArgs).every(([k, x]) => v.sourceArgs[k] === x) &&
    (t.kind === 'EVENTS'
      ? v.comparator === 'gte' &&
        Number.isSafeInteger(v.threshold) &&
        v.threshold >= 1 &&
        v.threshold <= ('cik' in t.requested ? 500 : 200)
      : v.threshold === Number(t.thresholdText))
  );
}
export const BookBindingSchema = z.strictObject({
  conditionId: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  assetId: z.string().regex(/^(?:[0-9]{1,100}|0x[0-9a-fA-F]{1,100})$/),
});
const time = z.iso.datetime({ offset: true });
export const AlertBookSchema = z
  .object({
    source: z.literal('polymarket'),
    mode: z.literal('live'),
    accessMode: z.literal('READ_ONLY'),
    priceUnit: z.literal('USD_per_1_USD_binary_payout'),
    quantityUnit: z.literal('CONTRACTS'),
    asOf: time,
    receivedAt: time,
    missing: z.array(z.literal('fees_not_included')).max(1),
    data: PredictionBookViewSchema.and(
      z.object({ binding: BookBindingSchema, active: z.literal(true), closesAt: time }),
    ),
  })
  .refine(
    (r) =>
      r.asOf === r.data.asOf &&
      r.data.askBasis === 'EXPLICIT_SELL_BOOK' &&
      Date.parse(r.asOf) <= Date.parse(r.receivedAt),
  );

export const PublicReleaseListSchema = z.array(PublicEventSchema).min(1).max(500);
