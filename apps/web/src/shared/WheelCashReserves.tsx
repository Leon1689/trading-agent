import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';

export function WheelCashReserves(): ReactNode {
  const t = useI18n();
  return (
    <fieldset>
      <legend>{t('可用现金的已扣预留')}</legend>
      <p className="fine-print">
        {t(
          '仅选择“可用现金”时填写。每项只能对应一笔已有 Put 义务，不能包含新增候选、费用或缓冲。金额为实际已从可用现金扣除的部分；未扣完的义务仍需覆盖。',
        )}
      </p>
      <label>
        {t('已扣预留（每行：已有义务唯一ID 币种 金额）')}
        <textarea name="deductedReserves" placeholder="put-1 USD 10000" />
      </label>
      <label className="check">
        <input type="checkbox" name="deductedReservesComplete" />
        {t('已逐项核对已扣预留；确实没有时才允许留空')}
      </label>
      <label className="check">
        <input type="checkbox" name="settledOnlyConfirmed" />
        {t('可用现金仅含同币种已结算资金，不含融资、未结算资金或拟收权利金')}
      </label>
    </fieldset>
  );
}
