import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import { RunDiagnosticsSchema } from '../../../../packages/contracts/src/run-diagnostics.ts';

export function RunDiagnosticsView({ value }: { value: unknown }): ReactNode {
  const t = useI18n();
  if (value === undefined || value === null) return null;
  const result = RunDiagnosticsSchema.safeParse(value);
  if (!result.success) return <p>{t('运行诊断格式无法核对。')}</p>;
  const diagnostics = result.data;
  return (
    <details>
      <summary>{t('运行诊断')}</summary>
      <p>
        {t('触发方式：')}
        {diagnostics.trigger === 'MANUAL' ? t('人工检查') : t('计划任务')}
      </p>
      <p>
        {t('开始时间：')}
        {diagnostics.startedAt}
      </p>
      <p>
        {t('请求 ID：')}
        <code style={{ overflowWrap: 'anywhere' }}>{diagnostics.traceId}</code>
      </p>
      <p>
        {t('运行 ID：')}
        <code style={{ overflowWrap: 'anywhere' }}>{diagnostics.taskId}</code>
      </p>
      {diagnostics.accounts.map((account) => (
        <p key={account.accountId}>
          {t('账户')}
          {account.accountId}
          {t('· 环境')}
          {account.environment} ·
          {account.evidence === 'SNAPSHOT_METADATA' ? t('快照元数据') : t('请求引用，尚未核验环境')}
        </p>
      ))}
      <p>{t('这些标识用于核对本次检查，不代表交易授权或券商认证。')}</p>
    </details>
  );
}
