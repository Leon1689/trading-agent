import { DisplayInstant } from '../../shared/DisplayInstant.tsx';
import { useI18n } from '../../shared/i18n.tsx';
import { TurnDiagnostics } from './TurnDiagnostics.tsx';
import { TurnStatus } from './TurnStatus.tsx';
import { TurnFailure } from './TurnFailure.tsx';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ChatHistoryPageSchema,
  ChatJobMetadataSchema,
} from '../../../../../packages/contracts/src/chat-stream.ts';
import type {
  ChatHistoryItem,
  ChatHistoryPage,
} from '../../../../../packages/contracts/src/chat-stream.ts';
import type { ApiClient } from '../../shared/api.ts';
import { EmptyState, ErrorNotice } from '../../shared/ui.tsx';
import { TurnResults } from './TurnResults.tsx';
import { HistoryRecovery } from './HistoryRecovery.tsx';
import { applyTurnEvent, emptyTurnView } from './turn-state.ts';

type Cursor = ChatHistoryPage['next'];
interface HistoryProps {
  client: ApiClient;
  chatId: string;
  scopes: readonly string[];
}

/** Reading history does not run tasks; a person can separately open an explicit research-draft action. */
export function ChatTurnHistory(props: HistoryProps): ReactNode {
  const t = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section className="chat-turn-history" aria-label={t('历史研究结果')}>
      <button
        type="button"
        data-feature-target="history"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? t('收起历史研究结果') : t('查看历史研究结果')}
      </button>
      <div id={id}>{open && <HistoryList {...props} />}</div>
    </section>
  );
}
function HistoryList({ client, chatId, scopes }: HistoryProps): ReactNode {
  const t = useI18n();
  const scopeKey = [...scopes].sort().join(',');
  const [page, setPage] = useState<ChatHistoryPage | null>(null);
  const [before, setBefore] = useState<Cursor>(null);
  const [previous, setPrevious] = useState<Cursor[]>([]);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<ChatHistoryItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setPage(null);
    setError(null);
    const query = new URLSearchParams({ limit: '20', allowedScopes: scopeKey });
    if (before) {
      query.set('beforeCreatedAt', before.createdAt);
      query.set('beforeId', before.turnId);
    }
    void client
      .get(
        `/api/chats/${encodeURIComponent(chatId)}/turns?${query}`,
        ChatHistoryPageSchema,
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
  }, [client, chatId, scopeKey, before, reload]);
  return (
    <div className="history-panel">
      <p className="fine-print">
        {t(
          '按创建时间从新到旧查看已保存轮次，包括当前轮次。仅回读记录；不会重新研究、启动策略或提交订单。跨浏览器登录需显式重新授权。',
        )}
      </p>
      <div className="actions">
        <button
          type="button"
          disabled={loading}
          onClick={() => {
            setSelected(null);
            setBefore(null);
            setPrevious([]);
            setReload((value) => value + 1);
          }}
        >
          {t('刷新历史列表')}
        </button>
        <button
          type="button"
          disabled={loading || previous.length === 0}
          onClick={() => {
            setSelected(null);
            setBefore(previous.at(-1) ?? null);
            setPrevious((value) => value.slice(0, -1));
          }}
        >
          {t('较新轮次')}
        </button>
        <span>{t('第 {page} 页', { page: previous.length + 1 })}</span>
        <button
          type="button"
          disabled={loading || !page?.next}
          onClick={() => {
            if (!page?.next) return;
            setSelected(null);
            setPrevious((value) => [...value, before]);
            setBefore(page.next);
          }}
        >
          {t('更早轮次')}
        </button>
      </div>
      {loading && <p role="status">{t('正在读取历史轮次…')}</p>}
      <ErrorNotice error={error} />
      {!loading && !error && page?.items.length === 0 && (
        <EmptyState title={t('暂无保存的任务轮次')}>
          {t('原生会话记录仍可从会话菜单导出；此列表只展示已有持久任务事件，不会自动重跑旧消息。')}
        </EmptyState>
      )}
      <ul className="history-turn-list">
        {page?.items.map((item) => (
          <li key={item.turnId}>
            <button
              type="button"
              disabled={loading}
              aria-pressed={selected?.turnId === item.turnId}
              data-history-turn={item.turnId}
              onClick={() => setSelected(item)}
            >
              <DisplayInstant value={item.createdAt} /> <TurnStatus value={item.status} />
              {item.needsReauthorization && <span>{t('· 需要重新授权')}</span>}
            </button>
          </li>
        ))}
      </ul>
      {selected && (
        <HistoricalTurn
          key={selected.turnId}
          client={client}
          chatId={chatId}
          scopes={scopes}
          entry={selected}
        />
      )}
    </div>
  );
}
function HistoricalTurn({
  client,
  chatId,
  scopes,
  entry,
}: HistoryProps & { entry: ChatHistoryItem }): ReactNode {
  const t = useI18n();
  const [job, setJob] = useState(entry);
  const [view, setView] = useState(emptyTurnView);
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [reload, setReload] = useState(0);
  const [authorizing, setAuthorizing] = useState(false);
  const reauthorize = useRef<AbortController | null>(null);
  const scopeKey = [...scopes].sort().join(',');
  const missingScopes = job.requiredScopes.filter((scope) => !scopes.includes(scope));
  const terminal = ['COMPLETED', 'FAILED', 'CANCELLED'].includes(job.status);
  const mayRead = terminal && !job.needsReauthorization && missingScopes.length === 0;
  useEffect(() => () => reauthorize.current?.abort(), []);
  useEffect(() => {
    setView(emptyTurnView());
    setComplete(false);
    setError(null);
    if (!mayRead) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let accepted = emptyTurnView();
    setLoading(true);
    void client
      .events(
        `/api/chats/${encodeURIComponent(chatId)}/turns/${encodeURIComponent(job.turnId)}/events?after=0&allowedScopes=${encodeURIComponent(scopeKey)}`,
        (event) => {
          if (!controller.signal.aborted) {
            accepted = applyTurnEvent(accepted, event, chatId, job.turnId);
            setView(accepted);
          }
        },
        controller.signal,
      )
      .then(() => {
        if (!controller.signal.aborted) setComplete(true);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [client, chatId, job.turnId, mayRead, scopeKey, reload]);
  async function authorize(): Promise<void> {
    const controller = new AbortController();
    reauthorize.current?.abort();
    reauthorize.current = controller;
    setAuthorizing(true);
    setError(null);
    try {
      const next = await client.write(
        `/api/chats/${encodeURIComponent(chatId)}/turns/${encodeURIComponent(job.turnId)}/recover`,
        { expectedRevision: job.revision, allowedScopes: [...scopes] },
        ChatJobMetadataSchema,
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setJob({ ...job, ...next, needsReauthorization: false });
      setReload((value) => value + 1);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setAuthorizing(false);
    }
  }
  return (
    <section className="historical-turn" aria-label={t('选定历史轮次')}>
      <h3>
        {t('历史轮次 ·')}
        <DisplayInstant value={job.createdAt} />
      </h3>
      <p>
        {t('保存状态：')}
        <TurnStatus value={job.status} />
        {t('。历史订单卡仅是当时的观察，最新状态请到收件箱查询。')}
      </p>
      <TurnDiagnostics job={mayRead ? job : { ...job, traceId: undefined }} />
      <TurnFailure code={job.failureCode} />
      {!terminal && (
        <p className="notice">
          {t('该轮仍在排队或运行。请从当前任务区观察、取消或恢复；历史浏览不会接管运行中的任务。')}
        </p>
      )}
      {missingScopes.length > 0 && (
        <p className="notice">
          {t('请先在本轮权限中允许：')}
          {missingScopes.join('、')}
          {t('。历史结果尚未读取。')}
        </p>
      )}
      {terminal && missingScopes.length === 0 && (
        <div className="actions">
          <button type="button" disabled={loading || authorizing} onClick={() => void authorize()}>
            {t('重新授权读取此轮结果')}
          </button>
          <span className="fine-print">{t('只更新此轮读取身份，不重发消息或任务。')}</span>
        </div>
      )}
      {(loading || authorizing) && <p role="status">{t('正在读取已保存的历史结果…')}</p>}
      <ErrorNotice error={error} />
      {mayRead && <HistoryRecovery mode={view.historyRecovery} />}
      {error != null && (
        <p className="fine-print">{t('此次读取未完整结束；已显示卡片可能不是此轮全部结果。')}</p>
      )}
      {mayRead && (
        <TurnResults
          results={view.results}
          unavailable={view.unavailableResults}
          client={client}
          scopes={scopes}
        />
      )}
      {complete && view.results.length === 0 && view.unavailableResults.length === 0 && (
        <p>
          {view.historyRecovery === 'PARTIAL'
            ? t('可用快照中没有任务卡片；不能据此判断该轮没有执行任务，请核对原生记录。')
            : t('该轮没有可展示的交易任务结果；文字记录和原生 JSONL 仍保留。')}
        </p>
      )}
    </section>
  );
}
