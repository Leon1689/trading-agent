import { SupplierMetricDetails } from './OptionMetricsView.tsx';
import { contractPageStatus } from './OptionContractTerms.tsx';
import type { OptionCandidateScreen } from '../../../../../../packages/contracts/src/option-candidate-screen.ts';
import type { MessageKey } from '../../../shared/messages.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { OptionCandidateScreenSchema } from '../../../../../../packages/contracts/src/option-candidate-screen.ts';

const reasons: Record<string, MessageKey> = {
  ROW_SCHEMA_OR_SOURCE_MISSING: '字段或指标来源契约缺失',
  DUPLICATE_CONFLICT: '同一合约有冲突观测',
  CONTRACT_REPORT_MISMATCH: '合约主档与行情身份不符',
  CONTRACT_METADATA_NOT_VERIFIED: '主档未读完或身份未核对',
  REPORTED_EQUITY_NOT_VERIFIED: '同标的股票交割资料未核实',
  OPEN_INTEREST_DATE_IN_FUTURE: 'OI 数据日期晚于接收日',
  CONTRACT_IDENTITY_MISMATCH: '合约代码与标的/到期/方向/行权价不符',
  OUTSIDE_REQUESTED_CONTRACT_RANGE: '超出所选到期范围或方向',
  SOURCE_NOT_VERIFIED: '来源未核实',
  FEED_CONFLICT: '混用不同行情源',
  FEED_MODE_MISMATCH: '行情源与数据模式不符',
  QUOTE_TIME_MISSING_OR_CONFLICT: '报价时间缺失或冲突',
  QUOTE_TIME_IN_FUTURE: '报价或获取时间在未来',
  QUOTE_TOO_OLD: '报价超过所选时差',
  OPEN_INTEREST_DATE_MISSING: 'OI 数据日期缺失',
  OPEN_INTEREST_DATE_OUTSIDE_RANGE: 'OI 日期超出所选范围',
  OPEN_INTEREST_RECEIVED_IN_FUTURE: 'OI 获取时间在未来',
  QUOTE_MISSING: '买卖价缺失',
  QUOTE_INVALID_OR_PRECISION_UNSUPPORTED: '零/负/交叉报价或精度不可核对',
  OPEN_INTEREST_MISSING: 'OI 缺失',
  OPEN_INTEREST_TOO_LOW: 'OI 低于所选门槛',
  SPREAD_TOO_WIDE: '相对价差超过所选门槛',
  SPREAD_RULE_INVALID: '价差条件无效',
};
const stops: Record<OptionCandidateScreen['stopReason'], MessageKey> = {
  SOURCE_EXHAUSTED: '已读到来源声明的末页',
  PAGE_LIMIT: '达到本次页数上限',
  REPEATED_CURSOR: '来源重复游标，停止重复读取',
  PAGE_FAILED: '后续页失败或来源冲突',
  TIME_LIMIT: '达到本次 30 秒读取时限',
  INCOMPLETE_WITHOUT_CURSOR: '来源未声明完整且没有下一游标',
};
export function OptionCandidateView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = OptionCandidateScreenSchema.safeParse(value);
  if (!parsed.success) return <p>{t('期权筛选结果格式不完整，未生成候选排名。')}</p>;
  const report = parsed.data;
  return (
    <section className="result-section option-candidate-view" aria-label={t('期权候选筛选结果')}>
      <h4>
        {report.symbol}
        {t('· 期权候选筛选')}
      </h4>
      <p>
        {report.from}
        {t('至')}
        {report.to} · {report.right} · {report.source ?? t('未知来源')} /{' '}
        {report.mode ?? t('未知模式')}。
      </p>
      <p>
        {t('实际读取')}
        {report.pagesRead}
        {t('页 /')}
        {report.rowsRead}
        {t('行；符合本次条件')}
        {report.eligibleCount} {t('项，展示')}
        {report.ranked.length}
        {t('项；合并')}
        {report.duplicatesCollapsed}
        {t('条完全相同观测。')}
      </p>
      <p>
        {t('行情分页')} · {t(stops[report.stopReason])}。
        {report.startedFromCursor ? t('从指定游标开始，不包含此前页面。') : t('从首个来源页开始。')}{' '}
        {t('这些页面不代表全市场完整期权链。')}
      </p>
      <p>
        {t('核对时点')}
        {report.evaluatedAt}
        {t('；报价最长')}
        {report.rules.maxQuoteAgeSeconds}
        {t('秒，相对价差上限')} {report.rules.maxRelativeSpread}
        {t('，OI 至少')}
        {report.rules.minOpenInterest}
        {t('张且数据日期不早于')} {report.rules.openInterestOnOrAfter}。
      </p>
      <p className="fine-print">
        {t(
          '按较窄价差、较大 OI 排序，同值按合约代码。价差显示为近似值，筛选和排序使用精确比值。OI 日期不是精确采样时刻；indicative 报价经修改，不能当可执行报价。币种、乘数、交割物、成交量和 Greeks 未核实，不参与敞口或收益推断。',
        )}
      </p>
      {report.contractCoverage?.map((c) => (
        <p className="contract-page-coverage" key={c.page}>
          {t('行情第 {page} 页，主档读取 {pages} 页，身份配对 {matched}/{total}。', {
            page: c.page,
            pages: c.pages,
            matched: c.matched,
            total: c.rows,
          })}{' '}
          {t(contractPageStatus[c.status])}
        </p>
      ))}
      {report.rules.requireReportedEquity && <p>{t('仅纳入主档明确的同标的股票合约')}</p>}
      <div
        className="option-candidate-table"
        tabIndex={0}
        role="region"
        aria-label={t('期权候选表，可左右滚动')}
      >
        <table>
          <thead>
            <tr>
              <th>{t('合约 / 到期')}</th>
              <th>{t('主档 ID / 乘数')}</th>
              <th>{t('方向 / 行权价')}</th>
              <th>{t('来源买 / 卖')}</th>
              <th>{t('相对价差 ≈')}</th>
              <th>{t('OI / 数据日期')}</th>
              <th>{t('报价时点 / 时差')}</th>
            </tr>
          </thead>
          <tbody>
            {report.ranked.map((row) => (
              <tr key={row.contract}>
                <th>
                  {row.contract}
                  <br />
                  {row.expiration}
                </th>
                <td>
                  {row.supplierMetrics.reporting?.terms?.id ?? t('未知')}
                  <br />
                  {row.supplierMetrics.reporting?.terms?.multiplier ?? t('未知')}
                </td>
                <td>
                  {row.right} / {row.strike}
                </td>
                <td>
                  {row.bid} / {row.ask}
                </td>
                <td>{row.relativeSpread.toPrecision(6)}</td>
                <td>
                  {row.supplierMetrics.openInterest.value}
                  <br />
                  {row.supplierMetrics.openInterest.dataDate}
                </td>
                <td>
                  {row.supplierMetrics.quoteAsOf}
                  <br />
                  {row.quoteAgeSeconds}
                  {t('秒')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {report.ranked.length > 0 && (
        <details className="candidate-metrics">
          <summary>
            {t('供应商期权指标')} · {report.ranked.length}
          </summary>
          {report.ranked.map(({ contract, sourcePage, supplierMetrics }) => (
            <details key={contract} className="security-card">
              <summary>
                {contract}
                {sourcePage !== undefined && <> · {t('第 {page} 页', { page: sourcePage })}</>}
              </summary>
              {'schemaVersion' in supplierMetrics ? (
                <SupplierMetricDetails metric={supplierMetrics} />
              ) : (
                <p>{t('旧记录未保存指标来源契约；可导出原始 JSON 核对，未补造单位或时点。')}</p>
              )}
            </details>
          ))}
        </details>
      )}
      {report.ranked.length === 0 && (
        <p>{t('已读页面没有通过本次条件的候选；不能据此断言市场没有合适合约。')}</p>
      )}
      <details>
        <summary>
          {t('查看未纳入排名的')}
          {report.excluded.length}
          {t('个候选')}
        </summary>
        <ul>
          {report.excluded.map((row, index) => (
            <li key={`${row.contract}-${index}`}>
              {row.contract} · {row.disposition === 'REVIEW' ? t('待核对') : t('不符合条件')}：
              {row.reasons
                .map((reason) => (reasons[reason] ? t(reasons[reason]) : reason))
                .join('；')}
            </li>
          ))}
        </ul>
      </details>
      <p>{t('仅研究筛选，不是 Wheel 决策、合约选择或下单授权。原始指标卡显示首个实际读取页。')}</p>
    </section>
  );
}
