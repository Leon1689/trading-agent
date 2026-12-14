import { z } from 'zod';
import {
  AlphaSymbolSchema,
  AlphaTradingDaySchema,
  AlphaStrikeSchema,
  alphaDays,
  alphaContractId,
} from './alpha-source.ts';
import { QtySchema, PriceTextSchema, ChangeTextSchema, localDay } from './daily-sources.ts';

const count = z.number().int().min(0).max(25000);
const dte = z.number().int().min(0).max(7300);
const snapshot = z.string().regex(/^[a-f0-9]{64}$/);
const day = z.iso.date();
function scaled(text: string): bigint {
  const [integer = '', frac = ''] = text.split('.');
  return BigInt(integer + frac.padEnd(8, '0'));
}
export const AlphaOptionsQuerySchema = z
  .strictObject({
    symbol: AlphaSymbolSchema,
    tradingDay: AlphaTradingDaySchema.optional(),
    side: z.enum(['BOTH', 'CALL', 'PUT']),
    expiryFrom: day.optional(),
    expiryThrough: day.optional(),
    strikeFrom: AlphaStrikeSchema.optional(),
    strikeThrough: AlphaStrikeSchema.optional(),
    minDte: dte.optional(),
    maxDte: dte.optional(),
    minVolume: QtySchema.optional(),
    minOI: QtySchema.optional(),
    minBidSize: QtySchema.optional(),
    minAskSize: QtySchema.optional(),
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
      (!q.strikeFrom || !q.strikeThrough || scaled(q.strikeFrom) <= scaled(q.strikeThrough)) &&
      (q.minDte ?? 0) <= (q.maxDte ?? 7300) &&
      (!q.limit || (q.page - 1) * q.size < q.limit),
  );
export type AlphaQuery = z.infer<typeof AlphaOptionsQuerySchema>;
export function needsAlphaCompute(q: AlphaQuery): boolean {
  return (
    q.minDte !== undefined ||
    q.maxDte !== undefined ||
    q.minVolume !== undefined ||
    q.minOI !== undefined ||
    q.minBidSize !== undefined ||
    q.minAskSize !== undefined ||
    q.twoSided ||
    q.maxSpread !== undefined ||
    q.sort === 'OI' ||
    q.sort === 'VOLUME'
  );
}
const price = PriceTextSchema.nullable();
const qty = QtySchema.nullable();
const decimal = ChangeTextSchema.nullable();
export const AlphaContractSchema = z
  .strictObject({
    id: z.string().regex(/^[A-Z][A-Z0-9]{0,5}\d{6}[CP]\d{8}$/),
    expiry: day,
    dte,
    side: z.enum(['CALL', 'PUT']),
    strike: AlphaStrikeSchema,
    bid: price,
    ask: price,
    last: price,
    mark: price,
    bidSize: qty,
    askSize: qty,
    volume: qty,
    openInterest: qty,
    iv: price,
    delta: z
      .string()
      .regex(/^-?(?:1(?:\.0{1,8})?|0(?:\.\d{1,8})?)$/)
      .nullable(),
    gamma: decimal,
    theta: decimal,
    vega: decimal,
    rho: decimal,
  })
  .refine(
    (r) =>
      (r.bid === null || r.ask === null || scaled(r.ask) >= scaled(r.bid)) &&
      (r.delta === null ||
        !/[1-9]/.test(r.delta) ||
        (r.side === 'CALL' ? !r.delta.startsWith('-') : r.delta.startsWith('-'))),
  );
export type AlphaContract = z.infer<typeof AlphaContractSchema>;
export const alphaFields = [
  'iv',
  'delta',
  'gamma',
  'theta',
  'vega',
  'rho',
  'openInterest',
] as const;
export function matchesAlphaIdentity(r: AlphaContract, symbol: string, date: string): boolean {
  return (
    r.id === alphaContractId(symbol, r.expiry, r.side, r.strike) &&
    r.dte === alphaDays(date, r.expiry)
  );
}
function passes(r: AlphaContract, q: AlphaQuery): boolean {
  if (q.side !== 'BOTH' && r.side !== q.side) return false;
  if (
    r.expiry < (q.expiryFrom ?? '') ||
    r.expiry > (q.expiryThrough ?? '9999-12-31') ||
    r.dte < (q.minDte ?? 0) ||
    r.dte > (q.maxDte ?? 7300)
  )
    return false;
  if (q.strikeFrom && scaled(r.strike) < scaled(q.strikeFrom)) return false;
  if (q.strikeThrough && scaled(r.strike) > scaled(q.strikeThrough)) return false;
  for (const [minimum, actual] of [
    [q.minVolume, r.volume],
    [q.minOI, r.openInterest],
    [q.minBidSize, r.bidSize],
    [q.minAskSize, r.askSize],
  ] as const) {
    if (minimum !== undefined && (actual === null || BigInt(actual) < BigInt(minimum)))
      return false;
  }
  if (q.twoSided || q.maxSpread !== undefined) {
    if (r.bid === null || r.ask === null || scaled(r.bid) === 0n) return false;
    if (q.maxSpread !== undefined && scaled(r.ask) > scaled(r.bid) + scaled(q.maxSpread))
      return false;
  }
  return true;
}
function compare(a: AlphaContract, b: AlphaContract, sort: AlphaQuery['sort']): number {
  if (sort === 'VOLUME' || sort === 'OI') {
    const k = sort === 'VOLUME' ? 'volume' : 'openInterest';
    const x = a[k];
    const y = b[k];
    if (x === null && y !== null) return 1;
    if (x !== null && y === null) return -1;
    if (x !== null && y !== null && x !== y) return BigInt(x) > BigInt(y) ? -1 : 1;
  }
  if (sort !== 'STRIKE' && a.expiry !== b.expiry) return a.expiry < b.expiry ? -1 : 1;
  const x = scaled(a.strike);
  const y = scaled(b.strike);
  if (x !== y) return x < y ? -1 : 1;
  return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
}
export function alphaScreen(
  rows: readonly AlphaContract[],
  query: AlphaQuery,
): { matched: number; selected: number; rows: AlphaContract[] } {
  const list = rows.filter((row) => passes(row, query)).sort((a, b) => compare(a, b, query.sort));
  const selected = Math.min(list.length, query.limit ?? list.length);
  const start = (query.page - 1) * query.size;
  return {
    matched: list.length,
    selected,
    rows: list.slice(start, Math.min(selected, start + query.size)),
  };
}
const page = z.strictObject({
  query: AlphaOptionsQuerySchema,
  snapshot,
  source: z.literal('alphavantage'),
  access: z.enum(['DEMO', 'PERSONAL']),
  derivation: z.literal('SUPPLIER_REPORTED'),
  subscriptionVerified: z.literal(false),
  executionAuthorized: z.literal(false),
  tradingDay: AlphaTradingDaySchema,
  receivedAt: z.iso.datetime(),
  quotePrecision: z.literal('REPORT_DAY_ONLY'),
  quoteAsOf: z.null(),
  tradeAsOf: z.null(),
  greeksAsOf: z.null(),
  ivAsOf: z.null(),
  oiAsOf: z.null(),
  multiplier: z.null(),
  priceUnit: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
  metricUnit: z.literal('PROVIDER_NATIVE_UNVERIFIED'),
  oiUnit: z.literal('CONTRACTS'),
  total: count.min(1),
  terms: z
    .array(z.strictObject({ expiry: day, dte, count: count.min(1) }))
    .min(1)
    .max(500),
  missing: z.strictObject({
    iv: count,
    delta: count,
    gamma: count,
    theta: count,
    vega: count,
    rho: count,
    openInterest: count,
  }),
  matched: count,
  selected: count,
  rows: z.array(AlphaContractSchema).max(50),
});
export type AlphaPage = z.infer<typeof page>;
export const AlphaPageSchema = page.refine((p) => {
  const q = p.query;
  if (p.access === 'DEMO' && (q.symbol !== 'IBM' || q.tradingDay)) return false;
  if (
    (q.snapshot && q.snapshot !== p.snapshot) ||
    (q.tradingDay && q.tradingDay !== p.tradingDay) ||
    p.tradingDay > localDay(p.receivedAt, 'America/New_York') ||
    p.matched > p.total ||
    p.selected !== Math.min(p.matched, q.limit ?? p.matched)
  )
    return false;
  const start = (q.page - 1) * q.size;
  if (
    (start > 0 && start >= p.selected) ||
    p.rows.length !== Math.max(0, Math.min(q.size, p.selected - start))
  )
    return false;
  if (
    new Set(p.rows.map((r) => r.id)).size !== p.rows.length ||
    p.terms.reduce((n, t) => n + t.count, 0) !== p.total
  )
    return false;
  if (
    alphaFields.some(
      (k) =>
        p.missing[k] > p.total ||
        p.rows.filter((r) => r[k] === null).length > p.missing[k] ||
        p.rows.filter((r) => r[k] !== null).length > p.total - p.missing[k],
    )
  )
    return false;
  if (
    !p.terms.every(
      (t, i) =>
        t.dte === alphaDays(p.tradingDay, t.expiry) &&
        (i === 0 || t.expiry > p.terms[i - 1]!.expiry),
    )
  )
    return false;
  return p.rows.every(
    (r, i) =>
      matchesAlphaIdentity(r, q.symbol, p.tradingDay) &&
      passes(r, q) &&
      p.terms.some(
        (t) =>
          t.expiry === r.expiry &&
          t.count >= p.rows.filter((other) => other.expiry === r.expiry).length,
      ) &&
      (i === 0 || compare(p.rows[i - 1]!, r, q.sort) < 0),
  );
});
export const AlphaReadSchema = z
  .strictObject({
    source: z.literal('alphavantage'),
    mode: z.literal('delay_unverified'),
    complete: z.literal(false),
    receivedAt: z.iso.datetime(),
    asOf: z.null(),
    data: AlphaPageSchema,
    missing: z.tuple([
      z.literal('quote_and_trade_times'),
      z.literal('greeks_iv_oi_times'),
      z.literal('metric_unit_scale'),
      z.literal('contract_multiplier'),
      z.literal('subscription_not_verified'),
    ]),
  })
  .refine((v) => v.receivedAt === v.data.receivedAt);
export function matchesAlpha(input: unknown, value: unknown): boolean {
  const q = AlphaOptionsQuerySchema.safeParse(input);
  const v = AlphaReadSchema.safeParse(value);
  return q.success && v.success && JSON.stringify(q.data) === JSON.stringify(v.data.data.query);
}
