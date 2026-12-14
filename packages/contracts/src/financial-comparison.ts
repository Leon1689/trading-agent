import { z } from 'zod';

export const FINANCIAL_COMPARISON_METRICS = [
  { id: 'revenue', kind: 'income', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'netIncome', kind: 'income', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'totalAssets', kind: 'balance', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'totalLiabilities', kind: 'balance', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'operatingCashFlow', kind: 'cashflow', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'freeCashFlow', kind: 'cashflow', category: 'FINANCIAL', unit: 'REPORT_CURRENCY' },
  { id: 'priceToEarningsRatio', kind: 'ratios', category: 'VALUATION', unit: 'MULTIPLE' },
  { id: 'priceToBookRatio', kind: 'ratios', category: 'VALUATION', unit: 'MULTIPLE' },
  { id: 'priceToSalesRatio', kind: 'ratios', category: 'VALUATION', unit: 'MULTIPLE' },
  { id: 'enterpriseValueMultiple', kind: 'ratios', category: 'VALUATION', unit: 'MULTIPLE' },
  { id: 'grossProfitMargin', kind: 'ratios', category: 'PROFITABILITY', unit: 'FRACTION' },
  { id: 'operatingProfitMargin', kind: 'ratios', category: 'PROFITABILITY', unit: 'FRACTION' },
  { id: 'netProfitMargin', kind: 'ratios', category: 'PROFITABILITY', unit: 'FRACTION' },
  { id: 'currentRatio', kind: 'ratios', category: 'LIQUIDITY', unit: 'MULTIPLE' },
  { id: 'quickRatio', kind: 'ratios', category: 'LIQUIDITY', unit: 'MULTIPLE' },
  { id: 'cashRatio', kind: 'ratios', category: 'LIQUIDITY', unit: 'MULTIPLE' },
  { id: 'interestCoverageRatio', kind: 'ratios', category: 'LIQUIDITY', unit: 'MULTIPLE' },
  { id: 'debtToAssetsRatio', kind: 'ratios', category: 'LEVERAGE', unit: 'FRACTION' },
  { id: 'debtToEquityRatio', kind: 'ratios', category: 'LEVERAGE', unit: 'MULTIPLE' },
  { id: 'financialLeverageRatio', kind: 'ratios', category: 'LEVERAGE', unit: 'MULTIPLE' },
] as const;

const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,39}$/);
const text = z.string().min(1).max(300);
const kind = z.enum(['income', 'balance', 'cashflow', 'ratios']);
const period = z.enum(['FY', 'Q1', 'Q2', 'Q3', 'Q4']);
const currency = z.string().regex(/^[A-Z]{3}$/);
const numericText = z.string().regex(/^-?\d{1,32}(?:\.\d{1,24})?$/);
const instant = z.iso.datetime({ offset: true }).nullable();
export const FinancialComparisonSourcesSchema = z
  .array(
    z.object({
      symbol,
      statements: z.record(z.string(), z.unknown()),
    }),
  )
  .min(2)
  .max(8)
  .refine((items) => new Set(items.map((item) => item.symbol)).size === items.length);
/** Financial source records retain unconsumed provider fields; only validated fields enter comparison. */
export const FinancialSourceEnvelopeSchema = z
  .object({
    source: text,
    asOf: instant,
    receivedAt: instant,
    mode: z.string().max(100).nullable(),
    complete: z.boolean().nullable(),
    data: z.array(z.record(z.string(), z.unknown())).max(20),
  })
  .passthrough();
export const FinancialRowIdentitySchema = z
  .object({
    symbol,
    date: z.iso.date(),
    period,
    reportedCurrency: currency,
  })
  .passthrough();
export const FinancialValueSchema = z.union([
  numericText,
  z
    .number()
    .finite()
    .refine((value) => Math.abs(value) <= Number.MAX_SAFE_INTEGER),
]);
export const FinancialSourceLinkSchema = z
  .url()
  .max(4000)
  .refine((value) => {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  });
