import { IbkrOptionTable } from '../IbkrOptionResearch.tsx';
import { useI18n } from '../../../shared/i18n.tsx';
import { PortfolioExposureReport } from '../../positions/PortfolioExposureReport.tsx';
import { RebalanceReport } from '../../positions/RebalanceReport.tsx';
import { MarketOverviewView } from './MarketOverviewView.tsx';
import { CompoundingResult } from './CompoundingResult.tsx';
import type { ReactNode } from 'react';
import { localizedDisplay, document, documents } from '../../../shared/models.ts';
import { NumberGrid, Valuation } from '../../../shared/valuation.tsx';
import { SeriesChart } from '../../../shared/SeriesChart.tsx';
import { chartNumber } from '../../../shared/chart-data.ts';
import type { ChartColumn } from '../../../shared/chart-data.ts';
import { FinancialComparison } from './FinancialComparison.tsx';
import { SecurityCard } from './SecurityCard.tsx';
import { Source, Table, News } from './ResearchDataViews.tsx';
import { OptionMetricsView } from './OptionMetricsView.tsx';
import { OptionCandidateView } from './OptionCandidateView.tsx';
import { AlphaReport } from './AlphaReport.tsx';
import { TaifexReport } from './TaifexReport.tsx';
import { DailyReportView } from './DailyReport.tsx';
import { PublicEventResults } from '../PublicEvents.tsx';
import { FilingAnalysis } from './FilingAnalysis.tsx';
import { EarningsCalendarView } from './EarningsCalendarView.tsx';

