import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { ChatJobMetadata } from '../../../../../packages/contracts/src/chat-stream.ts';

/** A research turn ending never implies a broker order was cancelled or filled. */
export function TurnStatus({ value }: { value: ChatJobMetadata['status'] }): ReactNode {
  const t = useI18n();
  const labels: Record<ChatJobMetadata['status'], string> = {
    QUEUED: t('等待研究'),
    RUNNING: t('研究中'),
    COMPLETED: t('研究完成'),
    FAILED: t('研究中断'),
    CANCELLED: t('已停止研究'),
  };

  return <span className={`status status-${value.toLowerCase()}`}>{labels[value]}</span>;
}
