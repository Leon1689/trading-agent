import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { AllocationReport } from '../../../../../packages/contracts/src/strategy-allocation.ts';
import { allocationMoney } from './allocation-input.ts';

export function AllocationOrderFields({ declarationKey }: { declarationKey: number }): ReactNode {
  const t = useI18n();
  return (
    <>
      <label>
        {t('股票限价挂单：每行「来源订单ID,代码,BUY或SELL,剩余整股数,限价美元,含费现金占用美元」')}
        <textarea name="orderReservations" required rows={4} maxLength={60000} />
      </label>
      <p>
        {t(
          '仅填写快照时点仍未完成的 USD 股票限价单，部分成交只填剩余数量。所有标的也须列在持仓中，零持仓要明确填写。 买单占用包含剩余限价本金和费用；卖单填写已核对的现金费用占用。未知费用不能填零。',
        )}
      </p>
      <div key={declarationKey}>
        <label className="check">
          <input name="totalCashConfirmed" type="checkbox" required />
          {t(
            '现金是尚未扣除这些挂单占用的总现金，不是已扣预留的可用现金；全部数据为同一快照时点。',
          )}
        </label>
        <label className="check">
          <input name="orderCoverage" type="checkbox" required />
          {t('已逐项核对全部未完成股票限价单的来源身份、剩余数量和限价，没有省略其他挂单。')}
        </label>
        <label className="check">
          <input name="orderFees" type="checkbox" required />
          {t('每笔现金占用已包含明确核对的全部费用，零费用也有依据。')}
        </label>
      </div>
    </>
  );
}

export function AllocationOrderReservationView({
  report,
}: {
  report: AllocationReport;
}): ReactNode {
  const t = useI18n();
  const value = report.calculation?.stockOrderReservations;
  if (!value) return null;
  return (
    <section aria-label={t('已有股票挂单占用')}>
      <h4>{t('已有股票挂单占用')}</h4>
      <p>
        {t('已报现金占用 USD')} {allocationMoney(value.cashReservedMinor)}
        {t('；扣除挂单后的现金 USD')} {allocationMoney(value.availableAfterReservationsMinor)}
        {t(
          '，新买入还须保留计划现金底线。 快照净值保留总现金；买入后总现金仍包含挂单预留，不等于可用余额。',
        )}
      </p>
      <p>{t('有挂单的标的暂不产生新的买卖调整；先核对成交或撤销后的新快照，再生成清单。')}</p>
      <div
        className="table-scroll allocation-order-table"
        tabIndex={0}
        role="region"
        aria-label={t('挂单来源与占用，可左右滚动')}
      >
        <table>
          <caption>{t('本人确认的同一时点材料，未与券商核验')}</caption>
          <thead>
            <tr>
              <th>{t('来源订单')}</th>
              <th>{t('代码')}</th>
              <th>{t('方向')}</th>
              <th>{t('剩余股数')}</th>
              <th>{t('限价 USD')}</th>
              <th>{t('现金占用 USD')}</th>
            </tr>
          </thead>
          <tbody>
            {report.snapshot?.completeLongOnlyStocks &&
              report.snapshot.openStockOrders?.orders.map((order) => (
                <tr key={order.orderId}>
                  <td>{order.orderId}</td>
                  <td>{order.symbol}</td>
                  <td>{order.side}</td>
                  <td>{order.remainingQuantity}</td>
                  <td>{allocationMoney(order.limitPriceMinor)}</td>
                  <td>{allocationMoney(order.cashReservedMinor)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
      {value.reservedShares.map((row) => (
        <p key={row.symbol}>
          {t('{symbol} 已预留卖出 {quantity} 股；不使用未成交买单补足。', {
            symbol: row.symbol,
            quantity: row.quantity,
          })}
        </p>
      ))}
    </section>
  );
}
