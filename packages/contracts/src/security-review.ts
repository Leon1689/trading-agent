import { z } from 'zod';
import {
  FINANCIAL_COMPARISON_METRICS,
  FinancialSourceLinkSchema,
  FinancialEvidenceSchema,
  FinancialValueSchema,
} from './financial-comparison.ts';
export const securitySourceKinds = [
  'quote',
  'profile',
  'history',
  'news',
  'income',
  'balance',
  'cashflow',
  'ratios',
] as const;
const ticker = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/);
const date = z.iso.date();
const timestamp = z.iso.datetime({ offset: true });
const sourceTime = z.union([date, timestamp]);
const optional = z.number().finite().nullable();
const decimal = z.string().refine((v) => FinancialValueSchema.safeParse(v).success);
const problem = z.enum([
  'NO_SOURCE',
  'EMPTY',
  'INVALID',
  'WRONG_SYMBOL',
  'NO_TIME',
  'INCOMPLETE',
  'DUPLICATE',
  'INVALID_PERIOD',
  'UNKNOWN_BASIS',
  'OUT_OF_RANGE',
  'FUTURE',
  'UNSAFE_LINK',
]);
const evidence = z.strictObject({
  kind: z.enum(securitySourceKinds),
  provider: z.string().min(1).max(300).nullable(),
  asOf: sourceTime.nullable(),
  receivedAt: timestamp.nullable(),
  mode: z.string().max(100).nullable(),
  complete: z.boolean().nullable(),
  count: z.number().int().nonnegative(),
  issues: z.array(problem),
});
const market = z
  .strictObject({
    from: date,
    to: date,
    observations: z.number().int().min(1).max(5000),
    lastClose: z.number().positive(),
    sma5: optional,
    sma20: optional,
    ema12: optional,
    rsi14: z.number().min(0).max(100).nullable(),
    macd: optional,
    macdSignal: optional,
    totalChange: optional,
    worstChange: optional,
    worstDay: date.nullable(),
    returnStdDev: z.number().nonnegative().nullable(),
    maxDrawdown: z.number().min(-1).max(0).nullable(),
    peak: date.nullable(),
    trough: date.nullable(),
  })
  .refine((v) => {
    const n = v.observations;
    return (
      v.from <= v.to &&
      (n === 1) === (v.from === v.to) &&
      [
        [5, v.sma5],
        [20, v.sma20],
        [12, v.ema12],
        [15, v.rsi14],
        [26, v.macd],
        [34, v.macdSignal],
        [2, v.totalChange],
        [2, v.worstChange],
        [2, v.maxDrawdown],
        [3, v.returnStdDev],
      ].every(([k, x]) => typeof k === 'number' && n >= k === (x !== null)) &&
      n > 1 === (v.worstDay !== null) &&
      (!v.worstDay || (v.worstDay > v.from && v.worstDay <= v.to)) &&
      ((v.maxDrawdown ?? 0) < 0
        ? !!v.peak && !!v.trough && v.peak >= v.from && v.peak < v.trough && v.trough <= v.to
        : v.peak === null && v.trough === null)
    );
  });
const measure = z
  .strictObject({
    id: z.enum(FINANCIAL_COMPARISON_METRICS.map((m) => m.id)),
    status: z.enum(['AVAILABLE', 'MISSING', 'INVALID', 'CONFLICT']),
    value: decimal.nullable(),
  })
  .refine((m) => (m.status === 'AVAILABLE') === (m.value !== null));
const period = z
  .strictObject({
    date,
    period: z.enum(['FY', 'Q1', 'Q2', 'Q3', 'Q4']),
    currency: z.string().regex(/^[A-Z]{3}$/),
    values: z.array(measure).length(FINANCIAL_COMPARISON_METRICS.length),
    evidence: z.array(FinancialEvidenceSchema).min(1).max(80),
  })
  .refine((g) =>
    g.values.every((v, i) => {
      const m = FINANCIAL_COMPARISON_METRICS[i];
      const count = g.evidence.filter((e) => e.kind === m?.kind).length;
      return (
        m?.id === v.id &&
        (count > 1
          ? v.status === 'CONFLICT'
          : !count
            ? v.status === 'MISSING'
            : v.status !== 'CONFLICT')
      );
    }),
  );
