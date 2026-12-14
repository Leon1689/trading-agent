import { z } from 'zod';
import { cashDifferenceMatches, sixPlaceRatioMatches } from './filing-arithmetic.ts';
const ticker = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/);
const cik = z
  .string()
  .regex(/^\d{10}$/)
  .refine((s) => Number(s) > 0);
const day = z.iso.date();
const stamp = z.iso.datetime({ offset: true });
const money = z.string().regex(/^-?\d{1,32}(?:\.\d{1,24})?$/);
const unit = z.string().regex(/^[A-Z]{3}$/);
export const SecAccessionSchema = z.string().regex(/^\d{10}-\d{2}-\d{6}$/);
const period = z.enum(['FY', 'Q1', 'Q2', 'Q3']);
const basis = { from: day, to: day, period, currency: unit };
const identity = { symbol: ticker, cik, accession: SecAccessionSchema.optional() };
const range = (v: { from: string; to: string; period: string }): boolean => {
  const days = (Date.parse(v.to) - Date.parse(v.from)) / 86400000 + 1;
  return v.period === 'FY' ? days >= 350 && days <= 378 : days >= 75 && days <= 105;
};
export const SecLookupSchema = z.strictObject({ ...basis, ...identity }).refine(range);
const valuation = z.strictObject({
  marketCap: money.refine((x) => !x.startsWith('-') && /[1-9]/.test(x)),
  asOf: stamp,
  currency: unit,
});
export const FilingQuerySchema = z
  .strictObject({
    ...basis,
    companies: z
      .array(z.strictObject({ ...identity, valuation: valuation.optional() }))
      .min(1)
      .max(8),
  })
  .refine(
    (v) =>
      range(v) &&
      new Set(v.companies.map((s) => s.symbol)).size === v.companies.length &&
      new Set(v.companies.map((s) => s.cik)).size === v.companies.length,
  );
export type SecLookup = z.infer<typeof SecLookupSchema>;
export type FilingQuery = z.infer<typeof FilingQuerySchema>;
export const filingMetrics = [
  {
    id: 'revenue',
    statement: 'income',
    tags: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues'],
  },
  { id: 'operatingIncome', statement: 'income', tags: ['OperatingIncomeLoss'] },
  { id: 'netIncome', statement: 'income', tags: ['NetIncomeLoss'] },
  { id: 'eps', statement: 'income', tags: ['EarningsPerShareDiluted'] },
  { id: 'totalAssets', statement: 'balance', tags: ['Assets'] },
  { id: 'totalLiabilities', statement: 'balance', tags: ['Liabilities'] },
  { id: 'equity', statement: 'balance', tags: ['StockholdersEquity'] },
  { id: 'currentAssets', statement: 'balance', tags: ['AssetsCurrent'] },
  { id: 'currentLiabilities', statement: 'balance', tags: ['LiabilitiesCurrent'] },
  { id: 'cash', statement: 'balance', tags: ['CashAndCashEquivalentsAtCarryingValue'] },
  {
    id: 'operatingCashFlow',
    statement: 'cashflow',
    tags: ['NetCashProvidedByUsedInOperatingActivities'],
  },
  {
    id: 'investingCashFlow',
    statement: 'cashflow',
    tags: ['NetCashProvidedByUsedInInvestingActivities'],
  },
  {
    id: 'financingCashFlow',
    statement: 'cashflow',
    tags: ['NetCashProvidedByUsedInFinancingActivities'],
  },
  {
    id: 'capex',
    statement: 'cashflow',
    tags: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
  },
] as const;
export const filingRatios = [
  'operatingMargin',
  'netMargin',
  'cashMargin',
  'cashConversion',
  'currentRatio',
  'liabilitiesToAssets',
  'priceEarnings',
  'priceBook',
  'priceSales',
] as const;
/** Stable names match the SEC_US_GAAP_ACCESSION_V1 calculation inputs. Never trust provider-supplied formula text. */
export const filingCalculations = Object.freeze({
  operatingMargin: 'operatingIncome / revenue',
  netMargin: 'netIncome / revenue',
  cashMargin: 'operatingCashFlow / revenue',
  cashConversion: 'operatingCashFlow / netIncome',
  currentRatio: 'currentAssets / currentLiabilities',
  liabilitiesToAssets: 'totalLiabilities / totalAssets',
  priceEarnings: 'valuation.marketCap / netIncome',
  priceBook: 'valuation.marketCap / equity',
  priceSales: 'valuation.marketCap / revenue',
  freeCashFlow: 'operatingCashFlow - capex',
} as const satisfies Record<(typeof filingRatios)[number] | 'freeCashFlow', string>);
export const filingRatioInputs = [
  ['operatingIncome', 'revenue'],
  ['netIncome', 'revenue'],
  ['operatingCashFlow', 'revenue'],
  ['operatingCashFlow', 'netIncome'],
  ['currentAssets', 'currentLiabilities'],
  ['totalLiabilities', 'totalAssets'],
  [null, 'netIncome'],
  [null, 'equity'],
  [null, 'revenue'],
] as const;
export const FilingCalculationsSchema = z
  .record(z.enum([...filingRatios, 'freeCashFlow']), z.string().max(80))
  .refine((row) =>
    [...filingRatios, 'freeCashFlow' as const].every((key) => row[key] === filingCalculations[key]),
  );
