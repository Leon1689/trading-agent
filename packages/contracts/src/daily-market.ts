import { z } from 'zod';
import {
  QtySchema,
  PriceTextSchema,
  ChangeTextSchema,
  StockRowSchema,
  localDay,
  twseRoot,
  dailyPaths,
  curveUrl,
  YieldDaySchema,
} from './daily-sources.ts';

export const RankOrderSchema = z.enum([
  'TRADES',
  'SHARES',
  'AMOUNT',
  'GAIN',
  'LOSS',
  'GAIN_PCT',
  'LOSS_PCT',
]);
export type RankOrder = z.infer<typeof RankOrderSchema>;
const snapshot = z.string().regex(/^[a-f0-9]{64}$/);
export const BoardLookupSchema = z
  .strictObject({ snapshot: snapshot.optional(), transient: z.literal(true).optional() })
  .refine((v) => !v.transient || !v.snapshot);
export const IndexLookupSchema = z.strictObject({});
export const TreasuryLookupSchema = z.strictObject({ year: z.number().int().min(2020).max(2099) });
export const RankQuerySchema = z
  .strictObject({
    kind: z.literal('RANK'),
    order: RankOrderSchema,
    search: z.string().trim().min(1).max(40).optional(),
    industry: z
      .string()
      .regex(/^[0-9A-Z]{1,12}$/)
      .optional(),
    minTrades: QtySchema.optional(),
    minShares: QtySchema.optional(),
    minAmount: QtySchema.optional(),
    page: z.number().int().min(1).max(1000),
    size: z.union([z.literal(5), z.literal(10), z.literal(20), z.literal(50)]),
    snapshot: snapshot.optional(),
  })
  .refine((q) => q.page === 1 || !!q.snapshot);
export const OverviewQuerySchema = z
  .strictObject({
    kind: z.literal('OVERVIEW'),
    index: z.boolean(),
    treasury: TreasuryLookupSchema.optional(),
  })
  .refine((q) => q.index || !!q.treasury);
export const DailyQuerySchema = z.union([RankQuerySchema, OverviewQuerySchema]);
export type DailyQuery = z.infer<typeof DailyQuerySchema>;
export type RankQuery = z.infer<typeof RankQuerySchema>;
const at = z.iso.datetime();
const common = {
  mode: z.literal('delay_unverified'),
  asOf: z.null(),
  receivedAt: at,
  complete: z.boolean(),
  missing: z.array(z.string().min(1).max(80)).max(6),
};
const day = z.iso.date();
const count = z.number().int().min(0).max(5000);
const boardMeta = {
  day,
  rosterDay: day,
  unit: z.literal('TWD'),
  snapshot,
  stocksUrl: z.literal(twseRoot + dailyPaths.stocks),
  rosterUrl: z.literal(twseRoot + dailyPaths.companies),
  rosterSize: count,
  stockFileSize: count,
  memberCount: count,
  missingClose: count,
  notTraded: count,
  unmatched: count,
  notYetListed: count,
  excludedProducts: count,
};
function reconciled(v: {
  memberCount: number;
  notYetListed: number;
  excludedProducts: number;
  unmatched: number;
  stockFileSize: number;
  rosterSize: number;
  missingClose: number;
  notTraded: number;
}): boolean {
  return (
    v.memberCount > 0 &&
    v.memberCount + v.notYetListed + v.excludedProducts + v.unmatched === v.stockFileSize &&
    v.rosterSize >= v.memberCount + v.notYetListed + v.excludedProducts &&
    v.missingClose <= v.memberCount &&
    v.notTraded <= v.memberCount
  );
}
export const BoardReadSchema = z
  .strictObject({
    ...common,
    source: z.literal('twse'),
    data: z.strictObject({ ...boardMeta, rows: z.array(StockRowSchema).min(1).max(5000) }),
  })
  .refine((v) => {
    const data = v.data;
    const today = localDay(v.receivedAt, 'Asia/Taipei');
    return (
      data.day <= today &&
      data.rosterDay <= today &&
      reconciled(data) &&
      data.rows.every(
        (r) => /^\d{4}$/.test(r.code) && r.industry !== '91' && !/-DR$/i.test(r.name),
      ) &&
      data.rows.length === data.memberCount &&
      new Set(data.rows.map((r) => r.code)).size === data.memberCount &&
      data.rows.filter((r) => !r.close).length === data.missingClose &&
      data.rows.filter((r) => !r.shares || r.shares === '0' || !r.trades || r.trades === '0')
        .length === data.notTraded &&
      v.complete ===
        data.rows.every((r) =>
          [r.trades, r.amount, r.shares, r.close, r.change].every((x) => x !== null),
        )
    );
  });
