import {
  FilingReportSchema,
  filingCalculations,
  SecPacketSchema,
  SecLookupSchema,
  type FilingQuery,
  type FilingCompany,
  type FilingReport,
} from '../../contracts/src/filings.ts';
import { filingMeasures } from '../../domain/src/filing-metrics.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import {
  TradingTaskError,
  checkpoint,
  errorCode,
  missing,
  requireScope,
  type TaskState,
} from './tasks/common.ts';
/** Limit each company to its own read. Do not send scenario inputs to a filing service. */
export async function researchFilings(
  q: FilingQuery,
  dependencies: Pick<TradingTaskDependencies, 'now' | 'market'>,
  state: TaskState,
): Promise<FilingReport> {
  requireScope(state, 'market');
  requireScope(state, 'compute');
  const companies: FilingCompany[] = [];
  const valuationTimes = new Set<number>();
  let comparable = true;
  for (const company of q.companies) {
    checkpoint(state.context);
    const { symbol, cik, accession, valuation } = company;
    const input = SecLookupSchema.parse({
      symbol,
      cik,
      from: q.from,
      to: q.to,
      period: q.period,
      currency: q.currency,
      ...(accession ? { accession } : {}),
    });
    const label = symbol + '.filings';
    try {
      if (!dependencies.market?.filings)
        throw new TradingTaskError('UNCONFIGURED', '公开财报来源未配置。');
      const received = await dependencies.market.filings(input, state.context);
      checkpoint(state.context);
      const parsed = SecPacketSchema.safeParse(received.data);
      const now = dependencies.now();
      const synthetic = received.mode === 'synthetic';
      if (
        !parsed.success ||
        JSON.stringify(parsed.data.requested) !== JSON.stringify(input) ||
        !(synthetic || (received.source === 'sec' && received.mode === 'live')) ||
        Date.parse(parsed.data.factsReceivedAt ?? parsed.data.indexReceivedAt) > now
      )
        throw new TradingTaskError('SOURCE_QUERY_MISMATCH', '来源、标的或报告期间与请求不一致。');
      const packet = parsed.data;
      const selected = packet.candidates.find((v) => v.accession === packet.selected);
      if (
        !synthetic &&
        (!received.receivedAt ||
          !Number.isFinite(Date.parse(received.receivedAt)) ||
          Date.parse(received.receivedAt) > now ||
          Date.parse(received.receivedAt) <
            Date.parse(packet.factsReceivedAt ?? packet.indexReceivedAt) ||
          received.asOf !== (selected?.acceptedAt ?? null))
      )
        throw new TradingTaskError('SOURCE_TIME_MISMATCH', '申报时点与来源响应不一致。');
      const mode = synthetic ? 'SYNTHETIC' : 'SEC_PUBLIC';
      state.sources.push({
        label,
        source: synthetic
          ? 'SYNTHETIC'
          : (selected?.url ?? 'https://data.sec.gov/submissions/CIK' + cik + '.json'),
        asOf: selected?.acceptedAt ?? null,
      });
      if (!selected) {
        companies.push({
          symbol,
          cik,
          packet,
          mode,
          reason: null,
          ratios: [],
          freeCashFlow: null,
          findings: [],
        });
        comparable = false;
        missing(state, label, packet.state);
        continue;
      }
      const metrics = filingMeasures(packet.facts, {
        currency: q.currency,
        annual: q.period === 'FY',
        acceptedAt: selected.acceptedAt,
        multiple: packet.candidates.length > 1,
        now,
        valuation,
      });
      if (!valuation || metrics.ratios.slice(6).some((a) => a.status !== 'AVAILABLE'))
        comparable = false;
      if (valuation) valuationTimes.add(Date.parse(valuation.asOf));
      const failedFacts = packet.facts.filter((v) => v.status !== 'AVAILABLE');
      if (failedFacts.length)
        missing(state, label + '.facts', failedFacts.map((f) => f.id + ' ' + f.status).join(', '));
      if (metrics.freeCashFlow === null)
        missing(state, label + '.purchases', 'CASH_FLOW_DIFFERENCE_UNAVAILABLE');
      if (metrics.ratios.some((v) => v.status !== 'AVAILABLE'))
        missing(state, label + '.ratios', 'INCOMPLETE_FILING_METRICS');
      companies.push({ symbol, cik, packet, mode, reason: null, ...metrics });
    } catch (error) {
      checkpoint(state.context);
      if (error instanceof TradingTaskError && error.code === 'SCOPE_DENIED') throw error;
      const reason = errorCode(error);
      comparable = false;
      missing(state, label, reason);
      companies.push({
        symbol,
        cik,
        packet: null,
        mode: 'UNAVAILABLE',
        reason,
        ratios: [],
        freeCashFlow: null,
        findings: [],
      });
    }
  }
  if (companies.length > 1 && valuationTimes.size > 1)
    missing(state, 'filings.valuation', 'VALUATION_AS_OF_MISMATCH');
  return FilingReportSchema.parse({
    basis: 'SEC_US_GAAP_ACCESSION_V1',
    calculations: filingCalculations,
    requested: q,
    companies,
    generatedAt: new Date(dependencies.now()).toISOString(),
    valuationComparable: comparable && valuationTimes.size === 1,
    complete:
      comparable &&
      valuationTimes.size === 1 &&
      companies.every(
        (row) =>
          row.packet?.state === 'SELECTED' &&
          row.freeCashFlow !== null &&
          row.packet.facts.every((x) => x.status === 'AVAILABLE') &&
          row.ratios.every((x) => x.status === 'AVAILABLE'),
      ),
    executionAllowed: false,
  });
}
