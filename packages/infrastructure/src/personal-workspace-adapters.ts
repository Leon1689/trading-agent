import type { PublicConversation } from '../../domain/src/personal-workspace.ts';
import { randomUUID } from 'node:crypto';
import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { z } from 'zod';
import {
  ConversationService,
  InboxService,
  PreferencesService,
} from '../../application/src/personal-workspace.ts';
import {
  conversationCreateSchema,
  conversationIdSchema,
  conversationQuerySchema,
  conversationUpdateSchema,
  inboxQuerySchema,
  preferencesInputSchema,
  recordRevisionSchema,
} from '../../contracts/src/personal-workspace.ts';
import type {
  ConversationRecord,
  NotificationRecord,
  Preferences,
  WorkspaceErrorFactory,
} from '../../domain/src/personal-workspace.ts';

export interface PersonalWorkspaceStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number; offset: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  searchChats(input: object): { items: unknown[] };
}

const metadata = { id: z.string(), revision: z.number().int().positive() };
const conversationSchema = z
  .object({
    ...metadata,
    title: z.string(),
    pinned: z.boolean(),
    archived: z.boolean(),
    boundAccountId: accountIdSchema.nullable().optional(),
    messages: z.array(z.object({ role: z.string(), content: z.string() }).passthrough()),
    piMessages: z.array(z.unknown()),
    events: z.array(z.unknown()),
    status: z.enum(['IDLE', 'RUNNING', 'FAILED']),
    runExpiresAt: z.number().finite().optional(),
  })
  .passthrough();
const notificationSchema = z
  .object({
    ...metadata,
    read: z.boolean(),
    requiredScopes: z.array(z.string()).optional(),
  })
  .passthrough();
const preferencesSchema = z
  .object({
    ...metadata,
    language: z.enum(['zh', 'zh-TW', 'en']),
    timezone: z.string(),
  })
  .passthrough();

/** No schema rewrite: passthrough retains old metadata while native JSONL remains untouched. */
export function createPersonalWorkspace(input: {
  store: PersonalWorkspaceStore;
  now(): number;
  isActive(id: string): boolean;
  listLimit: number;
  createError: WorkspaceErrorFactory;
}): PersonalWorkspaceAdapters {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, record = false): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.createError(
        record ? 'WORKSPACE_RECORD_INVALID' : 'INVALID_INPUT',
        record ? '工作区持久记录结构无效；请核对原数据。' : '工作区参数格式无效。',
        record ? 500 : 400,
      );
    return result.data;
  };
  const conversation = (value: unknown): ConversationRecord =>
    parse(conversationSchema, value, true);
  const notification = (value: unknown): NotificationRecord =>
    parse(notificationSchema, value, true);
  const preferences = (value: unknown): Preferences => parse(preferencesSchema, value, true);
  const conversations = new ConversationService({
    records: {
      require: (id) => conversation(input.store.require('chat', id)),
      save: (id, value, revision) => conversation(input.store.put('chat', id, value, revision)),
      search: (query) => input.store.searchChats(query).items.map(conversation),
    },
    now: input.now,
    newId: randomUUID,
    isActive: input.isActive,
    listLimit: input.listLimit,
    createError: input.createError,
  });
  const inbox = new InboxService(
    {
      list: (query) => input.store.list('notification', query).map(notification),
      require: (id) => notification(input.store.require('notification', id)),
      save: (id, value, revision) =>
        notification(input.store.put('notification', id, value, revision)),
    },
    input.listLimit,
  );
  const display = new PreferencesService({
    get: () => {
      const value = input.store.get('settings', 'display');
      return value === null ? null : preferences(value);
    },
    save: (value, revision) => preferences(input.store.put('settings', 'display', value, revision)),
  });
  return {
    conversations: Object.freeze({
      create: (value: unknown = {}, account?: string | null) =>
        conversations.create({
          ...parse(conversationCreateSchema, value),
          boundAccountId: parse(accountIdSchema.nullable().optional(), account),
        }),
      list: (value: unknown = {}, account?: string | null) =>
        conversations.list({
          ...parse(conversationQuerySchema, value),
          selectedAccountId: parse(accountIdSchema.nullable().optional(), account),
        }),
      get: (id: unknown) => conversations.get(parse(conversationIdSchema, id)),
      update: (value: unknown) => conversations.update(parse(conversationUpdateSchema, value)),
      recover: (value: unknown) => conversations.recover(parse(recordRevisionSchema, value)),
    }),
    inbox: Object.freeze({
      list: (
        value: unknown = {},
        context: { actor: string; allowedScopes?: readonly string[] } = { actor: 'human' },
      ) => inbox.list(parse(inboxQuerySchema, value), context),
      markRead: (value: unknown) => inbox.markRead(parse(recordRevisionSchema, value)),
    }),
    preferences: Object.freeze({
      get: () => display.get(),
      update: (value: unknown) => display.update(parse(preferencesInputSchema, value)),
    }),
  };
}

export type PersonalWorkspaceAdapters = {
  conversations: Readonly<{
    create: (value?: unknown, account?: string | null) => ConversationRecord;
    list: (value?: unknown, account?: string | null) => Record<string, unknown>[];
    get: (id: unknown) => PublicConversation;
    update: (value: unknown) => PublicConversation;
    recover: (value: unknown) => PublicConversation;
  }>;
  inbox: Readonly<{
    list: (
      value?: unknown,
      context?: { actor: string; allowedScopes?: readonly string[] },
    ) => NotificationRecord[];
    markRead: (value: unknown) => NotificationRecord;
  }>;
  preferences: Readonly<{ get: () => Preferences; update: (value: unknown) => Preferences }>;
};
