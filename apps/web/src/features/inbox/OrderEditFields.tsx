import { ibkrPaperAccountPattern } from '../../../../../packages/contracts/src/account-id.ts';
import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { Order } from '../../shared/models.ts';

export function OrderEditFields({ fields }: { fields: Order['fields'] }): ReactNode {
  const t = useI18n();
  return (
    <div className="form-grid">
      <label>
        {t('账户')}
        <input name="accountId" defaultValue={fields.accountId} pattern={ibkrPaperAccountPattern} />
      </label>
      <label>
        {t('标的代码')}
        <input name="symbol" defaultValue={fields.symbol} />
      </label>
      <label>
        {t('资产类型')}
        <select name="assetClass" defaultValue={fields.assetClass ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="STOCK">{t('股票')}</option>
          <option value="OPTION">{t('期权')}</option>
        </select>
      </label>
      <label>
        {t('买卖方向')}
        <select name="side" defaultValue={fields.side ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="BUY">{t('买入')}</option>
          <option value="SELL">{t('卖出')}</option>
        </select>
      </label>
      <label>
        {t('开平仓')}
        <select name="positionEffect" defaultValue={fields.positionEffect ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="OPEN">{t('开仓')}</option>
          <option value="CLOSE">{t('平仓')}</option>
        </select>
      </label>
      <label>
        {t('数量')}
        <input name="quantity" type="number" defaultValue={fields.quantity} min="1" step="1" />
      </label>
      <label>
        {t('限价')}
        <input name="limitPrice" defaultValue={fields.limitPrice} />
      </label>
      <label>
        {t('订单类型')}
        <select name="type" defaultValue={fields.type ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="LIMIT">{t('限价')}</option>
        </select>
      </label>
      <label>
        {t('币种')}
        <select name="currency" defaultValue={fields.currency ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="USD">USD</option>
        </select>
      </label>
      <label>
        {t('有效期')}
        <select name="timeInForce" defaultValue={fields.timeInForce ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="DAY">DAY</option>
          <option value="GTC">GTC</option>
        </select>
      </label>
      <label>
        {t('时段')}
        <select name="session" defaultValue={fields.session ?? ''}>
          <option value="">{t('待补充')}</option>
          <option value="REGULAR">{t('常规时段')}</option>
        </select>
      </label>
      <label>
        {t('IBKR合约ID')}
        <input name="conid" type="number" min="1" step="1" defaultValue={fields.conid} />
      </label>
      <label>
        {t('期权到期日')}
        <input name="expiration" type="date" defaultValue={fields.expiration} />
      </label>
      <label>
        {t('期权方向')}
        <select name="right" defaultValue={fields.right ?? ''}>
          <option value="">{t('股票不填')}</option>
          <option value="CALL">Call</option>
          <option value="PUT">Put</option>
        </select>
      </label>
      <label>
        {t('期权行权价')}
        <input name="strike" defaultValue={fields.strike} />
      </label>
      <label>
        {t('已核验合约乘数')}
        <input name="multiplier" type="number" min="1" step="1" defaultValue={fields.multiplier} />
      </label>
    </div>
  );
}
