import { projectChatEvent } from '../../domain/src/chat-jobs.ts';
import { directRequest } from '../../contracts/src/language.ts';
import { requestedOrderStatus } from './order-question.ts';
import { checkedOrderAnswer } from './order-answer.ts';
import { predictionEvidence } from './prediction-request.ts';
import { strategyDialogue } from './strategy-dialogue.ts';
import { turnConstraints, requireHistoryScopes } from './chat-context.ts';
import { bindNativeUser, privateChatScopes, publicChat } from '../../domain/src/chat-turn.ts';
import type {
  ChatTurnDependencies,
  ChatTurnObserver,
  ChatTurnInput,
  ImportedChatAttachment,
} from '../../domain/src/chat-turn.ts';
import type {
  ConversationMessage,
  PublicConversation,
} from '../../domain/src/personal-workspace.ts';

function attachmentSummary(attachment: ImportedChatAttachment): Record<string, unknown> {
  const { content: _content, dataBase64: _data, parsed: _parsed, ...summary } = attachment;
  return summary;
}

/** Give the native runtime time to persist its abort transcript, then fence an uncooperative host runner. */
function settledTurn<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      signal.removeEventListener('abort', aborted);
    };
    const aborted = (): void => {
      timer ??= setTimeout(() => {
        cleanup();
        reject(signal.reason ?? new DOMException('Turn cancelled.', 'AbortError'));
      }, 100);
    };
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted();
    work.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

/** One conversation turn; native model execution and task registration remain injected capabilities. */
export class ChatTurnService {
  private readonly dependencies: ChatTurnDependencies;

  constructor(dependencies: ChatTurnDependencies) {
    this.dependencies = dependencies;
  }

