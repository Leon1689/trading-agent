import { assertSnapshotIdentity } from '../../domain/src/accounts.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DailyScheduleSchema } from '../../contracts/src/daily-schedule.ts';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import { AssistantJobService } from '../../application/src/assistant-jobs.ts';
import { brokerSnapshotEnvelopeSchema } from '../../contracts/src/accounts.ts';
import {
  assistantJobIdSchema,
  assistantJobInputSchema,
} from '../../contracts/src/assistant-jobs.ts';
import type {
  AssistantJobPorts,
  ConditionRecord,
  ConditionResult,
  JobRecord,
  QuoteRows,
} from '../../domain/src/assistant-jobs.ts';
import type {
  HoldingsAnalysis,
  HoldingsSnapshot,
  InvestmentContext,
} from '../../domain/src/investment-assistant.ts';

export interface AssistantJobStore {
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  dueRecords(kind: string, now: number, limit: number): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  append(value: object): unknown;
  transaction<T>(work: () => T): T;
}
const conditionResultSchema = z
  .object({
    matched: z.boolean(),
    expired: z.boolean().optional(),
    draft: z.record(z.string(), z.unknown()).optional(),
  })
  .passthrough();
const state = {
  diagnostics: RunDiagnosticsSchema.optional(),
  id: z.string(),
  revision: z.number().int().positive(),
  intervalMs: z
    .number()
    .int()
    .positive()
    .max(30 * 86_400_000),
  dailySchedule: DailyScheduleSchema.nullable().optional(),
  lastScheduledFor: z.iso.datetime().optional(),
  enabled: z.boolean(),
  nextRunAt: z.number().finite(),
  runId: z.string().nullable(),
  leaseUntil: z.number().finite(),
  failures: z.number().int().nonnegative(),
  lastError: z.object({ code: z.string(), message: z.string() }).nullable(),
  requiredScopes: z.array(z.string()),
  orderSubmitted: z.literal(false),
  lastRunAt: z.string().optional(),
  reportId: z.string().nullable().optional(),
  lastResult: conditionResultSchema.nullable().optional(),
};
const jobSchema = z.discriminatedUnion('kind', [
  z.object({
    ...state,
    kind: z.literal('HOLDINGS_BRIEF'),
    accountId: z.string(),
    conditionId: z.null(),
  }),
  z.object({
    ...state,
    kind: z.literal('CONDITION'),
    dailySchedule: z.null().optional(),
    lastScheduledFor: z.never().optional(),
    accountId: z.null(),
    conditionId: z.string(),
  }),
]);
const optionIdentitySchema = z
  .object({
    underlying: z.string(),
    expiration: z.string(),
    right: z.enum(['CALL', 'PUT']),
    strike: z.union([z.string(), z.number().finite()]),
  })
  .passthrough();
const orderBase = { symbol: z.string(), side: z.enum(['BUY', 'SELL']) };
const orderSchema = z.discriminatedUnion('assetClass', [
  z.object({ ...orderBase, assetClass: z.literal('STOCK') }).passthrough(),
  z
    .object({ ...orderBase, assetClass: z.literal('OPTION'), contract: optionIdentitySchema })
    .passthrough(),
]);
const conditionSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    status: z.string(),
    expiresAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
    legs: z
      .array(z.object({ order: orderSchema, status: z.string() }).passthrough())
      .min(1)
      .max(2),
  })
  .passthrough();
const quoteRowsSchema = z.object({
  data: z.array(z.record(z.string(), z.unknown())),
  source: z.string().min(1),
  mode: z.string().min(1),
});
const researchResultSchema = z.object({ orderSubmitted: z.literal(false) }).passthrough();

