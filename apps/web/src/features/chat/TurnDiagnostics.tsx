import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { ChatJobMetadata } from '../../../../../packages/contracts/src/chat-stream.ts';

export function TurnDiagnostics({ job }: { job: ChatJobMetadata }): ReactNode {
  const t = useI18n();
  return (
    <details className="task-diagnostics">
      <summary>{t('本轮请求与任务关联')}</summary>
      <p>
        {t('轮次 ID：')}
        <code>{job.turnId}</code>
      </p>
      <p>
        {t('原请求 traceId：')}
        <code>{job.traceId ?? t('此处未提供关联（旧记录或需要重新授权）')}</code>
      </p>
      <p>
        {t('重新读取或恢复历史沿用原请求关联，不重新运行模型或授权交易。各任务结果有独立任务 ID。')}
      </p>
    </details>
  );
}