  async send(
    input: ChatTurnInput,
    signal?: AbortSignal,
    observer?: ChatTurnObserver,
  ): Promise<PublicConversation> {
    const { records, active, settings, fail } = this.dependencies;
    if (!settings.enabled)
      throw fail(
        'PI_UNCONFIGURED',
        'Pi尚未配置模型；本地计算、账本和已配置数据工具仍可直接使用。',
        503,
      );
    if (active.has(input.id)) throw fail('CHAT_BUSY', '此会话已有回答进行中。', 409);
    signal?.throwIfAborted();
    observer?.assertCurrent();
    const scopes = input.allowedScopes ?? ['market', 'compute', 'predict'];
    if (input.attachments?.length && !scopes.includes('files')) {
      throw fail(
        'ATTACHMENT_SCOPE_REQUIRED',
        '发送图片需明确允许已导入资料；该授权也将记入会话历史。',
        403,
      );
    }
    if (input.memoryRevision !== undefined && !scopes.includes('portfolio'))
      throw fail(
        'MEMORY_SCOPE_REQUIRED',
        '使用偏好需要单独允许私人研究与策略；本次尚未发送模型。',
        403,
      );
    if (input.memoryRevision !== undefined && !this.dependencies.memory)
      throw fail('MEMORY_UNAVAILABLE', '偏好服务不可用；本次尚未发送模型。', 503);
    const initial = records.require(input.id);
    if (initial.deleted) throw fail('CHAT_DELETED', '会话在回收站，请先恢复。', 409);
    if (initial.status === 'RUNNING')
      throw fail('CHAT_BUSY', '会话在另一个实例运行或上次异常中断；超时后可手动恢复。', 409);
    const researchConstraint = turnConstraints(initial, input, scopes, fail);
    const historyScopes = requireHistoryScopes(initial, scopes, fail);
    const memoryContext =
      input.memoryRevision !== undefined
        ? this.dependencies.memory?.forTurn(input.memoryRevision)
        : undefined;
    const responseLanguage = this.dependencies.responseLanguage?.();
    const lookup = input.attachments?.length ? null : requestedOrderStatus(input.message);
    const dialogue = strategyDialogue(
      input.message,
      initial.messages,
      scopes,
      Boolean(input.attachments?.length),
    );
    const privateScopes: readonly string[] = privateChatScopes;
    const nextHistoryScopes = [
      ...new Set([...historyScopes, ...scopes.filter((scope) => privateScopes.includes(scope))]),
    ].sort();
    active.add(input.id);
    try {
      if (initial.archived) throw fail('CHAT_ARCHIVED', '请先恢复已归档会话。', 409);
      if (input.attachments?.length && !settings.supportsImages)
        throw fail('IMAGES_UNSUPPORTED', '当前模型未确认支持图片。');
      const attachments = (input.attachments ?? []).map((item) =>
        this.dependencies.attachments.import(item),
      );
      const user: ConversationMessage = {
        role: 'user',
        ...(input.selection ? { selection: input.selection } : {}),
        ...(input.constraint ? { constraint: input.constraint } : {}),
        ...(responseLanguage ? { responseLanguage } : {}),
        content: input.message,
        createdAt: new Date(this.dependencies.now()).toISOString(),
        allowedScopes: scopes,
        ...(memoryContext
          ? {
              memoryRevision: memoryContext.revision,
              memoryReferences: memoryContext.entries.map((entry) => ({
                id: entry.id,
                version: entry.version,
              })),
            }
          : {}),
        attachments: attachments.map(attachmentSummary),
      };
      const runId = this.dependencies.newId();
      const traceId = observer?.traceId ?? runId;
      records.save(
        initial.id,
        {
          ...initial,
          status: 'RUNNING',
          runId,
          runExpiresAt: this.dependencies.now() + settings.timeoutMs + 10_000,
          messages: [...initial.messages, user],
          historyScopes: nextHistoryScopes,
          historyScopesPolicy: 'CONSERVATIVE_GRANTED_PRIVATE_SCOPES',
          lastError: null,
        },
        initial.revision,
      );
      const assertCurrent = (): void => {
        signal?.throwIfAborted();
        observer?.assertCurrent();
        const current = records.require(initial.id);
        if (current.status !== 'RUNNING' || current.runId !== runId) {
          throw fail('RUN_SUPERSEDED', '本轮会话已被恢复或替换，旧结果未写入。', 409);
        }
      };
      const events: unknown[] = [];
      try {
        const result = await settledTurn(
          this.dependencies.runner.run({
            chatId: initial.id,
            traceId,
            runId,
            scopes,
            memoryContext,
            ...(input.selection?.accountId ? { selectedAccountId: input.selection.accountId } : {}),
            ...(researchConstraint ? { researchConstraint } : {}),
            ...(dialogue ? { strategyDialogue: dialogue } : {}),
            responseLanguage,
            messages: initial.piMessages,
            message: input.message,
            attachments,
            signal,
            assertCurrent,
            onEvent: (event) => {
              assertCurrent();
              // Native text can contradict a receipt. Only the checked final snapshot is shown for a single lookup.
              if (!lookup || projectChatEvent(event)?.type !== 'chat.turn.delta')
                observer?.onEvent(event);
              events.push(event);
              this.dependencies.audit.append({
                operation: 'pi.event',
                chatId: initial.id,
                runId,
                traceId,
                event,
              });
            },
          }),
          signal,
        );
        signal?.throwIfAborted();
        assertCurrent();
        const current = records.require(initial.id);
        const evidence = predictionEvidence(input.message, result.messages);
        const answer: ConversationMessage = {
          ...(evidence ? { predictionEvidence: evidence } : {}),
          role: 'assistant',
          content: lookup
            ? checkedOrderAnswer(lookup, events, {
                allowed: scopes.includes('trade'),
                selectedAccountId: input.selection?.accountId,
                language: directRequest(input.message) ?? responseLanguage ?? 'zh',
              })
            : result.answer,
          createdAt: new Date(this.dependencies.now()).toISOString(),
          usage: result.usage,
        };
        return publicChat(
          records.save(
            initial.id,
            {
              ...current,
              status: 'IDLE',
              draft: null,
              nativeSession: result.nativeSession ?? null,
              messages: [...bindNativeUser(current.messages, result.nativeSession), answer],
              piMessages: result.messages,
              events: [...initial.events, ...events],
            },
            current.revision,
          ),
        );
      } catch (error) {
        const current = records.require(initial.id);
        if (current.runId === runId && current.status === 'RUNNING') {
          const recovery = this.dependencies.recovery(error);
          records.save(
            current.id,
            {
              ...current,
              status: 'FAILED',
              lastError: this.dependencies.failure(error),
              nativeSession: recovery.nativeSession ?? current.nativeSession ?? null,
              messages: bindNativeUser(current.messages, recovery.nativeSession),
              piMessages: recovery.messages ?? current.piMessages,
              events: [...initial.events, ...events],
            },
            current.revision,
          );
        }
        throw error;
      }
    } finally {
      active.delete(input.id);
    }
  }
}
