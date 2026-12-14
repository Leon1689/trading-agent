import {
  FilingQuerySchema,
  FilingReportSchema,
  filingCalculations,
  type FilingQuery,
  type FilingReport,
} from '../../../../../packages/contracts/src/filings.ts';
import type { TaskResult } from '../../../../../packages/contracts/src/trading-tasks.ts';
import { UiInputError } from '../../shared/input-error.ts';
import type { Translate } from '../../shared/i18n.tsx';
export function filingInput(data: FormData, count: number): FilingQuery {
  const get = (k: string): string => String(data.get(k) ?? '').trim();
  const companies = Array.from({ length: count }, (_, i) => {
    const symbol = get('issuerSymbol' + i).toUpperCase();
    const id = get('issuerCik' + i);
    const cik = /^\d{1,10}$/.test(id) ? id.padStart(10, '0') : id;
    const accession = get('issuerAccession' + i);
    const marketCap = get('issuerValue' + i);
    const asOf = get('issuerTime' + i);
    const currency = get('issuerCurrency' + i).toUpperCase();
    return {
      symbol,
      cik,
      ...(accession ? { accession } : {}),
      ...(marketCap || asOf || currency ? { valuation: { marketCap, currency, asOf } } : {}),
    };
  });
  const v = FilingQuerySchema.safeParse({
    from: get('filingFrom'),
    to: get('filingTo'),
    period: get('filingPeriod'),
    currency: get('filingCurrency').toUpperCase(),
    companies,
  });
  if (!v.success)
    throw new UiInputError(
      '请核对期间、币种、独立的标的与 CIK。估值情景需同时填写总市值、币种和含时区的时点。',
    );
  return v.data;
}
export function filingResponse(result: TaskResult, q: FilingQuery): FilingReport {
  const report = result.task === 'research_market' ? result.data?.filingReport : null;
  if (
    !report ||
    !['PARTIAL', 'COMPLETE'].includes(result.status) ||
    result.submitted ||
    result.effects.length ||
    (result.status === 'COMPLETE') !== report.complete ||
    JSON.stringify(report.requested) !== JSON.stringify(FilingQuerySchema.parse(q))
  )
    throw new UiInputError('财报结果与当前请求不匹配，请重新读取。');
  return FilingReportSchema.parse(report);
}
export function filingContext(value: FilingReport, t: Translate): string | null {
  const report = FilingReportSchema.parse(value);
  if (!report.companies.some((r) => r.packet?.selected)) return null;
  const facts = report.companies.map((item, i) => {
    const p = item.packet;
    const choice = p?.candidates.find((v) => v.accession === p.selected);
    return {
      symbol: item.symbol,
      cik: item.cik,
      source: item.mode,
      accession: choice?.accession,
      acceptedAt: choice?.acceptedAt,
      filing: choice && item.mode === 'SEC_PUBLIC' ? choice.url : null,
      readAt: p?.factsReceivedAt ?? null,
      status: p?.state ?? 'UNAVAILABLE',
      reported: p?.facts.map((f) => [f.id, f.tag, f.value, f.unit, f.status]),
      ratios: item.ratios.map((m) => [m.id, m.value, m.status]),
      hypotheticalMarketCap: report.requested.companies[i]?.valuation,
      flags: item.findings,
    };
  });
  const { from, to, period, currency } = report.requested;
  const gaps = report.companies.flatMap((item) => {
    const fields = [
      ...(item.packet?.facts.filter((f) => f.value === null).map((f) => f.id) ?? []),
      ...item.ratios.filter((r) => r.value === null).map((r) => r.id),
    ];
    return fields.length ? [item.symbol + ' [' + fields.join(', ') + ']'] : [];
  });
  return [
    t('财报比较追问'),
    [
      t('仅作研究。请区分原始披露、程序推导、未核实的情景与缺项，不授权交易。'),
      t(
        '仅引用所属公司的数值。缺项与不可用比值保持未知，不从其他公司补数。估值按附带公式和假设总市值解释。',
      ),
      ...(gaps.length ? [t('下列字段没有可用值') + ' · ' + gaps.join(' / ')] : []),
    ].join(' '),
    JSON.stringify({
      from,
      to,
      period,
      currency,
      valuationComparable: report.valuationComparable,
      calculations: report.calculations ?? filingCalculations,
      facts,
    }),
  ].join('\n');
}
