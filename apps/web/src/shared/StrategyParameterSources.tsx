import type { ReactNode } from 'react';
import {
  StrategyParameterOriginsSchema,
  StrategyReviewSchema,
} from '../../../../packages/contracts/src/strategy-clarification.ts';
import type { MessageKey } from './messages.ts';
import { useI18n } from './i18n.tsx';
import { document } from './models.ts';

const labels: Record<string, MessageKey> = {
  name: '策略名称',
  objective: '投资目标',
  budget: '预算',
  currency: '币种',
  riskTolerance: '风险偏好',
  horizonMonths: '期限 / 月',
  maxPositionWeight: '单一仓位上限 / 小数',
  pauseDrawdown: '回撤暂停线 / 小数（未填不添加）',
  weights: '标的与权重',
  timezone: '时区',
  schedule: '检查时间',
  rulePlan: '规则计划',
  entryRule: '入场规则',
  exitRule: '离场规则',
  excludedSymbols: '排除标的',
  researchOrigin: '研究来源',
};
const sources = {
  USER_TEXT: '本人原文',
  USER_INPUT: '本人填写',
  MODEL: '模型提议',
  DEFAULT: '待确认默认值',
  DERIVED: '原文换算',
  PROPOSED: '尚未接受的提议',
} as const;
const methods = {
  YEARS_TO_MONTHS: '年数乘以 12',
  PERCENT_TO_RATIO: '百分数除以 100',
  RISK_LABEL: '风险用语映射到枚举值',
  CURRENCY_LABEL: '币种名称转换为代码，金额不变',
  MANUAL_REVIEW_ZONE: '仅用于手动研究时间显示',
} as const;
const reasons = {
  UNRECOGNIZED: '无法识别，请分句说明',
  DUPLICATE: '同一轮给出了不同的值',
  INVALID: '数值、格式或单位需要核对',
  TOO_LONG: '请缩短或减少语句',
} as const;
export function fieldLabel(key: string, t: ReturnType<typeof useI18n>): string {
  const label = Object.hasOwn(labels, key) ? labels[key] : undefined;
  return label ? t(label) : key;
}
export function StrategyParameterSources({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const strategy = document(value);
  const checked = StrategyParameterOriginsSchema.safeParse(strategy.parameterOrigins);
  if (!checked.success || !Object.keys(checked.data).length) return null;
  const review = StrategyReviewSchema.safeParse(strategy.review).data;
  const fields: Record<string, unknown> = { ...review?.defaults, ...document(strategy.fields) };
  const accepted = document(strategy.parameterSources);
  return (
    <section className="parameter-origins" aria-label={t('核对参数来源')}>
      <h4>{t('核对参数来源')}</h4>
      {review?.requests?.length ? (
        <details>
          <summary>{t('核对提问中的操作说明，不计入投资参数')}</summary>
          <ol>
            {review.requests.map((r, i) => (
              <li key={i}>
                {t('第 {n} 轮', { n: r.turn })} · {r.text}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      <dl>
        {Object.entries(checked.data).map(([key, item]) => {
          const current: unknown = fields[key];
          const known =
            typeof current === 'number' || typeof current === 'string'
              ? String(current)
              : key === 'weights'
                ? Object.entries(document(current))
                    .map(([s, v]) => s + ' ' + String(v))
                    .join(' · ')
                : null;
          return (
            <div key={key}>
              <dt>{fieldLabel(key, t)}</dt>
              <dd>
                {known !== null && <strong>{known}</strong>}
                <p>
                  {item.source === 'DEFAULT' && accepted[key] === 'USER'
                    ? t('已接受默认值')
                    : t(sources[item.source])}
                  {item.turn !== undefined && ' · ' + t('第 {n} 轮', { n: String(item.turn) })}
                  {item.calculation && ' · ' + t(methods[item.calculation])}
                </p>
                {item.quote && <q>{item.quote}</q>}
                <p className="fine-print">
                  {accepted[key] === 'USER' ? t('本人已核对') : t('尚未接受的提议')}
                </p>
              </dd>
            </div>
          );
        })}
      </dl>
      {review && review.issues.length > 0 && (
        <ul role="alert">
          {review.issues.map((issue, i) => (
            <li key={i}>
              {t('第 {n} 轮', { n: String(issue.turn) })} · {t(reasons[issue.code])}{' '}
              <q>{issue.text}</q>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
