import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { AllocationReport } from '../../../../../packages/contracts/src/strategy-allocation.ts';
import { allocationMoney } from './allocation-input.ts';
export function AllocationMixedFields({ declarationKey }: { declarationKey: number }): ReactNode {
  const t = useI18n();
  return (
    <div className="allocation-mixed">
      <p>
        {t('全部为 USD。股票和 ETF 填整股，期权按每股报价。目标及期权标的即使为零持仓也要列出。')}
      </p>
      <label>
        {t('每行填写 STOCK 或 ETF,代码,持股数,单价')}
        <textarea
          name="mixedEquities"
          rows={4}
          maxLength={30000}
          required
          placeholder="STOCK,AAA,130,10.00"
        />
      </label>
      <label>
        {t('期权每行填写合约代码,标的,到期日,CALL 或 PUT,行权价,乘数,净张数,每股报价')}
        <textarea
          name="mixedOptions"
          rows={3}
          maxLength={50000}
          placeholder="AAA990115C00050000,AAA,2099-01-15,CALL,50,100,-1,2.00"
        />
      </label>
      <p>
        {t(
          '期权代码按标的、六位到期日、C 或 P 和八位行权价千分数拼接。空头填负张数，无期权可留空。',
        )}
      </p>
      <label>
        {t(
          '限价挂单每行填写订单号,证券或合约代码,BUY 或 SELL,OPEN 或 CLOSE,剩余数量,限价,含费现金占用',
        )}
        <textarea
          name="mixedOrders"
          rows={3}
          maxLength={60000}
          placeholder="O1,AAA,SELL,CLOSE,5,12.00,0.25"
        />
      </label>
      <p>
        {t('无挂单可留空。买单填剩余本金及费用，卖单填现金费用。未成交的平仓单不会释放交割担保。')}
      </p>
      <div key={declarationKey}>
        {(
          [
            ['grossConfirmed', t('已填写扣除全部预留前的总现金。')],
            ['mixedConfirmed', t('已核对同一时点的完整持仓和限价挂单。')],
            [
              'deliveryConfirmed',
              t('只含未调整、每张实物交割 100 股的期权。按全部行权及指派预留资金或股票。'),
            ],
            ['mixedFees', t('所有挂单均已计入核实的费用。')],
            ['otherConfirmed', t('已确认没有融资、其他币种或未列出的资金与交割义务。')],
          ] as const
        ).map(([name, label]) => (
          <label key={name} className="check">
            <input name={name} type="checkbox" required />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}
export function AllocationMixedView({ report }: { report: AllocationReport }): ReactNode {
  const t = useI18n();
  const summary = report.calculation?.mixedReservations;
  if (!summary || !report.snapshot || report.snapshot.completeLongOnlyStocks) return null;
  const input = report.snapshot.mixed;
  return (
    <section className="allocation-mixed" aria-label={t('交割和挂单占用')}>
      <h5>{t('交割和挂单占用')}</h5>
      <dl>
        {(
          [
            [t('期权净市值'), summary.optionValueMinor],
            [t('挂单含费现金'), summary.orderCashMinor],
            [t('已持有与待开仓合约的交割现金'), summary.deliveryCashMinor],
            [t('计划保留现金'), report.configuration.cashReserveMinor],
            [t('调整前可分配现金'), summary.availableBeforeBuysMinor],
            [t('本清单新增交割预留'), summary.plannedDeliveryCashMinor],
            [t('买入后仍可分配现金'), summary.availableAfterBuysMinor],
          ] as const
        ).map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>USD {allocationMoney(value)}</dd>
          </div>
        ))}
      </dl>
      <p>{t('清单以现有现金和股票为限。总现金包含已锁定部分，预计卖出款不增加可用现金。')}</p>
      <ul>
        {summary.shares.map((row) => (
          <li key={row.symbol}>
            <strong>{row.symbol}</strong> ·{' '}
            {t(
              '持有 {held} 股，挂卖 {orders} 股，交割 {delivery} 股，拟卖 {sales} 股，新增交割 {planned} 股，剩余 {free} 股',
              {
                held: row.held,
                orders: row.orders,
                delivery: row.delivery,
                sales: row.plannedSales,
                planned: row.plannedDelivery,
                free: row.free,
              },
            )}
          </li>
        ))}
      </ul>
      <ul>
        {summary.options.map((row) => (
          <li key={row.symbol}>
            <strong>{row.symbol}</strong> ·{' '}
            {t(
              '净持仓 {held} 张，待开 {open} 张，待平 {close} 张，交割占用 {shares} 股及 {cash} USD',
              {
                held: row.held,
                open: row.pendingOpen,
                close: row.pendingClose,
                shares: row.deliveryShares,
                cash: allocationMoney(row.deliveryCashMinor),
              },
            )}
          </li>
        ))}
      </ul>
      {input.orders.length > 0 && (
        <details>
          <summary>{t('核对挂单原始明细')}</summary>
          <ul>
            {input.orders.map((order) => (
              <li key={order.orderId}>
                {order.orderId} · {order.symbol} · {order.side} {order.positionEffect} ×{' '}
                {order.remainingQuantity} · {t('限价 USD')} {allocationMoney(order.limitPriceMinor)}{' '}
                · {t('现金占用 USD')} {allocationMoney(order.cashReservedMinor)}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details>
        <summary>{t('核对各策略权重和合并目标')}</summary>
        {report.configuration.sleeves.map((s) => (
          <p key={s.strategyVersionId}>
            {s.strategyVersionId} · {allocationMoney(String(s.weightBps))}% ·{' '}
            {s.targets
              .map((row) => row.symbol + ' ' + allocationMoney(String(row.weightBps)) + '%')
              .join(' / ')}
          </p>
        ))}
        <ul>
          {report.calculation?.targets.map((row) => (
            <li key={row.symbol}>
              {row.assetClass} · {row.symbol} · USD {allocationMoney(row.amountMinor)} ·{' '}
              {t('多头目标数量')} {row.quantity}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
