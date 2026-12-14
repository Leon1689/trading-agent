import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';

export function WheelEvidenceTimingFields({ required = false }: { required?: boolean }): ReactNode {
  const t = useI18n();
  return (
    <fieldset>
      <legend>{t('数据有效期与费用')}</legend>
      <p className="fine-print">
        {t(
          '填写已核对数据的原始时点与本次允许的数据年龄；服务器在计算和人工提交时重新检查。留空表示未知，不自动采用当前时间或零费用。',
        )}
      </p>
      <div className="form-grid">
        <label>
          {t('原始数据时点（含时区）')}
          <input name="wheelAsOf" placeholder="2026-12-09T09:30:00+08:00" required={required} />
        </label>
        <label>
          {t('允许的数据年龄 / 分钟')}
          <input name="wheelMaxAgeMinutes" inputMode="decimal" required={required} />
        </label>
        <label>
          {t('预计总费用 / 情景币种')}
          <input name="estimatedFees" inputMode="decimal" required={required} />
        </label>
      </div>
    </fieldset>
  );
}
