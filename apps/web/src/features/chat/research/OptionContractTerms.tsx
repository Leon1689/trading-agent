import type { ReactNode } from 'react';
import type { OptionReporting } from '../../../../../../packages/contracts/src/option-reporting.ts';
import type { MessageKey } from '../../../shared/messages.ts';
import { useI18n } from '../../../shared/i18n.tsx';

export const contractPageStatus: Record<OptionReporting['status'] | 'UNVERIFIED', MessageKey> = {
  UNVERIFIED: '主档状态未核实',
  COMPLETE: '主档已读到末页',
  PAGE_LIMIT: '主档达到页数上限',
  REPEATED_CURSOR: '主档游标重复',
  FAILED: '主档读取失败',
  UNCONFIGURED: '未配置独立合约主档',
};
export function OptionContractTerms({ info }: { info: OptionReporting }): ReactNode {
  const t = useI18n();
  const unknown = t('未知');
  const bool = (v: boolean | null | undefined): string =>
    v == null ? unknown : v ? t('是') : t('否');
  const data = info.terms;
  return (
    <details className="option-terms">
      <summary>
        {t('合约主档与订阅')} · {t(contractPageStatus[info.status])}
      </summary>
      <p>
        {t('请求行情源')} · {info.feedRequested} · {t('响应声明')} · {info.feedReported ?? unknown}
      </p>
      <p>{t('未单独核验订阅。主档中的可交易标记不授予交易权限。')}</p>
      <p>
        {t('报价原始时间')} · {info.quoteNativeTime ?? unknown}
      </p>
      <p>
        {t('成交原始时间')} · {info.tradeNativeTime ?? unknown}
      </p>
      <p>
        {t('主档已读 {pages} 页，共 {n} 条，匹配页 {match}。', {
          pages: info.pages,
          n: info.sourceRows,
          match: info.matchPage ?? unknown,
        })}
      </p>
      {info.reason && <p role="status">{info.reason}</p>}
      {data && (
        <>
          <p>
            {t('供应商合约 ID')} · <code>{data.id ?? unknown}</code>
          </p>
          <p>
            {t('报告乘数')} · {data.multiplier ?? unknown} · {t('合约大小')} ·{' '}
            {data.size ?? unknown}
          </p>
          <p>
            {t('合约状态')} · {data.status ?? unknown} / {data.style ?? unknown} · tradable ·{' '}
            {bool(data.tradable)}
          </p>
          {data.deliverables ? (
            data.deliverables.map((d) => (
              <p key={d.symbol}>
                {t('股票交割物')} · {d.symbol} · {t('数量')} {d.amount}
                {' · '}
                {t('分配比例')}{' '}
                {d.allocation_percentage != null ? d.allocation_percentage + '%' : unknown}
                {' · '}
                {t('延后交收')} {bool(d.delayed_settlement)} · {d.settlement_type ?? unknown} /{' '}
                {d.settlement_method ?? unknown}
              </p>
            ))
          ) : (
            <p>
              {data.delivery === 'NOT_RETURNED'
                ? t('未报告交割物')
                : t('交割物包含无法核对的类型或字段。')}
            </p>
          )}
          <p>
            {t('主档接收时间')} · {data.receivedAt}
          </p>
          <p>{t('供应商未提供主档生效时刻。乘数、合约大小和交割物独立展示，不用于下单。')}</p>
        </>
      )}
      <a
        target="_blank"
        rel="noopener noreferrer"
        href="https://alpaca.markets/sdks/python/api_reference/trading/models.html#optioncontract"
      >
        Alpaca · OptionContract
      </a>
    </details>
  );
}
export function OptionMeanings(): ReactNode {
  const t = useI18n();
  return (
    <details className="option-meanings">
      <summary>{t('供应商字段含义')}</summary>
      <p>
        {t('报价和成交时间分别记录。指标的计算时间和缩放口径未确认，不换算为百分比或合约敞口。')}
      </p>
      <p>IV · {t('隐含波动率，年化与缩放口径未知')}</p>
      <p>Delta · {t('标的价格变化对应的期权价格变化')}</p>
      <p>Gamma · {t('标的价格变化对应的 Delta 变化')}</p>
      <p>Theta · {t('时间变化对应的期权价格变化')}</p>
      <p>Vega · {t('波动率变化对应的期权价格变化')}</p>
      <p>Rho · {t('无风险利率变化对应的期权价格变化')}</p>
      <a
        href="https://alpaca.markets/sdks/python/api_reference/data/models.html#optiongreeks"
        target="_blank"
        rel="noopener noreferrer"
      >
        Alpaca · OptionGreeks
      </a>
    </details>
  );
}
