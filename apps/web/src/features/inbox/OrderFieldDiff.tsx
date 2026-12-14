import { useI18n } from '../../shared/i18n.tsx';
import type { MessageKey } from '../../shared/messages.ts';
import type { ReactNode } from 'react';
import type { OrderFields } from '../../../../../packages/contracts/src/orders.ts';
import { OrderFieldNameSchema } from '../../../../../packages/contracts/src/orders.ts';
const labels: Record<keyof OrderFields, MessageKey> = {
  accountId: '账户',
  symbol: '标的',
  assetClass: '资产类型',
  side: '方向',
  positionEffect: '开平仓',
  quantity: '数量',
  type: '订单类型',
  limitPrice: '每股/每份限价',
  currency: '币种',
  timeInForce: '有效期',
  session: '时段',
  conid: 'IBKR合约ID',
  expiration: '到期日',
  right: 'Call/Put',
  strike: '行权价',
  multiplier: '合约乘数',
};
export function OrderFieldDiff({
  before,
  after,
}: {
  before: OrderFields;
  after: OrderFields;
}): ReactNode {
  const t = useI18n();
  const keys = OrderFieldNameSchema.options.filter((key) => before[key] !== after[key]);
  return keys.length ? (
    <div className="table-scroll">
      <table aria-label={t('订单字段前后差异')}>
        <thead>
          <tr>
            <th>{t('字段')}</th>
            <th>{t('修改前')}</th>
            <th>{t('修改后')}</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => (
            <tr key={key}>
              <th>{t(labels[key])}</th>
              <td>{before[key] === undefined ? t('未提供') : String(before[key])}</td>
              <td>{after[key] === undefined ? t('已清除，需重新核对') : String(after[key])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <p>{t('字段值没有变化；保存仍会更新版本并废止旧预览与审批。')}</p>
  );
}
