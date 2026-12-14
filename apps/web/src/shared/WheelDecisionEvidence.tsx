import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import { document, localizedDisplay } from './models.ts';

export function WheelDecisionEvidence({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const data = document(value);
  const freshness = document(data.freshness);
  const scenario = document(data.scenario);
  const checks = Object.entries(document(data.checks));
  const labels: Record<string, string> = {
    PASS: t('通过'),
    FAIL: t('已知失败'),
    UNKNOWN: t('未知待核对'),
    NOT_APPLICABLE: t('不适用'),
  };
  return (
    <section aria-label={t('Wheel决策依据')}>
      <p>
        {data.decision === 'ALLOW'
          ? t('规则已通过；仍需在界面另行人工确认订单。')
          : data.decision === 'BLOCK'
            ? t('规则阻断：已知失败不能由未知信息或人工勾选覆盖。')
            : t('需要人工补齐信息；未知项不能按通过处理。')}
      </p>
      <dl className="number-grid">
        <div>
          <dt>{t('原始数据时点')}</dt>
          <dd>{localizedDisplay(freshness.asOf, t)}</dd>
        </div>
        <div>
          <dt>{t('服务器评估时点')}</dt>
          <dd>{localizedDisplay(freshness.checkedAt, t)}</dd>
        </div>
        <div>
          <dt>{t('数据年龄 / 毫秒')}</dt>
          <dd>{localizedDisplay(freshness.ageMs, t)}</dd>
        </div>
        <div>
          <dt>{t('允许年龄 / 毫秒')}</dt>
          <dd>{localizedDisplay(freshness.maxAgeMs, t)}</dd>
        </div>
      </dl>
      <p>
        {t(
          '不操作方案：暂不操作，保留未提交状态；补齐失败和未知项后重新计算。此次分析不授权下单。',
        )}
      </p>
      {(['blockingReasons', 'reviewReasons'] as const).map((key) => (
        <section key={key} aria-label={key === 'blockingReasons' ? t('已知失败') : t('未知待核对')}>
          <h5>{key === 'blockingReasons' ? t('已知失败') : t('未知待核对')}</h5>
          <ul>
            {Array.isArray(data[key]) &&
              data[key].map((reason, index) => <li key={index}>{localizedDisplay(reason, t)}</li>)}
          </ul>
        </section>
      ))}
      <details>
        <summary>{t('本次计算情景')}</summary>
        <p>
          {t('币种：')}
          {localizedDisplay(data.currency, t)}
          {t('；下列输入仅说明本次计算，不代表券商确认或授权。')}
        </p>
        {(['candidates', 'existingObligations', 'stockReservations'] as const).map((key) => (
          <section key={key}>
            <h5>
              {key === 'candidates'
                ? t('拟议合约')
                : key === 'existingObligations'
                  ? t('已有义务')
                  : t('股份预留')}
            </h5>
            {Array.isArray(scenario[key]) ? (
              scenario[key].length ? (
                <ul>
                  {scenario[key].map((row, index) => {
                    const item = document(row);
                    return (
                      <li key={index}>
                        {localizedDisplay(item.id, t)} · {localizedDisplay(item.symbol, t)} ·{' '}
                        {key === 'stockReservations'
                          ? t('{shares} 股', { shares: localizedDisplay(item.shares, t) })
                          : t(
                              '{strategy} · {contracts} 张 × {multiplier} · 行权价 {strike} {currency}',
                              {
                                strategy: localizedDisplay(item.strategy, t),
                                contracts: localizedDisplay(item.contracts, t),
                                multiplier: localizedDisplay(item.multiplier, t),
                                strike: localizedDisplay(item.strike, t),
                                currency: localizedDisplay(item.currency, t),
                              },
                            )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>{t('输入明确为空清单')}</p>
              )
            ) : (
              <p>{t('未提供完整清单')}</p>
            )}
          </section>
        ))}
      </details>
      <details>
        <summary>
          {t('逐项规则依据（')}
          {checks.length}）
        </summary>
        <ul>
          {checks.map(([id, status]) => (
            <li key={id}>
              {id} · {labels[localizedDisplay(status, t)] ?? localizedDisplay(status, t)}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