export type BoardRead = z.infer<typeof BoardReadSchema>;
export const IndexReadSchema = z
  .strictObject({
    ...common,
    source: z.literal('twse'),
    data: z.strictObject({
      day,
      url: z.literal(twseRoot + dailyPaths.index),
      id: z.literal('TAIEX'),
      unit: z.literal('POINTS'),
      points: PriceTextSchema.refine((s) => /[1-9]/.test(s)),
      change: ChangeTextSchema,
      shares: QtySchema,
      amount: QtySchema,
      trades: QtySchema,
    }),
  })
  .refine((v) => v.complete && v.data.day <= localDay(v.receivedAt, 'Asia/Taipei'));
export const TreasuryReadSchema = z
  .strictObject({
    ...common,
    source: z.literal('treasury'),
    data: z.strictObject({
      year: TreasuryLookupSchema.shape.year,
      url: z.string().max(330),
      observation: YieldDaySchema,
      unit: z.literal('PERCENT_PER_ANNUM'),
    }),
  })
  .refine(
    (v) =>
      v.data.url === curveUrl(v.data.year) &&
      v.data.observation.day.startsWith(v.data.year + '-') &&
      v.data.observation.day <= localDay(v.receivedAt, 'America/New_York') &&
      v.complete === Object.values(v.data.observation.values).every((x) => x !== null),
  );
export function matchesDailyResponse(
  operation: string,
  input: Record<string, unknown>,
  value: unknown,
): boolean {
  if (operation === 'market.twseStocks') {
    const p = BoardReadSchema.safeParse(value);
    return (
      BoardLookupSchema.safeParse(input).success &&
      p.success &&
      (!input.snapshot || p.data.data.snapshot === input.snapshot)
    );
  }
  if (operation === 'market.twseIndex')
    return IndexLookupSchema.safeParse(input).success && IndexReadSchema.safeParse(value).success;
  const r = TreasuryReadSchema.safeParse(value);
  return (
    operation === 'market.parCurve' &&
    TreasuryLookupSchema.safeParse(input).success &&
    r.success &&
    r.data.data.year === input.year
  );
}

