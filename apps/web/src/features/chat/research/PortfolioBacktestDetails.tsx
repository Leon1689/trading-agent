import { useI18n } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { PortfolioBacktestReportSchema } from '../../../../../../packages/contracts/src/portfolio-backtest-report.ts';
import { document, localizedDisplay } from '../../../shared/models.ts';
import { downloadBlob } from '../../../shared/download.ts';
import { backtestTradesCsv } from './backtest-export.ts';

const reasons = {
  INITIAL_ALLOCATION: '首次配置',
  MONTHLY: '月度再平衡',
  ANNUAL: '年度再平衡',
} as const;
export function PortfolioBacktestDetails({
  value,
  requested,
  authority,
}: {
  value: unknown;
  requested: unknown;
  authority: string;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const parsed = PortfolioBacktestReportSchema.safeParse(value);
  if (!parsed.success)
    return <p role="status">{t('多资产回测明细未通过校验，暂不显示或导出交易表。')}</p>;
  const report = parsed.data;
  const assumptions = report.assumptions;
  const range = document(document(requested).range);
  const declaration = document(document(requested).seriesDeclaration);
  const actualPage = Math.min(page, Math.max(0, Math.ceil(report.trades.length / 30) - 1));
  const rows = report.trades.slice(actualPage * 30, (actualPage + 1) * 30);
  return (
    <section className="result-section" aria-label={t('多资产回测假设与交易明细')}>
      <h4>{t('多资产回测 · 条件与交易明细')}</h4>
      <dl className="metrics">
        <div>
          <dt>{t('请求区间')}</dt>
          <dd>
            {localizedDisplay(range.from, t)} — {localizedDisplay(range.to, t)}
          </dd>
        </div>
        <div>
          <dt>{t('实际观察区间')}</dt>
          <dd>
            {report.equityCurve[0]?.date} — {report.equityCurve.at(-1)?.date}
          </dd>
        </div>
        <div>
          <dt>{t('再平衡')}</dt>
          <dd>
            {assumptions.rebalance === 'MONTHLY'
              ? t('每月')
              : assumptions.rebalance === 'ANNUAL'
                ? t('每年')
                : t('不再平衡')}
          </dd>
        </div>
        <div>
          <dt>{t('单边费用 / bps')}</dt>
          <dd>{assumptions.costBps}</dd>
        </div>
        <div>
          <dt>{t('累计费用 / 资金单位')}</dt>
          <dd>{report.totalCosts}</dd>
        </div>
        <div>
          <dt>{t('年化无风险利率 / 小数')}</dt>
          <dd>{assumptions.annualRiskFreeRate}</dd>
        </div>
        <div>
          <dt>{t('每年计量期数')}</dt>
          <dd>{assumptions.periodsPerYear}</dd>
        </div>
        <div>
          <dt>{t('未投资现金年利率')}</dt>
          <dd>{assumptions.cashAnnualYield}</dd>
        </div>
      </dl>
      <p>
        {t('目标权重：')}
        {Object.entries(assumptions.weights)
          .map(([symbol, weight]) => `${symbol} ${weight}`)
          .join('；')}
        。
      </p>
      <p>
        {t('数据标记：')}
        {authority}
        {t('；来源声明：')}
        {localizedDisplay(declaration.source, t)}
        {t('；共同币种声明：')}
        {localizedDisplay(declaration.currency, t)}。
      </p>
      <p className="fine-print">
        {t(
          '自有数据的来源、币种及复权仅为声明，未独立核验；未声明的币种保持未知。不存在FX换算。首个收盘价建仓，月/年边界前最后一个已提供收盘价再平衡，仓位仅作用于后续回报。分红已含在总回报价格中，不重复入账；含初始费用，无期末强制清仓、税费或滑点模型。',
        )}
      </p>
      <details>
        <summary>{t('查看原始计算假设')}</summary>
        <dl>
          <dt>{t('执行时点')}</dt>
          <dd>{assumptions.executionTiming}</dd>
          <dt>{t('复权与股息')}</dt>
          <dd>{assumptions.dividends}</dd>
          <dt>{t('费用模型')}</dt>
          <dd>{assumptions.costs}</dd>
          <dt>{t('日历覆盖')}</dt>
          <dd>{assumptions.calendarVerification}</dd>
          <dt>{t('数量单位')}</dt>
          <dd>{assumptions.units}</dd>
        </dl>
      </details>
      <p>
        {t('交易明细')}
        {report.trades.length}
        {t('条。正金额为买入、负金额为卖出；复权合成份额不是可执行股数。')}
      </p>
      <button
        type="button"
        onClick={() =>
          downloadBlob(
            new Blob([backtestTradesCsv(value, requested, authority)], {
              type: 'text/csv;charset=utf-8',
            }),
            'trading-agent-backtest-trades.csv',
          )
        }
      >
        {t('导出全部回测交易 CSV')}
      </button>
      <div
        className="table-scroll backtest-trade-table"
        tabIndex={0}
        role="region"
        aria-label={t('回测交易表，可横向滚动')}
      >
        <table>
          <caption>{t('历史模拟交易 · 第{page}页', { page: actualPage + 1 })}</caption>
          <thead>
            <tr>
              <th scope="col">{t('日期')}</th>
              <th scope="col">{t('标的')}</th>
              <th scope="col">{t('有符号金额')}</th>
              <th scope="col">{t('复权份额')}</th>
              <th scope="col">{t('费用')}</th>
              <th scope="col">{t('原因')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${actualPage}-${index}`}>
                <td>{row.date}</td>
                <th scope="row">{row.symbol}</th>
                <td>{row.notional.toPrecision(8)}</td>
                <td>{row.adjustedUnits.toPrecision(8)}</td>
                <td>{row.fee.toPrecision(8)}</td>
                <td>{t(reasons[row.reason])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button type="button" disabled={actualPage === 0} onClick={() => setPage(actualPage - 1)}>
          {t('上一页交易')}
        </button>
        <button
          type="button"
          disabled={(actualPage + 1) * 30 >= report.trades.length}
          onClick={() => setPage(actualPage + 1)}
        >
          {t('下一页交易')}
        </button>
      </div>
      <p className="fine-print">
        {t(
          '表中数值显示8位有效数字，CSV保留计算数值的完整表示。历史模拟不会创建实际订单或改变策略账本。',
        )}
      </p>
    </section>
  );
}
