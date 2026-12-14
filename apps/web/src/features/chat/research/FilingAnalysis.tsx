import { useContext, useEffect, useId, useState, type ReactNode } from 'react';
import {
  FilingReportSchema,
  filingMetrics,
  filingRatios,
  type FilingReport,
  type FilingCompany,
} from '../../../../../../packages/contracts/src/filings.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import { filingLabels as labels } from './filing-labels.ts';
import { SecurityNavigation } from './security-navigation.ts';
import { filingContext } from '../filing-input.ts';

const views = ['income', 'balance', 'cashflow', 'health', 'pricing'] as const;
type View = (typeof views)[number];
function decimal(v: string): string {
  const [whole = '', fraction] = v.split('.');
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '');
}
function Evidence({ row }: { row: FilingCompany }): ReactNode {
  const t = useI18n();
  const packet = row.packet;
  const source = row.mode === 'SEC_PUBLIC';
  if (!packet)
    return (
      <p role="status">
        {row.symbol} · {t(labels.UNAVAILABLE)} · {row.reason}{' '}
        {row.reason === 'ISSUER_MISMATCH' && t('请核对股票代码和发行人的 CIK。')}
        {row.reason === 'UNCONFIGURED' && t('请检查部署是否已启用公开财报来源。')}
        {row.reason === 'RESPONSE_TOO_LARGE' && t('文件超过部署的读取上限，未使用截断内容。')}
      </p>
    );
  return (
    <article className="filing-source">
      <h5>
        {row.symbol} · {packet.entity} · CIK {row.cik}
      </h5>
      <p>
        {t(labels[row.mode])} · {t(labels[packet.state])}
      </p>
      <p>
        {source ? (
          <a
            href={'https://data.sec.gov/submissions/CIK' + row.cik + '.json'}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t('申报目录')}
          </a>
        ) : (
          t('申报目录')
        )}{' '}
        · {t('检索时间')} {packet.indexReceivedAt}
      </p>
      {packet.candidates.map((c) => (
        <p key={c.accession}>
          {packet.selected === c.accession && <strong>{t('已选申报')} · </strong>}
          {source ? (
            <a href={c.url} target="_blank" rel="noopener noreferrer">
              {c.form} · {c.accession}
            </a>
          ) : (
            <span>
              {c.form} · {c.accession}
            </span>
          )}
          {' · '}
          {t('申报日')} {c.filed} · {t('受理时间')} {c.acceptedAt}
        </p>
      ))}
      {!packet.selected && packet.otherPeriods.length > 0 && (
        <p>
          {t('其他期末（最多十个）')} · {packet.otherPeriods.join(' · ')}
        </p>
      )}
      {packet.factsReceivedAt && (
        <>
          <p>
            {source ? (
              <a
                href={'https://data.sec.gov/api/xbrl/companyfacts/CIK' + row.cik + '.json'}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('原始标签数据')}
              </a>
            ) : (
              t('原始标签数据')
            )}{' '}
            · {t('检索时间')} {packet.factsReceivedAt}
          </p>
          <details>
            <summary>{t('核对原始数值、标签及行号')}</summary>
            <p>{t('行号从 0 开始，按本次读取的单位数组定位。数据更新后请核对申报编号。')}</p>
            <ul>
              {packet.facts.map((m) => (
                <li key={m.id}>
                  {t(labels[m.id])} ·{' '}
                  {m.value !== null ? (
                    <code>
                      {m.value} · us-gaap/{m.tag}/{m.unit}[{m.index}]
                    </code>
                  ) : (
                    <span>
                      {t(labels[m.status])} · {m.unit} {m.otherUnits.join(' / ')}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
    </article>
  );
}
function FilingTable({ report, view }: { report: FilingReport; view: View }): ReactNode {
  const t = useI18n();
  const rows = report.companies;
  const metrics = filingMetrics.filter((m) => m.statement === view);
  const ids =
    view === 'pricing' ? filingRatios.slice(6) : view === 'health' ? filingRatios.slice(0, 6) : [];
  const suppress = view === 'pricing' && !report.valuationComparable;
  return (
    <>
      {view === 'balance' && <p>{t('期末余额按报告期结束日匹配。')}</p>}
      {view === 'cashflow' && (
        <p>{t('差额由程序计算。购建口径可能不同，请另核发行人自己的自由现金流定义。')}</p>
      )}
      {(view === 'health' || view === 'pricing') && (
        <p>{t('程序推导值采用十进制比值，四舍五入保留六位。0.1 表示 10% 或 0.1 倍。')}</p>
      )}
      {view === 'pricing' && (
        <>
          {suppress && (
            <p role="status">
              {t('估值无法统一比较。请核对年度、时点、币种、分母和缺项。以下逐家列出。')}
            </p>
          )}
          {rows.map((row, i) => {
            const v = report.requested.companies[i]?.valuation;
            return (
              <div key={row.cik}>
                <strong>
                  {row.symbol} · {t('情景总市值')}
                </strong>{' '}
                {v
                  ? decimal(v.marketCap) + ' ' + v.currency + ' · ' + v.asOf
                  : t(labels.NO_VALUATION)}
                {suppress && (
                  <ul>
                    {row.ratios.slice(6).map((m) => (
                      <li key={m.id}>
                        {t(labels[m.id])} · {m.value ?? t(labels[m.status])}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </>
      )}
      {!suppress && rows.length > 1 && (
        <p className="fine-print">{t('窄屏下可横向滚动表格查看其余公司。')}</p>
      )}
      {!suppress && (
        <div className="table-scroll" role="region" aria-label={t(labels[view])} tabIndex={0}>
          <table>
            <caption>
              {t(labels[view])} · {report.requested.period} · {report.requested.to}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('指标')}</th>
                {rows.map((row) => (
                  <th key={row.cik} scope="col">
                    {row.symbol}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {metrics.map((m) => (
                <tr key={m.id}>
                  <th scope="row">
                    {t(labels[m.id])} · {report.requested.currency}
                    {m.id === 'eps' ? '/share' : ''}
                  </th>
                  {rows.map((row) => {
                    const cell = row.packet?.facts.find((a) => a.id === m.id);
                    return (
                      <td key={row.cik}>
                        {cell?.value != null
                          ? decimal(cell.value)
                          : t(labels[cell?.status ?? row.packet?.state ?? 'UNAVAILABLE'])}
                      </td>
                    );
                  })}
                </tr>
              ))}
              {view === 'cashflow' && (
                <tr>
                  <th scope="row">
                    {t(labels.freeCashFlow)} · {report.requested.currency}
                  </th>
                  {rows.map((r) => (
                    <td key={r.cik}>
                      {r.freeCashFlow !== null ? decimal(r.freeCashFlow) : t('无法计算')}
                    </td>
                  ))}
                </tr>
              )}
              {ids.map((id) => (
                <tr key={id}>
                  <th scope="row">{t(labels[id])}</th>
                  {rows.map((row) => {
                    const ratio = row.ratios.find((a) => a.id === id);
                    return (
                      <td key={row.cik}>
                        {ratio?.value ??
                          t(labels[ratio?.status ?? row.packet?.state ?? 'UNAVAILABLE'])}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Report({ report }: { report: FilingReport }): ReactNode {
  const t = useI18n();
  const [view, setView] = useState<View>('income');
  const nav = useContext(SecurityNavigation);
  const select = nav?.select;
  const owner = useId();
  useEffect(
    () => () => select?.((cur) => (cur?.owner === owner ? null : cur)),
    [owner, select, report.generatedAt],
  );
  const query = report.requested;
  const canAttach =
    nav?.allowed && !nav.disabled && report.companies.some((r) => r.packet?.selected);
  const context = canAttach ? filingContext(report, t) : null;
  const oversized = !!context && context.length > 18000;
  function attach(): void {
    if (!nav || !context || oversized || !canAttach) return;
    nav.select({
      owner,
      binding: nav.binding,
      kind: 'filings',
      symbol: report.companies.map((r) => r.symbol).join(' / '),
      attachment: context,
    });
    document.getElementById('message')?.focus();
  }
  return (
    <section className="filing-analysis" aria-label={t('财报比较结果')}>
      <h4>
        {t('财报比较结果')} · {query.period} · {query.currency}
      </h4>
      <p>
        {query.from} – {query.to} · {t('计算时间')} {report.generatedAt}
      </p>
      <p>{t('披露金额以原币为单位，每股单列。缺项保留，未作换汇或年化。')}</p>
      {report.companies.some((c) => c.mode === 'SYNTHETIC') && (
        <p role="status">{t('包含合成数据，仅用于演示。')}</p>
      )}
      <div className="filing-controls">
        {views.map((v) => (
          <button type="button" key={v} aria-pressed={view === v} onClick={() => setView(v)}>
            {t(labels[v])}
          </button>
        ))}
      </div>
      <FilingTable report={report} view={view} />
      <h5>{t('口径与风险提示')}</h5>
      {report.companies.map((r) => (
        <div key={r.cik}>
          <strong>{r.symbol}</strong>
          {r.findings.length ? (
            <ul>
              {r.findings.map((key) => (
                <li key={key}>{t(labels[key])}</li>
              ))}
            </ul>
          ) : (
            <p>{t(labels[r.packet?.state ?? 'UNAVAILABLE'])}</p>
          )}
        </div>
      ))}
      <h5>{t('原始申报与检索记录')}</h5>
      {report.companies.map((row) => (
        <Evidence key={row.cik} row={row} />
      ))}
      {oversized && <p>{t('财报上下文过长，请减少公司后再追问。')}</p>}
      {nav && (
        <button type="button" disabled={!context || oversized} onClick={attach}>
          {t('将整组财报加入追问预览')}
        </button>
      )}
    </section>
  );
}
export function FilingAnalysis({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = FilingReportSchema.safeParse(value);
  return parsed.success ? (
    <Report report={parsed.data} />
  ) : (
    <p role="alert">{t('财报结果与当前请求不匹配，请重新读取。')}</p>
  );
}
