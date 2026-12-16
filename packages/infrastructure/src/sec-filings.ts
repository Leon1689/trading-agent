import {
  SecIndexSchema,
  SecFactsSchema,
  SecUnitsSchema,
  SecFactSchema,
  SecFactIdentitySchema,
} from '../../contracts/src/sec-source.ts';
import {
  SecLookupSchema,
  SecCandidateSchema,
  SecPacketSchema,
  filingMetrics,
  filingUrl,
  type FilingCell,
  type SecLookup,
  type SecCandidate,
  type SecPacket,
} from '../../contracts/src/filings.ts';
import type { ReadOnlyTransport } from './read-transport.ts';
import { reject, envelope, type ProviderEnvelope } from './provider-values.ts';
import { ProviderError } from '../../domain/src/provider-error.ts';
type Metric = (typeof filingMetrics)[number];
function selectCell(
  q: SecLookup,
  candidate: SecCandidate,
  gaap: Record<string, unknown>,
  metric: Metric,
): FilingCell {
  const unit = q.currency + (metric.id === 'eps' ? '/shares' : '');
  const units = new Set<string>();
  let invalid = false;
  let mismatch = false;
  let foreign = false;
  const found: { value: string; tag: string; index: number }[] = [];
  for (const tag of metric.tags) {
    if (!Object.hasOwn(gaap, tag)) continue;
    const fact = SecUnitsSchema.safeParse(gaap[tag]);
    if (!fact.success) {
      invalid = true;
      continue;
    }
    for (const [currency, series] of Object.entries(fact.data.units)) {
      for (const [index, item] of series.entries()) {
        const key = SecFactIdentitySchema.safeParse(item);
        if (!key.success) {
          invalid = true;
          continue;
        }
        if (key.data.accn !== candidate.accession) continue;
        const parsed = SecFactSchema.safeParse(item);
        if (!parsed.success) {
          invalid = true;
          continue;
        }
        const row = parsed.data;
        if (row.form !== candidate.form || row.filed !== candidate.filed) {
          invalid = true;
          continue;
        }
        if (
          row.fp !== q.period ||
          row.end !== q.to ||
          (metric.statement === 'balance' ? row.start !== undefined : row.start !== q.from)
        ) {
          mismatch = true;
          continue;
        }
        if (currency !== unit) {
          foreign = true;
          units.add(currency);
          continue;
        }
        found.push({ value: row.val, tag, index });
      }
    }
  }
  const status = invalid
    ? 'INVALID'
    : found.length > 1
      ? 'CONFLICT'
      : found.length
        ? 'AVAILABLE'
        : foreign
          ? 'CURRENCY_MISMATCH'
          : mismatch
            ? 'PERIOD_MISMATCH'
            : 'MISSING';
  const hit = status === 'AVAILABLE' ? found[0] : undefined;
  return {
    id: metric.id,
    unit,
    otherUnits: [...units],
    status,
    value: hit?.value ?? null,
    tag: hit?.tag ?? null,
    index: hit?.index ?? null,
  };
}
export async function readSecFilings(
  transport: Pick<ReadOnlyTransport, 'get'>,
  input: unknown,
  signal?: AbortSignal,
  received?: { index: string; facts: string },
): Promise<ProviderEnvelope<SecPacket>> {
  const q = SecLookupSchema.parse(input);
  try {
    const index = SecIndexSchema.parse(
      await transport.get('sec', '/submissions/CIK' + q.cik + '.json', {}, {}, signal),
    );
    const indexReceivedAt = received?.index ?? new Date().toISOString();
    if (index.cik !== q.cik || !index.tickers.includes(q.symbol))
      reject('ISSUER_MISMATCH', 'Ticker and CIK must match the same issuer.', 502);
    const recent = index.filings.recent;
    const candidates: SecCandidate[] = [];
    const otherPeriods = new Set<string>();
    const base = q.period === 'FY' ? '10-K' : '10-Q';
    for (const [i, form] of recent.form.entries()) {
      if (form !== base && form !== base + '/A') continue;
      const reportDate = recent.reportDate[i];
      if (reportDate !== q.to) {
        if (reportDate) otherPeriods.add(reportDate);
        continue;
      }
      const accession = recent.accessionNumber[i]!;
      const document = recent.primaryDocument[i]!;
      candidates.push(
        SecCandidateSchema.parse({
          form,
          reportDate,
          accession,
          filed: recent.filingDate[i],
          acceptedAt: recent.acceptanceDateTime[i],
          document,
          url: filingUrl(q.cik, accession, document),
        }),
      );
    }
    const match = q.accession
      ? candidates.find((v) => v.accession === q.accession)
      : candidates.length === 1
        ? candidates[0]
        : undefined;
    const facts: FilingCell[] = [];
    let factsReceivedAt: string | null = null;
    if (match) {
      if (Date.parse(match.acceptedAt) > Date.parse(indexReceivedAt))
        reject('FUTURE_FILING', 'The filing acceptance time is in the future.', 502);
      const data = SecFactsSchema.parse(
        await transport.get('sec', '/api/xbrl/companyfacts/CIK' + q.cik + '.json', {}, {}, signal),
      );
      factsReceivedAt = received?.facts ?? new Date().toISOString();
      if (data.cik !== Number(q.cik))
        reject('ISSUER_MISMATCH', 'CIK differs between submissions and facts.', 502);
      for (const metric of filingMetrics)
        facts.push(selectCell(q, match, data.facts['us-gaap'], metric));
    }
    const packet = SecPacketSchema.parse({
      requested: q,
      entity: index.name,
      indexReceivedAt,
      factsReceivedAt,
      candidates,
      selected: match?.accession ?? null,
      state: match
        ? 'SELECTED'
        : !candidates.length
          ? 'NO_PERIOD'
          : q.accession
            ? 'UNKNOWN_ACCESSION'
            : 'CHOOSE_REVISION',
      otherPeriods: [...otherPeriods].sort().reverse().slice(0, 10),
      facts,
    });
    const complete = !!match && facts.every((x) => x.status === 'AVAILABLE');
    return envelope('sec', packet, {
      asOf: match?.acceptedAt ?? null,
      complete,
      missing: complete ? [] : ['filing_or_facts_incomplete'],
      mode: 'live',
      documentation: 'https://www.sec.gov/search-filings/edgar-application-programming-interfaces',
    });
  } catch (e) {
    if (e instanceof ProviderError || signal?.aborted) throw e;
    return reject(
      'UPSTREAM_SCHEMA',
      'SEC filing evidence did not match the requested report.',
      502,
    );
  }
}
