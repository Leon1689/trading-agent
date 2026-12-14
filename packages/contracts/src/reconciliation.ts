import {
  ExecutionNamespaceSchema,
  ExecutionObservationReportSchema,
} from './execution-observations.ts';
import { CashEvidenceListSchema, CashReconciliationRowSchema } from './cash-reconciliation.ts';
import { z } from 'zod';
import { FixedComparisonSchema, StatementLinksSchema } from './reconciliation-evidence.ts';
export const reconciliationIdSchema = z.string().min(1).max(160);
export const reconciliationCreateSchema = z
  .object({
    executionNamespace: ExecutionNamespaceSchema.optional(),
    observeCash: z.literal(true).optional(),
    statementLinks: StatementLinksSchema.optional(),
    cashEvidence: CashEvidenceListSchema.optional(),
    snapshotId: reconciliationIdSchema,
    accountId: z
      .string()
      .regex(/^[A-Za-z0-9-]{1,40}$/)
      .optional(),
    ledgerRevision: z.number().int().nonnegative(),
    accountScopeConfirmed: z.boolean(),
    bindings: z
      .array(
        z
          .object({
            symbol: z.string().min(1).max(24),
            instrumentId: z.string().min(1).max(160),
            currency: z.string().min(1).max(3),
          })
          .strict(),
      )
      .max(1000),
  })
  .strict();
export const reconciliationReviewSchema = z
  .object({
    id: reconciliationIdSchema,
    revision: z.number().int().positive(),
    note: z.string().trim().min(1).max(4000),
  })
  .strict();

const scopes = z
  .array(z.enum(['broker', 'ledger']))
  .min(2)
  .max(2)
  .refine((value) => new Set(value).size === 2);
export const ReconciliationQuerySchema = z.strictObject({ allowedScopes: scopes });
export const ReconciliationHumanCreateSchema = reconciliationCreateSchema.extend({
  accountId: z.string().regex(/^[A-Za-z0-9-]{1,40}$/),
  accountScopeConfirmed: z.literal(true),
  allowedScopes: scopes,
});
export const ReconciliationHumanReviewSchema = reconciliationReviewSchema
  .omit({ id: true })
  .extend({ allowedScopes: scopes, reviewed: z.literal(true) });
export const ReconciliationReportSchema = z
  .object({
    id: reconciliationIdSchema,
    revision: z.number().int().positive(),
    schemaVersion: z.literal(1),
    evidenceHash: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    fixed: FixedComparisonSchema.optional(),
    executionObservations: ExecutionObservationReportSchema.optional(),
    cash: z.array(CashReconciliationRowSchema).max(20).optional(),
    accountId: z.string(),
    snapshotId: reconciliationIdSchema,
    snapshotRevision: z.number().int().positive(),
    ledgerRevision: z.number().int().nonnegative(),
    bindings: z.array(
      z.object({ symbol: z.string(), instrumentId: z.string(), currency: z.string() }),
    ),
    orderVersions: z.string(),
    source: z.string().nullable(),
    inputAuthority: z.string(),
    asOf: z.string().nullable().optional(),
    receivedAt: z.string().nullable(),
    createdAt: z.string(),
    status: z.enum(['REVIEW_REQUIRED', 'REVIEWED']),
    positions: z.array(z.record(z.string(), z.unknown())).max(20000),
    executions: z.array(z.record(z.string(), z.unknown())).max(20000),
    orderFills: z.array(z.record(z.string(), z.unknown())).max(10000),
    limitations: z.array(z.string()),
    missing: z.array(z.string()),
    summary: z.object({
      positionDifferences: z.number().int().nonnegative(),
      positionUnresolved: z.number().int().nonnegative(),
      executionIssues: z.number().int().nonnegative(),
    }),
    review: z.object({ note: z.string(), at: z.string(), actor: z.literal('human') }).nullable(),
    ledgerUpdated: z.literal(false),
    orderSubmissionEnabled: z.literal(false),
  })
  .passthrough();
export const ReconciliationDetailSchema = ReconciliationReportSchema.extend({ stale: z.boolean() });
export type ReconciliationDetail = z.infer<typeof ReconciliationDetailSchema>;
