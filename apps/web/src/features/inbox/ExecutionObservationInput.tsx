import { useI18n } from '../../shared/i18n.tsx';
import { useState } from 'react';
import type { ReactNode } from 'react';

export function ExecutionObservationInput({
  disabled,
  cashAvailable = false,
}: {
  disabled: boolean;
  cashAvailable?: boolean;
}): ReactNode {
  const t = useI18n();
  const [enabled, setEnabled] = useState(false);
  return (
    <fieldset disabled={disabled}>
      <legend>{t('跨快照成交登记（可选）')}</legend>
      <label className="check">
        <input
          type="checkbox"
          name="observeExecutions"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        {t('登记本次成交窗口，并对比已保存观测')}
      </label>
      {enabled && (
        <>
          <p>
            {t(
              '只保存证据，不改账或下单。以下是本人声明的来源范围，不是已验证的券商连接；不要将合成、本地模拟、PAPER和LIVE记录混合。缺原始成交ID时保留未决，不生成替代ID。',
            )}
          </p>
          <div className="form-grid">
            <label>
              {t('成交来源券商')}
              <select name="executionProvider" required defaultValue="">
                <option value="">{t('请选择')}</option>
                <option value="IBKR">IBKR</option>
                <option value="ROCKFLOW">RockFlow</option>
                <option value="MOOMOO">moomoo</option>
                <option value="WEBULL">Webull</option>
                <option value="OTHER">{t('其他来源')}</option>
              </select>
            </label>
            <label>
              {t('成交来源环境')}
              <select name="executionEnvironment" required defaultValue="">
                <option value="">{t('请选择')}</option>
                <option value="LOCAL_SIM">{t('LOCAL_SIM 合成/本地模拟')}</option>
                <option value="PAPER">{t('PAPER 券商模拟观测')}</option>
                <option value="LIVE">{t('LIVE 仅历史只读观测')}</option>
              </select>
            </label>
          </div>
          <label>
            {t('来源范围标识')}
            <input
              name="executionNamespace"
              required
              maxLength={80}
              pattern="[A-Za-z0-9][A-Za-z0-9._-]*"
              placeholder={t('为同一来源使用固定标识')}
            />
          </label>
          <label className="check">
            <input type="checkbox" name="executionConfirmed" required />
            {t('我已核对来源、环境与账户；同一来源持续使用同一标识，登记不代表券商验证或过账确认')}
          </label>
          {cashAvailable && (
            <label className="check">
              <input type="checkbox" name="observeCash" />
              {t('同时登记本次现金流水及公司行为，按相同来源、账户、币种和原始事件编号保留各版本')}
            </label>
          )}
        </>
      )}
    </fieldset>
  );
}
