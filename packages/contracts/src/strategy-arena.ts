import { PaperCheckRequestSchema, PaperCheckResultSchema } from './strategy-paper-check.ts';
import { StrategyReconciliationSchema } from './strategy-settlement.ts';
import { AccessScopeSchema as scope } from './access-scopes.ts';
import {
  StrategyAdjustedValuationsSchema,
  StrategyFlowSummarySchema,
  StrategyFlowDetailSchema,
} from './strategy-flow-adjustment.ts';
import { z } from 'zod';
const id = z.string().min(1).max(160);
export const ArenaKindSchema = z.enum(['BACKTEST', 'SIMULATION', 'ACTUAL']);
const date = z.iso.date();
export const ArenaRangeSchema = z
  .strictObject({ from: date, to: date })
  .refine((v) => v.from < v.to);
const access = { allowedScopes: z.array(scope).max(scope.options.length) };
export const ArenaListSchema = z.strictObject({
  ...access,
  range: ArenaRangeSchema,
  kind: ArenaKindSchema.default('BACKTEST'),
  filter: z.enum(['ALL', 'FOLLOWED']),
  returnFilter: z.enum(['ALL', 'GAIN', 'LOSS']),
  sort: z.enum(['RETURN', 'NAME']),
  limit: z.number().int().min(1).max(50),
  offset: z.number().int().nonnegative().max(100000),
  expectedSnapshot: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
});
export const ArenaDetailSchema = z.strictObject({
  ...access,
  strategyId: id,
  runId: id,
  range: ArenaRangeSchema.nullable(),
  paperCheck: PaperCheckRequestSchema.optional(),
});
export const ArenaFollowSchema = z.strictObject({
  ...access,
  strategyId: id,
  followed: z.boolean(),
  revision: z.number().int().nonnegative().safe(),
});
export const ArenaFollowRecordSchema = z.object({
  id,
  followed: z.boolean(),
  revision: z.number().int().positive().safe(),
  updatedAt: z.iso.datetime(),
});
export const ArenaFollowResultSchema = z.strictObject({
  strategyId: id,
  followed: z.boolean(),
  revision: z.number().int().nonnegative().safe(),
});
export const ArenaPointSchema = z.strictObject({
  date,
  value: z.number().finite().nonnegative(),
  cash: z.number().finite().nullable(),
  positions: z.array(
    z.strictObject({
      symbol: id,
      quantity: z.number().finite(),
      unit: z.enum(['SHARES', 'ADJUSTED_UNITS', 'CONTRACTS']),
    }),
  ),
});
export const ArenaTradeSchema = z.strictObject({
  date,
  symbol: id,
  quantity: z.number().finite(),
  unit: z.enum(['SHARES', 'ADJUSTED_UNITS', 'CONTRACTS']),
  fee: z.number().finite().nonnegative(),
  reason: z.string().max(10000),
  executionId: id.optional(),
  priceCents: z.number().int().safe().nonnegative().optional(),
  feeCents: z.number().int().safe().nonnegative().optional(),
});
export const ArenaRunSchema = z.strictObject({
  strategyId: id,
  runId: id,
  versionId: id,
  version: z.number().int().positive(),
  name: z.string().min(1).max(500),
  createdAt: z.iso.datetime(),
  kind: ArenaKindSchema,
  dataAuthority: z.enum([
    'USER_SUPPLIED_SERIES',
    'PROVIDER_HISTORY',
    'USER_SUPPLIED_RULE_DATA',
    'USER_IMPORTED_RECORDS',
    'LOCAL_PAPER_FILLS',
  ]),
  sources: z.array(
    z.strictObject({
      label: z.string(),
      source: z.string().nullable(),
      asOf: z.string().nullable(),
    }),
  ),
  requiredScopes: z.array(scope),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  initialCapital: z.number().finite().nonnegative(),
  performanceMissing: z.string().max(1000).optional(),
  adjustedValuations: StrategyAdjustedValuationsSchema.optional(),
  reconciliation: StrategyReconciliationSchema.optional(),
  points: z.array(ArenaPointSchema).min(2).max(100000),
  trades: z.array(ArenaTradeSchema).max(100000),
});
const performance = z.strictObject({
  range: ArenaRangeSchema,
  basis: z.enum(['INITIAL_CAPITAL', 'CLOSE_TO_CLOSE', 'CASH_FLOW_ADJUSTED']),
  cashFlowAdjustment: StrategyFlowSummarySchema.optional(),
  totalReturn: z.number().finite(),
  maxDrawdown: z.number().finite().min(0).max(1),
  initialValue: z.number().finite().positive(),
  finalValue: z.number().finite().nonnegative(),
});
export const ArenaRowSchema = z.strictObject({
  strategyId: id,
  runId: id,
  versionId: id,
  version: z.number().int().positive(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  kind: ArenaKindSchema,
  dataAuthority: ArenaRunSchema.shape.dataAuthority,
  currency: z.string().nullable(),
  followed: z.boolean(),
  followRevision: z.number().int().nonnegative().safe(),
  performance: performance.nullable(),
  missing: z.string().nullable(),
});
export const ArenaListResultSchema = z.strictObject({
  source: z.literal('LOCAL_RESEARCH'),
  kind: ArenaKindSchema,
  range: ArenaRangeSchema,
  snapshot: z.string(),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  rows: z.array(ArenaRowSchema),
});
export const ArenaHistorySchema = z.strictObject({
  ...access,
  strategyId: id,
  kind: ArenaKindSchema,
  limit: ArenaListSchema.shape.limit,
  offset: ArenaListSchema.shape.offset,
  expectedSnapshot: ArenaListSchema.shape.expectedSnapshot,
});
export const ArenaHistoryResultSchema = z.strictObject({
  strategyId: id,
  kind: ArenaKindSchema,
  snapshot: z.string().regex(/^[a-f0-9]{64}$/),
  total: z.number().int().nonnegative(),
  limit: ArenaListSchema.shape.limit,
  offset: ArenaListSchema.shape.offset,
  rows: z
    .array(
      z.strictObject({
        runId: id,
        versionId: id,
        version: z.number().int().positive(),
        createdAt: z.iso.datetime(),
        range: ArenaRangeSchema,
        currency: ArenaRowSchema.shape.currency,
        dataAuthority: ArenaRowSchema.shape.dataAuthority,
        source: z.string().nullable(),
        reconciled: z.boolean(),
      }),
    )
    .max(50),
});
export type ArenaHistory = z.infer<typeof ArenaHistoryResultSchema>;
export const ArenaDetailResultSchema = z.strictObject({
  paperCheck: PaperCheckResultSchema.optional(),
  availableRange: ArenaRangeSchema,
  strategyCreatedAt: z.iso.datetime().nullable(),
  creationRange: ArenaRangeSchema.nullable(),
  reconciliation: StrategyReconciliationSchema.optional(),
  range: ArenaRangeSchema,
  row: ArenaRowSchema,
  sources: ArenaRunSchema.shape.sources,
  points: z.array(ArenaPointSchema),
  trades: z.array(ArenaTradeSchema),
  holdings: ArenaPointSchema.shape.positions,
  asOf: date.nullable(),
  cashFlowAdjustment: StrategyFlowDetailSchema.optional(),
});
export type ArenaRun = z.infer<typeof ArenaRunSchema>;
export type ArenaRow = z.infer<typeof ArenaRowSchema>;
export type ArenaList = z.infer<typeof ArenaListResultSchema>;
export type ArenaDetail = z.infer<typeof ArenaDetailResultSchema>;
