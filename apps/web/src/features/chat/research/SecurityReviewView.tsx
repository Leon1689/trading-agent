import { useState, type ReactNode } from 'react';
import type {
  SecurityReview,
  SecurityIssue,
  SecuritySource,
} from '../../../../../../packages/contracts/src/security-review.ts';
import { useI18n } from '../../../shared/i18n.tsx';
import type { MessageKey } from '../../../shared/messages.ts';
import { labels } from './FinancialComparisonReport.tsx';
import {
  sections,
  headings,
  sectionSources,
  sectionMetrics,
  reviewContext,
  type Section,
} from './security-focus.ts';
const names: Record<SecuritySource['kind'], MessageKey> = {
  quote: '报价',
  profile: '公司资料',
  history: '历史价格',
  news: '新闻',
  income: '利润表',
  balance: '资产负债表',
  cashflow: '现金流量表',
  ratios: '财务比率',
};
const issues: Record<SecurityIssue, MessageKey> = {
  NO_SOURCE: '来源不可用',
  EMPTY: '来源没有返回记录',
  INVALID: '记录格式或数值无效',
  WRONG_SYMBOL: '标的不一致',
  NO_TIME: '来源时点缺失',
  INCOMPLETE: '资料不完整',
  DUPLICATE: '重复记录',
  INVALID_PERIOD: '财报周期不匹配',
  UNKNOWN_BASIS: '未核实复权口径',
  OUT_OF_RANGE: '超出请求范围',
  FUTURE: '时点晚于核对时间',
  UNSAFE_LINK: '来源链接未通过校验',
};
function Facts({ entries }: { entries: [string, string | number | null][] }): ReactNode {
  const t = useI18n();
  return (
    <dl className="review-facts">
      {entries.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v ?? t('未提供')}</dd>
        </div>
      ))}
    </dl>
  );
}
function PriceMeasures({ report, risk }: { report: SecurityReview; risk: boolean }): ReactNode {
  const t = useI18n();
  const p = report.prices;
  if (!p) return <p role="status">{t('没有可核对的复权价格序列。')}</p>;
  const show = (v: number | null, percent = false): string =>
    v === null
      ? t('样本不足')
      : percent
        ? (v * 100).toFixed(3) + '%'
        : String(Number(v.toPrecision(8)));
  return (
    <>
      <p>
        {t('复权收盘价')} · {p.from} — {p.to} · {t('{n} 条观测', { n: p.observations })}
      </p>
      {risk ? (
        <>
          <Facts
            entries={[
              [t('区间涨跌幅'), show(p.totalChange, true)],
              [t('最大回撤'), show(p.maxDrawdown, true)],
              [t('回撤起点'), p.peak],
              [t('回撤低点'), p.trough],
              [t('最低相邻涨跌幅'), show(p.worstChange, true)],
              [t('对应日期'), p.worstDay],
              [t('相邻收益样本标准差'), show(p.returnStdDev, true)],
            ]}
          />
          <p className="fine-print">
            {t(
              '相邻观测不补交易日，样本标准差未年化。回撤按此前最高收盘价计算，历史波动无法预测未来损失。',
            )}
          </p>
        </>
      ) : (
        <>
          <Facts
            entries={[
              [t('最近复权收盘价'), show(p.lastClose)],
              ['SMA 5', show(p.sma5)],
              ['SMA 20', show(p.sma20)],
              ['EMA 12', show(p.ema12)],
              ['RSI 14', show(p.rsi14)],
              ['MACD 12/26', show(p.macd)],
              ['MACD Signal 9', show(p.macdSignal)],
            ]}
          />
          <p className="fine-print">
            {t('使用拆股与分红复权日收盘价，按实际观测计算。样本不足时不填零。')}
          </p>
        </>
      )}
    </>
  );
}
export function SecurityReviewView({
  report,
  attach,
  disabled,
}: {
  report: SecurityReview;
  attach: (value: string | null) => void;
  disabled: boolean;
}): ReactNode {
  const t = useI18n();
  const [section, setSection] = useState<Section>('fundamentals');
  const [index, setIndex] = useState(0);
  const group = report.periods[index];
  const sources = sectionSources(report, section);
  const metrics = sectionMetrics(section);
  const context = reviewContext(report, section, index, t);
  const { quote, profile } = report;
  return (
    <section className="security-review-result" aria-label={t('个股研究资料')}>
      <div className="toolbar" role="group" aria-label={t('个股详情导航')}>
        {sections.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={section === id}
            onClick={() => {
              if (section !== id) {
                setSection(id);
                attach(null);
              }
            }}
          >
            {t(headings[id])}
          </button>
        ))}
      </div>
      <h5>
        {report.symbol} · {t(headings[section])}
      </h5>
      <p className="fine-print">
        {t('核对时间')} {report.asOf}
      </p>
      {section === 'fundamentals' && (
        <Facts
          entries={[
            [t('公司名称'), profile?.name ?? null],
            [t('板块'), profile?.sector ?? null],
            [t('行业'), profile?.industry ?? null],
            [t('国家或地区'), profile?.country ?? null],
            [t('报价'), quote ? quote.price + ' ' + (quote.currency ?? t('币种未提供')) : null],
            [t('报价时点'), quote?.asOf ?? null],
          ]}
        />
      )}
      {(section === 'technicals' || section === 'risk') && (
        <PriceMeasures report={report} risk={section === 'risk'} />
      )}
      {section === 'events' && (
        <>
          <p className="fine-print">
            {t('仅展示当前新闻页的可核对记录，不能据此认定没有其他事件。')}
          </p>
          {!report.news.length && <p>{t('没有可核对的事件记录。')}</p>}
          {report.news.map((item, i) => (
            <article key={i}>
              {item.url ? (
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.title}
                </a>
              ) : (
                <strong>{item.title}</strong>
              )}{' '}
              · {item.publisher ?? t('未提供')} · {t('来源行')} {item.rowIndex + 1}
              <Facts
                entries={[
                  [t('事件发生时间'), item.happenedAt],
                  [t('发布时间'), item.publishedAt],
                  [t('修订时间'), item.revisedAt],
                ]}
              />
            </article>
          ))}
        </>
      )}
      {metrics.length > 0 &&
        (!group ? (
          <p role="status">{t('没有完整身份、报告期与币种的记录，无法比较。')}</p>
        ) : (
          <>
            <label>
              {t('报告期与币种')}
              <select
                name="reviewGroup"
                value={index}
                onChange={(e) => {
                  setIndex(Number(e.target.value));
                  attach(null);
                }}
              >
                {report.periods.map((v, i) => (
                  <option key={i} value={i}>
                    {v.date} · {v.period} · {v.currency}
                  </option>
                ))}
              </select>
            </label>
            <Facts
              entries={metrics.map((m) => {
                const cell = group.values.find((v) => v.id === m.id);
                const unit =
                  m.unit === 'REPORT_CURRENCY'
                    ? group.currency
                    : m.unit === 'MULTIPLE'
                      ? t('倍数原值')
                      : t('比例原值（1 = 100%）');
                return [
                  (labels[m.id] ? t(labels[m.id]!) : m.id) + ' · ' + unit,
                  cell?.value ??
                    (cell?.status === 'CONFLICT'
                      ? t('存在多版本，待核对')
                      : cell?.status === 'INVALID'
                        ? t('来源数值无效')
                        : t('没有同口径数据')),
                ];
              })}
            />
            {section === 'valuation' && (
              <>
                <p>
                  {t('同期间净利润')} ·{' '}
                  {group.values.find((v) => v.id === 'netIncome')?.value ?? t('未提供')}{' '}
                  {group.currency}
                </p>
                <p className="fine-print">
                  {t(
                    '估值倍数沿用报表原值，定价时点未核实。亏损或零利润时需另行判断市盈率是否适用。',
                  )}
                </p>
              </>
            )}
            <details>
              <summary>{t('披露来源与修订记录')}</summary>
              {group.evidence
                .filter((e) => sources.some((s) => s.kind === e.kind))
                .map((e) => (
                  <p className="fine-print" key={e.kind + e.rowIndex}>
                    {t(names[e.kind])} · {t('来源行')} {e.rowIndex + 1} · {t('财年原文')}{' '}
                    {e.fiscalYearRaw ?? t('未提供')} · {t('申报时间原文')}{' '}
                    {e.filedAtRaw ?? t('未提供')} · {t('接收时间原文')}{' '}
                    {e.acceptedAtRaw ?? t('未提供')} ·{' '}
                    {e.sourceUrl ? (
                      <a href={e.sourceUrl} rel="noopener noreferrer" target="_blank">
                        {t('打开原始披露来源')}
                      </a>
                    ) : (
                      t('未提供披露链接')
                    )}
                  </p>
                ))}
            </details>
          </>
        ))}
      <h5>{t('本栏来源与限制')}</h5>
      <ul className="review-sources">
        {sources.map((s) => (
          <li key={s.kind}>
            <strong>{t(names[s.kind])}</strong> · {s.provider ?? t('未提供')} ·{' '}
            {s.mode ?? t('未提供')} · {t('{n} 条观测', { n: s.count })}
            <div>
              {t('数据时点')} {s.asOf ?? t('未提供')} · {t('获取时间')}{' '}
              {s.receivedAt ?? t('未提供')}
            </div>
            <div>
              {t('来源返回范围完整性')} {s.complete === null ? t('未提供') : String(s.complete)}{' '}
              {s.issues.map((issue) => (
                <span className="review-issue" key={issue}>
                  {' '}
                  · {t(issues[issue])}
                </span>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <button type="button" disabled={disabled || !context} onClick={() => attach(context)}>
        {t('带本栏来源继续追问')}
      </button>
      {!context && <p>{t('本栏缺少可带入对话的记录。')}</p>}
    </section>
  );
}