const event = z.strictObject({
  rowIndex: z.number().int().nonnegative(),
  title: z.string().min(1).max(1500),
  publisher: z.string().max(300).nullable(),
  url: FinancialSourceLinkSchema.nullable(),
  publishedAt: timestamp.nullable(),
  happenedAt: timestamp.nullable(),
  revisedAt: timestamp.nullable(),
});
export const SecurityReviewSchema = z
  .strictObject({
    symbol: ticker,
    asOf: timestamp,
    from: date,
    to: date,
    frequency: z.enum(['annual', 'quarter']),
    limit: z.number().int().min(1).max(20),
    profile: z
      .strictObject({
        name: z.string().max(300).nullable(),
        sector: z.string().max(300).nullable(),
        industry: z.string().max(300).nullable(),
        country: z.string().max(300).nullable(),
      })
      .nullable(),
    quote: z
      .strictObject({
        price: decimal,
        currency: z
          .string()
          .regex(/^[A-Z]{3}$/)
          .nullable(),
        asOf: sourceTime.nullable(),
      })
      .nullable(),
    prices: market.nullable(),
    periods: z.array(period).max(80),
    news: z.array(event).max(5),
    sources: z.array(evidence).length(securitySourceKinds.length),
    methodology: z.literal('OBSERVED_ADJUSTED_CLOSE_V1'),
    executionAllowed: z.literal(false),
  })
  .superRefine((v, ctx) => {
    const issue = (): void =>
      ctx.addIssue({ code: 'custom', message: 'Security evidence inconsistent' });
    if (
      v.from > v.to ||
      v.sources.some(
        (s, i) => securitySourceKinds[i] !== s.kind || s.issues.length !== new Set(s.issues).size,
      )
    )
      issue();
    const byKind = (kind: string): number => v.sources.find((s) => s.kind === kind)?.count ?? 0;
    if (
      (v.prices &&
        (v.prices.from < v.from ||
          v.prices.to > v.to ||
          byKind('history') !== v.prices.observations)) ||
      v.news.length > byKind('news') ||
      v.news.some(
        (e, i) =>
          e.rowIndex >= byKind('news') ||
          e.rowIndex <= (v.news[i - 1]?.rowIndex ?? -1) ||
          [e.publishedAt, e.revisedAt].some((x) => x && Date.parse(x) > Date.parse(v.asOf)) ||
          (e.publishedAt && e.revisedAt && Date.parse(e.publishedAt) > Date.parse(e.revisedAt)),
      ) ||
      (v.quote?.asOf && Date.parse(v.quote.asOf) > Date.parse(v.asOf)) ||
      (v.quote &&
        v.sources[0]?.asOf &&
        v.quote.asOf !== null &&
        Date.parse(v.quote.asOf) !== Date.parse(v.sources[0].asOf)) ||
      (v.prices && Date.parse(v.prices.to) > Date.parse(v.asOf)) ||
      v.sources.some(
        (s) =>
          s.issues.length === 0 &&
          (!s.provider || !s.receivedAt || !s.asOf || !s.complete || s.count < 1),
      ) ||
      (v.quote && (byKind('quote') !== 1 || Number(v.quote.price) <= 0)) ||
      (v.profile && byKind('profile') !== 1)
    )
      issue();
    const key = new Set<string>();
    const rows = new Set<string>();
    for (const g of v.periods) {
      const id = [g.date, g.period, g.currency].join('/');
      if (
        (g.period === 'FY') !== (v.frequency === 'annual') ||
        key.has(id) ||
        Date.parse(g.date) > Date.parse(v.asOf) ||
        g.evidence.some((e) => {
          const origin = v.sources.find((s) => s.kind === e.kind);
          const id = e.kind + '/' + e.rowIndex;
          const duplicate = rows.has(id);
          rows.add(id);
          return (
            duplicate ||
            !origin ||
            origin.count > v.limit ||
            e.rowIndex >= origin.count ||
            origin.provider !== e.source ||
            origin.asOf !== e.sourceAsOf ||
            origin.receivedAt !== e.receivedAt ||
            origin.mode !== e.mode ||
            origin.complete !== e.complete
          );
        })
      )
        issue();
      key.add(id);
    }
  });
export type SecurityReview = z.infer<typeof SecurityReviewSchema>;
export type SecuritySource = SecurityReview['sources'][number];
export type SecurityIssue = z.infer<typeof problem>;

export const SecurityReviewSourceSchema = z.object({
  source: z.string().trim().min(1).max(300),
  asOf: sourceTime.nullable(),
  receivedAt: timestamp.nullable(),
  mode: z.string().max(100).nullable(),
  complete: z.boolean().nullable(),
  priceBasis: z.string().nullable().optional(),
  missing: z.array(z.string()).optional(),
  data: z.array(z.record(z.string(), z.unknown())).max(5000),
});
export const SecurityDateSchema = date;
export const SecurityTimeSchema = timestamp;
