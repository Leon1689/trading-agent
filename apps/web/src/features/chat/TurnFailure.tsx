import { useI18n } from '../../shared/i18n.tsx';
import type { ReactNode } from 'react';

/** Display only the persisted public failure code, never raw provider diagnostics. */
export function TurnFailure({ code }: { code: string | null }): ReactNode {
  const t = useI18n();
  const guidance: Readonly<Record<string, string>> = {
    MEMORY_CHANGED: t('偏好库已更新。请查看新版本，再明确选择本轮是否使用；本次尚未发送模型。'),
    MEMORY_SCOPE_REQUIRED: t(
      '使用偏好需要单独允许私人研究与策略，并选择本轮使用；本次尚未发送模型。',
    ),
    RESOURCES_SCOPE_REQUIRED: t(
      '发现了原生资源。请在本轮权限中单独允许“原生资源”，核对内容后再重新发送；本次尚未调用模型。',
    ),
    HISTORY_SCOPE_REQUIRED: t('这段历史包含之前获准的私人数据。请重新允许所需范围，或新建空会话。'),
    PI_UNCONFIGURED: t('模型尚未配置。可以先使用下方确定性研究与计算任务。'),
  };

  if (!code) return null;
  return (
    <div className="notice error" role="alert">
      <strong>{t('本轮未完成')}</strong>
      <p>
        {guidance[code] ??
          t('请核对本轮权限、配置及已保存结果，再决定是否重新发送。读取历史不会自动重跑本轮。')}
      </p>
      <small>{code}</small>
    </div>
  );
}
