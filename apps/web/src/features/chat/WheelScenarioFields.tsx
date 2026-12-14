import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { WheelEvidenceTimingFields } from '../../shared/WheelEvidenceTimingFields.tsx';
import { WheelCashReserves } from '../../shared/WheelCashReserves.tsx';

export function WheelScenarioFields({ strategy }: { strategy: 'CC' | 'CSP' }): ReactNode {
  const t = useI18n();
  return (
    <details>
      <summary>{t('输入已核对的 Wheel 情景')}</summary>
      <p className="fine-print">
        {t('明确情景用于计算，不代表券商持仓已核对，也不会提交订单。空值保持未知。')}
      </p>
      <label>
        {t('情景币种')}
        <input name="wheelCurrency" placeholder={t('例如 USD')} />
      </label>
      {strategy === 'CC' ? (
        <>
          <div className="form-grid">
            <label>
              {t('N · 名义成本')}
              <input name="nominalCost" />
            </label>
            <label>
              {t('P · 已确认净权利金')}
              <input name="netPremium" />
            </label>
            <label>
              {t('Q · 已确认股数')}
              <input name="shares" />
            </label>
          </div>
          <label className="check">
            <input type="checkbox" name="confirmed" />
            {t('已核对 N / P / Q 的情景口径')}
          </label>
        </>
      ) : (
        <>
          <div className="form-grid">
            <label>
              {t('现金')}
              <input name="cash" />
            </label>
            <label>
              {t('现金定义')}
              <select name="cashBasis">
                <option value="UNKNOWN">{t('尚未核实')}</option>
                <option value="GROSS_SETTLED">{t('已结算总现金（扣义务预留前）')}</option>
                <option value="AVAILABLE">{t('可用现金（仍需覆盖检查）')}</option>
              </select>
            </label>
            <label>
              {t('额外现金缓冲')}
              <input name="cashBuffer" type="number" min="0" step="any" />
            </label>
          </div>
          <p className="fine-print">
            {t(
              '现金必须为同币种已结算资金。可用余额还需逐项核对已扣的已有 Put 预留；不使用未来权利金或融资补足。',
            )}
          </p>
          <label className="check">
            <input type="checkbox" name="cashConfirmed" />
            {t('已核对现金定义与金额')}
          </label>
          <WheelCashReserves />
        </>
      )}
      <WheelEvidenceTimingFields />
      <label>
        {t('候选合约（每行：唯一ID CC或CSP 标的 张数 已核验乘数 行权价）')}
        <textarea name="candidates" />
      </label>
      <label>
        {t('已有义务（相同格式；滚动时使用此处的唯一ID）')}
        <textarea name="obligations" />
      </label>
      <label className="check">
        <input type="checkbox" name="obligationsComplete" />
        {t('已完整列出已有义务；确实没有时才允许留空')}
      </label>
      <label>
        {t('卖股订单及其他股份预留（每行：标的 股数）')}
        <textarea name="reservations" />
      </label>
      <label className="check">
        <input type="checkbox" name="reservationsComplete" />
        {t('已完整列出股份预留；确实没有时才允许留空')}
      </label>
      <div className="scope-grid">
        {[
          ['deliverable', t('所有合约乘数及标准交割已核验')],
          ['fresh', t('数据时点有效')],
          ['reconciled', t('已核对数据')],
          ['complete', t('数据完整')],
          ['assignment', t('愿意承担指派结果')],
          ['batch', t('分批政策已确定')],
          ['liquidity', t('流动性检查通过')],
          ['events', t('事件风险检查通过')],
          ['concentration', t('集中度检查通过')],
        ].map(([name, label]) => (
          <label className="check" key={name}>
            <input type="checkbox" name={name} />
            {label}
          </label>
        ))}
      </div>
    </details>
  );
}