const ranked = StockRowSchema.extend({
  rank: z.number().int().min(1).max(5000),
  estimatedChangePercent: z
    .string()
    .regex(/^-?(?:0|[1-9]\d{0,31})\.\d{4}$/)
    .nullable(),
});
const output = z.strictObject({
  ...boardMeta,
  receivedAt: at,
  filtered: count,
  rows: z.array(ranked).max(50),
});
export type RankedPage = z.infer<typeof output>;
// Validate the estimates and order on the wire independently of the ranking engine.
// Convert a signed amount to units of 1e-8. Call only after validating the row.
type RankedRow = z.infer<typeof ranked>;
function exact(value: string): bigint {
  const [whole = '0', part = ''] = value.split('.');
  return BigInt(whole + part.padEnd(8, '0'));
}
function verifiedMove(r: RankedRow): boolean {
  const delta = r.change === null ? null : exact(r.change);
  if (delta === null || r.close === null || exact(r.close) <= delta)
    return r.estimatedChangePercent === null;
  if (r.estimatedChangePercent === null) return false;
  const base = exact(r.close) - delta;
  const signed = BigInt(r.estimatedChangePercent.replace('.', ''));
  if (r.estimatedChangePercent === '-0.0000') return false;
  if (signed !== 0n && signed < 0n !== delta < 0n) return false;
  const magnitude = (delta < 0n ? -delta : delta) * 2000000n;
  const rounded = (signed < 0n ? -signed : signed) * 2n;
  return (rounded - 1n) * base <= magnitude && magnitude < (rounded + 1n) * base;
}
function ordered(a: RankedRow | undefined, b: RankedRow, order: RankOrder): boolean {
  if (!a) return true;
  let diff: bigint;
  if (order === 'TRADES' || order === 'SHARES' || order === 'AMOUNT') {
    const key = order === 'TRADES' ? 'trades' : order === 'SHARES' ? 'shares' : 'amount';
    diff = BigInt(a[key] ?? '0') - BigInt(b[key] ?? '0');
  } else {
    const left = exact(a.change ?? '0');
    const right = exact(b.change ?? '0');
    diff = order.endsWith('_PCT')
      ? left * exact(b.close ?? '0') - right * exact(a.close ?? '0')
      : left - right;
    if (order.startsWith('LOSS')) diff = -diff;
  }
  return diff > 0n || (diff === 0n && a.code < b.code);
}
const eligible = (entry: z.infer<typeof ranked>, q: RankQuery): boolean => {
  if (
    !entry.trades ||
    entry.trades === '0' ||
    !entry.shares ||
    entry.shares === '0' ||
    !/^\d{4}$/.test(entry.code) ||
    entry.industry === '91' ||
    /-DR$/i.test(entry.name)
  )
    return false;
  if (
    (q.industry && q.industry !== entry.industry) ||
    (q.search &&
      ![entry.code, entry.name].some((s) => s.toUpperCase().includes(q.search!.toUpperCase())))
  )
    return false;
  if (
    (q.minTrades && BigInt(entry.trades) < BigInt(q.minTrades)) ||
    (q.minShares && BigInt(entry.shares) < BigInt(q.minShares)) ||
    (q.minAmount && (entry.amount === null || BigInt(entry.amount) < BigInt(q.minAmount)))
  )
    return false;
  if (q.order === 'AMOUNT' && entry.amount === null) return false;
  const move = entry.change;
  if (q.order.startsWith('GAIN') || q.order.startsWith('LOSS')) {
    if (!move || !/[1-9]/.test(move) || move.startsWith('-') !== q.order.startsWith('LOSS'))
      return false;
    if (q.order.endsWith('_PCT') && !entry.estimatedChangePercent) return false;
  }
  if (entry.estimatedChangePercent !== null && (!entry.close || entry.change === null))
    return false;
  return true;
};
export const DailyReportSchema = z
  .strictObject({
    query: DailyQuerySchema,
    stocks: output.nullable(),
    index: IndexReadSchema.nullable(),
    rates: TreasuryReadSchema.nullable(),
  })
  .refine((v) => {
    const q = v.query;
    const p = v.stocks;
    if (q.kind === 'OVERVIEW')
      return !p && (!v.index || q.index) && (!v.rates || q.treasury?.year === v.rates.data.year);
    if (v.index || v.rates) return false;
    if (!p) return true;
    if (!RankQuerySchema.safeParse(q).success || !output.safeParse(p).success) return false;
    const skip = (q.page - 1) * q.size;
    return (
      (!q.snapshot || p.snapshot === q.snapshot) &&
      reconciled(p) &&
      p.day <= localDay(p.receivedAt, 'Asia/Taipei') &&
      p.rosterDay <= localDay(p.receivedAt, 'Asia/Taipei') &&
      p.filtered <= p.memberCount - p.notTraded &&
      p.rows.length === Math.min(q.size, Math.max(0, p.filtered - skip)) &&
      new Set(p.rows.map((r) => r.code)).size === p.rows.length &&
      p.rows.every(
        (row, i) =>
          row.rank === skip + i + 1 &&
          eligible(row, q) &&
          verifiedMove(row) &&
          ordered(p.rows[i - 1], row, q.order),
      )
    );
  });
export type DailyReport = z.infer<typeof DailyReportSchema>;
