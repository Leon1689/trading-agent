import { z } from 'zod';
const symbol = z.string().regex(/^[A-Z][A-Z0-9.\-]{0,23}$/);
const code = z.string().regex(/^[1-9]\d{0,14}$/);
const month = z.string().regex(/^(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\d{2}$/);
const strike = z
  .string()
  .regex(/^\d{1,9}(?:\.\d{1,4})?$/)
  .refine((s) => Number(s) > 0);
const count = z.number().int().nonnegative().safe();
const right = z.enum(['CALL', 'PUT']);
export const UsOptionListingSchema = z.enum([
  'NASDAQ',
  'NYSE',
  'ARCA',
  'AMEX',
  'BATS',
  'NYSEAMER',
  'NYSEARCA',
]);
export const IbkrOptionQuerySchema = z
  .strictObject({
    symbol,
    month: month.optional(),
    right: right.optional(),
    strike: strike.optional(),
    expiration: z.iso.date().optional(),
    rulesSide: z.enum(['BUY', 'SELL']).optional(),
    limit: count.min(1).max(16).default(8),
    minDays: count.max(4000).optional(),
    maxDays: count.max(4000).optional(),
    minOpenInterest: count.optional(),
    minVolume: count.optional(),
    maxRelativeSpread: z.number().nonnegative().max(2).optional(),
  })
  .refine(
    (q) =>
      (!q.rulesSide || !q.month || !!q.expiration) &&
      (q.strike === undefined || (!!q.month && !!q.right)) &&
      (!q.right || !!q.month) &&
      (q.strike !== undefined ||
        [
          q.minDays,
          q.maxDays,
          q.expiration,
          q.minOpenInterest,
          q.minVolume,
          q.maxRelativeSpread,
        ].every((v) => v === undefined)) &&
      (q.maxDays === undefined || q.minDays === undefined || q.maxDays >= q.minDays),
    'Choose symbol first, then month, then right and strike before filtering expirations or liquidity',
  );
const decimal = z.string().regex(/^-?\d{1,15}(?:\.\d{1,12})?$/);
const metric = decimal.nullable();
const interest = z
  .string()
  .regex(/^\d{1,15}(?:\.\d{1,5})?[KMB]?$/i)
  .nullable();
const stamp = z.iso.datetime();
// Only contract-level, unabridged counts qualify for numeric filtering.
export function exactIbkrInterest(raw: string | null): number | null {
  if (raw === null || !/^(0|[1-9]\d{0,14})$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : null;
}
const feedCodes = {
  R: 'REALTIME',
  D: 'DELAYED',
  Z: 'FROZEN',
  Y: 'DELAYED_FROZEN',
  N: 'NOT_SUBSCRIBED',
  i: 'INCOMPLETE',
} as const;
export function ibkrFeed(
  value: string | null,
): (typeof feedCodes)[keyof typeof feedCodes] | 'UNKNOWN' {
  const code = value?.[0];
  return code && Object.hasOwn(feedCodes, code)
    ? feedCodes[code as keyof typeof feedCodes]
    : 'UNKNOWN';
}

export const IbkrListedOptionSchema = z
  .strictObject({
    conid: code,
    expiration: z.iso.date(),
    calendarDays: count,
    right,
    strike,
    multiplier: z.string().regex(/^[1-9]\d{0,5}$/),
    currency: z.literal('USD'),
    updatedAt: stamp.nullable(),
    availability: z
      .string()
      .regex(/^[A-Za-z-]{1,12}$/)
      .nullable(),
    feed: z.enum([
      'REALTIME',
      'DELAYED',
      'FROZEN',
      'DELAYED_FROZEN',
      'NOT_SUBSCRIBED',
      'INCOMPLETE',
      'UNKNOWN',
    ]),
    bid: metric,
    ask: metric,
    ivPercent: metric,
    delta: metric,
    gamma: metric,
    theta: metric,
    vega: metric,
    openInterestRaw: interest,
    openInterestExact: count.nullable(),
    volume: count.nullable(),
    filter: z.enum(['UNFILTERED', 'WITHIN_FILTER', 'EXCLUDED', 'INCOMPLETE']),
    issues: z
      .array(
        z.enum([
          'NO_QUOTE_TIME',
          'UNKNOWN_AVAILABILITY',
          'MISSING_PRICE',
          'MISSING_GREEKS',
          'NO_INTEREST',
          'FORMATTED_INTEREST',
          'NO_VOLUME',
          'SPREAD_LIMIT',
          'INTEREST_LIMIT',
          'VOLUME_LIMIT',
          'CROSSED_QUOTE',
          'NON_REALTIME',
          'STALE_QUOTE',
        ]),
      )
      .max(16),
  })
  .refine((row) => {
    const has = (issue: (typeof row.issues)[number]): boolean => row.issues.includes(issue);
    return (
      row.openInterestExact === exactIbkrInterest(row.openInterestRaw) &&
      (row.openInterestRaw === null) === has('NO_INTEREST') &&
      (row.openInterestRaw !== null && row.openInterestExact === null) ===
        has('FORMATTED_INTEREST') &&
      (row.volume === null) === has('NO_VOLUME') &&
      (row.updatedAt === null) === has('NO_QUOTE_TIME') &&
      ibkrFeed(row.availability) === row.feed &&
      (row.feed !== 'REALTIME') === has('NON_REALTIME') &&
      (row.feed === 'UNKNOWN') === has('UNKNOWN_AVAILABILITY') &&
      (row.delta === null || Math.abs(Number(row.delta)) <= 1) &&
      (row.ivPercent === null || !row.ivPercent.startsWith('-')) &&
      [row.delta, row.gamma, row.theta, row.vega, row.ivPercent].includes(null) ===
        has('MISSING_GREEKS') &&
      (row.filter !== 'WITHIN_FILTER' ||
        (row.feed === 'REALTIME' &&
          row.updatedAt !== null &&
          !has('STALE_QUOTE') &&
          !has('MISSING_PRICE') &&
          !has('CROSSED_QUOTE') &&
          !row.issues.some((i) => i.endsWith('_LIMIT'))))
    );
  }, 'Inconsistent IBKR snapshot fields or precision');
// IBKR Web API fields. These labels never turn per-option values into position exposures.
export const ibkrOptionUnits = {
  iv: '7633_PERCENT',
  delta: '7308_OPTION_PRICE_CHANGE_PER_UNDERLYING_PRICE_CHANGE',
  gamma: '7309_DELTA_CHANGE_PER_UNDERLYING_PRICE_CHANGE',
  theta: '7310_RAW_TIME_INTERVAL_UNVERIFIED',
  vega: '7311_OPTION_PRICE_CHANGE_PER_IV_PERCENTAGE_POINT',
  openInterest: '7638_CONTRACTS_DISPLAY_PRECISION',
  volume: '7762_DAY_VOLUME',
  greekMultiplierApplied: false,
  time: 'IBKR_SNAPSHOT_UPDATED_NOT_INDIVIDUAL_FIELD_TIMES',
} as const;
const sourceUnits = z.strictObject({
  iv: z.literal(ibkrOptionUnits.iv),
  delta: z.literal(ibkrOptionUnits.delta),
  gamma: z.literal(ibkrOptionUnits.gamma),
  theta: z.literal(ibkrOptionUnits.theta),
  vega: z.literal(ibkrOptionUnits.vega),
  openInterest: z.literal(ibkrOptionUnits.openInterest),
  volume: z.literal(ibkrOptionUnits.volume),
  greekMultiplierApplied: z.literal(false),
  time: z.literal(ibkrOptionUnits.time),
});
export const ibkrOrderTypes = [
  'limit',
  'market',
  'stop',
  'stop_limit',
  'trailing_stop',
  'trailing_stop_limit',
  'mit',
  'lit',
] as const;
export const IbkrRuleObservationSchema = z.strictObject({
  conid: code,
  asset: z.enum(['STOCK', 'OPTION']),
  side: z.enum(['BUY', 'SELL']),
  types: z
    .array(z.enum(ibkrOrderTypes))
    .max(ibkrOrderTypes.length)
    .refine((xs) => new Set(xs).size === xs.length),
  timeInForce: z
    .array(z.enum(['DAY', 'GTC']))
    .max(2)
    .refine((xs) => new Set(xs).size === xs.length),
  approvalAvailable: z.literal(false),
  ocoVerified: z.literal(false),
  multiLegVerified: z.literal(false),
  orderSubmitted: z.literal(false),
});
export type IbkrRuleObservation = z.infer<typeof IbkrRuleObservationSchema>;
export const IbkrOptionReportSchema = z
  .strictObject({
    source: z.literal('IBKR_PAPER'),
    metricBasis: sourceUnits,
    query: IbkrOptionQuerySchema,
    checkedAt: stamp,
    listing: UsOptionListingSchema,
    underlyingConid: code,
    rules: IbkrRuleObservationSchema.optional(),
    months: z.array(month).min(1).max(240),
    calls: z.array(strike).max(1200),
    puts: z.array(strike).max(1200),
    candidates: count,
    contracts: z.array(IbkrListedOptionSchema).max(16),
    truncated: z.boolean(),
    orderSubmissionEnabled: z.literal(false),
    regulatorySnapshot: z.literal(false),
  })
  .refine(
    (r) =>
      (r.query.rulesSide
        ? !!r.rules &&
          r.rules.side === r.query.rulesSide &&
          (r.query.month
            ? r.rules.asset === 'OPTION' &&
              r.candidates === 1 &&
              r.contracts.length === 1 &&
              r.rules.conid === r.contracts[0]?.conid
            : r.rules.asset === 'STOCK' && r.rules.conid === r.underlyingConid)
        : r.rules === undefined) &&
      new Set(r.contracts.map((c) => c.conid)).size === r.contracts.length &&
      r.contracts.length <= r.query.limit &&
      r.candidates >= r.contracts.length &&
      r.truncated === r.candidates > r.contracts.length &&
      r.contracts.every(
        (c) =>
          Number(c.strike) === Number(r.query.strike) &&
          c.right === r.query.right &&
          (!r.query.expiration || c.expiration === r.query.expiration) &&
          c.calendarDays >= (r.query.minDays ?? 0) &&
          c.calendarDays <= (r.query.maxDays ?? 4000) &&
          (c.updatedAt === null || Date.parse(c.updatedAt) <= Date.parse(r.checkedAt)) &&
          (c.filter !== 'WITHIN_FILTER' ||
            ((r.query.minOpenInterest === undefined ||
              (c.openInterestExact !== null && c.openInterestExact >= r.query.minOpenInterest)) &&
              (r.query.minVolume === undefined ||
                (c.volume !== null && c.volume >= r.query.minVolume)))),
      ),
  );
export type IbkrOptionQuery = z.infer<typeof IbkrOptionQuerySchema>;
export type IbkrOptionReport = z.infer<typeof IbkrOptionReportSchema>;
export type IbkrListedOption = z.infer<typeof IbkrListedOptionSchema>;

const scalar = z.union([z.string().max(80), z.number().finite()]).nullish();
export const IbkrOptionQuoteSchema = z
  .array(
    z.object({
      conid: z.union([code, z.number().int().positive().safe()]).transform(String),
      _updated: scalar,
      '84': scalar,
      '86': scalar,
      '6509': scalar,
      '7308': scalar,
      '7309': scalar,
      '7310': scalar,
      '7311': scalar,
      '7633': scalar,
      '7638': scalar,
      '7762': scalar,
    }),
  )
  .max(16);
