import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import type { PublicConversation } from '../../domain/src/personal-workspace.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { ChatTurnService } from '../../application/src/chat-turn.ts';
import { chatTurnInputSchema } from '../../contracts/src/chat-turn.ts';
import type {
  ChatAttachmentInput,
  ChatTurnDependencies,
  ChatTurnObserver,
  ChatTurnRecord,
  ImportedChatAttachment,
  ModelTurnInput,
  TurnOutput,
  TurnRecovery,
} from '../../domain/src/chat-turn.ts';

const nativeMetadata = z
  .object({
    promptAppended: z.boolean().optional(),
    promptUserEntryId: z.string().nullable().optional(),
  })
  .passthrough();
const recordSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    title: z.string(),
    pinned: z.boolean(),
    archived: z.boolean(),
    deleted: z.boolean().optional(),
    boundAccountId: accountIdSchema.nullable().optional(),
    messages: z.array(
      z
        .object({
          role: z.string(),
          content: z.string(),
          allowedScopes: z.array(z.string()).optional(),
        })
        .passthrough(),
    ),
    piMessages: z.array(z.unknown()),
    events: z.array(z.unknown()),
    status: z.enum(['IDLE', 'RUNNING', 'FAILED']),
    runExpiresAt: z.number().finite().optional(),
    runId: z.string().optional(),
    historyScopes: z.array(z.string()).optional(),
    nativeSession: nativeMetadata.nullable().optional(),
  })
  .passthrough();
const attachmentSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    name: z.string(),
    mimeType: z.string(),
    dataBase64: z.string(),
  })
  .passthrough();
const outputSchema = z
  .object({
    answer: z.string(),
    messages: z.array(z.unknown()),
    usage: z.unknown().optional(),
    nativeSession: nativeMetadata.nullable().optional(),
  })
  .passthrough();

export interface ChatTurnStore {
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(event: object): void;
}

export function createChatTurnService(input: {
  memory?: ChatTurnDependencies['memory'];
  responseLanguage?: ChatTurnDependencies['responseLanguage'];
  store: ChatTurnStore;
  active: ChatTurnDependencies['active'];
  settings: ChatTurnDependencies['settings'];
  now(): number;
  run(input: ModelTurnInput): Promise<unknown>;
  importAttachment(input: ChatAttachmentInput): unknown;
  fail: ChatTurnDependencies['fail'];
  failure: ChatTurnDependencies['failure'];
}): Readonly<{
  send: (
    args: unknown,
    signal?: AbortSignal,
    observer?: ChatTurnObserver,
  ) => Promise<PublicConversation>;
}> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.fail(
        code,
        '会话输入、持久记录或模型返回结构无效。',
        code === 'INVALID_INPUT' ? 400 : 500,
      );
    return result.data;
  };
  const record = (value: unknown): ChatTurnRecord =>
    parse(recordSchema, value, 'CHAT_RECORD_INVALID');
  const recovery = (error: unknown): TurnRecovery => {
    if (typeof error !== 'object' || error === null) return {};
    const result: TurnRecovery = {};
    if ('messages' in error && Array.isArray(error.messages)) result.messages = error.messages;
    if ('nativeSession' in error) {
      const metadata = nativeMetadata.nullable().safeParse(error.nativeSession);
      if (metadata.success) result.nativeSession = metadata.data;
    }
    return result;
  };
  const service = new ChatTurnService({
    memory: input.memory,
    responseLanguage: input.responseLanguage,
    records: {
      require: (id) => record(input.store.require('chat', id)),
      save: (id, value, revision) => record(input.store.put('chat', id, value, revision)),
    },
    runner: {
      run: async (args) => {
        const raw = await input.run(args);
        const parsed: TurnOutput = parse(outputSchema, raw, 'MODEL_OUTPUT_INVALID');
        return parsed;
      },
    },
    attachments: {
      import: (args) => {
        const parsed: ImportedChatAttachment = parse(
          attachmentSchema,
          input.importAttachment(args),
          'ATTACHMENT_RECORD_INVALID',
        );
        return parsed;
      },
    },
    audit: { append: (event) => input.store.append(event) },
    active: input.active,
    settings: input.settings,
    now: input.now,
    newId: randomUUID,
    fail: input.fail,
    failure: input.failure,
    recovery,
  });
  return Object.freeze({
    send: (args: unknown, signal?: AbortSignal, observer?: ChatTurnObserver) => {
      if (observer?.traceId !== undefined)
        parse(DiagnosticIdSchema, observer.traceId, 'INVALID_INPUT');
      return service.send(parse(chatTurnInputSchema, args, 'INVALID_INPUT'), signal, observer);
    },
  });
}
