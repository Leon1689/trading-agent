import { z } from 'zod';

const id = z
  .string()
  .min(1)
  .max(160)
  .refine((value) => value === value.trim());
const source = z
  .string()
  .min(1)
  .max(1000)
  .refine((value) => value === value.trim());
const stamp = z.iso
  .datetime({ offset: true })
  .refine(
    (value) => Number.isFinite(Date.parse(value)) && !/\.\d{3}\d*[1-9]\d*(?:Z|[+-])/.test(value),
  );
export const DailyInstantSchema = stamp;
const code = z.string().regex(/^[A-Z]{3}$/);
const cents = z.string().regex(/^(?:0|-?[1-9]\d{0,17})$/);
const total = z.string().regex(/^(?:0|-?[1-9]\d{0,47})$/);
const quantity = z.string().regex(/^-?\d{1,14}(?:\.\d{1,8})?$/);
const price = z.string().regex(/^\d{1,14}(?:\.\d{1,8})?$/);
const execution = z.strictObject({
  id,
  at: stamp,
  quantity: quantity.refine((value) => /[1-9]/.test(value)),
  price,
});
const position = z.strictObject({
  instrumentId: id,
  assetClass: z.enum(['STOCK', 'ETF', 'OPTION']),
  multiplier: z.string().regex(/^[1-9]\d{0,7}$/),
  startQuantity: quantity,
  startPrice: price.nullable(),
  endPrice: price.nullable(),
  fills: z.array(execution).max(5000),
  incomeCents: cents,
  feesCents: cents.refine((value) => !value.startsWith('-')),
});
const cash = z.strictObject({
  currency: code,
  openingCashCents: cents,
  externalFlowCents: cents,
  otherNetPnlCents: cents,
});
const unique = <T>(items: T[], key: (row: T) => string): boolean =>
  new Set(items.map(key)).size === items.length;
export const DailyDetailsSchema = z
  .strictObject({
    scope: z.literal('FULL_ACCOUNT_CALENDAR_DAY'),
    priceSource: source,
    activitySource: source,
    positions: z.array(position).max(2000),
    cash: z.array(cash).min(1).max(50),
  })
  .refine((value) => {
    const fills = value.positions.flatMap((item) => item.fills);
    return (
      fills.length <= 10000 &&
      unique(fills, (row) => row.id) &&
      unique(value.positions, (row) => row.instrumentId) &&
      unique(value.cash, (row) => row.currency)
    );
  });
const item = position.extend({
  symbol: id,
  currency: code,
  positionStatus: z.enum(['HELD_AT_SNAPSHOT', 'CLOSED_DURING_PERIOD']),
  endQuantity: quantity,
  openingValueCents: total,
  closingValueCents: total,
  tradeCashCents: total,
  netPnlCents: cents,
});
function localDay(start: number, end: number, timeZone: string): boolean {
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
    });
    const local = (instant: number): number => {
      const p = Object.fromEntries(
        formatter.formatToParts(instant).map(({ type, value }) => [type, Number(value)]),
      );
      return Date.UTC(
        p.year!,
        p.month! - 1,
        p.day!,
        p.hour!,
        p.minute!,
        p.second!,
        p.fractionalSecond!,
      );
    };
    return local(end) - local(start) === 86400000;
  } catch {
    return false;
  }
}

