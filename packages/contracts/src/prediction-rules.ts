import { z } from 'zod';
import { BookPriceSchema } from './prediction-depth.ts';

const ticker = z
  .string()
  .regex(/^[A-Z0-9_.-]{1,200}$/)
  .refine((v) => v !== '.' && v !== '..');
const time = z.iso.datetime({ offset: true }).nullable();
const notice = z.string().min(1).max(60000);
export const PredictionMarketKeySchema = z.discriminatedUnion('platform', [
  z.object({ platform: z.literal('kalshi'), id: ticker }),
  z.object({ platform: z.literal('polymarket'), id: z.string().regex(/^\d{1,30}$/) }),
]);
export const KalshiSeriesSchema = z.strictObject({
  eventId: ticker,
  seriesId: ticker,
  terms: z
    .string()
    .regex(/^https:\/\/assets\.kalshi\.com\/contract_terms\/[a-zA-Z0-9_.-]+\.pdf$/)
    .nullable(),
  sources: z
    .array(
      z.strictObject({ name: z.string().min(1).max(500), url: z.string().max(2048).nullable() }),
    )
    .max(100),
  prohibitions: z.array(notice).max(100),
});
export type KalshiSeries = z.infer<typeof KalshiSeriesSchema>;

export const StrictBoundarySchema = z.strictObject({
  operator: z.enum(['greater', 'less']),
  threshold: z.string().regex(/^-?(?:0|[1-9]\d{0,29})(?:\.\d{1,28})?$/),
  equalityQualifies: z.literal(false),
});
export const PredictionReplySchema = z
  .strictObject({
    state: z.literal('FOUND'),
    groupLabel: z.string().min(1).max(1000).nullable().optional(),
    platformEndDate: time.optional(),
    excerpts: z.array(z.string().min(1).max(1000)).max(4).optional(),
    market: PredictionMarketKeySchema,
    quoteAsOf: time,
    receivedAt: time,
    boundary: StrictBoundarySchema.nullable(),
    sourceHasResult: z.boolean(),
    prices: z
      .array(
        z.strictObject({
          label: z.string().min(1).max(500),
          price: z
            .string()
            .refine((v) => BookPriceSchema.safeParse(v).success)
            .nullable(),
        }),
      )
      .max(12),
  })
  .refine(
    (v) =>
      (!v.boundary || v.market.platform === 'kalshi') &&
      (!v.platformEndDate || v.market.platform === 'polymarket'),
  );
export type PredictionReply = z.infer<typeof PredictionReplySchema>;
/** Each field is an observation, not an assertion that a market resolved.
 * In particular never treat closing, expected expiration or 0/1 prices as proof. */
export const PredictionSettlementSchema = z
  .discriminatedUnion('platform', [
    z.strictObject({
      platform: z.literal('kalshi'),
      id: ticker,
      eventId: ticker.nullable(),
      primary: notice.nullable(),
      supplement: notice.nullable(),
      result: z.string().min(1).max(500).nullable(),
      settlementValue: BookPriceSchema.nullable(),
      opensAt: time,
      closesAt: time,
      expectedExpiration: time,
      latestExpiration: time.optional(),
      boundary: StrictBoundarySchema.nullable().optional(),
      expiration: time,
      settledAt: time,
      series: KalshiSeriesSchema.nullable(),
    }),
    z.strictObject({
      platform: z.literal('polymarket'),
      id: z.string().regex(/^\d{1,30}$/),
      description: notice.nullable(),
      resolutionSource: z.string().min(1).max(4096).nullable(),
      resolutionStatus: z.string().min(1).max(200).nullable(),
      opensAt: time,
      endsAt: time,
      groupLabel: z.string().min(1).max(1000).nullable().optional(),
      closedAt: time,
    }),
  ])
  .refine((v) => v.platform !== 'kalshi' || !v.series || v.series.eventId === v.eventId);
export type PredictionSettlement = z.infer<typeof PredictionSettlementSchema>;

export function predictionDataUrl(key: unknown): string | null {
  const k = PredictionMarketKeySchema.safeParse(key);
  if (!k.success) return null;
  const host =
    k.data.platform === 'kalshi'
      ? 'https://external-api.kalshi.com/trade-api/v2'
      : 'https://gamma-api.polymarket.com';
  return host + '/markets/' + encodeURIComponent(k.data.id);
}

/** Recognize literal terminology only. These cues neither evaluate a
 * correction nor decide which clause a platform will invoke. */
export function usesStationDay(text: string): boolean {
  return /\bAn observation counts if its time stamp, converted to the station's local time \(including any daylight-saving shift in effect\), falls on the observation date\./i.test(
    text,
  );
}
export function holdsUntilEarlier(text: string): boolean {
  return /\bmaterial error in the initial non-preliminary publication, Expiration may be held until the publication of a non-materially-erroneous data revision or until the Expiration Date, whichever comes first\b/i.test(
    text,
  );
}
export function settlementLanguage(text: string): {
  nonPreliminary: boolean;
  noDataFairPrice: boolean;
} {
  return {
    nonPreliminary: /\bmaterial error in the initial non-preliminary publication\b/i.test(text),
    noDataFairPrice:
      /\bIf no data is available at the end of this period, [^.\n]{0,120}\b(?:the )?last fair price determined by Kalshi\b/i.test(
        text,
      ),
  };
}

/** Shift the decimal point on an already validated source price. No
 * complement is synthesized for a missing side. */
export function impliedPercent(price: unknown): string | null {
  if (typeof price !== 'string') return null;
  const p = BookPriceSchema.safeParse(price);
  if (!p.success) return null;
  const [whole = '0', tail = ''] = p.data.split('.');
  const digits = whole + tail.padEnd(2, '0');
  const integer = digits.slice(0, 3).replace(/^0+(?=\d)/, '');
  return integer + (digits.length > 3 ? '.' + digits.slice(3) : '');
}
