import type { ReactNode } from 'react';
import type { MessageKey } from '../../shared/messages.ts';
import { RequestFailure } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';
import { useI18n } from '../../shared/i18n.tsx';
const notices = new Map<string, MessageKey>([
  ['MONITOR_QUOTA', '监控名额已满。请先暂停或结束其他监控，等待数据的监控也占用名额。'],
  ['MONITOR_ALREADY_EXISTS', '此策略已有监控，请先查看或结束已有监控。'],
  ['PAPER_EXECUTION_DENIED', '模拟账户授权已失效，请核对后人工恢复。'],
  ['UPSTREAM_SCHEMA', '网关返回的账户信息缺失或互相矛盾，无法确认 PAPER 会话。'],
  ['BROKER_CONNECTION_IDENTITY', '网关返回的账户信息缺失或互相矛盾，无法确认 PAPER 会话。'],
  ['UPSTREAM_HTTP', '无法读取网关，请检查只读连接和网关登录状态后重新核验。'],
  ['UPSTREAM_UNAVAILABLE', '无法读取网关，请检查只读连接和网关登录状态后重新核验。'],
  ['TIMEOUT', '无法读取网关，请检查只读连接和网关登录状态后重新核验。'],
  ['BROKER_READ_DISCONNECTED', '券商只读已断开。请先在设置中核对并重新连接。'],
  ['BROKER_CONNECTION_CHANGED', '券商只读连接已变化，请重新核验。'],
  ['VERSION_CONFLICT', '监控版本已改变，请刷新后再操作。'],
]);
export function MonitorFailureNotice({ error }: { error: unknown }): ReactNode {
  const t = useI18n();
  const key = error instanceof RequestFailure ? notices.get(error.code) : undefined;
  if (!key || !(error instanceof RequestFailure)) return <ErrorNotice error={error} />;
  return (
    <div className="notice error" role="alert">
      <strong>{t('需要处理')}</strong>
      <p>{t(key)}</p>
      <small>
        {error.code} {error.traceId}
      </small>
      <details>
        <summary>{t('服务端原始说明')}</summary>
        <p>{error.message}</p>
      </details>
    </div>
  );
}
