import { z } from 'zod';

const time = z.iso.datetime({ offset: true });
const root = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/);
const decimal = z.string().regex(/^(?:0|[1-9]\d{0,23})(?:\.\d{1,16})?$/);
const positive = decimal.refine((s) => /[1-9]/.test(s));
const feed = z.enum(['opra', 'indicative']);
const contract = z.string().regex(/^[A-Z0-9.]{1,24}\d{6}[CP]\d{8}$/);
export const metadataToken = z.string().regex(/^[\w+=/.:~-]{1,2000}$/);
export const SourceDeliverableSchema = z.object({
  type: z.literal('equity'),
  symbol: root,
  amount: positive,
  asset_id: z.uuid().optional(),
  allocation_percentage: decimal
    .refine((v) => Number(v.split('.')[0]) < 100 || /^100(?:\.0+)?$/.test(v))
    .nullish(),
  settlement_type: z
    .string()
    .regex(/^[A-Z0-9+.-]{1,16}$/)
    .nullish(),
  settlement_method: z
    .string()
    .regex(/^[A-Z0-9_+-]{1,16}$/)
    .nullish(),
  delayed_settlement: z.boolean().nullish(),
});
export const SourceContractTermsSchema = z.object({
  id: z.uuid().nullish(),
  root_symbol: root.nullish(),
  underlying_asset_id: z.uuid().nullish(),
  multiplier: positive.nullish(),
  size: positive.nullish(),
  status: z.enum(['active', 'inactive']).nullish(),
  style: z.enum(['american', 'european']).nullish(),
  tradable: z.boolean().nullish(),
  deliverables: z.unknown(),
});
const deliverables = z.array(SourceDeliverableSchema.strict()).min(1).max(32);
const reportedTerms = z
  .strictObject({
    id: z.uuid().nullable(),
    multiplier: positive.nullable(),
    size: positive.nullable(),
    status: z.enum(['active', 'inactive']).nullable(),
    style: z.enum(['american', 'european']).nullable(),
    tradable: z.boolean().nullable(),
    deliverables: deliverables.nullable(),
    delivery: z.enum(['REPORTED_EQUITY', 'UNSUPPORTED_OR_CONFLICTING', 'NOT_RETURNED']),
    reportedAt: z.null(),
    receivedAt: time,
    source: z.literal('alpaca_contract_metadata'),
    derivation: z.literal('SUPPLIER_REPORTED'),
    approvedForExecution: z.literal(false),
  })
  .refine(
    (t) =>
      (t.delivery === 'REPORTED_EQUITY') === (t.deliverables !== null) && t.reportedAt === null,
  );
export type ReportedOptionTerms = z.infer<typeof reportedTerms>;
const priceInfo = {
  source: z.literal('alpaca'),
  contract,
  underlying: root,
  expiry: z.iso.date(),
  side: z.enum(['CALL', 'PUT']),
  strike: positive,
  feedRequested: feed,
  feedReported: feed.nullable(),
  executionAuthorized: z.literal(false),
  subscriptionVerified: z.literal(false),
  quoteNativeTime: time.nullable(),
  tradeNativeTime: time.nullable(),
  pages: z.number().int().min(0).max(100),
  sourceRows: z.number().int().min(0).max(100000),
  matchPage: z.number().int().min(1).max(100).nullable(),
  status: z.enum(['COMPLETE', 'PAGE_LIMIT', 'REPEATED_CURSOR', 'FAILED', 'UNCONFIGURED']),
  reason: z
    .string()
    .regex(/^[A-Z_0-9]{1,100}$/)
    .nullable(),
  terms: reportedTerms.nullable(),
};
export const OptionReportingSchema = z.strictObject(priceInfo).refine((v) => {
  if (v.feedReported !== null && v.feedReported !== v.feedRequested) return false;
  if (
    v.sourceRows > v.pages * 1000 ||
    (v.matchPage !== null && (v.matchPage > v.pages || v.sourceRows === 0))
  )
    return false;
  if (v.status === 'UNCONFIGURED' && (v.pages || v.sourceRows)) return false;
  if (v.status !== 'COMPLETE' && (v.matchPage !== null || v.terms !== null)) return false;
  if (v.status === 'COMPLETE' && v.pages === 0) return false;
  if (v.status !== 'COMPLETE' && v.reason === null) return false;
  if ((v.terms !== null) !== (v.reason === null) || (v.terms && v.matchPage === null)) return false;
  if (typeof v.strike !== 'string' || !positive.safeParse(v.strike).success) return false;
  const [whole = '', part = ''] = v.strike.split('.');
  if (part.length > 3 || whole.length > 5) return false;
  const digits = whole.padStart(5, '0') + part.padEnd(3, '0');
  return (
    v.expiry.startsWith('20') &&
    v.contract ===
      v.underlying +
        v.expiry.slice(2).replaceAll('-', '') +
        (v.side === 'CALL' ? 'C' : 'P') +
        digits
  );
});
export type OptionReporting = z.infer<typeof OptionReportingSchema>;
/** SDK definitions describe sensitivities. No rate scale, day-count or IV
 * annualization can be inferred from a quote or a sample magnitude. */
