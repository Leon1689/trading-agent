import { CostForDiscussion } from '../positions/StockCostWorkspace.tsx';
import {
  DiscussionTitle,
  DiscussionPrompts,
  ModelLabel,
  EvidenceLabel,
  type ChatModel,
} from './Discussion.tsx';
import type { PersonalRecordRemoval } from '../../../../../packages/contracts/src/personal-records.ts';
import { SecurityNavigation, type SecuritySelection } from './research/security-navigation.ts';
import { researchReadKey } from './research-permissions.ts';
import { useI18n } from '../../shared/i18n.tsx';
import { PredictionEvidence } from './research/PredictionEvidence.tsx';
import { ToolActivity } from '../../shared/ToolActivity.tsx';
import { TurnDiagnostics } from './TurnDiagnostics.tsx';
import {
  PredictionNavigationProvider,
  PredictionFocusPanel,
} from './research/PredictionNavigation.tsx';
import { MarketOpportunities } from './MarketOpportunities.tsx';
import { MarketOverview } from './MarketOverview.tsx';
import { VoiceInput } from '../voice/VoiceInput.tsx';
import { appendDictation } from '../voice/dictation.ts';
import { TurnStatus } from './TurnStatus.tsx';
import { FilingReply } from './FilingReply.tsx';
import { ResearchMemory, PreferenceSelection } from './ResearchMemory.tsx';
import { TurnFailure } from './TurnFailure.tsx';
import { QuestionPresets } from './QuestionPresets.tsx';
import { appendQuestionPreset } from './question-presets.ts';
import { ResearchWorkspace } from './ResearchWorkspace.tsx';
import { TurnResults } from './TurnResults.tsx';
import { HistoryRecovery } from './HistoryRecovery.tsx';
import { ChatTurnHistory } from './ChatTurnHistory.tsx';
import {
  ChatConstraints,
  ConstraintChange,
  constraintReceipts,
  ConstraintReceipt,
  contextForChat,
  canPin,
  missingHistoryLabels,
} from './ChatConstraints.tsx';
import type { Choice } from './ChatConstraints.tsx';
import { useChatDraft } from './chat-drafts.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { z } from 'zod';
import type { ApiClient } from '../../shared/api.ts';
import { ChatSchema, ChatsSchema } from '../../shared/models.ts';
import type { Chat } from '../../shared/models.ts';
import { ErrorNotice, Status } from '../../shared/ui.tsx';
import { JsonObjectSchema } from '../../../../../packages/contracts/src/api.ts';
import { downloadFile } from '../../shared/download.ts';
import { appendImages, chatTurnBody } from './image-attachments.ts';
import type { ChatImage } from './image-attachments.ts';
import { documents, display } from '../../shared/models.ts';
import { MessageActions } from './MessageActions.tsx';
import { ConversationActions } from './ConversationActions.tsx';
import { useChatTurn } from './useChatTurn.ts';
import { observedInventory } from './turn-state.ts';
import type { SearchHit } from '../../app/UnifiedSearch.tsx';