export const filingFindings = [
  'LOSS',
  'OPERATING_LOSS',
  'NEGATIVE_CASH_FLOW',
  'CASH_BELOW_EARNINGS',
  'CURRENT_COVERAGE_BELOW_ONE',
  'NON_POSITIVE_EQUITY',
  'NEGATIVE_FREE_CASH_FLOW',
  'FACTS_INCOMPLETE',
  'MULTIPLE_FILINGS',
  'PRODUCTIVE_ASSET_BASIS',
  'INVALID_OUTFLOW',
  'REVIEW_ORIGINAL',
  'VALUATION_UNVERIFIED',
] as const;
export const SecCandidateSchema = z.strictObject({
  accession: SecAccessionSchema,
  form: z.enum(['10-K', '10-K/A', '10-Q', '10-Q/A']),
  filed: day,
  acceptedAt: stamp,
  reportDate: day,
  document: z
    .string()
    .max(220)
    .regex(/^[A-Za-z0-9_-]+[.](?:htm|html)$/i),
  url: z.url(),
});
export type SecCandidate = z.infer<typeof SecCandidateSchema>;
export function filingUrl(cik: string, accession: string, document: string): string {
  return (
    'https://www.sec.gov/Archives/edgar/data/' +
    Number(cik) +
    '/' +
    accession.replaceAll('-', '') +
    '/' +
    document
  );
}
const cell = z
  .strictObject({
    id: z.enum(filingMetrics.map((m) => m.id)),
    status: z.enum([
      'AVAILABLE',
      'MISSING',
      'CURRENCY_MISMATCH',
      'PERIOD_MISMATCH',
      'CONFLICT',
      'INVALID',
    ]),
    value: money.nullable(),
    unit: z.string().regex(/^[A-Z]{3}(?:\/shares)?$/),
    tag: z.string().max(120).nullable(),
    index: z.number().int().min(0).max(49999).nullable(),
    otherUnits: z.array(z.string().min(1).max(60)).max(30),
  })
  .refine(
    (v) =>
      (v.status === 'AVAILABLE') === (v.value !== null) &&
      (v.index !== null) === (v.value !== null) &&
      (v.tag !== null) === (v.value !== null),
  );
