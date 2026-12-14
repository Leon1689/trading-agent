import type { ReactNode } from 'react';
import { useI18n } from '../../../shared/i18n.tsx';
import { AlphaPageSchema } from '../../../../../../packages/contracts/src/alpha-options.ts';
import type { AlphaContract } from '../../../../../../packages/contracts/src/alpha-options.ts';
function OptionRow({ row: r }: { row: AlphaContract }): ReactNode {
  const t = useI18n();
  return (
    <li data-contract={r.id}>
      <h5>
        {r.side === 'CALL' ? t('看涨') : t('看跌')} · {t('行权价')} {r.strike}
      </h5>
      <code>{r.id}</code>
      <p>
        {r.expiry} · {t('距到期 {days} 天', { days: r.dte })}
      </p>
      <dl>
        <div>
          <dt>{t('买价 / 卖价')}</dt>
          <dd>
            {r.bid ?? '—'} / {r.ask ?? '—'}
          </dd>
        </div>
        <div>
          <dt>{t('买量 / 卖量')}</dt>
          <dd>
            {r.bidSize ?? '—'} / {r.askSize ?? '—'}
          </dd>
        </div>
        <div>
          <dt>{t('最近成交 / 标记价')}</dt>
          <dd>
            {r.last ?? '—'} / {r.mark ?? '—'}
          </dd>
        </div>
        <div>
          <dt>{t('成交量 / 未平仓量（张）')}</dt>
          <dd>
            {r.volume ?? '—'} / {r.openInterest ?? '—'}
          </dd>
        </div>
        <div>
          <dt>IV</dt>
          <dd>{r.iv ?? '—'}</dd>
        </div>
        <div>
          <dt>Delta</dt>
          <dd>{r.delta ?? '—'}</dd>
        </div>
        <div>
          <dt>Gamma</dt>
          <dd>{r.gamma ?? '—'}</dd>
        </div>
        <div>
          <dt>Theta</dt>
          <dd>{r.theta ?? '—'}</dd>
        </div>
        <div>
          <dt>Vega</dt>
          <dd>{r.vega ?? '—'}</dd>
        </div>
        <div>
          <dt>Rho</dt>
          <dd>{r.rho ?? '—'}</dd>
        </div>
      </dl>
    </li>
  );
}
export function AlphaReport({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = AlphaPageSchema.safeParse(value);
  if (!parsed.success) return <p role="alert">{t('无法核对历史期权的合约代码、日期或指标。')}</p>;
  const p = parsed.data;
  return (
    <section className="daily-report alpha-report">
      <h4>
        Alpha Vantage · {p.query.symbol} · {p.access === 'DEMO' ? t('公开演示') : t('个人配置')}
      </h4>
      <p>
        <strong>
          {t('行情交易日')} · {p.tradingDay}
        </strong>
      </p>
      <p>{t('历史日表。合约乘数、逐笔报价和指标计算时刻未知，不可用于执行。')}</p>
      <p>{t('报价、挂单量及 IV 和各项敏感度按来源原值显示，倍率未确认。破折号代表未知。')}</p>
      <details className="daily-method">
        <summary>
          {t('到期日与全部系列')} · {p.terms.length}
        </summary>
        {p.terms.map((term) => (
          <p key={term.expiry}>
            <b>{term.expiry}</b> · {t('距到期 {days} 天', { days: term.dte })} ·{' '}
            {t('合约数 {n}', { n: term.count })}
          </p>
        ))}
      </details>
      <details className="daily-method">
        <summary>{t('来源、接收时间与授权')}</summary>
        <p>
          {t('行情表接收时间')} · {p.receivedAt}
        </p>
        <p>{t('下列缺项统计覆盖整份响应。未平仓量只有报告日期，未验证订阅或实时权限。')}</p>
        <p>
          IV {p.missing.iv} · Delta {p.missing.delta} · Gamma {p.missing.gamma} · Theta{' '}
          {p.missing.theta} · Vega {p.missing.vega} · Rho {p.missing.rho} · OI{' '}
          {p.missing.openInterest}
        </p>
        <p>
          {t(
            'Delta 对应标的价格变化，Gamma 对应 Delta 的变化。Theta、Vega、Rho 分别对应时间、波动率和利率变化。未进行单位换算。',
          )}
        </p>
        <a
          href="https://www.alphavantage.co/documentation/#historical-options"
          target="_blank"
          rel="noopener noreferrer"
        >
          Alpha Vantage · Historical Options
        </a>
      </details>
      <p role="status">
        {t('来源返回 {all} 条，符合 {matched} 条，选取 {selected} 条，第 {page} 页。', {
          all: p.total,
          matched: p.matched,
          selected: p.selected,
          page: p.query.page,
        })}
      </p>
      {p.rows.length ? (
        <ol className="daily-list" start={(p.query.page - 1) * p.query.size + 1}>
          {p.rows.map((row) => (
            <OptionRow key={row.id} row={row} />
          ))}
        </ol>
      ) : (
        <p>{t('没有符合条件的合约。')}</p>
      )}
    </section>
  );
}
