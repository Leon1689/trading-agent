import { z } from 'zod';
import { DisclosureLookupSchema } from './public-events.ts';
import { SecPacketSchema } from './filings.ts';

/** Discovery selects a filed period, never an arbitrary market date or forecast. */
export const CompanyPeriodSchema = z.enum(['LATEST', 'ANNUAL', 'QUARTERLY']);
export const CompanyLookupSchema = DisclosureLookupSchema.extend({ view: CompanyPeriodSchema });
export const CompanyBriefSchema = DisclosureLookupSchema.extend({
  cik: DisclosureLookupSchema.shape.cik.optional(),
  view: z.enum([...CompanyPeriodSchema.options, 'DISCLOSURES']),
});
export type CompanyLookup = z.infer<typeof CompanyLookupSchema>;
export function matchesCompanyFiling(input: unknown, value: unknown): boolean {
  const lookup = CompanyLookupSchema.safeParse(input);
  const packet = SecPacketSchema.safeParse(value);
  if (!lookup.success || !packet.success) return false;
  const { symbol, cik, view } = lookup.data;
  const { requested, selected, candidates, otherPeriods } = packet.data;
  return (
    requested.cik === cik &&
    requested.symbol === symbol &&
    requested.currency === 'USD' &&
    !requested.accession &&
    candidates.length === 1 &&
    selected !== null &&
    candidates[0]?.form === (requested.period === 'FY' ? '10-K' : '10-Q') &&
    otherPeriods.every((day) => day < requested.to) &&
    (view === 'LATEST' || (view === 'ANNUAL') === (requested.period === 'FY'))
  );
}