export type FilingCell = z.infer<typeof cell>;
export const SecPacketSchema = z
  .strictObject({
    requested: SecLookupSchema,
    entity: z.string().min(1).max(500),
    indexReceivedAt: stamp,
    factsReceivedAt: stamp.nullable(),
    state: z.enum(['SELECTED', 'NO_PERIOD', 'CHOOSE_REVISION', 'UNKNOWN_ACCESSION']),
    candidates: z.array(SecCandidateSchema).max(100),
    otherPeriods: z.array(day).max(10),
    selected: SecAccessionSchema.nullable(),
    facts: z.array(cell).max(filingMetrics.length),
  })
  .refine((v) => {
    const q = v.requested;
    const set = new Set(v.candidates.map((x) => x.accession));
    if (
      set.size !== v.candidates.length ||
      v.candidates.some(
        (r) =>
          r.reportDate !== q.to ||
          r.filed < r.reportDate ||
          Date.parse(r.acceptedAt) < Date.parse(r.reportDate) ||
          r.form.startsWith('10-K') !== (q.period === 'FY') ||
          r.url !== filingUrl(q.cik, r.accession, r.document) ||
          Date.parse(r.acceptedAt) > Date.parse(v.indexReceivedAt),
      )
    )
      return false;
    const candidate = q.accession
      ? set.has(q.accession)
        ? q.accession
        : null
      : v.candidates.length === 1
        ? (v.candidates[0]?.accession ?? null)
        : null;
    if (
      v.selected !== candidate ||
      (!candidate && v.facts.length > 0) ||
      !!candidate !== !!v.factsReceivedAt
    )
      return false;
    if (!candidate)
      return (
        v.state ===
        (!v.candidates.length ? 'NO_PERIOD' : q.accession ? 'UNKNOWN_ACCESSION' : 'CHOOSE_REVISION')
      );
    return (
      v.state === 'SELECTED' &&
      !!v.factsReceivedAt &&
      Date.parse(v.factsReceivedAt) >= Date.parse(v.indexReceivedAt) &&
      v.facts.length === filingMetrics.length &&
      v.facts.every((entry, i) => {
        const metric = filingMetrics[i];
        return (
          !!metric &&
          metric.id === entry.id &&
          (!entry.tag || metric.tags.some((t) => t === entry.tag)) &&
          entry.unit === q.currency + (entry.id === 'eps' ? '/shares' : '')
        );
      })
    );
  });
export type SecPacket = z.infer<typeof SecPacketSchema>;
const ratio = z
  .strictObject({
    id: z.enum(filingRatios),
    value: z
      .string()
      .regex(/^-?\d{1,68}\.\d{6}$/)
      .nullable(),
    status: z.enum([
      'AVAILABLE',
      'MISSING',
      'NON_POSITIVE_DENOMINATOR',
      'NO_VALUATION',
      'CURRENCY_MISMATCH',
      'VALUATION_TIME',
      'NOT_ANNUAL',
    ]),
  })
  .refine((v) => (v.status === 'AVAILABLE') === (v.value !== null));