export const FinancialEvidenceSchema = z.strictObject({
  kind,
  rowIndex: z.number().int().nonnegative(),
  source: text,
  sourceAsOf: instant,
  receivedAt: instant,
  mode: z.string().max(100).nullable(),
  complete: z.boolean().nullable(),
  fiscalYearRaw: z.string().max(100).nullable(),
  filedAtRaw: z.string().max(300).nullable(),
  acceptedAtRaw: z.string().max(300).nullable(),
  sourceUrl: FinancialSourceLinkSchema.nullable(),
});
const metric = z.strictObject({
  id: z.enum(FINANCIAL_COMPARISON_METRICS.map((item) => item.id)),
  kind,
  category: z.enum(['FINANCIAL', 'VALUATION', 'PROFITABILITY', 'LIQUIDITY', 'LEVERAGE']),
  unit: z.enum(['REPORT_CURRENCY', 'MULTIPLE', 'FRACTION']),
  cells: z
    .array(
      z
        .strictObject({
          symbol,
          status: z.enum(['AVAILABLE', 'MISSING', 'INVALID', 'CONFLICT']),
          value: numericText.nullable(),
        })
        .refine((cell) => (cell.status === 'AVAILABLE') === (cell.value !== null)),
    )
    .min(2)
    .max(8),
});
export const FinancialComparisonReportSchema = z
  .strictObject({
    method: z.literal('SOURCE_REPORTED_PERIOD_COMPARISON'),
    symbols: z
      .array(symbol)
      .min(2)
      .max(8)
      .refine((rows) => new Set(rows).size === rows.length),
    groups: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          period,
          currency,
          metrics: z.array(metric).length(FINANCIAL_COMPARISON_METRICS.length),
          evidence: z
            .array(z.strictObject({ symbol, records: z.array(FinancialEvidenceSchema).max(800) }))
            .min(2)
            .max(8),
        }),
      )
      .max(640),
    issues: z
      .array(
        z.strictObject({
          symbol,
          kind,
          rowIndex: z.number().int().nonnegative().nullable(),
          code: z.enum([
            'SOURCE_UNAVAILABLE',
            'INVALID_SOURCE',
            'INVALID_IDENTITY',
            'SYMBOL_MISMATCH',
            'INVALID_VALUE',
            'UNSAFE_SOURCE_LINK',
          ]),
        }),
      )
      .max(6400),
    warnings: z.array(
      z.enum([
        'PERIOD_OR_CURRENCY_DIFFERS',
        'REPORT_DEFINITION_UNVERIFIED',
        'VALUATION_PRICE_TIME_UNKNOWN',
        'SOURCE_NOT_INDEPENDENTLY_VERIFIED',
      ]),
    ),
  })
  .superRefine((report, context) => {
    const expected = report.symbols.join('|');
    const keys = new Set<string>();
    for (const group of report.groups) {
      const key = `${group.date}|${group.period}|${group.currency}`;
      const uniqueMetrics = new Set(group.metrics.map((item) => item.id));
      if (
        uniqueMetrics.size !== FINANCIAL_COMPARISON_METRICS.length ||
        group.metrics.some((item) => {
          const definition = FINANCIAL_COMPARISON_METRICS.find(
            (candidate) => candidate.id === item.id,
          );
          return (
            !definition ||
            definition.kind !== item.kind ||
            definition.category !== item.category ||
            definition.unit !== item.unit
          );
        })
      )
        context.addIssue({
          code: 'custom',
          message: 'Metric identities and units must match the comparison definition',
        });
      if (
        keys.has(key) ||
        group.evidence.map((item) => item.symbol).join('|') !== expected ||
        group.metrics.some((item) => item.cells.map((cell) => cell.symbol).join('|') !== expected)
      )
        context.addIssue({
          code: 'custom',
          message:
            'Comparison identities must match the requested symbols and unique period groups',
        });
      keys.add(key);
    }
  });
export type FinancialComparisonReport = z.infer<typeof FinancialComparisonReportSchema>;
export type FinancialEvidence = z.infer<typeof FinancialEvidenceSchema>;
export type FinancialComparisonIssue = FinancialComparisonReport['issues'][number];
