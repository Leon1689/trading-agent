import type { ReactNode } from 'react';
import type { StockCostRow } from '../../../../../packages/contracts/src/stock-cost-report.ts';
import type { CostAnalysis } from '../../../../../packages/contracts/src/stock-cost.ts';
import { useI18n } from '../../shared/i18n.tsx';
function amount(value: string | null | undefined): string {
  if (value == null) return '—';
  const [whole, decimals = ''] = value.split('.');
  return (whole ?? '').replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + decimals.padEnd(2, '0');
}
function Value({
  label,
  value,
  unit,
}: {
  label: string;
  value: string | null | undefined;
  unit?: string;
}): ReactNode {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {amount(value)} {value != null && unit && <small>{unit}</small>}
      </dd>
    </div>
  );
}
export function CostBreakdown({ cost }: { cost: CostAnalysis }): ReactNode {
  const t = useI18n();
  const flows = cost.flows;
  return (
    <details className="cash-details">
      <summary>{t('查看期权收支和计算过程')}</summary>
      <dl>
        <Value label={t('剩余股票总成本')} value={cost.nominalCost} />
        {flows && (
          <>
            <Value label={t('期初累计净额')} value={flows.openingNet} />
            <Value label={t('卖出期权收入 +')} value={flows.shortSales} />
            <Value label={t('买回平仓支出 −')} value={flows.shortBuybacks} />
            <Value label={t('买入期权支出 −')} value={flows.longBuys} />
            <Value label={t('多头卖出收入 +')} value={flows.longSales} />
            <Value label={t('期权手续费合计 −')} value={flows.optionFees} />
          </>
        )}
        <Value label={t('累计净期权收入')} value={cost.netPremium} />
        <Value label={t('期权调整后总成本')} value={cost.adjustedTotal} />
      </dl>
      <p>
        {t(
          '个人实际成本 =（剩余股票总成本 − 累计净期权收入）÷ 剩余股数。期权浮动盈亏不计入，费用只扣一次。',
        )}
      </p>
      <p>{t('仅用于个人跟踪。券商计税成本和现金余额保持不变。')}</p>
    </details>
  );
}
const status = {
  REBIND: '账本已更新，请重新核对账户归属。',
  COVERAGE_REQUIRED: '请先核对期初净额和已覆盖的期权交易日期。',
  NO_LEDGER: '尚未关联这只股票的个人账本。',
  QUANTITY_MISMATCH: '快照和账本股数不一致或无法核实，个人成本仅按账本股数计算。',
  REVIEW_SOURCE: '该标的的成交来源账户不一致，请先核对。',
  NO_SHARES: '当前没有剩余股票，保留累计期权净额，暂不计算每股成本。',
} as const;
export function StockCostCard({
  symbol,
  cost,
  row,
  paired = false,
}: {
  symbol: string;
  cost: CostAnalysis | null;
  row?: StockCostRow;
  paired?: boolean;
}): ReactNode {
  const t = useI18n();
  const scenario = cost?.basis === 'HYPOTHETICAL';
  return (
    <article className="stock-cost-card" aria-label={t('{symbol} 的每股成本', { symbol })}>
      <header>
        <strong>{symbol}</strong>
        <span>
          {scenario
            ? t('假设试算 · 未读账户')
            : paired
              ? t('个人账本 · 已授权手机')
              : t('个人账本 · 仅本机显示')}
        </span>
        {cost && (
          <span>
            {cost.shares} {t('股')} · USD
          </span>
        )}
      </header>
      {(cost || row?.broker) && (
        <dl className="unit-cost">
          <Value label={t('名义成本 / 股')} value={cost?.nominalPerShare} />
          <Value label={t('个人实际成本 / 股')} value={cost?.actualPerShare} />
          <Value label={t('期权摊薄 / 股')} value={cost?.offsetPerShare} />
          {paired && cost && <Value label={t('累计净期权收入')} value={cost.netPremium} />}
          {!scenario && (!paired || row?.broker) && (
            <Value
              label={t('券商原始成本')}
              value={row?.broker?.costBasis}
              unit={row?.broker?.unit ?? t('单位未核实')}
            />
          )}
        </dl>
      )}
      {row && row.status !== 'READY' && (
        <p role="status" className="stock-cost-warning">
          {t(status[row.status])}
        </p>
      )}
      {row?.broker && (
        <p>
          {row.broker.mode === 'synthetic' ? t('合成快照') : t('已保存的券商快照')} ·{' '}
          {row.broker.asOf ?? t('时点未知')} · {row.broker.shares ?? '—'} {t('股')}
        </p>
      )}
      {row?.asOf && (
        <p>
          {t('持股基准日')} {row.asOf} · {t('期初覆盖至')} {row.throughDate}
          {row.lastOptionDate && (
            <>
              {' '}
              · {t('最近期权记录')} {row.lastOptionDate}
            </>
          )}
        </p>
      )}
      {cost && <CostBreakdown cost={cost} />}
    </article>
  );
}
