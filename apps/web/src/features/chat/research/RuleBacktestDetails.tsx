import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { RuleBacktestReportSchema } from '../../../../../../packages/contracts/src/rule-backtest-report.ts';
import { localizedDisplay, document } from '../../../shared/models.ts';

export function RuleBacktestDetails({
  value,
  requested,
}: {
  value: unknown;
  requested: unknown;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const parsed = RuleBacktestReportSchema.safeParse(value);
  if (!parsed.success)
    return <p role="alert">{t('规则回测明细无法核验，请保留原记录检查；不显示为有效成交。')}</p>;
  const report = parsed.data;
  const input = document(requested);
  const costs = document(input.costs);
  const last = Math.max(0, Math.ceil(report.fills.length / 20) - 1);
  const actual = Math.min(page, last);
  return (
    <section aria-label={t('规则回测成交与假设')}>
      <h4>{t('规则回放 · 成交与假设')}</h4>
      <p>
        {t('固定版本：')}
        {localizedDisplay(input.strategyVersionId, t)}
        {t('；区间')}
        {report.range.from} — {report.range.to}
        {t('；资金')}
        {localizedDisplay(input.capital, t)}
        {t('；单边费用')}
        {localizedDisplay(costs.costBps, t)}
        {t('bps；基准')} {input.benchmark ? localizedDisplay(input.benchmark, t) : t('明确不比较')}
        。
      </p>
      <p>
        {t('日历')}
        {report.assumptions.calendar} · {report.assumptions.timezone}
        {t('；数量模式')} {report.assumptions.shareMode}
        {t('；复权')}
        {report.assumptions.priceBasis}
        {t('；期末处理')} {report.assumptions.endPosition}。
      </p>
      {typeof report.assumptions.entryTiming === 'string' && (
        <p>
          {t('入场模拟时点：')}
          {report.assumptions.entryTiming === 'NEXT_SESSION_CLOSE'
            ? t('下一交易日收盘')
            : report.assumptions.entryTiming === 'NEXT_SESSION_OPEN'
              ? t('下一交易日开盘09:30')
              : t('未知')}
          {t('；信号频率：')}
          {report.assumptions.signalFrequency === 'WEEKLY'
            ? t('每周指定交易日（休市跳过）')
            : report.assumptions.signalFrequency === 'DAILY'
              ? t('每日收盘')
              : t('未知')}
          {t('。风险每天检查，退出按原风险时点；不安排券商定时单。')}
        </p>
      )}
      <p>
        {t(
          '来源未经独立核验。信号时点与成交时点分开；日内OHLC无法确定精确时刻时显示成交窗口，不伪造时间。已保存记录不会随策略修订改变。',
        )}
      </p>
      <p>
        {t('模拟成交')}
        {report.fills.length}
        {t('笔；已结束交易')}
        {report.trades.length} {t('笔。以下股数/金额是历史研究结果，不是券商实际成交。')}
      </p>
      <div
        className="table-scroll rule-fill-table"
        tabIndex={0}
        role="region"
        aria-label={t('规则模拟成交表，可横向滚动')}
      >
        <table>
          <thead>
            <tr>
              <th>{t('日期')}</th>
              <th>{t('信号时点')}</th>
              <th>{t('成交时点/窗口')}</th>
              <th>{t('标的')}</th>
              <th>{t('方向')}</th>
              <th>{t('数量')}</th>
              <th>{t('价格')}</th>
              <th>{t('金额')}</th>
              <th>{t('费用')}</th>
              <th>{t('原因')}</th>
            </tr>
          </thead>
          <tbody>
            {report.fills.slice(actual * 20, (actual + 1) * 20).map((row, index) => (
              <tr key={actual * 20 + index}>
                <td>{row.date}</td>
                <td>{row.signalAt}</td>
                <td>
                  {row.executedAt ??
                    `${row.executionWindow?.from ?? t('未知')} — ${row.executionWindow?.to ?? t('未知')}`}
                </td>
                <td>{row.symbol}</td>
                <td>
                  {row.action} / {row.positionEffect}
                </td>
                <td>{row.quantity}</td>
                <td>{row.price}</td>
                <td>{row.notional}</td>
                <td>{row.fee}</td>
                <td>{row.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!report.fills.length && <p>{t('此区间没有产生模拟成交；不补造交易。')}</p>}
      <div className="actions">
        <button type="button" disabled={actual === 0} onClick={() => setPage(actual - 1)}>
          {t('上一页模拟成交')}
        </button>
        <span>{t('第 {page} / {pages} 页', { page: actual + 1, pages: last + 1 })}</span>
        <button type="button" disabled={actual === last} onClick={() => setPage(actual + 1)}>
          {t('下一页模拟成交')}
        </button>
      </div>
      <details>
        <summary>{t('全部计算假设')}</summary>
        <dl>
          {Object.entries(report.assumptions).map(([key, item]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{typeof item === 'string' ? item : JSON.stringify(item)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}
