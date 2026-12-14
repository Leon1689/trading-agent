import { ExecutionResolutionRecordSchema } from './execution-resolution-record.ts';
export { ExecutionResolutionRecordSchema } from './execution-resolution-record.ts';
import { z } from 'zod';
import { StatementObservationSchema } from './statement-observation.ts';
import { ExecutionObservationSchema } from './execution-observations.ts';
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(160);
const action = {
  action: z.enum(['SELECT', 'REVOKE']),
  selectedFingerprint: hash.nullable(),
};
const scopes = z
  .array(z.enum(['broker', 'ledger']))
  .length(2)
  .refine((value) => new Set(value).size === 2);
export const ExecutionResolutionPrepareSchema = z
  .strictObject({
    reportId: id,
    reportRevision: z.number().int().positive(),
    key: hash,
    observationRevision: z.number().int().positive(),
    resolutionRevision: z.number().int().nonnegative(),
    ...action,
    note: z.string().trim().min(1).max(2000),
    allowedScopes: scopes,
  })
  .refine((value) => (value.action === 'SELECT') === (value.selectedFingerprint !== null));
export const ExecutionResolutionPreviewSchema = z
  .strictObject({
    id,
    digest: hash,
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
    reportId: id,
    reportRevision: z.number().int().positive(),
    observation: z.union([ExecutionObservationSchema, StatementObservationSchema]),
    prior: ExecutionResolutionRecordSchema.nullable(),
    ...action,
    note: z.string().trim().min(1).max(2000),
    authority: z.literal('HUMAN_DECLARED'),
    ledgerUpdated: z.literal(false),
    orderSubmissionEnabled: z.literal(false),
  })
  .refine((value) => (value.action === 'SELECT') === (value.selectedFingerprint !== null));
export const ExecutionResolutionApplySchema = z.strictObject({
  id,
  digest: hash,
  humanReviewed: z.literal(true),
  allowedScopes: scopes,
});
export type ExecutionResolutionRecord = z.infer<typeof ExecutionResolutionRecordSchema>;
export type ExecutionResolutionPrepare = z.infer<typeof ExecutionResolutionPrepareSchema>;
export type ExecutionResolutionPreview = z.infer<typeof ExecutionResolutionPreviewSchema>;
export type ExecutionResolutionApply = z.infer<typeof ExecutionResolutionApplySchema>;
