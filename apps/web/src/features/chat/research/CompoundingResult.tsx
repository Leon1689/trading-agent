import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { CompoundingResultSchema } from '../../../../../../packages/contracts/src/compounding.ts';
import { localizedDisplay, document, documents } from '../../../shared/models.ts';
import { NumberGrid } from '../../../shared/valuation.tsx';
import { SeriesChart } from '../../../shared/SeriesChart.tsx';
import { chartNumber } from '../../../shared/chart-data.ts';

function arithmeticDisplay(value: number): string {
  return Number(value.toPrecision(12)).toString();
}

export function CompoundingResult({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = CompoundingResultSchema.safeParse(value);
  const result = parsed.success ? parsed.data : null;
  const currency = result?.currency ?? t('输入货币单位（币种未声明）');
  return (
    <section aria-label={t('复利与现金流结果')}>
      <h4>{t('固定利率复利情景')}</h4>
      <p>
        {t('单位：')}
        {currency}
        {t('；固定年利率使用小数，期限使用整年。')}
      </p>
      <NumberGrid
        value={value}
        fields={[
          ['principal', t('初始本金')],
          ['annualRate', t('固定年利率 / 小数')],
          ['years', t('期限 / 整年')],
          ['annualContribution', t('每年追加')],
          ['totalContributions', t('累计追加')],
          ['contributedCapital', t('本金与追加合计')],
          ['totalGrowth', t('情景累计收益')],
          ['result', t('期末值')],
        ]}
      />
      {result ? (
        <>
          <p>
            {result.contributionTiming === 'END_OF_YEAR'
              ? t('每年先计息，再期末追加。')
              : t('每年先期初追加，再计息。')}
          </p>
          <p>
            <code>{result.formula}</code>
          </p>
          <p className="fine-print">
            {t(
              'B为余额，r为固定年利率，A为每年追加；第0年余额等于本金。情景收益 = 期末值 − 本金 − 累计追加。',
            )}
          </p>
          {result.comparison && (
            <section
              className={result.comparison.status === 'DIFFERENT' ? 'notice error' : 'notice'}
              aria-label={t('前次结果核对')}
            >
              <h5>
                {result.comparison.status === 'DIFFERENT'
                  ? t('前次结果与本次重算不同')
                  : t('前次结果在浮点误差限内一致')}
              </h5>
              <dl>
                <dt>
                  {t('提供的前次值 /')}
                  {currency}
                </dt>
                <dd>{arithmeticDisplay(result.comparison.providedResult)}</dd>
                <dt>
                  {t('本次重算 /')}
                  {currency}
                </dt>
                <dd>{arithmeticDisplay(result.comparison.recalculatedResult)}</dd>
                <dt>
                  {t('差异（本次 − 前次）/')}
                  {currency}
                </dt>
                <dd>{arithmeticDisplay(result.comparison.difference)}</dd>
                <dt>
                  {t('浮点误差限 /')}
                  {currency}
                </dt>
                <dd>{arithmeticDisplay(result.comparison.absoluteTolerance)}</dd>
              </dl>
              <p>{result.comparison.reason}</p>
              <p className="fine-print">
                {t('此处最多显示12位有效数字；核对、JSON和CSV保留计算精度。')}
              </p>
            </section>
          )}
          {result.assumptions.length > 0 && (
            <ul>
              {result.assumptions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="fine-print">
          {t(
            '历史结果没有完整核对字段；保留原结果，不补算或猜测差异。需要核对时请明确参数后重新计算。',
          )}
        </p>
      )}
      <SeriesChart
        title={t('复利现金流')}
        dates={false}
        rows={documents(document(value).series).map((row) => ({
          x: t('第{year}年', { year: localizedDisplay(row.year, t) }),
          values: {
            balance: chartNumber(row.balance),
            openingBalance: chartNumber(row.openingBalance),
            contribution: chartNumber(row.contribution),
            growth: chartNumber(row.growth),
          },
        }))}
        columns={[
          { key: 'balance', label: t('期末余额'), unit: currency },
          { key: 'openingBalance', label: t('期初余额'), unit: currency },
          { key: 'contribution', label: t('本年追加'), unit: currency },
          { key: 'growth', label: t('本年情景收益'), unit: currency },
        ]}
        note={t(
          '图表、数据表和CSV使用同一逐年结果；情景使用浮点数，不逐年四舍五入，未计税费或通胀，不代表实际账本或保证收益。',
        )}
      />
    </section>
  );
}
