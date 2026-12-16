import { z } from 'zod';
import {
  SecIndexSchema,
  SecFactsSchema,
  SecFactSchema,
  SecUnitsSchema,
} from '../../contracts/src/sec-source.ts';
import {
  SecLookupSchema,
  SecCandidateSchema,
  filingMetrics,
  filingUrl,
  type SecLookup,
} from '../../contracts/src/filings.ts';
import { CompanyLookupSchema } from '../../contracts/src/company-brief.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
import { reject } from './provider-values.ts';
import { readSecFilings } from './sec-filings.ts';
import type { ReadOnlyTransport } from './read-transport.ts';

/** Only complete, uniquely identified US GAAP periods may be selected automatically.
 * Quarter-to-date and year-to-date are never combined. Never skip a newer, ambiguous filing. */
export async function readLatestFiling(
  transport: Pick<ReadOnlyTransport, 'get'>,
  input: unknown,
  signal?: AbortSignal,
): ReturnType<typeof readSecFilings> {
  const q = CompanyLookupSchema.parse(input);
  try {
    const indexPath = '/submissions/CIK' + q.cik + '.json';
    const factsPath = '/api/xbrl/companyfacts/CIK' + q.cik + '.json';
    const rawIndex = await transport.get('sec', indexPath, {}, {}, signal);
    const indexReceivedAt = new Date().toISOString();
    const index = SecIndexSchema.parse(rawIndex);
    if (index.cik !== q.cik || !index.tickers.includes(q.symbol))
      reject('ISSUER_MISMATCH', 'SEC issuer and ticker differ.', 502);
    const recent = index.filings.recent;
    const candidates = recent.form
      .flatMap((form, i) => {
        if (
          !['10-K', '10-K/A', '10-Q', '10-Q/A'].includes(form) ||
          (q.view === 'ANNUAL' && !form.startsWith('10-K')) ||
          (q.view === 'QUARTERLY' && !form.startsWith('10-Q'))
        )
          return [];
        const accession = recent.accessionNumber[i]!;
        const document = recent.primaryDocument[i]!;
        return [
          SecCandidateSchema.parse({
            form,
            accession,
            document,
            reportDate: recent.reportDate[i],
            filed: recent.filingDate[i],
            acceptedAt: recent.acceptanceDateTime[i],
            url: filingUrl(q.cik, accession, document),
          }),
        ];
      })
      .sort((a, b) => b.reportDate.localeCompare(a.reportDate));
    const selected = candidates[0];
    if (!selected) reject('REPORT_UNAVAILABLE', 'No matching filing in the recent SEC index.', 502);
    if (selected.form.endsWith('/A') || candidates[1]?.reportDate === selected.reportDate)
      reject('CHOOSE_REVISION', 'Please select the original or amended filing explicitly.', 409);
    if (Date.parse(selected.acceptedAt) > Date.now() || selected.filed < selected.reportDate)
      reject('FUTURE_FILING', 'Inconsistent filing time.', 502);
    const rawFacts = await transport.get('sec', factsPath, {}, {}, signal);
    const factsReceivedAt = new Date().toISOString();
    const facts = SecFactsSchema.parse(rawFacts);
    if (facts.cik !== Number(q.cik)) reject('ISSUER_MISMATCH', 'SEC facts issuer differs.', 502);
    const periods = new Map<string, SecLookup>();
    for (const metric of filingMetrics) {
      if (metric.statement !== 'income' || metric.id === 'eps') continue;
      for (const tag of metric.tags) {
        const unit = SecUnitsSchema.safeParse(facts.facts['us-gaap'][tag]);
        if (!unit.success) continue;
        for (const item of unit.data.units.USD ?? []) {
          const row = SecFactSchema.safeParse(item);
          if (!row.success) continue;
          const f = row.data;
          if (
            f.accn !== selected.accession ||
            f.form !== selected.form ||
            f.end !== selected.reportDate ||
            f.filed !== selected.filed ||
            (f.fp === 'FY') !== (selected.form === '10-K')
          )
            continue;
          const exact = SecLookupSchema.safeParse({
            symbol: q.symbol,
            cik: q.cik,
            currency: 'USD',
            from: f.start,
            to: f.end,
            period: f.fp,
          });
          if (exact.success) periods.set(JSON.stringify(exact.data), exact.data);
        }
      }
    }
    const [lookup] = periods.values();
    if (!lookup || periods.size !== 1)
      reject('AMBIGUOUS_PERIOD', 'No unique matching fiscal period.', 502);
    // Reuse these exact observations, so a filing published between requests cannot change the basis.
    return await readSecFilings(
      {
        get: async (source, path) => {
          signal?.throwIfAborted();
          if (source === 'sec' && path === indexPath) return rawIndex;
          if (source === 'sec' && path === factsPath) return rawFacts;
          return reject('SOURCE_QUERY_MISMATCH', 'Unexpected SEC query.', 502);
        },
      },
      lookup,
      signal,
      { index: indexReceivedAt, facts: factsReceivedAt },
    );
  } catch (e) {
    if (e instanceof ProviderError || signal?.aborted) throw e;
    if (e instanceof z.ZodError) reject('UPSTREAM_SCHEMA', 'Invalid SEC filing data.', 502);
    throw e;
  }
}
