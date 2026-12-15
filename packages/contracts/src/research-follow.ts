import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { AccessScopesSchema as scopes } from './access-scopes.ts';
import { z } from 'zod';
import {
  RuleScheduleSchema,
  RuleRiskSchema,
  STRATEGY_TEMPLATE_IDS,
  RulePlanDraftSchema,
} from './strategy-rules.ts';
import {
  AllocationCalculationSchema,
  AllocationUnencumberedSnapshotSchema,
} from './strategy-allocation.ts';
const id = z.string().min(1).max(160);
const minor = z.string().regex(/^(0|[1-9]\d{0,15})$/);
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/);
export const ResearchSourceRefSchema = z.strictObject({
  kind: z.enum(['STRATEGY', 'PORTFOLIO']),
  id,
  version: z.number().int().positive(),
});
export const ResearchShareRequestSchema = z.strictObject({
  source: ResearchSourceRefSchema,
  allowedScopes: scopes,
});
const weightRows = z
  .array(z.strictObject({ symbol, weight: z.number().finite().positive().max(1) }))
  .min(1)
  .max(100);
export const ResearchShareDocumentSchema = z.strictObject({
  format: z.literal('RESEARCH_SHARE_V1'),
  published: z.literal(false),
  executable: z.literal(false),
  title: z.enum(['研究组合', '策略规则摘要']),
  sourceVersion: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  currency: z.literal('USD').nullable(),
  weights: weightRows.nullable(),
  rule: z
    .strictObject({
      templateId: z.enum(STRATEGY_TEMPLATE_IDS),
      symbol,
      tradeSymbol: symbol,
      direction: z.enum(['LONG', 'SHORT']),
      schedule: RuleScheduleSchema,
      risk: RuleRiskSchema,
    })
    .partial()
    .nullable(),
  limitations: z.array(z.string()),
});
export const ResearchSharePreviewSchema = z.strictObject({
  document: ResearchShareDocumentSchema,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  excludedFields: z.array(z.string()),
});
export const FollowSnapshotSchema = AllocationUnencumberedSnapshotSchema.omit({
  accountId: true,
}).extend({
  authority: z.literal('USER_SUPPLIED_RESEARCH'),
});
export const ResearchFollowPreviewSchema = z.strictObject({
  source: ResearchSourceRefSchema,
  capitalMinor: minor.refine((v) => v !== '0'),
  participationBps: z.number().int().min(1).max(10000),
  cashReserveMinor: minor,
  feePerOrderMinor: minor,
  minimumTradeMinor: minor,
  maxSnapshotAgeSeconds: z.number().int().min(1).max(86400),
  snapshot: FollowSnapshotSchema,
  currencyReviewed: z.literal(true),
  allowedScopes: scopes,
});
export const ResearchFollowReadSchema = z.strictObject({ id, allowedScopes: scopes });
export const ResearchFollowDraftSchema = z.strictObject({
  id,
  revision: z.number().int().positive(),
  symbol,
  accountId: IbkrPaperAccountIdSchema,
  reviewedSourceAndAccount: z.literal(true),
  allowedScopes: scopes,
});
export const ResearchFollowReportSchema = z.strictObject({
  id,
  revision: z.number().int().positive(),
  source: ResearchSourceRefSchema,
  createdAt: z.iso.datetime(),
  configuration: ResearchFollowPreviewSchema.omit({ allowedScopes: true }),
  calculation: AllocationCalculationSchema,
  requiredScopes: scopes,
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  published: z.literal(false),
  orderSubmitted: z.literal(false),
});
export const ResearchFollowDraftResultSchema = z.strictObject({
  draftId: id,
  reused: z.boolean(),
  orderSubmitted: z.literal(false),
});
export type ResearchSourceRef = z.infer<typeof ResearchSourceRefSchema>;
export type ResearchSharePreview = z.infer<typeof ResearchSharePreviewSchema>;
export type ResearchFollowPreviewInput = z.infer<typeof ResearchFollowPreviewSchema>;
export type ResearchFollowReport = z.infer<typeof ResearchFollowReportSchema>;

export const ResearchSourceProjectionSchema = z.object({
  version: z.number().int().positive(),
  requiredScopes: z.array(z.string()),
  archived: z.boolean(),
  ready: z.boolean(),
  weights: z
    .record(z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/), z.number().finite().positive().max(1))
    .nullable(),
  currency: z.string().nullable(),
  rule: RulePlanDraftSchema.nullable(),
});