function exactPosition(row: z.infer<typeof item>): boolean {
  const unit = (s: string): bigint => {
    if (!/^-?\d{1,14}(?:\.\d{1,8})?$/.test(s)) return 0n;
    const [whole, frac = ''] = s.split('.');
    const abs = BigInt(whole!.replace('-', '') + frac.padEnd(8, '0'));
    return s.startsWith('-') ? -abs : abs;
  };
  const mult = /^[1-9]\d{0,7}$/.test(row.multiplier) ? BigInt(row.multiplier) : 0n;
  const option = row.assetClass === 'OPTION';
  let qty = unit(row.startQuantity);
  const scale = 100000000000000n;
  const check = (q: bigint, price: string | null, amount: string): boolean => {
    if (price === null) return q === 0n && amount === '0';
    const product = q * unit(price) * mult;
    return product % scale === 0n && String(product / scale) === amount;
  };
  if (
    !mult ||
    (option ? qty % 100000000n !== 0n : mult !== 1n) ||
    !check(qty, row.startPrice, row.openingValueCents)
  )
    return false;
  let cash = 0n;
  for (const fill of row.fills) {
    const count = unit(fill.quantity);
    const paid = count * unit(fill.price) * mult;
    if (!count || paid % scale !== 0n || (option && count % 100000000n !== 0n)) return false;
    cash -= paid / scale;
    qty += count;
  }
  return (
    String(cash) === row.tradeCashCents &&
    qty === unit(row.endQuantity) &&
    check(qty, row.endPrice, row.closingValueCents) &&
    (row.positionStatus === 'HELD_AT_SNAPSHOT' ? qty !== 0n : qty === 0n && !!row.fills.length)
  );
}
const balance = cash.extend({
  closingCashCents: total,
  positionsNetPnlCents: total,
  totalNetPnlCents: cents,
  bestInstrumentId: id.nullable(),
  worstInstrumentId: id.nullable(),
});
const problem = z.enum([
  'NOT_PROVIDED',
  'EVIDENCE',
  'COVERAGE',
  'ACCOUNT',
  'PERIOD',
  'OBSERVED_AT',
  'IDENTITY',
  'MISSING_VALUE',
  'PRECISION',
  'QUANTITY',
  'PRICE',
  'FILL_TIME',
  'POSITION_PNL',
  'CASH',
  'TOTAL_PNL',
]);
export const DailyAttributionSchema = z
  .strictObject({
    status: z.literal('RECONCILED'),
    sourceKind: z.enum(['BROKER_REPORTED', 'SYNTHETIC_FIXTURE', 'HUMAN_IMPORTED_UNVERIFIED']),
    snapshotId: id,
    snapshotRevision: z.number().int().positive().safe(),
    accountId: id,
    sourceId: id,
    sourceDescription: source,
    sourceObservedAt: stamp,
    periodStartAt: stamp,
    periodEndAt: stamp,
    timeZone: id,
    priceSource: source,
    activitySource: source,
    evaluatedAt: stamp,
    rows: z.array(item).max(2000),
    totals: z.array(balance).min(1).max(50),
    tradingAuthority: z.literal(false),
  })
  .superRefine((report, ctx) => {
    const fail = (): void =>
      ctx.addIssue({ code: 'custom', message: 'Daily sources, amounts or totals do not agree' });
    const n = (value: string): bigint => (/^-?\d{1,48}$/.test(value) ? BigInt(value) : 0n);
    const start = Date.parse(report.periodStartAt);
    const end = Date.parse(report.periodEndAt);
    if (
      !unique(report.totals, (row) => row.currency) ||
      !unique(report.rows, (row) => row.instrumentId) ||
      !unique(
        report.rows.flatMap((row) => row.fills),
        (row) => row.id,
      ) ||
      end <= start ||
      !localDay(start, end, report.timeZone) ||
      report.rows.reduce((sum, row) => sum + row.fills.length, 0) > 10000 ||
      end > Date.parse(report.sourceObservedAt) ||
      Date.parse(report.sourceObservedAt) > Date.parse(report.evaluatedAt)
    )
      fail();
    if (report.rows.some((row) => !report.totals.some((total) => total.currency === row.currency)))
      fail();
    for (const total of report.totals) {
      const rows = report.rows.filter((row) => row.currency === total.currency);
      let pnl = 0n;
      let cashFlow = 0n;
      let best: (typeof rows)[number] | null = null;
      let worst: (typeof rows)[number] | null = null;
      for (const row of rows) {
        if (
          !exactPosition(row) ||
          row.fills.some((fill) => Date.parse(fill.at) <= start || Date.parse(fill.at) > end)
        )
          fail();
        const cash = n(row.tradeCashCents) + n(row.incomeCents) - n(row.feesCents);
        if (n(row.closingValueCents) - n(row.openingValueCents) + cash !== n(row.netPnlCents))
          fail();
        pnl += n(row.netPnlCents);
        cashFlow += cash;
        if (n(row.netPnlCents) > 0n && (!best || n(row.netPnlCents) > n(best.netPnlCents)))
          best = row;
        if (n(row.netPnlCents) < 0n && (!worst || n(row.netPnlCents) < n(worst.netPnlCents)))
          worst = row;
      }
      if (
        pnl !== n(total.positionsNetPnlCents) ||
        pnl + n(total.otherNetPnlCents) !== n(total.totalNetPnlCents) ||
        n(total.openingCashCents) +
          n(total.externalFlowCents) +
          n(total.otherNetPnlCents) +
          cashFlow !==
          n(total.closingCashCents) ||
        total.bestInstrumentId !== (best?.instrumentId ?? null) ||
        total.worstInstrumentId !== (worst?.instrumentId ?? null)
      )
        fail();
    }
  });
export const DailyContributionSchema = z.union([
  DailyAttributionSchema,
  z
    .strictObject({
      status: z.literal('UNAVAILABLE').optional(),
      issue: problem.optional(),
      reason: z.string().optional(),
    })
    .refine((value) => !!value.status || !!value.reason),
]);
export type DailyDetails = z.infer<typeof DailyDetailsSchema>;
export type DailyAttribution = z.infer<typeof DailyAttributionSchema>;
export type DailyContribution = z.infer<typeof DailyContributionSchema>;