function Technicals({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const data = document(value);
  const rows = documents(data.rows);
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter((key) =>
    /^(close|sma\d+|ema\d+|rsi|macd|macdSignal|macdHistogram)$/.test(key),
  );
  const columns: ChartColumn[] = keys.map((key) => ({
    key,
    label: key,
    unit: key === 'rsi' ? '0–100' : t('输入价格单位'),
  }));
  return (
    <section>
      <h4>
        {t('技术指标 ·')}
        {localizedDisplay(data.symbol, t)}
      </h4>
      <p className="fine-print">
        {t('截至')}
        {localizedDisplay(data.asOf, t)} · {localizedDisplay(data.priceBasis, t)}
        {t('· 输入情景；预热不足时为未知。')}
      </p>
      <SeriesChart
        title={t('技术指标')}
        columns={columns}
        rows={rows.map((row) => ({
          x: localizedDisplay(row.date, t),
          values: Object.fromEntries(keys.map((key) => [key, chartNumber(row[key])])),
        }))}
        note={t('仅已有观测，不补交易日，不使用未来数据。')}
      />
    </section>
  );
}
function OptionStrategy({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const data = document(value);
  return (
    <section className="result-section">
      <h4>
        {t('多腿期权到期分析 ·')}
        {localizedDisplay(data.underlying, t)}
      </h4>
      <NumberGrid
        value={data}
        fields={[
          ['netEntryCashFlow', t('含费用开仓净现金流 / USD')],
          ['totalFees', t('总费用 / USD')],
        ]}
      />
      <p>
        {t('最大收益：')}
        {data.unboundedProfit === true ? t('理论无上限') : localizedDisplay(data.maxProfit, t)}
        {t('USD · 最大损失：')}
        {data.unboundedLoss === true ? t('理论无上限') : localizedDisplay(data.maxLoss, t)} USD
      </p>
      <p>
        {t('盈亏平衡价格：')}
        {Array.isArray(data.breakEven)
          ? data.breakEven.map((item) => localizedDisplay(item, t)).join('、') || t('没有离散交点')
          : t('未提供')}
      </p>
      <Table
        rows={data.legs}
        fields={[
          ['assetClass', t('资产')],
          ['side', t('方向')],
          ['right', 'Call/Put'],
          ['quantity', t('数量')],
          ['multiplier', t('乘数')],
          ['strike', t('行权价')],
          ['entryPrice', t('开仓价')],
          ['expiration', t('到期日')],
        ]}
      />
      <SeriesChart
        title={t('到期损益')}
        dates={false}
        rows={documents(data.payoffCurve).map((row) => ({
          x: localizedDisplay(row.spot, t),
          values: { profit: chartNumber(row.profit) },
        }))}
        columns={[{ key: 'profit', label: t('到期损益'), unit: 'USD' }]}
        note={t('横轴是到期标的价格情景，仅到期内在价值；不含提前指派、融资和保证金。')}
      />
      <NumberGrid
        value={data.greeks}
        fields={[
          ['delta', t('组合Delta / 标的变动$1')],
          ['gamma', t('组合Gamma')],
          ['thetaPerDay', t('组合Theta / 日')],
          ['vegaPerPercentagePoint', t('组合Vega / IV百分点')],
          ['rhoPerPercentagePoint', t('组合Rho / 利率百分点')],
        ]}
      />
      <ul>
        {Array.isArray(data.assumptions) &&
          data.assumptions.map((item, index) => <li key={index}>{localizedDisplay(item, t)}</li>)}
      </ul>
      <p className="fine-print">{t('研究情景，不是订单、券商保证金或已成交持仓。')}</p>
    </section>
  );
}
export function ResearchResult({ data }: { data: Record<string, unknown> }): ReactNode {
  const t = useI18n();
  const calculation = document(data.calculation);
  return (
    <>
      <p>{localizedDisplay(data.question, t)}</p>
      {Object.hasOwn(data, 'overview') && <MarketOverviewView value={data.overview} />}
      {data.ibkrOptions != null && <IbkrOptionTable value={data.ibkrOptions} />}
      {data.optionScreening != null && <OptionCandidateView value={data.optionScreening} />}
      {data.optionChain != null && <OptionMetricsView value={data.optionChain} />}
      <FinancialComparison securities={data.securities} comparison={data.financialComparison} />
      {documents(data.securities).map((item, index) => (
        <SecurityCard key={String(item.symbol ?? index)} item={item} />
      ))}
      {data.opportunities != null && (
        <section>
          <h4>{t('市场榜单')}</h4>
          <Source value={data.opportunities} />
          <Table
            rows={document(data.opportunities).data}
            fields={[
              ['symbol', t('标的')],
              ['name', t('名称')],
              ['price', t('价格')],
              ['changesPercentage', t('涨跌幅 / %')],
              ['volume', t('成交量')],
            ]}
          />
          <p className="fine-print">{t('仅来源返回的当前榜单；不是推荐买入。')}</p>
        </section>
      )}
      {data.alphaOptions != null && <AlphaReport value={data.alphaOptions} />}
      {data.taifex != null && <TaifexReport value={data.taifex} />}
      {data.daily != null && <DailyReportView value={data.daily} />}
      {data.publicEvents != null && <PublicEventResults value={data.publicEvents} />}
      {data.filingReport != null && <FilingAnalysis value={data.filingReport} />}
      {data.calendarView != null && <EarningsCalendarView value={data.calendarView} />}
      {data.calendarView == null && data.calendar != null && (
        <section>
          <h4>{t('财报日历')}</h4>
          <Source value={data.calendar} />
          <Table
            rows={document(data.calendar).data}
            fields={[
              ['symbol', t('标的')],
              ['date', t('来源日期')],
              ['time', t('来源时间')],
              ['epsActual', t('实际EPS')],
              ['epsEstimated', t('预估EPS')],
              ['revenueActual', t('实际收入')],
              ['revenueEstimated', t('预估收入')],
            ]}
          />
          <p className="fine-print">{t('来源没有时区时保持未知，不猜测开盘前或盘后。')}</p>
        </section>
      )}
      {calculation.portfolioExposure != null && (
        <PortfolioExposureReport value={calculation.portfolioExposure} />
      )}
      <Valuation value={calculation.valuation} />
      {calculation.optionStrategy != null && <OptionStrategy value={calculation.optionStrategy} />}
      {calculation.technicals != null && <Technicals value={calculation.technicals} />}
      {calculation.events != null && (
        <section>
          <h4>{t('事件分类')}</h4>
          <News items={document(calculation.events).items} />
        </section>
      )}
      {calculation.rebalance != null && <RebalanceReport value={calculation.rebalance} />}
      {calculation.predictionComparison != null && (
        <section>
          <h4>{t('预测市场深度比较')}</h4>
          {documents(document(calculation.predictionComparison).rows).map((row, index) => (
            <details key={index}>
              <summary>
                {localizedDisplay(row.platform, t)} · {localizedDisplay(row.outcome, t)}
              </summary>
              <p>{localizedDisplay(row.resolutionRules, t)}</p>
              <Source value={row} />
              <NumberGrid
                value={row.buy}
                fields={[
                  ['averagePrice', t('买入均价 / USD每合约')],
                  ['filledQuantity', t('可买数量')],
                  ['costIncludingExplicitFees', t('含明确费用买入成本 / USD')],
                ]}
              />
              <NumberGrid
                value={row.sell}
                fields={[
                  ['averagePrice', t('卖出均价 / USD每合约')],
                  ['proceedsAfterExplicitFees', t('扣明确费用卖出收入 / USD')],
                ]}
              />
              <Table
                rows={row.bids}
                fields={[
                  ['price', t('买盘价 / USD每合约')],
                  ['quantity', t('合约数')],
                ]}
              />
              <Table
                rows={row.asks}
                fields={[
                  ['price', t('卖盘价 / USD每合约')],
                  ['quantity', t('合约数')],
                ]}
              />
            </details>
          ))}
          <p className="fine-print">
            {t('主观概率差不是客观胜率；结算规则未独立核验，套利未证实，没有交易提交能力。')}
          </p>
        </section>
      )}
      {calculation.compounding != null && <CompoundingResult value={calculation.compounding} />}
      {documents(data.documents).map((item, index) => (
        <section key={index}>
          <h4>
            {t('资料 ·')}
            {localizedDisplay(item.name, t)}
          </h4>
          <p>{localizedDisplay(item.summary ?? item.content, t)}</p>
        </section>
      ))}
    </>
  );
}
