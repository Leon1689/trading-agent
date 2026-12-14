import { turnConstraints, requireHistoryScopes } from './chat-context.ts';
import { chatReadScopes } from '../../domain/src/chat-jobs.ts';
import type { ChatJobStatus, PublicChatJob } from '../../domain/src/chat-jobs.ts';
import type { BusinessEvent } from '../../domain/src/events.ts';
import { projectChatTaskResult } from '../../contracts/src/chat-task-results.ts';
import { checkpointEvent, checkpointEnvelope } from './chat-checkpoint.ts';
import { isTerminalChatJob, projectChatEvent, publicChatJob } from '../../domain/src/chat-jobs.ts';
import type {
  ChatJobContext,
  ChatJobHistoryInput,
  ChatJobInput,
  ChatJobPorts,
  ChatJobRecord,
  ChatJobEventType,
} from '../../domain/src/chat-jobs.ts';

/** Durable commands and event reads are separate: reconnecting can never invoke the model. */
export class ChatJobService {
  private readonly ports: ChatJobPorts;
  constructor(ports: ChatJobPorts) {
    this.ports = ports;
  }
  private owned(chatId: string, turnId: string, context: ChatJobContext): ChatJobRecord {
    context.signal?.throwIfAborted();
    const row = this.ports.jobs.require(turnId);
    if (
      row.selectedAccountId !== context.selectedAccountId ||
      row.chatId !== chatId ||
      row.ownerSessionHash !== this.ports.sessionHash(context.humanSessionId)
    )
      throw this.ports.fail('TURN_NOT_FOUND', '当前会话身份不能访问此轮任务。', 404);
    return row;
  }
  private diagnosticAccess(row: ChatJobRecord, context: ChatJobContext): boolean {
    return (
      row.selectedAccountId === context.selectedAccountId &&
      row.ownerSessionHash === this.ports.sessionHash(context.humanSessionId) &&
      context.allowedScopes !== undefined &&
      chatReadScopes(row).every((scope) => context.allowedScopes?.includes(scope))
    );
  }
  private emit(
    row: ChatJobRecord,
    type: ChatJobEventType,
    payload: Record<string, unknown>,
  ): ChatJobRecord {
    const event = this.ports.events.append(row, type, payload);
    return this.ports.jobs.save(
      row.id,
      { ...row, lastEventId: event.sequence, checkpoint: checkpointEvent(row, event) },
      row.revision,
    );
  }
  private current(turnId: string): ChatJobRecord {
    const row = this.ports.jobs.require(turnId);
    if (row.status !== 'RUNNING' || row.leaseUntil <= this.ports.now())
      throw this.ports.fail('TURN_SUPERSEDED', '该轮任务已取消、失效或结束。', 409);
    return row;
  }
  start(chatId: string, input: ChatJobInput, context: ChatJobContext): PublicChatJob {
    context.signal?.throwIfAborted();
    if (!this.ports.settings.enabled)
      throw this.ports.fail('PI_UNCONFIGURED', '尚未配置可用的对话模型。', 503);
    const originalScopes = [
      ...new Set(input.allowedScopes ?? ['market', 'compute', 'predict']),
    ].sort();
    if ((input.selection?.accountId ?? undefined) !== context.selectedAccountId)
      throw this.ports.fail('ACCOUNT_SELECTION_CHANGED', '账户上下文已变更。', 409);
    const normalized = { ...input, allowedScopes: originalScopes };
    const inputHash = this.ports.inputHash(normalized);
    const id = this.ports.requestKey(context.humanSessionId, chatId, input.requestId);
    const start = this.ports.transaction(() => {
      const previous = this.ports.jobs.get(id);
      if (previous) {
        this.owned(chatId, id, context);
        if (previous.inputHash !== inputHash)
          throw this.ports.fail('REQUEST_CONFLICT', '同一请求编号不能用于另一条消息。', 409);
        return { row: previous, created: false };
      }
      const chat = this.ports.conversations.require(chatId);
      if (chat.deleted || chat.archived)
        throw this.ports.fail('CHAT_UNAVAILABLE', '请先恢复此会话。', 409);
      if (chat.status === 'RUNNING' || this.ports.jobs.activeForChat(chatId))
        throw this.ports.fail('CHAT_BUSY', '会话已有排队或运行中的任务；过期任务须显式恢复。', 409);
      turnConstraints(chat, input, originalScopes, this.ports.fail);
      requireHistoryScopes(chat, originalScopes, this.ports.fail);
      const row = this.ports.jobs.save(
        id,
        {
          chatId,
          ...(context.selectedAccountId ? { selectedAccountId: context.selectedAccountId } : {}),
          requestId: input.requestId,
          ownerSessionHash: this.ports.sessionHash(context.humanSessionId),
          inputHash,
          status: 'QUEUED',
          originalScopes,
          correlationId: context.traceId,
          createdAt: new Date(this.ports.now()).toISOString(),
          leaseUntil: this.ports.now() + this.ports.settings.timeoutMs + 10_000,
          lastEventId: 0,
          failureCode: null,
        },
        0,
      );
      return {
        row: this.emit(row, 'chat.turn.queued', {
          status: 'QUEUED',
          message: input.message,
          attachmentNames: (input.attachments ?? []).map((attachment) => attachment.name),
        }),
        created: true,
      };
    });
    if (start.created)
      this.ports.worker.start(
        id,
        (signal) =>
          this.execute(
            id,
            chatId,
            normalized,
            context.selectionSignal ? AbortSignal.any([signal, context.selectionSignal]) : signal,
          ),
        this.ports.settings.timeoutMs,
      );
    return publicChatJob(start.row, true);
  }
  private async execute(
    id: string,
    chatId: string,
    input: ChatJobInput,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      const started = this.ports.transaction(() => {
        const queued = this.ports.jobs.require(id);
        if (queued.status !== 'QUEUED') return false;
        signal.throwIfAborted();
        const running = this.ports.jobs.save(id, { ...queued, status: 'RUNNING' }, queued.revision);
        this.emit(running, 'chat.turn.running', { status: 'RUNNING' });
        return true;
      });
      if (!started) return;
      const { requestId: _requestId, ...turn } = input;
      const result = await this.ports.run({ id: chatId, ...turn }, signal, {
        traceId: this.current(id).correlationId,
        assertCurrent: () => {
          signal.throwIfAborted();
          this.current(id);
        },
        onEvent: (raw) => {
          signal.throwIfAborted();
          const event = projectChatEvent(raw);
          if (!event) return;
          const taskResult = projectChatTaskResult(raw);
          this.ports.transaction(() => {
            const current = this.emit(this.current(id), event.type, event.payload);
            if (taskResult) this.emit(current, taskResult.type, taskResult.payload);
          });
        },
      });
      signal.throwIfAborted();
      this.ports.transaction(() => {
        let current = this.current(id);
        const index = result.messages.length - 1;
        const message = result.messages[index];
        current = this.emit(current, 'chat.message.snapshot', {
          chatRevision: result.revision,
          messageIndex: index,
          text: message?.role === 'assistant' ? message.content : '',
        });
        current = this.ports.jobs.save(
          id,
          { ...current, status: 'COMPLETED', leaseUntil: 0 },
          current.revision,
        );
        this.emit(current, 'chat.turn.completed', { chatRevision: result.revision });
      });
    } catch (error) {
      this.ports.transaction(() => {
        const current = this.ports.jobs.require(id);
        if (isTerminalChatJob(current.status)) return;
        const failureCode = this.ports.failureCode(error);
        const failed = this.ports.jobs.save(
          id,
          { ...current, status: 'FAILED', leaseUntil: 0, failureCode },
          current.revision,
        );
        this.emit(failed, 'chat.turn.failed', {
          code: failureCode,
          message: '本轮未完成；请查看会话状态后决定是否重新提问。',
        });
      });
    }
  }
  read(
    input: { chatId: string; turnId: string; after: number; limit: number },
    context: ChatJobContext,
  ): {
    events: BusinessEvent[];
    status: ChatJobStatus;
    lastEventId: number;
    hasMore: boolean;
    resumed: boolean;
  } {
    return this.ports.transaction(() => {
      const row = this.owned(input.chatId, input.turnId, context);
      if (
        !context.allowedScopes ||
        chatReadScopes(row).some((scope) => !context.allowedScopes?.includes(scope))
      )
        throw this.ports.fail('SCOPE_DENIED', '本轮事件含已撤销或尚未允许的数据范围。', 403);
      if (input.after > row.lastEventId)
        throw this.ports.fail('CURSOR_AHEAD', '事件游标超过此轮已提交的位置。', 409);
      if (input.after < row.lastEventId && !row.checkpoint) {
        // Old records have no retained event count. Preserve available observations, never infer completeness.
        let projection = { ...row, lastEventId: 0 };
        let cursor = 0;
        for (let page = 0; page < 25; page++) {
          const retained = this.ports.events.read({
            after: cursor,
            chatId: row.chatId,
            taskId: row.id,
            limit: 200,
            allowedScopes: context.allowedScopes,
          });
          for (const event of retained) {
            projection = {
              ...projection,
              checkpoint: checkpointEvent(projection, event),
              lastEventId: event.sequence,
            };
            cursor = event.sequence;
          }
          if (retained.length < 200 || cursor >= row.lastEventId) break;
        }
        if (!projection.checkpoint)
          throw this.ports.fail(
            'TURN_HISTORY_UNAVAILABLE',
            '旧轮次事件已不可用且没有恢复快照；不会自动重跑，请核对原生记录。',
            409,
          );
        projection = {
          ...row,
          checkpoint: { ...projection.checkpoint, throughSequence: row.lastEventId, partial: true },
        };
        return {
          events: [checkpointEnvelope(projection)],
          status: row.status,
          lastEventId: row.lastEventId,
          hasMore: false,
          resumed: true,
        };
      }
      if (
        input.after < row.lastEventId &&
        row.checkpoint &&
        ((row.checkpoint.baseSequence > 0 && input.after < row.checkpoint.baseSequence) ||
          this.ports.events.countSince(row.chatId, row.id, row.checkpoint.baseSequence) !==
            row.checkpoint.eventCount)
      ) {
        return {
          events: [checkpointEnvelope(row)],
          status: row.status,
          lastEventId: row.lastEventId,
          hasMore: false,
          resumed: true,
        };
      }
      const events = this.ports.events.read({
        after: input.after,
        chatId: row.chatId,
        taskId: row.id,
        limit: input.limit,
        allowedScopes: context.allowedScopes,
      });
      context.signal?.throwIfAborted();
      if (!events.length && input.after < row.lastEventId)
        throw this.ports.fail(
          'TURN_HISTORY_UNAVAILABLE',
          '旧轮次事件已不可用且没有恢复快照；不会自动重跑，请核对原生记录。',
          409,
        );
      return {
        events,
        status: row.status,
        lastEventId: row.lastEventId,
        hasMore:
          events.length === input.limit &&
          (events.at(-1)?.sequence ?? input.after) < row.lastEventId,
        resumed: true,
      };
    });
  }
  cancel(input: { chatId: string; turnId: string }, context: ChatJobContext): PublicChatJob {
    const row = this.ports.transaction(() => {
      const current = this.owned(input.chatId, input.turnId, context);
      if (isTerminalChatJob(current.status)) return current;
      const cancelled = this.ports.jobs.save(
        current.id,
        { ...current, status: 'CANCELLED', leaseUntil: 0, failureCode: 'USER_CANCELLED' },
        current.revision,
      );
      return this.emit(cancelled, 'chat.turn.cancelled', { code: 'USER_CANCELLED' });
    });
    this.ports.worker.cancel(row.id);
    return publicChatJob(row, this.diagnosticAccess(row, context));
  }
  history(input: ChatJobHistoryInput, context: ChatJobContext): ChatHistoryPage {
    context.signal?.throwIfAborted();
    this.ports.conversations.require(input.chatId);
    const rows = this.ports.jobs.historyForChat({ ...input, limit: input.limit + 1 });
    if (rows.some((row) => row.selectedAccountId !== context.selectedAccountId))
      throw this.ports.fail('CHAT_ACCOUNT_CHANGED', '请切回原账户范围查看。', 409);
    const ownerHash = this.ports.sessionHash(context.humanSessionId);
    if (rows.some((row) => row.chatId !== input.chatId))
      throw this.ports.fail('CHAT_HISTORY_INVALID', '历史任务记录归属不一致。', 500);
    const items = rows.slice(0, input.limit).map((row) => ({
      ...publicChatJob(row, this.diagnosticAccess(row, context)),
      createdAt: row.createdAt,
      requiredScopes: chatReadScopes(row),
      needsReauthorization: row.ownerSessionHash !== ownerHash,
    }));
    const last = items.at(-1);
    context.signal?.throwIfAborted();
    return {
      items,
      next:
        rows.length > input.limit && last
          ? { createdAt: last.createdAt, turnId: last.turnId }
          : null,
    };
  }
  currentJob(chatId: string, context: ChatJobContext): PublicChatJob | null {
    context.signal?.throwIfAborted();
    this.ports.conversations.require(chatId);
    const row = this.ports.jobs.latestForChat(chatId);
    return row && row.selectedAccountId === context.selectedAccountId
      ? publicChatJob(row, this.diagnosticAccess(row, context))
      : null;
  }
  recover(
    input: { chatId: string; turnId: string; expectedRevision: number },
    context: ChatJobContext,
  ): PublicChatJob {
    context.signal?.throwIfAborted();
    const row = this.ports.transaction(() => {
      const current = this.ports.jobs.require(input.turnId);
      if (
        current.selectedAccountId !== context.selectedAccountId ||
        current.chatId !== input.chatId
      )
        throw this.ports.fail('TURN_NOT_FOUND', '任务不属于此会话。', 404);
      if (current.revision !== input.expectedRevision)
        throw this.ports.fail('VERSION_CONFLICT', '任务版本已改变，请刷新后恢复。', 409);
      if (
        !context.allowedScopes ||
        chatReadScopes(current).some((scope) => !context.allowedScopes?.includes(scope))
      )
        throw this.ports.fail('SCOPE_DENIED', '恢复读取前须重新允许此轮原有的数据范围。', 403);
      if (isTerminalChatJob(current.status)) {
        const nextSessionHash = this.ports.sessionHash(context.humanSessionId);
        if (nextSessionHash === current.ownerSessionHash) return current;
        const rebound = this.ports.jobs.save(
          current.id,
          { ...current, ownerSessionHash: nextSessionHash },
          current.revision,
        );
        this.ports.audit.recovered({
          turnId: current.id,
          previousSessionHash: current.ownerSessionHash,
          nextSessionHash,
        });
        return rebound;
      }
      if (current.leaseUntil > this.ports.now())
        throw this.ports.fail('TURN_ACTIVE', '任务租约尚未到期；可使用明确取消。', 409);
      const chat = this.ports.conversations.require(current.chatId);
      if (
        !this.ports.worker.active(current.id) &&
        chat.status === 'RUNNING' &&
        (chat.runExpiresAt ?? Infinity) <= this.ports.now()
      )
        this.ports.conversations.recover({ id: chat.id, revision: chat.revision });
      const failed = this.ports.jobs.save(
        current.id,
        {
          ...current,
          ownerSessionHash: this.ports.sessionHash(context.humanSessionId),
          status: 'FAILED',
          leaseUntil: 0,
          failureCode: 'INTERRUPTED',
        },
        current.revision,
      );
      this.ports.audit.recovered({
        turnId: current.id,
        previousSessionHash: current.ownerSessionHash,
        nextSessionHash: this.ports.sessionHash(context.humanSessionId),
      });
      return this.emit(failed, 'chat.turn.failed', {
        code: 'INTERRUPTED',
        message: '过期任务已恢复为中断状态；没有重新发送用户消息。',
      });
    });
    this.ports.worker.cancel(row.id);
    return publicChatJob(row, this.diagnosticAccess(row, context));
  }
  close(): Promise<void> | null {
    return this.ports.worker.stop();
  }
}

export type ChatHistoryPage = {
  items: Array<
    PublicChatJob & { createdAt: string; requiredScopes: string[]; needsReauthorization: boolean }
  >;
  next: { createdAt: string; turnId: string } | null;
};
