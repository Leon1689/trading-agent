import { z } from 'zod';
import {
  FilingQuerySchema,
  FilingCalculationsSchema,
  FilingReportSchema,
  SecPacketSchema,
  SecCandidateSchema,
  filingRatios,
  filingMetrics,
  filingRatioInputs,
  filingUrl,
} from './filings.ts';
import { sixPlaceRatioMatches } from './filing-arithmetic.ts';

const query = FilingQuerySchema.shape;
const company = query.companies.element.shape;
const result = FilingReportSchema.shape.companies.element.shape;
const cell = SecPacketSchema.shape.facts.element.shape;
const fact = z.tuple([cell.id, cell.tag, cell.value, cell.unit, cell.status]);
const measure = result.ratios.element.shape;
const ratio = z.tuple([measure.id, measure.value, measure.status]);
const row = z.strictObject({
  symbol: company.symbol,
  cik: company.cik,
  source: result.mode,
  accession: company.accession,
  acceptedAt: SecCandidateSchema.shape.acceptedAt.optional(),
  filing: z.string().max(400).nullable(),
  readAt: SecPacketSchema.shape.factsReceivedAt,
  status: SecPacketSchema.shape.state.or(z.literal('UNAVAILABLE')),
  reported: z.array(fact).max(filingMetrics.length).optional(),
  ratios: z.array(ratio).max(filingRatios.length),
  hypotheticalMarketCap: company.valuation,
  flags: result.findings,
});
/** Only verifies consistency within a user-supplied transcript. This is not a network source or a grant. */
export const FilingReferenceSchema = z
  .strictObject({
    from: query.from,
    to: query.to,
    period: query.period,
    currency: query.currency,
    valuationComparable: z.boolean(),
    calculations: FilingCalculationsSchema.optional(),
    facts: z.array(row).min(1).max(8),
  })
  .refine((v) => {
    if (
      !FilingQuerySchema.safeParse({
        from: v.from,
        to: v.to,
        period: v.period,
        currency: v.currency,
        companies: v.facts.map(({ symbol, cik, accession, hypotheticalMarketCap: valuation }) => ({
          symbol,
          cik,
          accession,
          valuation,
        })),
      }).success
    )
      return false;
    if (!v.facts.some((item) => item.status === 'SELECTED')) return false;
    const dates = new Set<number>();
    let comparable = true;
    for (const item of v.facts) {
      if (item.status !== 'SELECTED') {
        if (
          item.accession ||
          item.acceptedAt ||
          item.readAt ||
          item.filing ||
          item.reported?.length ||
          item.ratios.length
        )
          return false;
        comparable = false;
        continue;
      }
      if (
        !item.accession ||
        !item.readAt ||
        !item.acceptedAt ||
        item.source === 'UNAVAILABLE' ||
        item.ratios.length !== filingRatios.length ||
        item.reported?.length !== filingMetrics.length
      )
        return false;
      if (item.source === 'SEC_PUBLIC') {
        const document = SecCandidateSchema.shape.document.safeParse(
          item.filing?.split('/').at(-1),
        );
        if (!document.success || item.filing !== filingUrl(item.cik, item.accession, document.data))
          return false;
      } else if (item.filing !== null) return false;
      const facts = new Map<string, string | null>();
      for (const [i, [id, tag, value, unit, state]] of item.reported.entries()) {
        const expected = filingMetrics[i];
        if (
          !expected ||
          expected.id !== id ||
          unit !== v.currency + (id === 'eps' ? '/shares' : '') ||
          (state === 'AVAILABLE') !== (value !== null) ||
          (tag !== null) !== (value !== null) ||
          (tag !== null && !expected.tags.some((s) => s === tag))
        )
          return false;
        facts.set(id, value);
      }
      const scenario = item.hypotheticalMarketCap;
      if (scenario) dates.add(Date.parse(scenario.asOf));
      for (const [index, [id, value, state]] of item.ratios.entries()) {
        const inputs = filingRatioInputs[index];
        if (!inputs || id !== filingRatios[index] || (state === 'AVAILABLE') !== (value !== null))
          return false;
        const [n, d] = inputs;
        if (n === null) {
          if (value === null) comparable = false;
          else if (
            !scenario ||
            scenario.currency !== v.currency ||
            v.period !== 'FY' ||
            Date.parse(scenario.asOf) < Date.parse(item.acceptedAt)
          )
            return false;
        }
        if (
          value !== null &&
          !sixPlaceRatioMatches(
            n === null ? scenario?.marketCap : facts.get(n),
            facts.get(d),
            value,
          )
        )
          return false;
      }
    }
    return v.valuationComparable === (comparable && dates.size === 1);
  });
export type FilingReference = z.infer<typeof FilingReferenceSchema>;
