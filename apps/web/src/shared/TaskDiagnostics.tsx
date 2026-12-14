import { useI18n } from './i18n.tsx';
import type { ReactNode } from 'react';
import type { TaskResult } from '../../../../packages/contracts/src/trading-tasks.ts';

export function TaskDiagnostics({ result }: { result: TaskResult }): ReactNode {
  const t = useI18n();
  return (
    <details className="task-diagnostics">
      <summary>{t('任务诊断与账户环境')}</summary>
      <p>
        {t('任务 ID：')}
        <code>{result.taskId}</code>
      </p>
      <p>
        {t('请求 traceId：')}
        <code>{result.diagnostics?.traceId ?? t('旧记录未保存请求关联')}</code>
      </p>
      <p>{t('环境仅说明本次输入或快照的记录，不代表连接已验证、交易获准或已成交。')}</p>
      {!result.diagnostics || result.diagnostics.accounts === null ? (
        <p>{t('账户环境信息未保留在此展示中。')}</p>
      ) : result.diagnostics.accounts.length ? (
        <ul>
          {result.diagnostics.accounts.map((account) => (
            <li key={account.accountId}>
              {account.accountId} · {account.environment} ·{' '}
              {account.evidence === 'REQUEST_ONLY'
                ? t('仅请求声明，尚未读取有效快照')
                : t('已读取快照的元数据；不是执行授权')}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t('本次未记录获授权的账户引用。')}</p>
      )}
    </details>
  );
}
