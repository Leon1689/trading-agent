import { z } from 'zod';
import { QtySchema, PriceTextSchema, localDay } from './daily-sources.ts';
import {
  TaifexProductSchema,
  TaifexSeriesSchema,
  TaifexDirectionSchema,
  TaifexDeltaSchema,
  TaifexStrikeSchema,
  dayGap,
  normalizeStrike,
  optionKey,
  taifexRoot,
  taifexPaths,
  taifexProducts,
} from './taifex-sources.ts';

const snapshot = z.string().regex(/^[a-f0-9]{64}$/);
const day = z.iso.date();
const dte = z.number().int().min(0).max(730);
const count = z.number().int().min(0).max(25000);
export const TaifexQuerySchema = z
  .strictObject({
    product: TaifexProductSchema,
    side: z.enum(['BOTH', 'PUT', 'CALL']),
    series: TaifexSeriesSchema.optional(),
    expiryFrom: day.optional(),
    expiryThrough: day.optional(),
    minDte: dte.optional(),
    maxDte: dte.optional(),
    minVolume: QtySchema.optional(),
    minOI: QtySchema.optional(),
    maxSpread: PriceTextSchema.optional(),
    twoSided: z.boolean(),
    sort: z.enum(['EXPIRY', 'VOLUME', 'OI', 'STRIKE']),
    limit: count.min(1).optional(),
    size: z.union([z.literal(5), z.literal(10), z.literal(20), z.literal(50)]),
    page: z.number().int().min(1).max(5000),
    snapshot: snapshot.optional(),
  })
  .refine(
    (q) =>
      (q.page === 1 || !!q.snapshot) &&
      (!q.expiryFrom || !q.expiryThrough || q.expiryFrom <= q.expiryThrough) &&
      (q.minDte ?? 0) <= (q.maxDte ?? 730) &&
      (!q.limit || (q.page - 1) * q.size < q.limit),
  );
