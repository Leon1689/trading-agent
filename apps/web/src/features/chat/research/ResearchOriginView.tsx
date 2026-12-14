import { useI18n } from '../../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import { ResearchOriginSchema } from '../../../../../../packages/contracts/src/research-origin.ts';

export function ResearchOriginView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  const parsed = ResearchOriginSchema.safeParse(value);
  if (!parsed.success) return null;
  const { reference, hypothesis, activationCondition } = parsed.data;
  return (
    <section aria-label={t('策略研究来源')}>
      <h5>{t('研究来源 · 尚未独立核验')}</h5>
      <p>{reference.title}</p>
      <p className="fine-print">
        {reference.kind} · {reference.provider ?? t('来源未提供')} · ID{' '}
        {reference.sourceId ?? t('未提供')}
      </p>
      {reference.url && (
        <a href={reference.url} target="_blank" rel="noopener noreferrer">
          {t('查看携带的来源链接')}
        </a>
      )}
      <p className="fine-print">
        {t('发布时间')} {reference.publishedAt ?? t('未知')}
        {t('· 源时点')} {reference.asOf ?? t('未知')}
        {t('· 获取')} {reference.receivedAt ?? t('未知')}
      </p>
      <p>
        {t('来源条件：')}
        {reference.sourceConditions ?? t('未提供；需核对原始事件规则')}
      </p>
      <p>
        {t('我的研究假设：')}
        {hypothesis}
      </p>
      <p>
        {t('待验证触发条件：')}
        {activationCondition}
      </p>
      <p className="fine-print">
        {t('任务')} {reference.taskId} · {reference.taskGeneratedAt}
        {t('。以上引用不是可执行规则，不授权启动或交易。')}
      </p>
    </section>
  );
}