export const optionMetricMeanings = {
  impliedVolatility: 'IMPLIED_VOLATILITY',
  delta: 'OPTION_PRICE_CHANGE_PER_UNDERLYING_PRICE_CHANGE',
  gamma: 'DELTA_CHANGE_PER_UNDERLYING_PRICE_CHANGE',
  theta: 'OPTION_PRICE_CHANGE_PER_TIME_CHANGE',
  vega: 'OPTION_PRICE_CHANGE_PER_VOLATILITY_CHANGE',
  rho: 'OPTION_PRICE_CHANGE_PER_RATE_CHANGE',
} as const;
export const MetricMeaningSchema = z.strictObject({
  impliedVolatility: z.literal(optionMetricMeanings.impliedVolatility),
  delta: z.literal(optionMetricMeanings.delta),
  gamma: z.literal(optionMetricMeanings.gamma),
  theta: z.literal(optionMetricMeanings.theta),
  vega: z.literal(optionMetricMeanings.vega),
  rho: z.literal(optionMetricMeanings.rho),
});
const common = {
  type: z.enum(['put', 'call']).optional(),
  limit: z.number().int().min(1).max(1000),
  expiration_date_gte: z.iso.date().optional(),
  expiration_date_lte: z.iso.date().optional(),
  page_token: metadataToken.optional(),
};
const headerSchema = z.strictObject({
  'APCA-API-KEY-ID': z.string().min(1).max(2048),
  'APCA-API-SECRET-KEY': z.string().min(1).max(2048),
});
const snapshotParams = z.strictObject({ ...common, feed });
const metadataParams = z.strictObject({
  ...common,
  underlying_symbols: z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/),
  show_deliverables: z.literal(true),
});
export function fixedOptionRead(v: {
  source: string;
  path: string;
  params: unknown;
  headers: unknown;
}): boolean {
  if (!['alpaca', 'alpaca_contracts'].includes(v.source)) return true;
  if (!headerSchema.safeParse(v.headers).success) return false;
  const metadata = v.source === 'alpaca_contracts';
  if (
    metadata
      ? v.path !== '/options/contracts'
      : !/^\/options\/snapshots\/[A-Z0-9](?:[A-Z0-9.\-]|%5E){0,23}$/.test(v.path)
  )
    return false;
  const p = (metadata ? metadataParams : snapshotParams).safeParse(v.params);
  return (
    p.success &&
    (!p.data.expiration_date_gte ||
      !p.data.expiration_date_lte ||
      p.data.expiration_date_gte <= p.data.expiration_date_lte)
  );
}

/** Optional research constraint only. Never infers a deliverable from size. */
export function consistentReportedEquity(info: OptionReporting | undefined): boolean {
  const t = info?.terms;
  if (
    !info ||
    !t?.id ||
    !t.multiplier ||
    !t.size ||
    t.status !== 'active' ||
    t.tradable !== true ||
    t.delivery !== 'REPORTED_EQUITY' ||
    t.deliverables?.length !== 1
  )
    return false;
  const [d] = t.deliverables;
  const clean = (s: string): string =>
    s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
  return (
    !!d &&
    d.symbol === info.underlying &&
    d.delayed_settlement === false &&
    clean(d.allocation_percentage ?? '') === '100' &&
    clean(d.amount) === clean(t.size) &&
    clean(t.multiplier) === clean(t.size)
  );
}
