import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';
import type { TurnView } from './turn-state.ts';
export function HistoryRecovery({ mode }: { mode: TurnView['historyRecovery'] }): ReactNode {
  const t = useI18n();
  if (mode === 'NONE') return null;
  return (
    <p className="notice" role="status">
      {mode === 'PARTIAL'
        ? t(
            '部分历史事件已不可用，恢复快照也不完整。请核对原生记录；以下不是完整回复或全部任务结果。未重新运行模型或工具。',
          )
        : t(
            '历史事件已裁剪，当前展示从已保存快照恢复。逐条事件顺序不再完整；未重新运行模型、工具或交易。',
          )}
    </p>
  );
}