export type TaifexQuery = z.infer<typeof TaifexQuerySchema>;
export const TaifexRowSchema = z.strictObject({
  id: z.string().min(10).max(80),
  series: TaifexSeriesSchema,
  strike: TaifexStrikeSchema,
  side: TaifexDirectionSchema,
  expiry: day.nullable(),
  dte: dte.nullable(),
  close: PriceTextSchema.nullable(),
  bid: PriceTextSchema.nullable(),
  ask: PriceTextSchema.nullable(),
  volume: QtySchema.nullable(),
  openInterest: QtySchema.nullable(),
  halted: z.boolean(),
  delta: TaifexDeltaSchema.nullable(),
});
export type TaifexRow = z.infer<typeof TaifexRowSchema>;
const term = z.strictObject({
  series: TaifexSeriesSchema,
  expiry: day.nullable(),
  dte: dte.nullable(),
  count: count.min(1),
  unmapped: count,
  missingDelta: count,
});
export type TaifexTerm = z.infer<typeof term>;
const metadata = z.strictObject({
  query: TaifexQuerySchema,
  snapshot,
  tradingDay: day,
  session: z.literal('REGULAR'),
  timeZone: z.literal('Asia/Taipei'),
  underlying: z.enum(['TAIEX', '2330']),
  multiplier: z.union([z.literal(50), z.literal(2000)]),
  multiplierUnit: z.enum(['TWD_PER_INDEX_POINT', 'SHARES_PER_CONTRACT']),
  specs: z.url({ protocol: /^https$/ }),
  right: z.literal('PUBLIC_OGL_TW_1'),
  priceUnit: z.literal('POINTS'),
  quantityUnit: z.literal('CONTRACTS'),
  quotePrecision: z.literal('DAY'),
  oiPrecision: z.literal('REPORT_DAY_ONLY'),
  quoteUrl: z.literal(taifexRoot + taifexPaths.quotes),
  deltaUrl: z.literal(taifexRoot + taifexPaths.deltas),
  quoteReceivedAt: z.iso.datetime(),
  deltaReceivedAt: z.iso.datetime(),
  deltaAsOf: z.null(),
  deltaUnit: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
  iv: z.null(),
  gamma: z.null(),
  theta: z.null(),
  vega: z.null(),
  quoteRows: count.min(1),
  deltaRows: count.min(1),
  regularRows: count.min(1),
  metricRows: count,
  unmapped: count,
  unusedMetrics: count,
  missingDelta: count,
  terms: z.array(term).min(1).max(52),
  matched: count,
  selected: count,
  rows: z.array(TaifexRowSchema).max(50),
});
export type TaifexPage = z.infer<typeof metadata>;
function scaled(s: string): bigint {
  const [n = '', f = ''] = s.split('.');
  return BigInt(n + f.padEnd(8, '0'));
}
function passes(r: TaifexRow, q: TaifexQuery): boolean {
  if (
    r.id !== optionKey(q.product, r.series, r.strike, r.side) ||
    normalizeStrike(r.strike) !== r.strike
  )
    return false;
  if (q.side !== 'BOTH' && q.side !== r.side) return false;
  if (q.series && r.series !== q.series) return false;
  if (
    r.delta !== null &&
    (!r.expiry || (r.side === 'CALL' ? Number(r.delta) < 0 : Number(r.delta) > 0))
  )
    return false;
  if (
    (q.expiryFrom || q.expiryThrough || q.minDte !== undefined || q.maxDte !== undefined) &&
    (r.expiry === null ||
      r.dte === null ||
      r.expiry < (q.expiryFrom ?? '') ||
      r.expiry > (q.expiryThrough ?? '9999-12-31') ||
      r.dte < (q.minDte ?? 0) ||
      r.dte > (q.maxDte ?? 730))
  )
    return false;
  if (q.minVolume !== undefined && (r.volume === null || BigInt(r.volume) < BigInt(q.minVolume)))
    return false;
  if (
    q.minOI !== undefined &&
    (r.openInterest === null || BigInt(r.openInterest) < BigInt(q.minOI))
  )
    return false;
  if (r.ask !== null && r.bid !== null && scaled(r.ask) < scaled(r.bid)) return false;
  if (q.twoSided || q.maxSpread !== undefined) {
    if (r.halted || !r.bid || !r.ask || !/[1-9]/.test(r.bid)) return false;
    if (q.maxSpread !== undefined && scaled(r.ask) > scaled(r.bid) + scaled(q.maxSpread))
      return false;
  }
  return true;
}
function precedes(a: TaifexRow, b: TaifexRow, q: TaifexQuery): boolean {
  if (q.sort === 'OI' || q.sort === 'VOLUME') {
    const k = q.sort === 'OI' ? 'openInterest' : 'volume';
    const diff = BigInt(a[k] ?? '-1') - BigInt(b[k] ?? '-1');
    if (diff !== 0n) return diff > 0n;
  }
  if (q.sort !== 'STRIKE' && a.dte !== b.dte) return (a.dte ?? 731) < (b.dte ?? 731);
  if (a.strike !== b.strike) return scaled(a.strike) < scaled(b.strike);
  if (a.dte !== b.dte) return (a.dte ?? 731) < (b.dte ?? 731);
  return a.id < b.id;
}
function coherent(v: TaifexPage): boolean {
  if (!metadata.safeParse(v).success) return false;
  const q = v.query;
  const s = taifexProducts[q.product];
  const first = (q.page - 1) * q.size;
  if (q.snapshot && q.snapshot !== v.snapshot) return false;
  if (
    s.multiplier !== v.multiplier ||
    s.multiplierUnit !== v.multiplierUnit ||
    s.underlying !== v.underlying ||
    s.specs !== v.specs
  )
    return false;
  if (
    v.tradingDay > localDay(v.quoteReceivedAt, 'Asia/Taipei') ||
    Date.parse(v.deltaReceivedAt) < Date.parse(v.quoteReceivedAt)
  )
    return false;
  if (
    v.regularRows > v.quoteRows ||
    v.metricRows > v.deltaRows ||
    v.unmapped > v.missingDelta ||
    v.missingDelta > v.regularRows ||
    v.metricRows - v.unusedMetrics !== v.regularRows - v.unmapped ||
    v.matched > v.regularRows ||
    v.selected !== Math.min(q.limit ?? v.matched, v.matched) ||
    v.rows.length !== Math.min(Math.max(0, v.selected - first), q.size)
  )
    return false;
  const terms = new Map(v.terms.map((t) => [t.series, t]));
  if (terms.size !== v.terms.length || new Set(v.rows.map((r) => r.id)).size !== v.rows.length)
    return false;
  for (const key of ['count', 'unmapped', 'missingDelta'] as const)
    if (v.terms.reduce((sum, t) => sum + t[key], 0) !== (key === 'count' ? v.regularRows : v[key]))
      return false;
  for (const t of terms.values()) {
    if (t.unmapped > t.missingDelta || t.missingDelta > t.count) return false;
    if (
      t.expiry === null
        ? t.dte !== null || t.unmapped !== t.count
        : t.unmapped === t.count ||
          t.expiry.replaceAll('-', '').slice(0, 6) !== t.series.slice(0, 6) ||
          dayGap(v.tradingDay, t.expiry) !== t.dte
    )
      return false;
    const present = v.rows.filter((r) => r.series === t.series);
    if (
      present.filter((r) => r.delta === null).length > t.missingDelta ||
      present.filter((r) => r.delta !== null).length > t.count - t.missingDelta ||
      present.filter((r) => !r.expiry).length > t.unmapped ||
      present.filter((r) => !!r.expiry).length > t.count - t.unmapped
    )
      return false;
  }
  return v.rows.every((r, i) => {
    const prev = v.rows[i - 1];
    const t = terms.get(r.series);
    return (
      !!t &&
      passes(r, q) &&
      (!prev || precedes(prev, r, q)) &&
      (r.expiry === null ? r.dte === null : r.expiry === t.expiry && r.dte === t.dte)
    );
  });
}
export const TaifexPageSchema = metadata.refine(coherent);
export const TaifexReadSchema = z
  .strictObject({
    source: z.literal('taifex'),
    asOf: z.null(),
    mode: z.literal('delay_unverified'),
    receivedAt: z.iso.datetime(),
    complete: z.literal(false),
    missing: z.tuple([
      z.literal('intraday_time'),
      z.literal('delta_effective_time'),
      z.literal('iv_gamma_theta_vega'),
    ]),
    data: TaifexPageSchema,
  })
  .refine((v) => v.receivedAt === v.data.deltaReceivedAt);
export function matchesTaifex(input: unknown, value: unknown): boolean {
  const q = TaifexQuerySchema.safeParse(input);
  const result = TaifexReadSchema.safeParse(value);
  return (
    q.success && result.success && JSON.stringify(q.data) === JSON.stringify(result.data.data.query)
  );
}