export function createAssistantJobs(input: {
  store: AssistantJobStore;
  now(): number;
  allowedAccountIds?(): readonly string[];
  settings: AssistantJobPorts['settings'];
  readSnapshot(
    accountId: string,
    signal: AbortSignal,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
  quotes: {
    stock(symbol: string, signal?: AbortSignal, diagnostics?: RunDiagnostics): Promise<unknown>;
    options(
      args: Parameters<AssistantJobPorts['quotes']['options']>[0],
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<unknown>;
  };
  conditions: {
    get(id: string): unknown;
    evaluate(args: Parameters<AssistantJobPorts['conditions']['evaluate']>[0]): unknown;
  };
  holdings: {
    analyzeSnapshot(snapshot: HoldingsSnapshot): HoldingsAnalysis;
    researchHoldings(analysis: HoldingsAnalysis, context: InvestmentContext): Promise<unknown>;
  };
  fail: AssistantJobPorts['fail'];
}): Readonly<AssistantJobAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success) throw input.fail(code, '任务输入、状态或外部数据结构无效。');
    return result.data;
  };
  const job = (value: unknown): JobRecord => parse(jobSchema, value, 'JOB_RECORD_INVALID');
  const condition = (value: unknown): ConditionRecord =>
    parse(conditionSchema, value, 'CONDITION_RECORD_INVALID');
  const rows = (value: unknown): QuoteRows => parse(quoteRowsSchema, value, 'QUOTE_UNAVAILABLE');
  const service = new AssistantJobService({
    jobs: {
      require: (id) => job(input.store.require('assistantJob', id)),
      list: (limit) => input.store.list('assistantJob', { limit }).map(job),
      due: (now, limit) => input.store.dueRecords('assistantJob', now, limit).map(job),
      save: (id, value, revision) => job(input.store.put('assistantJob', id, value, revision)),
    },
    conditions: {
      get: (id) => condition(input.conditions.get(id)),
      expire: (rule) => {
        input.store.put(
          'conditionOrder',
          rule.id,
          {
            ...rule,
            status: 'EXPIRED',
            legs: rule.legs.map((leg) => ({ ...leg, status: 'EXPIRED' })),
          },
          rule.revision,
        );
      },
      evaluate: (args) => {
        const result: ConditionResult = parse(
          conditionResultSchema,
          input.conditions.evaluate(args),
          'CONDITION_RESULT_INVALID',
        );
        return result;
      },
    },
    snapshots: {
      read: async (accountId, signal, diagnostics) => {
        const response = parse(
          brokerSnapshotEnvelopeSchema,
          await input.readSnapshot(
            accountId,
            signal,
            diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
          ),
          'INVALID_SNAPSHOT',
        );
        if (response.data.accountId !== accountId)
          throw input.fail('ACCOUNT_SCOPE', '快照账户不匹配。');
        assertSnapshotIdentity(accountId, response.data, input.fail);
        return response;
      },
      save: (value) => {
        input.store.put(
          'snapshot',
          value.id,
          {
            ...value,
            inputAuthority: value.mode === 'synthetic' ? 'SYNTHETIC_FIXTURE' : 'BROKER_REPORTED',
            strategyLedgerUpdated: false,
          },
          0,
        );
      },
    },
    reports: {
      create: (value) =>
        parse(
          z.object({ id: z.string() }),
          input.store.put('holdingsReport', randomUUID(), value, 0),
          'REPORT_RECORD_INVALID',
        ),
    },
    notifications: {
      create: (value) => {
        input.store.put('notification', randomUUID(), value, 0);
      },
    },
    audit: {
      record: (jobId, diagnostics, status, code) => {
        input.store.append({
          operation: 'assistant.job',
          actor: diagnostics.trigger === 'MANUAL' ? 'human' : 'scheduler',
          ...RunDiagnosticsSchema.parse(diagnostics),
          status,
          ...(code ? { code } : {}),
          jobId,
          orderSubmitted: false,
        });
      },
    },
    quotes: {
      stock: async (symbol, signal, diagnostics) =>
        rows(
          await input.quotes.stock(
            symbol,
            signal,
            diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
          ),
        ),
      options: async (args, signal, diagnostics) =>
        rows(
          await input.quotes.options(
            args,
            signal,
            diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
          ),
        ),
    },
    holdings: {
      analyze: input.holdings.analyzeSnapshot,
      research: async (analysis, signal, diagnostics) =>
        parse(
          researchResultSchema,
          await input.holdings.researchHoldings(analysis, {
            actor: 'human',
            signal,
            traceId: diagnostics?.traceId,
            taskId: diagnostics?.taskId,
          }),
          'REPORT_RECORD_INVALID',
        ),
    },
    transaction: (work) => input.store.transaction(work),
    allowedAccountIds: () => input.allowedAccountIds?.() ?? input.settings.accountIds,
    now: input.now,
    newId: randomUUID,
    timeout: (ms) => AbortSignal.timeout(ms),
    combine: (signals) => AbortSignal.any(signals),
    fail: input.fail,
    failureCode: (error) =>
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string' &&
      /^[A-Z][A-Z0-9_]{0,79}$/.test(error.code)
        ? error.code
        : 'JOB_UNAVAILABLE',
    settings: { ...input.settings, accountIds: [...input.settings.accountIds] },
  });
  return Object.freeze({
    configure: (args: unknown) =>
      service.configure(parse(assistantJobInputSchema, args, 'INVALID_JOB')),
    list: () => service.list(),
    run: (id: unknown, signal?: AbortSignal, manual = false, traceId?: string) =>
      service.run(
        parse(assistantJobIdSchema, id, 'INVALID_JOB'),
        signal,
        manual,
        DiagnosticIdSchema.optional().parse(traceId),
      ),
    tick: (signal?: AbortSignal) => service.tick(signal),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface AssistantJobAdapter {
  configure(args: unknown): ReturnType<AssistantJobService['configure']>;
  list(): ReturnType<AssistantJobService['list']>;
  run(
    id: unknown,
    signal?: AbortSignal,
    manual?: boolean | undefined,
    traceId?: string,
  ): ReturnType<AssistantJobService['run']>;
  tick(signal?: AbortSignal): ReturnType<AssistantJobService['tick']>;
}
