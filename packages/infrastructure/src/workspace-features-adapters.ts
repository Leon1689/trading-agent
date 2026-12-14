import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import {
  RequestCorrelationSchema,
  RunDiagnosticsSchema,
} from '../../contracts/src/run-diagnostics.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { accountIdSchema } from '../../contracts/src/account-id.ts';
import { z } from 'zod';
import { WorkspaceFeatureService } from '../../application/src/workspace-features.ts';
import {
  briefCreateSchema,
  briefUpdateSchema,
  profileUpdateSchema,
  shareCreateSchema,
  shareTokenSchema,
  workspaceForkSchema,
  workspaceRecordIdSchema,
  workspaceRevisionSchema,
  workspaceSearchSchema,
} from '../../contracts/src/workspace-features.ts';
import { createFileService } from './file-adapters.ts';
import type { FileLimits } from './file-adapters.ts';
import type {
  BriefRecord,
  ChatSearchResult,
  ProfileRecord,
  ShareRecord,
  WorkspaceChat,
  WorkspaceFeaturePorts,
} from '../../domain/src/workspace-features.ts';

export interface WorkspaceStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  searchChats(input: object): unknown;
  append(event: object): void;
  transaction<T>(work: () => T): T;
}
const meta = { id: z.string(), revision: z.number().int().positive() };
const chatSchema = z
  .object({
    ...meta,
    title: z.string(),
    pinned: z.boolean(),
    archived: z.boolean(),
    status: z.enum(['IDLE', 'RUNNING', 'FAILED']),
    deleted: z.boolean().optional(),
    boundAccountId: accountIdSchema.nullable().optional(),
    runId: z.string().optional(),
    runExpiresAt: z.number().finite().optional(),
    historyScopes: z.array(z.string()).optional(),
    nativeSession: z
      .object({
        promptAppended: z.boolean().optional(),
        promptUserEntryId: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    messages: z.array(
      z
        .object({
          role: z.string(),
          content: z.string(),
          allowedScopes: z.array(z.string()).optional(),
          nativeUserEntryId: z.string().optional(),
        })
        .passthrough(),
    ),
    piMessages: z.array(z.unknown()),
    events: z.array(z.unknown()),
  })
  .passthrough();
const searchResultSchema = z.object({
  items: z.array(chatSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  hasMore: z.boolean(),
});
const shareSchema = z
  .object({
    ...meta,
    title: z.string(),
    content: z.string(),
    sourceType: z.enum(['chat', 'file']),
    sourceId: z.string(),
    expiresAt: z.iso.datetime(),
    revoked: z.boolean(),
    mode: z.literal('LOCAL_LINK_SNAPSHOT'),
  })
  .passthrough();
const briefSchema = briefCreateSchema
  .extend({
    ...meta,
    nextRunAt: z.number().finite(),
    lastRunAt: z.string().nullable(),
    lastError: z.object({ code: z.string(), message: z.string() }).nullable(),
    delivery: z.literal('LOCAL_REPORT_AND_INBOX'),
    schedulerRunning: z.boolean(),
    diagnostics: RunDiagnosticsSchema.optional(),
  })
  .passthrough();
const profileSchema = z
  .object({
    ...meta,
    displayName: z.string(),
    bio: z.string(),
    mode: z.literal('LOCAL_SINGLE_USER'),
  })
  .passthrough();

export function createWorkspaceFeatures(input: {
  store: WorkspaceStore;
  limits: FileLimits & { listLimit: number };
  scheduler: { minIntervalMs: number; enabled: boolean };
  now(): number;
  sessions: {
    fork?: (args: {
      sourceChatId: string;
      targetChatId: string;
      userEntryId: string;
    }) => Promise<unknown> | unknown;
    describe?: (id: string) => unknown;
    export?: (id: string) => Promise<unknown> | unknown;
  };
  researchBrief: WorkspaceFeaturePorts['researchBrief'];
  fail: WorkspaceFeaturePorts['fail'];
}): Readonly<WorkspaceFeatureAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code = 'INVALID_INPUT'): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.fail(code, '工作区输入或记录结构无效。', code === 'NOT_FOUND' ? 404 : 400);
    return result.data;
  };
  const chat = (value: unknown): WorkspaceChat => parse(chatSchema, value, 'CHAT_RECORD_INVALID');
  const share = (value: unknown): ShareRecord => parse(shareSchema, value, 'SHARE_RECORD_INVALID');
  const brief = (value: unknown): BriefRecord => parse(briefSchema, value, 'BRIEF_RECORD_INVALID');
  const profile = (value: unknown): ProfileRecord =>
    parse(profileSchema, value, 'PROFILE_RECORD_INVALID');
  const files = createFileService({ store: input.store, limits: input.limits, fail: input.fail });
  const service = new WorkspaceFeatureService({
    chats: {
      require: (id) => chat(input.store.require('chat', id)),
      search: (args) => {
        const result: ChatSearchResult = parse(
          searchResultSchema,
          input.store.searchChats(args),
          'CHAT_RECORD_INVALID',
        );
        return result;
      },
      save: (id, value, revision) => chat(input.store.put('chat', id, value, revision)),
    },
    shares: {
      get: (id) => {
        const value = input.store.get('share', id);
        return value === null ? null : share(value);
      },
      require: (id) => share(input.store.require('share', id)),
      list: (limit) => input.store.list('share', { limit }).map(share),
      save: (id, value, revision) => share(input.store.put('share', id, value, revision)),
    },
    briefs: {
      require: (id) => brief(input.store.require('brief', id)),
      list: (limit) => input.store.list('brief', { limit }).map(brief),
      save: (id, value, revision) => {
        brief({ ...value, id, revision: revision + 1 });
        return brief(input.store.put('brief', id, value, revision));
      },
    },
    profile: {
      get: () => {
        const value = input.store.get('profile', 'local');
        return value === null ? null : profile(value);
      },
      save: (value, revision) => profile(input.store.put('profile', 'local', value, revision)),
    },
    files: { require: (id) => files.get(id), import: (args) => files.import(args) },
    notifications: {
      create: (value) =>
        parse(
          z.record(z.string(), z.unknown()),
          input.store.put('notification', randomUUID(), value, 0),
          'NOTIFICATION_RECORD_INVALID',
        ),
    },
    sessions: {
      fork: input.sessions.fork ? async (args) => input.sessions.fork?.(args) : undefined,
      describe: input.sessions.describe
        ? (id) => parse(z.json(), input.sessions.describe?.(id), 'PI_SESSION_UNAVAILABLE')
        : undefined,
      export: input.sessions.export
        ? async (id) => {
            const exported = await input.sessions.export?.(id);
            const value =
              typeof exported === 'string'
                ? exported
                : typeof exported === 'object' && exported !== null && 'content' in exported
                  ? exported.content
                  : undefined;
            return parse(z.string(), value, 'PI_SESSION_UNAVAILABLE');
          }
        : undefined,
    },
    researchBrief: (args, signal, correlation) =>
      input.researchBrief(args, signal, RequestCorrelationSchema.parse(correlation ?? {})),
    audit: (event) =>
      input.store.append({ ...event, diagnostics: RunDiagnosticsSchema.parse(event.diagnostics) }),
    transaction: (work) => input.store.transaction(work),
    now: input.now,
    newId: randomUUID,
    newShareToken: () => randomBytes(32).toString('base64url'),
    digestToken: (token) => createHash('sha256').update(token).digest('hex'),
    textBytes: (text) => Buffer.byteLength(text),
    fail: input.fail,
    failureCode: (error) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string' &&
      [
        'DATA_UNAVAILABLE',
        'VERSION_CONFLICT',
        'INVALID_INPUT',
        'FILE_TOO_LARGE',
        'SCOPE_DENIED',
      ].includes(error.code)
        ? error.code
        : 'BRIEF_FAILED',
    limits: {
      listLimit: input.limits.listLimit,
      textFileBytes: input.limits.textFileBytes,
      minIntervalMs: input.scheduler.minIntervalMs,
      schedulerEnabled: input.scheduler.enabled,
    },
  });
  const idInput = z.object({ id: workspaceRecordIdSchema }).strict();
  return Object.freeze({
    searchChats: (args: unknown = {}, account?: string | null) =>
      service.searchChats({
        ...parse(workspaceSearchSchema, args),
        selectedAccountId: parse(accountIdSchema.nullable().optional(), account, 'INVALID_INPUT'),
      }),
    trashChat: (args: unknown) =>
      service.setChatDeleted(parse(workspaceRevisionSchema, args), true),
    restoreChat: (args: unknown) =>
      service.setChatDeleted(parse(workspaceRevisionSchema, args), false),
    forkChat: (args: unknown) => service.forkChat(parse(workspaceForkSchema, args)),
    describeNative: (args: unknown) => service.describeNative(parse(idInput, args).id),
    exportNative: (args: unknown) => service.exportNative(parse(idInput, args).id),
    createShare: (args: unknown) => service.createShare(parse(shareCreateSchema, args)),
    listShares: () => service.listShares(),
    revokeShare: (args: unknown) => service.revokeShare(parse(workspaceRevisionSchema, args)),
    readShare: (token: unknown) => service.readShare(parse(shareTokenSchema, token, 'NOT_FOUND')),
    createBrief: (args: unknown) => service.createBrief(parse(briefCreateSchema, args)),
    listBriefs: () => service.listBriefs(),
    updateBrief: (args: unknown) => service.updateBrief(parse(briefUpdateSchema, args)),
    runBrief: (id: unknown, signal?: AbortSignal, manual = true, traceId?: string) =>
      service.runBrief(
        parse(workspaceRecordIdSchema, id),
        signal,
        manual,
        parse(DiagnosticIdSchema.optional(), traceId),
      ),
    getProfile: () => service.getProfile(),
    updateProfile: (args: unknown) => service.updateProfile(parse(profileUpdateSchema, args)),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface WorkspaceFeatureAdapter {
  searchChats(
    args?: unknown,
    account?: string | null,
  ): ReturnType<WorkspaceFeatureService['searchChats']>;
  trashChat(args: unknown): ReturnType<WorkspaceFeatureService['setChatDeleted']>;
  restoreChat(args: unknown): ReturnType<WorkspaceFeatureService['setChatDeleted']>;
  forkChat(args: unknown): ReturnType<WorkspaceFeatureService['forkChat']>;
  describeNative(args: unknown): ReturnType<WorkspaceFeatureService['describeNative']>;
  exportNative(args: unknown): ReturnType<WorkspaceFeatureService['exportNative']>;
  createShare(args: unknown): ReturnType<WorkspaceFeatureService['createShare']>;
  listShares(): ReturnType<WorkspaceFeatureService['listShares']>;
  revokeShare(args: unknown): ReturnType<WorkspaceFeatureService['revokeShare']>;
  readShare(token: unknown): ReturnType<WorkspaceFeatureService['readShare']>;
  createBrief(args: unknown): ReturnType<WorkspaceFeatureService['createBrief']>;
  listBriefs(): ReturnType<WorkspaceFeatureService['listBriefs']>;
  updateBrief(args: unknown): ReturnType<WorkspaceFeatureService['updateBrief']>;
  runBrief(
    id: unknown,
    signal?: AbortSignal,
    manual?: boolean,
    traceId?: string,
  ): ReturnType<WorkspaceFeatureService['runBrief']>;
  getProfile(): ReturnType<WorkspaceFeatureService['getProfile']>;
  updateProfile(args: unknown): ReturnType<WorkspaceFeatureService['updateProfile']>;
}