export function ChatFeature({
  client,
  accountId,
  model,
  selectionRevision,
  onOrder,
  searchTarget,
  removedRecord,
}: {
  client: ApiClient;
  model?: ChatModel;
  accountId: string;
  selectionRevision: number;
  onOrder: () => void;
  searchTarget?: SearchHit | null;
  removedRecord?: PersonalRecordRemoval | null;
}): ReactNode {
  const t = useI18n();
  const scopeOptions: readonly [string, string][] = [
    ['market', t('市场数据')],
    ['compute', t('确定性计算')],
    ['predict', t('预测研究')],
    ['portfolio', t('私人研究与策略')],
    ['researchWrite', t('研究写入（报告、策略与回测）')],
    ['ledger', t('策略账本')],
    ['broker', t('券商只读')],
    ['trade', t('订单拟定/查询')],
    ['files', t('导入资料')],
    ['localRead', t('本地文件读取')],
    ['localWrite', t('本地文件修改')],
    ['shell', 'Shell'],
    ['resources', t('原生资源')],
  ];

  // Keep only presentation choices when remounting the research subtree for a new grant.
  // Sensitive results and outstanding requests still belong to the original dataBinding.
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [researchOpen, setResearchOpen] = useState(!model?.enabled);
  const [scopes, setScopes] = useState<string[]>(['market', 'compute', 'predict']);
  const [chats, setChats] = useState<Chat[]>([]);
  const [chat, setChat] = useState<Chat | null>(null);
  const [query, setQuery] = useState('');
  const [message, setMessage, writeDraft] = useChatDraft(chat?.id ?? null);
  const context = contextForChat(chat, accountId);
  const receipts = constraintReceipts(chat?.messages ?? [], accountId, scopes.includes('broker'));
  const missingHistory = missingHistoryLabels(chat?.historyScopes, scopes, scopeOptions);
  const [decision, setDecision] = useState<{ binding: string; value: Choice } | null>(null);
  const memoryBinding = JSON.stringify([chat?.id ?? null, accountId, [...scopes].sort()]);
  const dataBinding = JSON.stringify([chat?.id ?? null, accountId, researchReadKey(scopes)]);
  const [security, setSecurity] = useState<SecuritySelection | null>(null);
  const activeSecurity = security?.binding === dataBinding && !chat?.deleted ? security : null;
  if (security && !activeSecurity) setSecurity(null);
  const [memoryConsent, setMemoryConsent] = useState<{ binding: string; revision: number } | null>(
    null,
  );
  // Drop the choice synchronously: revoking then regranting a scope must never restore consent.
  if (memoryConsent !== null && memoryConsent.binding !== memoryBinding) setMemoryConsent(null);
  const memoryRevision = memoryConsent?.binding === memoryBinding ? memoryConsent.revision : null;
  const selectMemory = useCallback(
    (revision: number | null) => {
      setMemoryConsent(revision === null ? null : { binding: memoryBinding, revision });
    },
    [memoryBinding],
  );
  const [starting, setStarting] = useState(false);
  const activeChatId = useRef<string | null>(null);
  const switchingTicket = useRef(0);
  const [switching, setSwitching] = useState(false);
  const updateChat = useCallback((updated: Chat) => {
    if (activeChatId.current !== updated.id) return;
    setChat((previous) =>
      previous?.id === updated.id && previous.revision > updated.revision ? previous : updated,
    );
    setChats((current) => current.map((item) => (item.id === updated.id ? updated : item)));
  }, []);
  const turn = useChatTurn(client, chat?.id, scopes, updateChat);
  const busy = switching || starting || turn.running;
  const intro = !chat?.messages.length && !turn.running;
  const timeline = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const area = timeline.current;
    if (area && chat?.messages.length) {
      const latest = area.querySelector('.message:last-of-type');
      area.scrollTop =
        latest && latest.clientHeight > area.clientHeight
          ? Math.max(
              0,
              area.scrollTop +
                latest.getBoundingClientRect().top -
                area.getBoundingClientRect().top,
            )
          : area.scrollHeight;
    }
  }, [chat?.id, chat?.messages.length]);
  const compose = (text: string): void => {
    const value = message.trim() ? message + '\n\n' + text : text;
    if (value.length > 20000) {
      setError(new Error(t('对话草稿过长，请先缩短已有问题。')));
      return;
    }
    setMessage(value);
    document.getElementById('message')?.focus();
  };
  const inventory = turn.view.toolNames ? observedInventory(turn.view.toolNames) : null;
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [archived, setArchived] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [images, setImages] = useState<ChatImage[]>([]);
  const [dictating, setDictating] = useState(false);
  const [readingImages, setReadingImages] = useState(false);
  const canRemember = canPin(message, images.length > 0 || !!activeSecurity?.attachment);
  const decisionKey = JSON.stringify([memoryBinding, chat?.revision, message, canRemember]);
  if (decision && decision.binding !== decisionKey) setDecision(null);
  const choice = decision?.binding === decisionKey ? decision.value : '';
  const resetForChat = useCallback((): void => {
    setMemoryConsent(null);
    setDecision(null);
    setSecurity(null);
    setImages([]);
    setScopes(['market', 'compute', 'predict']);
  }, []);
  const activeRequest = useRef<AbortController | null>(null);

  const removedChat = removedRecord?.kind === 'CHAT' ? removedRecord.id : null;
  const [libraryRevision, setLibraryRevision] = useState(0);
  useEffect(() => {
    if (!removedRecord) return;
    if (removedRecord.kind !== 'CHAT') {
      setLibraryRevision((value) => value + 1);
      return;
    }
    writeDraft(removedRecord.id, '');
    if (activeChatId.current === removedRecord.id) {
      ++switchingTicket.current;
      setSwitching(false);
      activeRequest.current?.abort();
      activeChatId.current = null;
      setChat(null);
      resetForChat();
    }
    setChats((rows) => rows.filter((row) => row.id !== removedRecord.id));
  }, [removedRecord, resetForChat, writeDraft]);
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const data = await client.get(
        `/api/workspace/chats/search?query=${encodeURIComponent(query)}&includeArchived=${archived}&includeDeleted=${deleted}`,
        z.object({ items: ChatsSchema }),
        signal,
      );
      if (!signal?.aborted) setChats(data.items.filter((row) => row.id !== removedChat));
    },
    [client, query, archived, deleted, removedChat],
  );
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal)
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);
  useEffect(
    () => () => {
      activeRequest.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (!searchTarget) return;
    if (searchTarget.kind !== 'CHAT') return;
    const controller = new AbortController();
    const ticket = ++switchingTicket.current;
    setSwitching(true);
    if (activeChatId.current !== searchTarget.id) {
      resetForChat();
      setChat(null);
      activeRequest.current?.abort();
    }
    activeChatId.current = searchTarget.id;
    void client
      .get(`/api/chats/${encodeURIComponent(searchTarget.id)}`, ChatSchema, controller.signal)
      .then((value) => {
        if (
          !controller.signal.aborted &&
          activeChatId.current === value.id &&
          ticket === switchingTicket.current
        )
          setChat(value);
      })
      .catch((failure) => {
        if (!controller.signal.aborted && ticket === switchingTicket.current) {
          activeChatId.current = null;
          setChat(null);
          setError(failure);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted && ticket === switchingTicket.current) setSwitching(false);
      });
    return () => {
      controller.abort();
      if (ticket === switchingTicket.current) setSwitching(false);
    };
  }, [client, searchTarget, resetForChat]);

  async function create(forSend = false): Promise<Chat> {
    const ticket = ++switchingTicket.current;
    setSwitching(true);
    try {
      const value = await client.write(
        '/api/chats',
        {
          title: forSend
            ? [
                /财报|年报|季报|財報|年報|季報|earnings|10-[kq]/i.test(message)
                  ? t('财报分析')
                  : /期权|期權|options?|权利金|權利金/i.test(message)
                    ? t('期权讨论')
                    : /披露|情报|情報|公告|disclosure/i.test(message)
                      ? t('公司情报')
                      : t('研究会话'),
                new Date().toLocaleString(undefined, {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              ].join(' · ')
            : t('新的研究会话'),
          selection: { accountId: accountId || null, revision: selectionRevision },
        },
        ChatSchema,
      );
      if (ticket !== switchingTicket.current) return value;
      if (!forSend) resetForChat();
      else if (!chat && message) {
        writeDraft(value.id, message);
        setMessage('');
      }
      setChat(value);
      activeChatId.current = value.id;
      await load();
      return value;
    } finally {
      if (ticket === switchingTicket.current) setSwitching(false);
    }
  }
  async function select(id: string): Promise<void> {
    const ticket = ++switchingTicket.current;
    setSwitching(true);
    try {
      activeRequest.current?.abort();
      if (activeChatId.current !== id) {
        resetForChat();
        setChat(null);
      }
      activeChatId.current = id;
      setError(null);
      const value = await client.get(`/api/chats/${encodeURIComponent(id)}`, ChatSchema);
      if (activeChatId.current === id && ticket === switchingTicket.current) setChat(value);
    } catch (error) {
      if (ticket === switchingTicket.current) {
        activeChatId.current = null;
        setChat(null);
        throw error;
      }
    } finally {
      if (ticket === switchingTicket.current) setSwitching(false);
    }
  }
  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (
      dictating ||
      !message.trim() ||
      busy ||
      readingImages ||
      context.mismatch ||
      missingHistory.length > 0
    )
      return;
    setError(null);
    setStarting(true);
    setDecision(null);
    const controller = new AbortController();
    activeRequest.current = controller;
    try {
      const question = activeSecurity?.attachment
        ? activeSecurity.attachment + '\n\n' + message
        : message;
      if (question.length > 20000) throw new Error(t('对话草稿过长，请先缩短已有问题。'));
      const input = chatTurnBody(question, scopes, images);
      // A failed or interrupted send may already have reached the server. Consume consent before transport.
      setMemoryConsent(null);
      const current = chat ?? (await create(true));
      if (controller.signal.aborted || activeChatId.current !== current.id) return;
      activeChatId.current = current.id;
      await turn.begin(current.id, {
        ...input,
        ...(memoryRevision !== null ? { memoryRevision } : {}),
        selection: { accountId: accountId || null, revision: selectionRevision },
        expectedChatRevision: current.revision,
        ...(choice ? { constraint: choice } : {}),
      });
      writeDraft(current.id, '');
      if (controller.signal.aborted || activeChatId.current !== current.id) return;
      setSecurity(null);
      setImages([]);
      await load();
    } catch (failure) {
      if (!(failure instanceof Error && failure.name === 'AbortError')) setError(failure);
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setStarting(false);
      }
    }
  }
  async function attach(files: readonly File[]): Promise<void> {
    if (busy || readingImages) return;
    setReadingImages(true);
    setError(null);
    try {
      const key = activeChatId.current;
      const next = await appendImages(images, files);
      if (activeChatId.current === key) setImages(next);
    } catch (failure) {
      setError(failure);
    } finally {
      setReadingImages(false);
    }
  }
  async function cancel(): Promise<void> {
    try {
      await turn.cancel();
    } catch (failure) {
      setError(failure);
    }
  }
  async function rename(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!chat) return;
    try {
      const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
      updateChat(
        await client.write(
          `/api/chats/${encodeURIComponent(chat.id)}`,
          { revision: chat.revision, title },
          ChatSchema,
          'PATCH',
        ),
      );
      await load();
    } catch (failure) {
      setError(failure);
    }
  }
  async function updateFlags(change: { pinned?: boolean; archived?: boolean }): Promise<void> {
    if (!chat) return;
    const value = await client.write(
      `/api/chats/${encodeURIComponent(chat.id)}`,
      { revision: chat.revision, ...change },
      ChatSchema,
      'PATCH',
    );
    updateChat(value);
    await load();
  }
  async function exportChat(): Promise<void> {
    if (!chat) return;
    const value = await client.write(
      `/api/chats/${encodeURIComponent(chat.id)}/export`,
      {},
      JsonObjectSchema,
    );
    if (typeof value.name !== 'string' || typeof value.content !== 'string')
      throw new Error(t('导出记录未返回有效文本。'));
    downloadFile({ name: value.name, content: value.content });
  }
  const guarded = (work: () => Promise<unknown>): void => {
    void work().catch(setError);
  };
  async function changed(value: Chat): Promise<void> {
    if ((chat?.id ?? null) !== activeChatId.current) return;
    setChat(value);
    activeChatId.current = value.id;
    if (chat?.id !== value.id) resetForChat();
    if (chat?.id !== value.id && typeof value.draft === 'string') writeDraft(value.id, value.draft);
    await load();
  }
  return (
    <PredictionNavigationProvider
      key={dataBinding}
      client={client}
      scopes={scopes}
      chatId={chat?.id}
      disabled={busy || readingImages || chat?.deleted === true}
      onCompose={(text) => {
        const next = message.trim() ? `${message}\n\n${text}` : text;
        if (next.length > 20000) throw new Error(t('对话草稿过长，请先缩短已有问题。'));
        setMessage(next);
        document.getElementById('message')?.focus();
      }}
    >
      <SecurityNavigation.Provider
        value={{
          client,
          chatId: chat?.id,
          binding: dataBinding,
          costSelection: { accountId, selectionRevision },
          allowed: scopes.includes('market') && scopes.includes('compute'),
          disabled: busy || readingImages || chat?.deleted === true,
          selection: activeSecurity,
          select: setSecurity,
        }}
      >
        <div className="chat-layout">
          <aside className="conversation-list" aria-label={t('研究会话')}>
            <div className="section-heading">
              <h2>{t('研究会话')}</h2>
              <button type="button" disabled={busy} onClick={() => guarded(create)}>
                {t('＋ 新建')}
              </button>
            </div>
            <label className="search-label">
              {t('搜索会话')}
              <input
                data-feature-target="conversations"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('按标题查找')}
              />
            </label>
            <details className="history-filters">
              <summary>{t('历史与筛选')}</summary>
              <label className="check">
                <input
                  type="checkbox"
                  checked={deleted}
                  onChange={(event) => setDeleted(event.target.checked)}
                />
                {t('包含回收站会话')}
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={archived}
                  onChange={(event) => setArchived(event.target.checked)}
                />
                {t('包含已归档会话')}
              </label>
            </details>
            {loading && <p role="status">{t('正在读取会话…')}</p>}
            {!loading && !chats.length && <p className="muted">{t('暂无匹配的会话。')}</p>}
            {chats.map((item) => (
              <button
                type="button"
                key={item.id}
                className={`chat-link ${item.id === chat?.id ? 'active' : ''}`}
                disabled={busy}
                onClick={() => guarded(() => select(item.id))}
              >
                <span>{item.title}</span>
                {item.deleted === true && <small>{t('回收站')}</small>}
                <Status value={item.status} />
              </button>
            ))}
          </aside>
          <section
            className={'conversation-main ' + (intro ? 'intro' : 'in-discussion')}
            aria-labelledby="conversation-title"
          >
            {!chat && <DiscussionTitle model={model} />}
            <div className="section-heading conversation-title-row">
              {chat && <h2 id="conversation-title">{chat.title}</h2>}
              {chat && (
                <details className="rename" key={`${chat.id}-${chat.title}`}>
                  <summary data-feature-target="rename">{t('重命名')}</summary>
                  <form
                    onSubmit={(event) => {
                      void rename(event);
                    }}
                  >
                    <label>
                      {t('会话名称')}
                      <input name="title" defaultValue={chat.title} required maxLength={200} />
                    </label>
                    <button type="submit">{t('保存名称')}</button>
                  </form>
                </details>
              )}
            </div>
            <div ref={timeline} className="messages" aria-live="polite" aria-busy={busy}>
              {chat?.messages.map((item, index) => (
                <article className={`message message-${item.role}`} key={`${chat.id}-${index}`}>
                  <strong className="accessible-label">
                    {item.role === 'user' ? t('你') : 'trading agent'}
                  </strong>
                  {item.role === 'assistant' &&
                    chat.messages[index - 1]?.role === 'user' &&
                    /(?:\b(?:Kalshi|Polymarket|research_prediction)\b|预测市场|預測市場|预测事件|預測事件|prediction market)/i.test(
                      chat.messages[index - 1]?.content ?? '',
                    ) && (
                      <p className="fine-print prediction-commentary">
                        {t('模型研究观点，平台事实请对照本轮任务中的结算依据。')}
                      </p>
                    )}
                  {item.role === 'assistant' &&
                    item.predictionEvidence !== undefined &&
                    item.predictionEvidence !== 'UNAVAILABLE' && (
                      <PredictionEvidence value={item.predictionEvidence} answer={item.content} />
                    )}
                  {item.role === 'assistant' && item.predictionEvidence === 'UNAVAILABLE' && (
                    <p role="alert" className="notice prediction-unverified">
                      {t(
                        '本轮没有取得与指定市场匹配的公开规则。回答中的价格、日期和条件尚未核实，请勿据此判断结算结果。',
                      )}
                    </p>
                  )}
                  {item.role === 'assistant' && chat.messages[index - 1]?.role === 'user' ? (
                    <FilingReply
                      question={chat.messages[index - 1]?.content ?? ''}
                      previousQuestion={
                        chat.messages[index - 2]?.role === 'assistant' &&
                        chat.messages[index - 3]?.role === 'user'
                          ? chat.messages[index - 3]?.content
                          : undefined
                      }
                      answer={item.content}
                    />
                  ) : (
                    <p>{item.content}</p>
                  )}
                  <ConstraintReceipt record={receipts.get(index)} />
                  {item.constraint && (
                    <p className="fine-print">
                      {item.constraint === 'PIN' ? t('已固定这条提问的原文') : t('已解除研究约束')}
                    </p>
                  )}
                  {typeof item.memoryRevision === 'number' && (
                    <p className="fine-print">
                      {t('此消息明确使用偏好库版本')}
                      {item.memoryRevision}
                      {t('；当前库修改不会改写这条历史。')}
                    </p>
                  )}
                  {documents(item.attachments).length > 0 && (
                    <ul className="message-attachments" aria-label={t('此消息已发送的图片')}>
                      {documents(item.attachments).map((attachment, imageIndex) => (
                        <li key={imageIndex}>
                          {t('图片：')}
                          {display(attachment.name)} · {display(attachment.mimeType)}
                        </li>
                      ))}
                    </ul>
                  )}
                  <MessageActions
                    contextKey={memoryBinding}
                    client={client}
                    chat={chat}
                    index={index}
                    disabled={busy || chat.deleted === true}
                    onFork={changed}
                  />
                </article>
              ))}
              {busy && (
                <p role="status" className="working">
                  {t('正在研究；随时可以停止本轮请求。')}
                </p>
              )}
            </div>
            <ErrorNotice error={error} />
            <ErrorNotice error={turn.error} />
            {turn.job && (
              <section className="turn-status" aria-label={t('本轮任务与事件')}>
                <ToolActivity
                  running={turn.running}
                  steps={turn.view.tools.map((tool) => ({
                    task: tool.name,
                    state:
                      tool.status === '已完成'
                        ? 'DONE'
                        : tool.status === '失败'
                          ? 'FAILED'
                          : tool.status === '运行中'
                            ? 'STARTED'
                            : 'UNKNOWN',
                  }))}
                />
                {turn.view.text && turn.running && (
                  <article className="message message-assistant">
                    <strong>{t('trading agent · 生成中')}</strong>
                    <p>{turn.view.text}</p>
                  </article>
                )}
                <TurnFailure code={turn.display?.failureCode ?? turn.job.failureCode} />
                {!turn.running && turn.view.results.length > 0 && (
                  <CostForDiscussion
                    client={client}
                    accountId={accountId}
                    selectionRevision={selectionRevision}
                    results={turn.view.results}
                  />
                )}
                {turn.view.results.length > 0 && (
                  <div className="turn-receipt">
                    <EvidenceLabel results={turn.view.results} />
                    {turn.view.results.some(
                      (row) =>
                        row.result.task === 'draft_order' && row.result.data?.activity === 'DRAFT',
                    ) && (
                      <button type="button" onClick={onOrder}>
                        {t('核对交易草案')}
                      </button>
                    )}
                  </div>
                )}
                {(turn.view.results.length > 0 || turn.view.unavailableResults.length > 0) && (
                  <details
                    className="turn-evidence"
                    open={
                      turn.view.unavailableResults.length > 0 ||
                      turn.view.results.some((row) => row.result.task === 'draft_order')
                        ? true
                        : undefined
                    }
                  >
                    <summary>
                      {t('查看本轮来源与数据')} · {turn.view.results.length}
                    </summary>
                    <TurnResults
                      key={turn.job.turnId}
                      results={turn.view.results}
                      unavailable={turn.view.unavailableResults}
                      scopes={scopes}
                      client={client}
                    />
                  </details>
                )}
                <details className="run-details">
                  <summary>
                    {t('运行记录')} · <TurnStatus value={turn.display?.status ?? turn.job.status} />
                  </summary>
                  <div className="section-heading">
                    <strong>
                      {t('本轮任务')}
                      <TurnStatus value={turn.display?.status ?? turn.job.status} />
                    </strong>
                    <span className="muted">
                      {t('事件游标')}
                      {turn.view.cursor} · {turn.connected ? t('读取中') : t('连接已结束')}
                    </span>
                  </div>
                  <TurnDiagnostics job={turn.job} />
                  <HistoryRecovery mode={turn.view.historyRecovery} />
                  {inventory ? (
                    <details>
                      <summary>
                        {t('本轮实际工具：交易任务')}
                        {inventory.trading.length} {t('+ 其他原生/扩展能力')}{' '}
                        {inventory.additional.length} = {turn.view.toolNames?.length}
                      </summary>
                      <p>
                        {t('交易任务：')}
                        {inventory.trading.join('、') || t('无')}
                      </p>
                      <p>
                        {t('其他已注册能力：')}
                        {inventory.additional.join('、') || t('无')}
                      </p>
                      <p className="fine-print">
                        {t('来自本轮原生会话的真实注册名称；没有推断 MCP 来源或数量。')}
                      </p>
                    </details>
                  ) : (
                    <p className="fine-print">
                      {t('交易任务预算固定10项；本轮尚未收到实际工具清单，原生/扩展数量未知。')}
                    </p>
                  )}
                  <div className="actions">
                    <button type="button" onClick={turn.reconnect}>
                      {t('继续读取已有事件')}
                    </button>
                    {turn.running && (
                      <button type="button" onClick={() => guarded(turn.cancel)}>
                        {t('停止本轮任务')}
                      </button>
                    )}
                    {!turn.running && (
                      <button type="button" onClick={() => guarded(turn.recover)}>
                        {t('重新授权读取历史事件')}
                      </button>
                    )}
                    {turn.running && turn.job.leaseUntil <= Date.now() && (
                      <button type="button" onClick={() => guarded(turn.recover)}>
                        {t('接管已中断任务并标记失败')}
                      </button>
                    )}
                  </div>
                  <p className="fine-print">
                    {t(
                      '重连只读取已保存事件。停止研究不会撤销已提交的券商订单；接管也不会重发问题或订单。',
                    )}
                  </p>
                </details>
              </section>
            )}

            <DiscussionPrompts
              intro={intro}
              disabled={busy || readingImages || chat?.deleted === true}
              results={turn.view.results}
              compose={compose}
            />
            <div className="chat-entry">
              <div className="input-preferences">
                <details
                  className="permissions"
                  open={permissionsOpen}
                  onToggle={(e) => setPermissionsOpen(e.currentTarget.open)}
                >
                  <summary>
                    {t('本轮权限 · 已选择')}
                    {scopes.length} {t('项')}
                  </summary>
                  <p className="fine-print">
                    {t(
                      '每项单独授权；这里不授予下单确认。已有私人历史仍需要相应权限，本地文件/Shell还需独立沙箱配置。',
                    )}
                  </p>
                  <div className="scope-grid">
                    {scopeOptions.map(([scope, label]) => (
                      <label className="check" key={scope}>
                        <input
                          type="checkbox"
                          checked={scopes.includes(scope)}
                          onChange={(event) => {
                            const checked = event.currentTarget.checked;
                            setPermissionsOpen(true);
                            setScopes((current) =>
                              checked
                                ? [...current, scope]
                                : current.filter((value) => value !== scope),
                            );
                          }}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </details>
                {missingHistory.length > 0 && (
                  <p role="status" className="notice chat-history-grants">
                    {t(
                      '要继续使用本会话的私人历史，请在本轮权限中重新选择 {scopes}，也可以新建会话。',
                      { scopes: missingHistory.join(' · ') },
                    )}
                  </p>
                )}
                <ChatConstraints
                  context={context}
                  value={choice}
                  onChange={(value) => setDecision(value ? { binding: decisionKey, value } : null)}
                  disabled={busy || readingImages || chat?.deleted === true}
                  available={canRemember}
                  broker={scopes.includes('broker')}
                />
                <PredictionFocusPanel />
              </div>
              <form
                className="composer"
                onSubmit={(event) => {
                  void send(event);
                }}
              >
                {memoryRevision !== null && (
                  <PreferenceSelection
                    revision={memoryRevision}
                    onRemove={() => selectMemory(null)}
                  />
                )}
                {activeSecurity?.attachment && (
                  <aside className="review-attachment">
                    <strong>
                      {activeSecurity.symbol} · {t('追问附带资料')}
                    </strong>
                    <details>
                      <summary>
                        {activeSecurity.kind === 'filings' ? t('财报研究资料') : t('个股研究资料')}
                      </summary>
                      <pre>{activeSecurity.attachment}</pre>
                    </details>
                    <p className="fine-print">
                      {t('请填写问题后发送。切换证券或筛选条件将移除所附资料。')}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setSecurity({ ...activeSecurity, attachment: null })}
                    >
                      {activeSecurity.kind === 'filings' ? t('移除财报资料') : t('移除个股资料')}
                    </button>
                  </aside>
                )}
                <ConstraintChange value={choice} remove={() => setDecision(null)} />
                <div className="question-field">
                  <label htmlFor="message">
                    <span className="accessible-label">{t('你的问题')}</span>
                    <textarea
                      rows={intro ? 3 : 2}
                      onKeyDown={(event) => {
                        if (
                          event.key === 'Enter' &&
                          !event.shiftKey &&
                          !event.ctrlKey &&
                          !event.altKey &&
                          !event.metaKey &&
                          !event.nativeEvent.isComposing &&
                          event.keyCode !== 229 &&
                          !event.repeat &&
                          message.trim() &&
                          !busy &&
                          !readingImages &&
                          !dictating &&
                          !missingHistory.length &&
                          !context.mismatch &&
                          !chat?.deleted
                        ) {
                          event.preventDefault();
                          event.currentTarget.form?.requestSubmit();
                        }
                      }}
                      id="message"
                      data-feature-target="message"
                      value={message}
                      onChange={(event) => setMessage(event.target.value)}
                      onPaste={(event) => {
                        const pasted = Array.from(event.clipboardData.files).filter((file) =>
                          file.type.startsWith('image/'),
                        );
                        if (pasted.length) {
                          event.preventDefault();
                          void attach(pasted);
                        }
                      }}
                      maxLength={20000}
                      required
                      placeholder={intro ? t('问点什么…') : t('继续追问，或说说你的想法…')}
                    />
                  </label>
                </div>
                <div className="chat-controls">
                  <details className="chat-attach">
                    <summary>{t('附件与图片')}</summary>
                    <label>
                      {t('附上图片（也可在输入框粘贴截图）')}
                      <input
                        type="file"
                        data-feature-target="attachment"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        multiple
                        disabled={busy || readingImages}
                        onChange={(event) => {
                          const files = Array.from(event.currentTarget.files ?? []);
                          event.currentTarget.value = '';
                          void attach(files);
                        }}
                      />
                    </label>
                    <p className="fine-print">
                      {t(
                        '发送前仍须单独允许“导入资料”，且当前模型必须支持图片。最多4张；图片不会写入浏览器持久存储。GIF原图直接交给模型，不保证逐帧解析动画；PDF请通过下方资料库导入并选择供本次研究，文档内容不授予工具权限。',
                      )}
                    </p>
                  </details>
                </div>
                {readingImages && <p role="status">{t('正在读取所选图片…')}</p>}
                {images.length > 0 && (
                  <ul className="pending-images" aria-label={t('本轮待发送图片')}>
                    {images.map((image, index) => (
                      <li key={`${image.name}-${index}`}>
                        <span>
                          {image.name} · {Math.ceil((image.dataBase64.length * 3) / 4 / 1024)} KiB
                        </span>
                        <button
                          type="button"
                          disabled={busy || readingImages}
                          onClick={() =>
                            setImages((current) =>
                              current.filter((_, imageIndex) => imageIndex !== index),
                            )
                          }
                        >
                          {t('移除图片')}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="actions composer-send" data-listening={dictating}>
                  <ModelLabel model={model} />
                  <span className="enter-tip">{t('按 Enter 发送，Shift + Enter 换行')}</span>
                  <VoiceInput
                    key={memoryBinding}
                    onActive={setDictating}
                    disabled={busy || readingImages || context.mismatch || chat?.deleted === true}
                    onAccept={(text) => setMessage(appendDictation(message, text))}
                  />
                  {turn.running ? (
                    <button
                      type="button"
                      onClick={() => {
                        void cancel();
                      }}
                    >
                      {t('停止本轮')}
                    </button>
                  ) : (
                    <button
                      className="primary send-action"
                      type="submit"
                      title={t('发送问题 ↗')}
                      disabled={
                        !message.trim() ||
                        context.mismatch ||
                        missingHistory.length > 0 ||
                        switching ||
                        starting ||
                        dictating ||
                        readingImages ||
                        chat?.deleted === true
                      }
                    >
                      <span className="accessible-label">{t('发送问题 ↗')}</span>
                      <svg
                        viewBox="0 0 24 24"
                        width="22"
                        height="22"
                        aria-hidden="true"
                        stroke="currentColor"
                        strokeWidth="2"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 20V4M5 11l7-7 7 7" />
                      </svg>
                    </button>
                  )}
                </div>
              </form>
              <div className="composer-note">
                {model?.model === 'deepseek-flash' && (
                  <span>{t('向 DeepSeek 提问会发送本轮内容和获准的上下文。')}</span>
                )}
                <span>{t('文字“我确认”不会提交订单')}</span>
              </div>
            </div>

            {chat && (
              <details className="conversation-utilities">
                <summary>{t('会话管理与研究偏好')}</summary>
                {chat && (
                  <ChatTurnHistory
                    key={JSON.stringify(['history', chat.id, accountId, [...scopes].sort()])}
                    client={client}
                    chatId={chat.id}
                    scopes={scopes}
                  />
                )}
                {chat && (
                  <ResearchMemory
                    key={'memory:' + memoryBinding}
                    client={client}
                    allowed={scopes.includes('portfolio')}
                    busy={busy}
                    selectedRevision={memoryRevision}
                    onSelect={selectMemory}
                  />
                )}
                {chat && (
                  <ConversationActions
                    key={'conversation:' + memoryBinding}
                    client={client}
                    chat={chat}
                    disabled={busy}
                    onChange={changed}
                  />
                )}
                {chat && (
                  <div className="actions">
                    <button
                      type="button"
                      disabled={busy}
                      data-feature-target="pin"
                      onClick={() => guarded(() => updateFlags({ pinned: !chat.pinned }))}
                    >
                      {chat.pinned ? t('取消置顶') : t('置顶会话')}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => guarded(() => updateFlags({ archived: !chat.archived }))}
                    >
                      {chat.archived ? t('恢复到会话列表') : t('归档会话')}
                    </button>
                    <button type="button" disabled={busy} onClick={() => guarded(exportChat)}>
                      {t('导出会话 Markdown')}
                    </button>
                  </div>
                )}
              </details>
            )}
            <details
              className="research-tools"
              open={researchOpen || searchTarget?.kind === 'STRATEGY'}
              onToggle={(e) => setResearchOpen(e.currentTarget.open)}
            >
              <summary>{t('更多研究工具')}</summary>
              <QuestionPresets
                draftPresent={Boolean(message.trim())}
                disabled={busy || readingImages || chat?.deleted === true}
                onSelect={(preset) => {
                  try {
                    setMessage(
                      appendQuestionPreset(message, preset, accountId, {
                        accountContext: t(
                          '当前界面所选账户是 {account}；先核对权限和数据，不自动切换账户。',
                          { account: JSON.stringify(accountId) },
                        ),
                        tooLong: t('加入问题后超过20000字，请先缩短已有草稿。'),
                      }),
                    );
                    setError(null);
                    document.getElementById('message')?.focus();
                    return true;
                  } catch (failure) {
                    setError(failure);
                    return false;
                  }
                }}
              />
              <MarketOverview
                client={client}
                scopes={scopes}
                chatId={chat?.id}
                disabled={busy || readingImages || chat?.deleted === true}
              />
              <MarketOpportunities
                key={chat?.id ?? 'home'}
                client={client}
                scopes={scopes}
                chatId={chat?.id}
                disabled={busy || readingImages || chat?.deleted === true}
                onResearch={(prompt) => {
                  setMessage((current) => (current.trim() ? `${current}\n\n${prompt}` : prompt));
                  document.getElementById('message')?.focus();
                }}
              />
              <ResearchWorkspace
                key={dataBinding + String(libraryRevision)}
                selectionRevision={selectionRevision}
                client={client}
                accountId={accountId}
                chatId={chat?.id}
                recentQuestion={
                  missingHistory.length || chat?.deleted
                    ? undefined
                    : chat?.messages.findLast((m) => m.role === 'user')?.content
                }
                refreshKey={String(chat?.revision ?? 0) + ':' + (turn.job?.status ?? '')}
                scopes={scopes}
                searchTarget={searchTarget}
                onOrder={onOrder}
              />
            </details>
          </section>
        </div>
      </SecurityNavigation.Provider>
    </PredictionNavigationProvider>
  );
}
