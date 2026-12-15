import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { z } from 'zod';
import { ProtectionPolicySchema, ProtectionProofSchema } from './execution-protection.ts';
const minor = z.string().regex(/^\d{1,24}$/);
const computedMinor = z.string().regex(/^\d{1,40}$/);
const symbol = z.string().regex(/^[A-Z][A-Z0-9.\-]{0,23}$/);
export const ExecutionBudgetPolicySchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema,
  currency: z.literal('USD'),
  status: z.enum(['ACTIVE', 'PAUSED']),
  protection: ProtectionPolicySchema.optional(),
  cashLimitMinor: minor,
  shareLimits: z
    .array(z.strictObject({ symbol, shares: minor }))
    .max(1000)
    .refine(
      (rows) => new Set(rows.map((row) => row.symbol)).size === rows.length,
      'Duplicate share limit.',
    ),
  feeReserveMinor: minor,
  maxOrdersPerWindow: z.number().int().min(1).max(100000),
  windowMs: z
    .number()
    .int()
    .min(1000)
    .max(30 * 86400000),
});
export const ExecutionBudgetSaveSchema = ExecutionBudgetPolicySchema.extend({
  revision: z.number().int().nonnegative(),
  acknowledgedAllocationBasis: z.literal(true),
  acknowledgeProtection: z.literal(true).optional(),
  resetProtection: z.literal(true).optional(),
  removeProtection: z.literal(true).optional(),
}).refine(
  (v) =>
    !!v.acknowledgeProtection === (!!v.protection || !!v.removeProtection) &&
    (!v.resetProtection || !!v.protection) &&
    (!v.removeProtection || (!v.protection && v.status === 'PAUSED')),
);
export const SavedExecutionBudgetSchema = ExecutionBudgetPolicySchema.extend({
  id: z.string(),
  revision: z.number().int().positive(),
  updatedAt: z.iso.datetime().optional(),
});
export const BudgetCommitmentSchema = z.strictObject({
  currency: z.literal('USD'),
  cashMinor: computedMinor,
  feeReserveMinor: minor,
  shares: z.array(z.strictObject({ symbol, quantity: minor })).max(1),
});
export const BudgetAssessmentSchema = z.strictObject({
  policyRevision: z.number().int().positive(),
  accountId: z.string(),
  decision: z.enum(['ALLOW', 'BLOCK']),
  reasons: z.array(z.string()),
  usedCashMinor: computedMinor,
  nextCashMinor: computedMinor,
  cashLimitMinor: minor,
  usedShares: z.array(z.strictObject({ symbol, quantity: minor })),
  nextShares: z.array(z.strictObject({ symbol, quantity: minor, limit: minor.nullable() })),
  ordersInWindow: z.number().int().nonnegative(),
  maxOrdersPerWindow: z.number().int().positive(),
  windowMs: z.number().int().positive(),
  commitment: BudgetCommitmentSchema,
  protection: ProtectionProofSchema.optional(),
});

export const ExecutionBudgetListSchema = z.array(
  z.strictObject({ accountId: z.string(), policy: SavedExecutionBudgetSchema.nullable() }),
);
export type ExecutionBudgetSave = z.infer<typeof ExecutionBudgetSaveSchema>;
