import type { ReactNode } from 'react';
import { useI18n } from '../../../shared/i18n.tsx';
import { TaifexPageSchema } from '../../../../../../packages/contracts/src/taifex-options.ts';
import type {
  TaifexPage,
  TaifexRow,
} from '../../../../../../packages/contracts/src/taifex-options.ts';

function Option({ r }: { r: TaifexRow }): ReactNode {
  const t = useI18n();
  return (
    <li>
      <h5>
        {r.side === 'CALL' ? t('看涨') : t('看跌')} · {t('行权价')} {r.strike}
      </h5>
      <code>{r.id}</code>
      <p>
        {r.expiry && r.dte !== null ? (
          <>
            {r.expiry} · {t('距到期 {days} 天', { days: r.dte })}
          </>
        ) : (
          t('未核实到期日')
        )}
      </p>
      {r.halted && <strong>{t('有停牌标记')}</strong>}
      <dl>
        <div>
          <dt>{t('买价 / 卖价（点）')}</dt>
          <dd>
            {r.bid ?? '—'} / {r.ask ?? '—'}
          </dd>
        </div>
        <div>
          <dt>{t('收盘价（点）')}</dt>
          <dd>{r.close ?? '—'}</dd>
        </div>
        <div>
          <dt>{t('成交量 / 未平仓量（张）')}</dt>
          <dd>
            {r.volume ?? '—'} / {r.openInterest ?? '—'}
          </dd>
        </div>
        <div>
          <dt>Delta</dt>
          <dd>{r.delta ?? '—'}</dd>
        </div>
      </dl>
    </li>
  );
}
function Attribution({ p }: { p: TaifexPage }): ReactNode {
  const t = useI18n();
  return (
    <>
      <details className="daily-method">
        <summary>{t('来源、接收时间与授权')}</summary>
        <p>
          {t('行情表接收时间')} · {p.quoteReceivedAt}
        </p>
        <p>
          {t('Delta 表接收时间')} · {p.deltaReceivedAt}
        </p>
        <p>
          {t(
            '行情原表 {quotes} 条，Delta 原表 {metrics} 条。本产品有 {unmapped} 条行情和 {unused} 条指标未能配对。',
            {
              quotes: p.quoteRows,
              metrics: p.deltaRows,
              unmapped: p.unmapped,
              unused: p.unusedMetrics,
            },
          )}
        </p>
        <p>{t('标识由交易所、商品、月份或周别、行权价和方向组成，仅用于核对。')}</p>
        <p>
          {t('已选快照')} · <code>{p.snapshot}</code>
        </p>
        <p>
          <a href="https://data.gov.tw/dataset/11320" target="_blank" rel="noopener noreferrer">
            DailyMarketReportOpt
          </a>{' '}
          ·{' '}
          <a href="https://data.gov.tw/dataset/11321" target="_blank" rel="noopener noreferrer">
            DailyOptionsDelta
          </a>{' '}
          ·{' '}
          <a href={p.specs} target="_blank" rel="noopener noreferrer">
            {t('合约规格')}
          </a>
        </p>
      </details>
      <p className="daily-credit">
        {t('台湾期货交易所 {year} 年 · 期权每日交易行情与每日 Delta', {
          year: p.tradingDay.slice(0, 4),
        })}{' '}
        ·{' '}
        <a href="https://data.gov.tw/license" target="_blank" rel="noopener noreferrer">
          {t('政府资料开放授权条款第 1 版')}
        </a>{' '}
        {t('使用须遵守授权条款。')}
      </p>
    </>
  );
}
export function TaifexReport({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = TaifexPageSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('快照已失效或与请求不符，请重新读取日表。')}</p>;
  const p = parsed.data;
  return (
    <section className="daily-report taifex-report">
      <h4>
        TAIFEX · {p.query.product} / {p.underlying} ·{' '}
        {p.query.product === 'TXO' ? t('每指数点 50 新台币') : t('标准合约每张 2,000 股')}
      </h4>
      <p>
        <strong>
          {t('行情交易日')} · {p.tradingDay}
        </strong>{' '}
        · {p.timeZone}
      </p>
      <p>{t('公开日表，非实时行情。未平仓量仅有表内日期，缺少具体时刻。')}</p>
      <p>{t('Delta 保留原始数值，单位与生效时间未确认，可能适用于下一营业日。')}</p>
      <p>{t('未提供 IV、Gamma、Theta 和 Vega。破折号代表未知。')}</p>
      <details className="daily-method">
        <summary>
          {t('到期日与全部系列')} · {p.terms.length}
        </summary>
        {p.terms.map((x) => (
          <p key={x.series}>
            <strong>{x.series}</strong> · {x.expiry ?? t('未核实到期日')}{' '}
            {x.dte !== null && t('距到期 {days} 天', { days: x.dte })} ·{' '}
            {t('共 {n} 份合约，缺到期日 {missing}，缺 Delta {delta}', {
              n: x.count,
              missing: x.unmapped,
              delta: x.missingDelta,
            })}
          </p>
        ))}
      </details>
      <p role="status">
        {t('一般时段 {all} 条，符合条件 {matched} 条，选取 {selected} 条，第 {page} 页。', {
          all: p.regularRows,
          matched: p.matched,
          selected: p.selected,
          page: p.query.page,
        })}
      </p>
      {p.rows.length ? (
        <ol className="daily-list">
          {p.rows.map((r) => (
            <Option key={r.id} r={r} />
          ))}
        </ol>
      ) : (
        <p>{t('没有符合条件的合约。')}</p>
      )}
      <Attribution p={p} />
    </section>
  );
}
