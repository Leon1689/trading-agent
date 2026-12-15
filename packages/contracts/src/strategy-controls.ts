import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { RunDiagnosticsSchema } from './run-diagnostics.ts';
import { z } from 'zod';
import { RuleBacktestDataSchema } from './strategy-rules.ts';

const id = z.string().min(1).max(160);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  );
const time = z.iso.datetime();
const costs = z.strictObject({
  costBps: z.number().finite().min(0).max(10000),
  annualRiskFreeRate: z.number().finite(),
  periodsPerYear: z.number().int().min(1).max(366),
});
export const StrategyDataSourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('UPLOADED_SNAPSHOT'), snapshotId: id }),
  z.strictObject({ kind: z.literal('PROVIDER'), providerId: id }),
]);
export const StrategySnapshotInputSchema = z.strictObject({
  name: z.string().min(1).max(160),
  data: RuleBacktestDataSchema,
});
export const StrategyMonitorStartSchema = z.strictObject({
  strategyVersionId: id,
  mode: z.enum(['LOCAL_MONITOR', 'PAPER_DRAFT_ONLY']),
  accountId: IbkrPaperAccountIdSchema.optional(),
  intervalSeconds: z.number().int().min(30).max(86400),
  checkDelaySeconds: z.number().int().min(0).max(86400).optional(),
  startDate: date,
  costs,
  source: StrategyDataSourceSchema,
});
export const StrategyMonitorIdSchema = z.strictObject({ id });
export const StrategyMonitorMutationSchema = z.strictObject({
  id,
  expectedRevision: z.number().int().positive(),
});
export const StrategyMonitorSnapshotSchema = StrategyMonitorMutationSchema.extend({
  snapshotId: id,
});
export const StrategyArchiveInputSchema = z.strictObject({
  strategyId: id,
  expectedVersion: z.number().int().positive(),
  confirmed: z.literal(true),
});
export const StrategyDataSnapshotSchema = z.strictObject({
  id,
  name: z.string(),
  createdAt: time,
  asOf: z.iso.datetime({ offset: true }),
  immutable: z.literal(true),
  authority: z.literal('USER_SUPPLIED_RULE_DATA'),
  data: RuleBacktestDataSchema,
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  requiredScopes: z.array(z.string()),
});
export const StrategyMonitorSchema = z
  .object({
    id,
    revision: z.number().int().positive(),
    strategyId: id,
    strategyVersionId: id,
    mode: z.enum(['LOCAL_MONITOR', 'PAPER_DRAFT_ONLY']),
    accountId: z.string().nullable(),
    intervalSeconds: z.number().int().min(30).max(86400),
    checkDelaySeconds: z.number().int().min(0).max(86400).optional(),
    startDate: date,
    costs,
    source: StrategyDataSourceSchema,
    status: z.enum(['RUNNING', 'WAITING_DATA', 'PAUSED', 'ERROR', 'ENDED']),
    requiredScopes: z.array(z.string()),
    createdAt: time,
    nextCheckAt: time.nullable(),
    endedAt: time.nullable(),
    runId: z.string().nullable(),
    leaseUntil: time.nullable(),
    failures: z.number().int().nonnegative(),
    lastError: z.string().nullable(),
    lastDataAsOf: z.string().nullable(),
    lastSessionDate: date.nullable(),
    lastSessionCloseAt: z.string().nullable(),
    historyPrefixHash: z.string().nullable(),
    lastSignalKey: z.string().nullable(),
    lastDraftId: z.string().nullable(),
    lastValue: z.number().finite().nullable(),
    pausedReason: z.string().nullable(),
    resumeAt: z.array(time),
    liveMarketData: z.literal(false),
    diagnostics: RunDiagnosticsSchema.optional(),
  })
  .passthrough();
export const StrategyArchiveSchema = z.strictObject({
  strategyId: id,
  headVersion: z.number().int().positive(),
  headVersionId: id,
  archivedAt: time,
  authority: z.literal('HUMAN_UI'),
  requiredScopes: z.array(z.string()),
  versionsPreserved: z.literal(true),
  backtestsPreserved: z.literal(true),
  ordersPreserved: z.literal(true),
});