const result = z.strictObject({
  symbol: ticker,
  cik,
  packet: SecPacketSchema.nullable(),
  mode: z.enum(['SEC_PUBLIC', 'SYNTHETIC', 'UNAVAILABLE']),
  reason: z
    .string()
    .regex(/^[A-Z][A-Z0-9_]{0,63}$/)
    .nullable(),
  ratios: z.array(ratio).max(filingRatios.length),
  freeCashFlow: z
    .string()
    .regex(/^-?\d{1,33}(?:\.\d{1,24})?$/)
    .nullable(),
  findings: z.array(z.enum(filingFindings)).max(filingFindings.length),
});
export const FilingReportSchema = z
  .strictObject({
    requested: FilingQuerySchema,
    generatedAt: stamp,
    companies: z.array(result).min(1).max(8),
    valuationComparable: z.boolean(),
    complete: z.boolean(),
    executionAllowed: z.literal(false),
    basis: z.literal('SEC_US_GAAP_ACCESSION_V1'),
    // Older reports can be read without rewriting the archived response.
    calculations: FilingCalculationsSchema.optional(),
  })
  .refine((v) => {
    const q = v.requested;
    const dates = new Set<number>();
    let comparable = true;
    const valid =
      v.companies.length === q.companies.length &&
      v.companies.every((row, i) => {
        const req = q.companies[i];
        if (
          !req ||
          req.symbol !== row.symbol ||
          req.cik !== row.cik ||
          new Set(row.findings).size !== row.findings.length
        )
          return false;
        const packet = row.packet;
        const p = packet?.requested;
        if (
          !req.valuation ||
          row.ratios.slice(6).some((a) => a.status !== 'AVAILABLE') ||
          !packet?.selected
        )
          comparable = false;
        if (req.valuation) dates.add(Date.parse(req.valuation.asOf));
        if (!packet)
          return (
            row.reason !== null &&
            row.mode === 'UNAVAILABLE' &&
            !row.ratios.length &&
            !row.findings.length &&
            row.freeCashFlow === null
          );
        if (
          !p ||
          row.mode === 'UNAVAILABLE' ||
          row.reason !== null ||
          p.symbol !== req.symbol ||
          p.cik !== req.cik ||
          p.accession !== req.accession ||
          p.from !== q.from ||
          p.to !== q.to ||
          p.period !== q.period ||
          p.currency !== q.currency ||
          Date.parse(packet.factsReceivedAt ?? packet.indexReceivedAt) > Date.parse(v.generatedAt)
        )
          return false;
        if (!packet.selected)
          return !row.ratios.length && !row.findings.length && row.freeCashFlow === null;
        const chosen = packet.candidates.find((c) => c.accession === packet.selected);
        if (!chosen || row.ratios.length !== filingRatios.length) return false;
        const scenario = req.valuation;
        const reason = !scenario
          ? 'NO_VALUATION'
          : q.period !== 'FY'
            ? 'NOT_ANNUAL'
            : scenario.currency !== q.currency
              ? 'CURRENCY_MISMATCH'
              : Date.parse(scenario.asOf) < Date.parse(chosen.acceptedAt) ||
                  Date.parse(scenario.asOf) > Date.parse(v.generatedAt)
                ? 'VALUATION_TIME'
                : null;
        const facts = new Map(packet.facts.map((x) => [x.id, x.value]));
        const available = (key: (typeof filingMetrics)[number]['id']): boolean =>
          facts.get(key) != null;

        const payments = facts.get('capex');
        if (!cashDifferenceMatches(facts.get('operatingCashFlow'), payments, row.freeCashFlow))
          return false;
        if (
          (row.freeCashFlow !== null) !==
          (available('operatingCashFlow') &&
            payments != null &&
            (!payments.startsWith('-') || !/[1-9]/.test(payments)))
        )
          return false;
        if (
          row.findings.includes('INVALID_OUTFLOW') !==
            (!!payments?.startsWith('-') && /[1-9]/.test(payments)) ||
          row.findings.includes('PRODUCTIVE_ASSET_BASIS') !==
            packet.facts.some((f) => f.tag === 'PaymentsToAcquireProductiveAssets') ||
          row.findings.includes('VALUATION_UNVERIFIED') !== !!scenario ||
          row.findings.includes('FACTS_INCOMPLETE') !==
            packet.facts.some((x) => x.status !== 'AVAILABLE') ||
          row.findings.includes('MULTIPLE_FILINGS') !== packet.candidates.length > 1 ||
          !row.findings.includes('REVIEW_ORIGINAL')
        )
          return false;
        return row.ratios.every((a, j) => {
          const pair = filingRatioInputs[j];
          if (!pair || a.id !== filingRatios[j]) return false;
          if (pair[0] === null && reason) return a.status === reason;
          if (pair[0] === null && a.status === 'VALUATION_TIME') return true;
          const denom = facts.get(pair[1]);
          if (!denom || (pair[0] !== null && !available(pair[0]))) return a.status === 'MISSING';
          if (denom.startsWith('-') || !/[1-9]/.test(denom))
            return a.status === 'NON_POSITIVE_DENOMINATOR';
          return (
            a.status === 'AVAILABLE' &&
            sixPlaceRatioMatches(
              pair[0] === null ? scenario?.marketCap : facts.get(pair[0]),
              denom,
              a.value,
            )
          );
        });
      });
    return (
      valid &&
      v.valuationComparable === (comparable && dates.size === 1) &&
      v.complete ===
        (v.valuationComparable &&
          v.companies.every(
            (row) =>
              row.packet?.state === 'SELECTED' &&
              row.freeCashFlow !== null &&
              row.packet.facts.every((x) => x.status === 'AVAILABLE') &&
              row.ratios.every((x) => x.status === 'AVAILABLE'),
          ))
    );
  });
export type FilingReport = z.infer<typeof FilingReportSchema>;
export type FilingCompany = FilingReport['companies'][number];
