import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { chatReadScopes } from '../../domain/src/chat-jobs.ts';
import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ChatJobService } from '../../application/src/chat-jobs.ts';
import {
  chatJobActionSchema,
  chatJobHistoryInputSchema,
  chatJobRecoverSchema,
  chatJobIdSchema,
  chatJobReadSchema,
  chatJobRecordSchema,
  chatJobStartSchema,
} from '../../contracts/src/chat-jobs.ts';
import { EventPayloadSchema } from '../../contracts/src/events.ts';
import { chatScopes } from '../../domain/src/chat-turn.ts';
import type { ChatTurnInput, ChatTurnObserver } from '../../domain/src/chat-turn.ts';
import type { ChatJobContext, ChatJobPorts, ChatJobRecord } from '../../domain/src/chat-jobs.ts';
import type { EventRepository } from '../../domain/src/events.ts';

export interface ChatJobStore {
  require(kind: string, id: string): unknown;
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  append(body: object): unknown;
}
const contextSchema = z.object({
  selectedAccountId: accountIdSchema.optional(),
  selectionSignal: z.instanceof(AbortSignal).optional(),
  humanSessionId: z.string().min(1).max(160),
  traceId: DiagnosticIdSchema,
  allowedScopes: z.array(z.enum(chatScopes)).max(chatScopes.length).optional(),
  signal: z.instanceof(AbortSignal).optional(),
});
const chatSchema = z.object({
  messages: z.array(
    z
      .object({
        role: z.string(),
        content: z.string(),
        allowedScopes: z.array(z.string()).optional(),
      })
      .passthrough(),
  ),
  historyScopes: z.array(z.string()).optional(),
  boundAccountId: accountIdSchema.nullable().optional(),
  id: z.string(),
  revision: z.number().int().positive(),
  status: z.string(),
  runExpiresAt: z.number().finite().optional(),
  deleted: z.boolean().optional(),
  archived: z.boolean(),
});
const outputSchema = z.object({
  revision: z.number().int().positive(),
  messages: z.array(z.object({ role: z.string(), content: z.string() })),
});
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
export function createChatJobs(input: {
  store: ChatJobStore;
  database: DatabaseSync;
  events: EventRepository;
  now(): number;
  settings: { enabled: boolean; timeoutMs: number; maxInputBytes: number };
  run(args: ChatTurnInput, signal: AbortSignal, observer: ChatTurnObserver): Promise<unknown>;
  recoverConversation(args: { id: string; revision: number }): unknown;
  fail: ChatJobPorts['fail'];
}): Readonly<ChatJobAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_INPUT'): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.fail(code, '对话任务输入或记录结构无效。', code === 'INVALID_INPUT' ? 400 : 500);
    return result.data;
  };
  const record = (value: unknown): ChatJobRecord =>
    parse(chatJobRecordSchema, value, 'CHAT_JOB_RECORD_INVALID');
  const controllers = new Map<string, AbortController>();
  const pending = new Map<string, Promise<void>>();
  let closed = false;
  const service = new ChatJobService({
    jobs: {
      get: (id) => {
        const value = input.store.get('chatJob', id);
        return value === null ? null : record(value);
      },
      require: (id) => record(input.store.require('chatJob', id)),
      save: (id, body, revision) => record(input.store.put('chatJob', id, body, revision)),
      latestForChat: (chatId) => {
        const row = input.database
          .prepare(
            "SELECT id FROM records WHERE kind='chatJob' AND json_extract(body,'$.chatId')=? ORDER BY json_extract(body,'$.createdAt') DESC,id DESC LIMIT 1",
          )
          .get(chatId);
        return row ? record(input.store.require('chatJob', String(row.id))) : null;
      },
      historyForChat: ({ chatId, limit, before }) => {
        const beforeClause = before
          ? " AND (json_extract(body,'$.createdAt') < ? OR (json_extract(body,'$.createdAt') = ? AND id < ?))"
          : '';
        const bindings = before
          ? [chatId, before.createdAt, before.createdAt, before.turnId, limit]
          : [chatId, limit];
        return input.database
          .prepare(
            "SELECT id FROM records WHERE kind='chatJob' AND json_extract(body,'$.chatId')=?" +
              beforeClause +
              " ORDER BY json_extract(body,'$.createdAt') DESC,id DESC LIMIT ?",
          )
          .all(...bindings)
          .map((row) => record(input.store.require('chatJob', String(row.id))));
      },
      activeForChat: (chatId) => {
        const row = input.database
          .prepare(
            "SELECT id FROM records WHERE kind='chatJob' AND json_extract(body,'$.chatId')=? AND json_extract(body,'$.status') IN ('QUEUED','RUNNING') ORDER BY updated_at DESC LIMIT 1",
          )
          .get(chatId);
        return row ? record(input.store.require('chatJob', String(row.id))) : null;
      },
    },
    events: {
      countSince: (chatId, taskId, after) => {
        const row = input.database
          .prepare(
            'SELECT COUNT(*) AS count FROM business_events WHERE chat_id=? AND task_id=? AND sequence>?',
          )
          .get(chatId, taskId, after);
        return z.number().int().nonnegative().parse(Number(row?.count));
      },
      append: (job, type, payload) =>
        input.events.append({
          taskId: job.id,
          chatId: job.chatId,
          entityId: job.id,
          entityVersion: job.revision,
          correlationId: job.correlationId,
          causationId: job.requestId,
          type,
          payload: parse(EventPayloadSchema, payload, 'CHAT_EVENT_INVALID'),
          requiredScopes: chatReadScopes(job),
        }),
      read: (query) => input.events.read(query).events,
    },
    conversations: {
      require: (id) => parse(chatSchema, input.store.require('chat', id), 'CHAT_RECORD_INVALID'),
      recover: input.recoverConversation,
    },
    run: async (args, signal, observer) =>
      parse(outputSchema, await input.run(args, signal, observer), 'CHAT_RESULT_INVALID'),
    worker: {
      start: (id, work, timeoutMs) => {
        if (closed) throw input.fail('CLOSING', '服务正在关闭。', 503);
        if (controllers.has(id)) throw input.fail('CHAT_BUSY', '任务已在当前进程运行。', 409);
        const controller = new AbortController();
        controllers.set(id, controller);
        const timer = setTimeout(
          () => controller.abort(new DOMException('Turn timed out.', 'TimeoutError')),
          timeoutMs,
        );
        const completion = Promise.resolve()
          .then(() => work(controller.signal))
          .catch(() => {
            // Database failure can prevent the terminal event. The persisted lease remains recoverable; no automatic replay.
            try {
              input.store.append({
                operation: 'chat.worker',
                status: 'ERROR',
                code: 'TURN_PERSISTENCE_FAILED',
                turnId: id,
              });
            } catch {
              /* Database may already be closed. */
            }
          })
          .finally(() => {
            clearTimeout(timer);
            controllers.delete(id);
            pending.delete(id);
          });
        pending.set(id, completion);
      },
      cancel: (id) => controllers.get(id)?.abort(new DOMException('Turn cancelled.', 'AbortError')),
      active: (id) => controllers.has(id),
      stop: () => {
        closed = true;
        for (const controller of controllers.values())
          controller.abort(new DOMException('Service stopping.', 'AbortError'));
        return pending.size ? Promise.all([...pending.values()]).then(() => undefined) : null;
      },
    },
    audit: {
      recovered: (value) => {
        input.store.append({
          operation: 'chat.job.recover',
          actor: 'human',
          status: 'OK',
          ...value,
        });
      },
    },
    sessionHash: (value) => createHash('sha256').update(value).digest('hex'),
    transaction: (work) => input.events.transaction(work),
    now: input.now,
    requestKey: (session, chat, request) =>
      createHash('sha256')
        .update(canonical([session, chat, request]))
        .digest('hex'),
    inputHash: (value) => createHash('sha256').update(canonical(value)).digest('hex'),
    failureCode: (error) =>
      error instanceof Error && error.name === 'TimeoutError'
        ? 'TURN_TIMEOUT'
        : error instanceof Error && error.name === 'AbortError'
          ? 'TURN_CANCELLED'
          : typeof error === 'object' &&
              error !== null &&
              'code' in error &&
              typeof error.code === 'string' &&
              /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code)
            ? error.code
            : 'TURN_FAILED',
    fail: input.fail,
    settings: input.settings,
  });
  const context = (value: ChatJobContext): ChatJobContext => parse(contextSchema, value);
  return Object.freeze({
    start: (chatId: unknown, args: unknown, value: ChatJobContext) => {
      if (closed) throw input.fail('CLOSING', '服务正在关闭。', 503);
      const parsed = parse(chatJobStartSchema, args);
      if (
        new TextEncoder().encode(JSON.stringify(parsed)).byteLength > input.settings.maxInputBytes
      )
        throw input.fail('CONTENT_TOO_LARGE', '对话任务输入超过大小限制。', 413);
      return service.start(parse(chatJobIdSchema, chatId), parsed, context(value));
    },
    read: (args: unknown, value: ChatJobContext) =>
      service.read(parse(chatJobReadSchema, args), context(value)),
    cancel: (args: unknown, value: ChatJobContext) =>
      service.cancel(parse(chatJobActionSchema, args), context(value)),
    history: (args: unknown, value: ChatJobContext) =>
      service.history(parse(chatJobHistoryInputSchema, args), context(value)),
    current: (chatId: unknown, value: ChatJobContext) =>
      service.currentJob(parse(chatJobIdSchema, chatId), context(value)),
    recover: (args: unknown, value: ChatJobContext) =>
      service.recover(parse(chatJobRecoverSchema, args), context(value)),
    close: () => service.close(),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface ChatJobAdapter {
  start(chatId: unknown, args: unknown, value: ChatJobContext): ReturnType<ChatJobService['start']>;
  read(args: unknown, value: ChatJobContext): ReturnType<ChatJobService['read']>;
  cancel(args: unknown, value: ChatJobContext): ReturnType<ChatJobService['cancel']>;
  history(args: unknown, value: ChatJobContext): ReturnType<ChatJobService['history']>;
  current(chatId: unknown, value: ChatJobContext): ReturnType<ChatJobService['currentJob']>;
  recover(args: unknown, value: ChatJobContext): ReturnType<ChatJobService['recover']>;
  close(): ReturnType<ChatJobService['close']>;
}
