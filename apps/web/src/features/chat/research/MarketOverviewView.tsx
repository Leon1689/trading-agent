import type { Translate } from '../../../shared/i18n.tsx';
import { useI18n, translator } from '../../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  MarketOverviewSchema,
  ObservationTimeSchema,
} from '../../../../../../packages/contracts/src/market-overview.ts';
import { localizedDisplay, document } from '../../../shared/models.ts';

export function observationLabel(value: unknown, t: Translate = translator('zh')): string {
  const parsed = ObservationTimeSchema.safeParse(value);
  if (!parsed.success) return t('时点格式无法核验');
  const time = parsed.data;
  const delay =
    time.feedDelaySeconds === null
      ? t('数据源延迟未知，不保证实时')
      : t('来源声明延迟 {seconds} 秒', { seconds: time.feedDelaySeconds });
  if (time.asOf === null) return t('{delay}；来源未提供数据时点', { delay });
  const age = (Date.parse(time.receivedAt) - Date.parse(time.asOf)) / 1000;
  return t('{delay}；{age}', {
    delay,
    age:
      age < 0
        ? t('数据时点晚于获取时间，需核对时钟')
        : t('数据到获取间隔 {seconds} 秒（不等于订阅延迟）', { seconds: Math.floor(age) }),
  });
}
function Timing({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const time = ObservationTimeSchema.parse(value);
  return (
    <p className="fine-print">
      {t('数据时点：')}
      {time.asOf ?? t('未提供')}
      {t('；获取：')}
      {time.receivedAt}。{observationLabel(time, t)}
    </p>
  );
}
export function MarketOverviewView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState(0);
  const envelope = document(value);
  const parsed = MarketOverviewSchema.safeParse(envelope.data);
  if (!parsed.success)
    return <p role="alert">{t('总览数据无法核验或未返回；不显示为有效行情。')}</p>;
  const report = parsed.data;
  const last = Math.max(0, Math.ceil(report.treasury.length / 10) - 1);
  const current = Math.min(page, last);
  return (
    <section aria-label={t('市场总览数据')}>
      <p>
        {t('来源：')}
        {localizedDisplay(envelope.source, t)}
        {t('· 模式：')}
        {localizedDisplay(envelope.mode, t)} ·{' '}
        {report.status === 'AVAILABLE'
          ? t('已取得数据')
          : report.status === 'PARTIAL'
            ? t('部分来源不可用')
            : t('来源不可用')}
      </p>
      <p>
        {t('本次生成：')}
        {report.generatedAt}
        {t('。以下是本次查询快照，不自动更新，也不用于订单价格或执行时点校验。')}
      </p>
      {report.hours ? (
        <section aria-label={t('市场时段')}>
          <h4>{t('{exchange} 市场时段', { exchange: report.hours.exchange })}</h4>
          <p>
            {t('来源返回状态：')}
            {report.hours.isMarketOpen === null
              ? t('未知')
              : report.hours.isMarketOpen
                ? t('开市')
                : t('闭市')}
            {t('；时区：')}
            {report.hours.timezone ?? t('未知')}。
          </p>
          <p>
            {t('来源开盘时间：')}
            {report.hours.openingHour ?? t('未提供')}
            {t('；收盘时间：')}
            {report.hours.closingHour ?? t('未提供')}。
          </p>
          <Timing value={report.hours.timing} />
          <p className="fine-print">
            {t('不从本机星期或钟点推算交易日；状态没有生效时点时，不能确认此刻仍有效。')}
          </p>
        </section>
      ) : (
        <p>{t('市场时段未取得。')}</p>
      )}
      <section aria-label={t('指数观察')}>
        <h4>{t('指数')}</h4>
        {report.indices.map((row) => (
          <article key={row.symbol} className="panel">
            <h5>{row.symbol}</h5>
            <p>
              {t('指数点位：')}
              {row.value ?? t('未提供')}
              {t('；变动点数：')}
              {row.change ?? t('未提供')}
              {t('；来源涨跌幅字段：')}
              {row.changePercentage ?? t('未提供')}
              {t('（原始值，未换算）。')}
            </p>
            <Timing value={row.timing} />
          </article>
        ))}
        {!report.indices.length && <p>{t('没有可用指数观测。')}</p>}
      </section>
      {report.requested.treasury && (
        <section aria-label={t('利率观察')}>
          <h4>{t('美国国债利率')}</h4>
          <p>
            {t('请求日期：')}
            {report.requested.treasury.from} — {report.requested.treasury.to}
            {t(
              '。以下为供应商原始利率值，单位尚未独立核验；未转换为百分比或作为无风险利率代入计算。来源仅提供日期，发布日期/时区/日内时间未知。',
            )}
          </p>
          {report.treasury.slice(current * 10, (current + 1) * 10).map((row) => (
            <details key={row.date}>
              <summary>{t('{date} 利率期限结构', { date: row.date })}</summary>
              <dl className="metrics">
                {Object.entries(row.rates).map(([tenor, rate]) => (
                  <div key={tenor}>
                    <dt>{tenor}</dt>
                    <dd>{rate ?? t('未提供')}</dd>
                  </div>
                ))}
              </dl>
              <Timing value={row.timing} />
            </details>
          ))}
          {!report.treasury.length && <p>{t('区间内没有可用利率观察；不补零。')}</p>}
          <div className="actions">
            <button disabled={current === 0} onClick={() => setPage(current - 1)}>
              {t('上一页利率')}
            </button>
            <span>{t('第 {page} / {pages} 页', { page: current + 1, pages: last + 1 })}</span>
            <button disabled={current === last} onClick={() => setPage(current + 1)}>
              {t('下一页利率')}
            </button>
          </div>
        </section>
      )}
      {report.issues.length > 0 && (
        <ul aria-label={t('总览缺项')}>
          {report.issues.map((issue, index) => (
            <li key={index}>
              {issue.component}：{issue.code}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
