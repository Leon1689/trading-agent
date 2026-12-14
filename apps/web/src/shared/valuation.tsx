import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import { localizedDisplay, document } from './models.ts';
import { Metric } from './ui.tsx';

export function NumberGrid({
  value,
  fields,
  hidden = false,
}: {
  value: unknown;
  fields: readonly [string, string][];
  hidden?: boolean;
}): ReactNode {
  const data = document(value);
  return (
    <dl className="metrics">
      {fields.map(([key, label]) => (
        <Metric key={key} label={label} value={data[key]} hidden={hidden} />
      ))}
    </dl>
  );
}

export function Valuation({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const data = document(value);
  if (!Object.keys(data).length) return null;
  return (
    <section className="result-section">
      <h4>
        {t('确定性期权估值 ·')}
        {localizedDisplay(data.model, t)}
      </h4>
      <NumberGrid
        value={data}
        fields={[
          ['price', t('理论价格')],
          ['volatility', t('求解 IV')],
        ]}
      />
      <NumberGrid
        value={data.greeks}
        fields={[
          ['delta', 'Delta'],
          ['gamma', 'Gamma'],
          ['thetaPerDay', t('Theta / 日历天')],
          ['vegaPerPercentagePoint', t('Vega / IV百分点')],
          ['rhoPerPercentagePoint', t('Rho / 利率百分点')],
        ]}
      />
      <p className="fine-print">{t('模型估值不是可执行报价；乘数与持仓方向必须另外核对。')}</p>
    </section>
  );
}
