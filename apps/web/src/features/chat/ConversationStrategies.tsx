import { useI18n } from '../../shared/i18n.tsx';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ConversationStrategiesSchema } from '../../../../../packages/contracts/src/conversation-strategies.ts';
import type {
  ConversationStrategies as StrategyPage,
  ConversationStrategyCard,
} from '../../../../../packages/contracts/src/conversation-strategies.ts';
import type { ApiClient } from '../../shared/api.ts';
import { ErrorNotice } from '../../shared/ui.tsx';

const states = {
  RUNNING: '监控中',
  WAITING_DATA: '等待数据',
  PAUSED: '已暂停',
  ERROR: '异常停止',
  ENDED: '已结束',
} as const;
export function ConversationStrategyCards({
  items,
  onOpen,
}: {
  items: readonly ConversationStrategyCard[];
  onOpen(versionId: string): void;
}): ReactNode {
  const t = useI18n();
  return (
    <ul aria-label={t('本会话的已保存策略')}>
      {items.map((row) => (
        <li key={row.strategyId}>
          <h4>{row.name}</h4>
          <p>
            {t('当前保存版本 v')}
            {row.version} ·{' '}
            {row.parameterStatus === 'NEEDS_INPUT' ? t('参数待补齐') : t('参数已齐备')}
            {row.archivedAt ? t(' · 已归档') : ''}
          </p>
          <p>
            {t('本会话关联版本：')}
            {row.linkedVersionIds.join('、')}
          </p>
          {row.monitors.length === 0 ? (
            <p>{t('已保存，未创建监控；保存不等于运行。')}</p>
          ) : (
            <ul>
              {row.monitors.map((monitor) => (
                <li key={monitor.id}>
                  {t('记录状态：')}
                  {t(states[monitor.status])} ·{' '}
                  {monitor.mode === 'LOCAL_MONITOR' ? t('本地监控') : t('PAPER 仅生成草稿')}
                  {t('· 精确版本')} {monitor.versionId}
                </li>
              ))}
            </ul>
          )}
          <button type="button" onClick={() => onOpen(row.versionId)}>
            {t('查看当前版本详情')}
          </button>
          {row.linkedVersionIds
            .filter((id) => id !== row.versionId)
            .map((id) => (
              <button type="button" key={id} onClick={() => onOpen(id)}>
                {t('查看本会话版本')} {id}
              </button>
            ))}
        </li>
      ))}
    </ul>
  );
}

export function ConversationStrategies({
  client,
  chatId,
  scopes,
  refreshKey,
  onOpen,
}: {
  client: ApiClient;
  chatId: string;
  scopes: readonly string[];
  refreshKey: string;
  onOpen(versionId: string): void;
}): ReactNode {
  const t = useI18n();
  const [page, setPage] = useState<StrategyPage | null>(null);
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const scopeKey = [...scopes].sort().join(',');
  const allowed = scopes.includes('portfolio');
  useEffect(() => {
    const controller = new AbortController();
    setPage(null);
    setError(null);
    if (!allowed) return () => controller.abort();
    setLoading(true);
    void client
      .write(
        `/api/chats/${encodeURIComponent(chatId)}/strategies/query`,
        {
          allowedScopes: scopeKey.split(',').filter(Boolean),
          offset,
          limit: 20,
        },
        ConversationStrategiesSchema,
        'POST',
        controller.signal,
      )
      .then((value) => {
        if (!controller.signal.aborted) setPage(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, chatId, scopeKey, allowed, offset, revision, refreshKey]);
  return (
    <section className="panel" aria-label={t('本会话关联策略')}>
      <h3 data-feature-target="strategies" tabIndex={-1}>
        {t('本会话关联策略')}
      </h3>
      <p className="fine-print">
        {t(
          '只列出保存时记录了本会话来源的策略。旧记录不猜测关联；未保存预览保留在任务结果中。监控状态来自持久记录，监控不授权交易。',
        )}
      </p>
      {!allowed ? (
        <p>{t('请单独允许“私人研究与策略”后读取。')}</p>
      ) : (
        <>
          <button
            type="button"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
          >
            {t('刷新策略状态')}
          </button>
          {loading && <p role="status">{t('正在读取关联策略…')}</p>}
          <ErrorNotice error={error} />
          {page && (
            <>
              <p>{t('当前授权范围内共 {count} 个关联策略', { count: page.total })}</p>
              {page.items.length ? (
                <ConversationStrategyCards items={page.items} onOpen={onOpen} />
              ) : (
                <p>{t('本页没有已保存的关联策略。')}</p>
              )}
              <button
                type="button"
                disabled={loading || offset === 0}
                onClick={() => setOffset(Math.max(0, offset - 20))}
              >
                {t('上一页')}
              </button>
              <button
                type="button"
                disabled={loading || !page.hasMore}
                onClick={() => setOffset(offset + 20)}
              >
                {t('下一页')}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
