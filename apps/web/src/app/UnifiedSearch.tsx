import { useI18n } from '../shared/i18n.tsx';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useModal } from './useModal.ts';
import type { FormEvent, ReactNode } from 'react';
import { WorkspaceQuery } from './workspace-query.ts';
import type { SearchPage, SearchState } from './workspace-query.ts';
import type { ApiClient } from '../shared/api.ts';
import { ErrorNotice } from '../shared/ui.tsx';
import { useNotificationPrivacy } from '../features/inbox/notification-lifecycle.ts';
export type SearchHit = Pick<SearchPage['items'][number], 'kind' | 'id'>;
export function UnifiedSearch({
  client,
  onClose,
  arrival,
  onOpen,
}: {
  client: ApiClient;
  onClose(): void;
  arrival?: ReactNode;
  onOpen(hit: SearchHit): void;
}): ReactNode {
  const t = useI18n();
  const { hidden } = useNotificationPrivacy(client);
  const dialog = useModal();
  const [query, setQuery] = useState('');
  const [privateHistory, setPrivateHistory] = useState(false);
  const channel = useMemo(() => new WorkspaceQuery(client), [client]);
  useLayoutEffect(() => () => channel.cancel(), [channel]);
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const busy = state.status === 'pending';
  const error = state.status === 'failed' ? state.error : null;
  const result = state.status === 'complete' ? state.page : null;
  function invalidate(): void {
    channel.cancel();
    setState({ status: 'idle' });
  }
  function search(event?: FormEvent, offset = 0): Promise<void> {
    event?.preventDefault();
    return channel.search(query, privateHistory, offset, setState);
  }
  return (
    <dialog
      ref={dialog}
      className="settings-dialog"
      aria-labelledby="unified-search-title"
      onCancel={onClose}
    >
      <header className="section-heading">
        <h2 id="unified-search-title">{t('搜索聊天、策略与通知')}</h2>
        <button type="button" aria-label={t('关闭搜索')} onClick={onClose}>
          ×
        </button>
      </header>
      {arrival}
      <form
        onSubmit={(event) => {
          void search(event);
        }}
      >
        <label>
          {t('搜索内容')}
          <input
            data-feature-target="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              invalidate();
            }}
            required
            maxLength={300}
            autoFocus
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={privateHistory}
            onChange={(event) => {
              setPrivateHistory(event.target.checked);
              invalidate();
            }}
          />
          {t('包含我获准查看的私人账户、资料与策略历史')}
        </label>
        <p className="fine-print">
          {t(
            '这是本人查看本地历史的授权，不改变当前对话的模型或工具权限。结果先按权限筛选，再统计和分页。',
          )}
        </p>
        <button type="submit" disabled={busy || !query.trim()}>
          {busy ? t('搜索中…') : t('搜索本地记录')}
        </button>
      </form>
      {busy && <p role="status">{t('搜索中…')}</p>}
      <ErrorNotice error={error} />
      {result && (
        <>
          <p>
            {t('找到')}
            {result.total} {t('条匹配记录')}
            {!result.complete ? t('（来源超过扫描上限，结果不完整）') : ''}。
          </p>
          {!result.items.length && (
            <p>{t('没有匹配记录；可以调整关键词或明确允许私人历史范围。')}</p>
          )}
          <ul className="library-list">
            {result.items.map((hit) => (
              <li key={`${hit.kind}-${hit.id}`}>
                <small>
                  {hit.kind === 'CHAT'
                    ? t('会话')
                    : hit.kind === 'STRATEGY'
                      ? t('策略版本')
                      : t('通知')}
                </small>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => {
                    onOpen({ kind: hit.kind, id: hit.id });
                    onClose();
                  }}
                >
                  {hidden && hit.kind === 'NOTIFICATION' ? t('通知内容已隐藏') : hit.title}
                </button>
                {(!hidden || hit.kind !== 'NOTIFICATION') && <p>{hit.excerpt}</p>}
              </li>
            ))}
          </ul>
          <div className="actions">
            <button
              type="button"
              disabled={busy || result.offset === 0}
              onClick={() => {
                void search(undefined, Math.max(0, result.offset - result.limit));
              }}
            >
              {t('上一页')}
            </button>
            <button
              type="button"
              disabled={busy || !result.hasMore}
              onClick={() => {
                void search(undefined, result.offset + result.limit);
              }}
            >
              {t('下一页')}
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
