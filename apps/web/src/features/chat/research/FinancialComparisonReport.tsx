import { useState } from 'react';
import type { ReactNode } from 'react';
import { FinancialComparisonReportSchema } from '../../../../../../packages/contracts/src/financial-comparison.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import type { MessageKey } from '../../../shared/messages.ts';

export const labels: Readonly<Record<string, MessageKey>> = {
  revenue: '营业收入',
  netIncome: '净利润',
  totalAssets: '总资产',
  totalLiabilities: '总负债',
  operatingCashFlow: '经营现金流',
  freeCashFlow: '自由现金流',
  priceToEarningsRatio: '市盈率',
  priceToBookRatio: '市净率',
  priceToSalesRatio: '市销率',
  enterpriseValueMultiple: '企业价值倍数',
  grossProfitMargin: '毛利率',
  operatingProfitMargin: '营业利润率',
  netProfitMargin: '净利润率',
  currentRatio: '流动比率',
  quickRatio: '速动比率',
  cashRatio: '现金比率',
  interestCoverageRatio: '利息覆盖倍数',
  debtToAssetsRatio: '债务资产比',
  debtToEquityRatio: '债务权益比',
  financialLeverageRatio: '财务杠杆倍数',
};
const categories: Readonly<Record<string, MessageKey>> = {
  FINANCIAL: '财务金额',
  VALUATION: '估值倍数',
  PROFITABILITY: '盈利比例',
  LIQUIDITY: '流动性与偿债指标',
  LEVERAGE: '负债与杠杆指标',
};
export function FinancialComparisonReport({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const [selected, setSelected] = useState('');
  const parsed = FinancialComparisonReportSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('比较资料未通过身份或口径校验，请重新研究。')}</p>;
  const report = parsed.data;
  const key = (group: { date: string; period: string; currency: string }): string =>
    `${group.date}|${group.period}|${group.currency}`;
  const group = report.groups.find((item) => key(item) === selected) ?? report.groups[0];
  return (
    <section className="result-section" aria-label={t('同口径财务、估值与风险比较')}>
      <h4>{t('同口径财务、估值与风险比较')}</h4>
      <p className="fine-print">
        {t('仅并列相同报告期末、周期和报告币种；不自动换汇、拼接季度或用当前价格重算历史估值。')}
      </p>
      {report.warnings.includes('PERIOD_OR_CURRENCY_DIFFERS') && (
        <p role="status">{t('来源含不同期间或币种，请分别选择；缺少匹配记录的证券显示缺项。')}</p>
      )}
      {!group ? (
        <p>{t('没有完整身份、报告期与币种的记录，无法比较。')}</p>
      ) : (
        <>
          <label>
            {t('报告期与币种')}
            <select
              aria-label={t('报告期与币种')}
              value={key(group)}
              onChange={(event) => setSelected(event.target.value)}
            >
              {report.groups.map((item) => (
                <option key={key(item)} value={key(item)}>
                  {item.date} · {item.period} · {item.currency}
                </option>
              ))}
            </select>
          </label>
          <div
            className="table-scroll financial-comparison-table"
            role="region"
            tabIndex={0}
            aria-label={t('财务比较表，可横向滚动')}
          >
            <table>
              <caption>
                {group.date} · {group.period} · {group.currency}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{t('项目与单位')}</th>
                  {report.symbols.map((symbol) => (
                    <th scope="col" key={symbol}>
                      {symbol}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {group.metrics.map((metric, index) => (
                  <tr key={metric.id}>
                    <th scope="row">
                      {(index === 0 || group.metrics[index - 1]?.category !== metric.category) && (
                        <small>{t(categories[metric.category] ?? '财务金额')} · </small>
                      )}
                      {labels[metric.id] ? t(labels[metric.id]!) : metric.id}
                      <br />
                      <small>
                        {metric.unit === 'REPORT_CURRENCY'
                          ? group.currency
                          : metric.unit === 'FRACTION'
                            ? t('比例原值（1 = 100%）')
                            : t('倍数原值')}
                      </small>
                    </th>
                    {metric.cells.map((cell) => (
                      <td
                        key={cell.symbol}
                        data-value={cell.status === 'AVAILABLE' ? 'true' : undefined}
                      >
                        {cell.status === 'AVAILABLE'
                          ? cell.value
                          : cell.status === 'CONFLICT'
                            ? t('存在多版本，待核对')
                            : cell.status === 'INVALID'
                              ? t('来源数值无效')
                              : t('没有同口径数据')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine-print">
            {t(
              '比例保留来源原值，未乘以100；负值和零值不自动解释为便宜、安全或无风险。估值使用的价格时点未核实。',
            )}
          </p>
          <details>
            <summary>{t('逐证券来源与修订记录')}</summary>
            {group.evidence.map((item) => (
              <section key={item.symbol}>
                <h5>{item.symbol}</h5>
                {!item.records.length && <p>{t('没有同口径数据')}</p>}
                {item.records.map((record, index) => (
                  <p className="fine-print" key={index}>
                    {record.kind} · {record.source} · {record.mode ?? t('未提供')} · {t('来源行')}{' '}
                    {record.rowIndex + 1}
                    <br />
                    {t('数据时点')} {record.sourceAsOf ?? t('未提供')} · {t('获取时间')}{' '}
                    {record.receivedAt ?? t('未提供')}
                    <br />
                    {t('财年原文')} {record.fiscalYearRaw ?? t('未提供')} · {t('申报时间原文')}{' '}
                    {record.filedAtRaw ?? t('未提供')} · {t('接收时间原文')}{' '}
                    {record.acceptedAtRaw ?? t('未提供')}
                    <br />
                    {t('来源返回范围完整性')}{' '}
                    {record.complete === null ? t('未提供') : String(record.complete)} ·{' '}
                    {record.sourceUrl ? (
                      <a href={record.sourceUrl} target="_blank" rel="noopener noreferrer">
                        {t('打开原始披露来源')}
                      </a>
                    ) : (
                      t('未提供披露链接')
                    )}
                  </p>
                ))}
              </section>
            ))}
          </details>
        </>
      )}
      {!!report.issues.length && (
        <details>
          <summary>
            {t('需核对的来源记录')} ({report.issues.length})
          </summary>
          <ul>
            {report.issues.map((issue, index) => (
              <li key={index}>
                {issue.symbol} · {issue.kind} · {issue.code}
                {issue.rowIndex !== null ? ` · ${issue.rowIndex + 1}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="fine-print">
        {t(
          '同一期间的重复记录不按先后顺序选胜出版本；原始记录保留。财年定义、会计准则和来源事实仍需核对，所列指标不构成完整风险评估。',
        )}
      </p>
    </section>
  );
}
