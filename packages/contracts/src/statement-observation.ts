import { z } from 'zod';
import { ExecutionNamespaceSchema } from './execution-observations.ts';
import { CashMovementSchema } from './cash-reconciliation.ts';
import { ExecutionResolutionRecordSchema } from './execution-resolution-record.ts';
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const id = z.string().min(1).max(160);
export const StatementObservationSchema = z.strictObject({
  key: hash,
  revision: z.number().int().positive(),
  identity: ExecutionNamespaceSchema.extend({
    kind: z.literal('CASH_MOVEMENT'),
    authority: z.literal('USER_DECLARED'),
    accountId: CashMovementSchema.shape.accountId,
    source: z.string().min(1).max(512),
    sourceMode: z.string().min(1).max(80),
    inputAuthority: z.string().min(1).max(80),
    currency: CashMovementSchema.shape.currency,
    eventId: CashMovementSchema.shape.eventId,
  }),
  variants: z
    .array(
      z.strictObject({
        fingerprint: hash,
        facts: CashMovementSchema,
        firstReportId: id,
        snapshotId: id,
        snapshotRevision: z.number().int().positive(),
      }),
    )
    .min(1)
    .max(100),
});
export const StatementObservationItemSchema = StatementObservationSchema.extend({
  resolution: ExecutionResolutionRecordSchema.optional(),
  submitted: z.array(CashMovementSchema).min(1).max(2000),
});
export type StatementObservationItemDto = z.infer<typeof StatementObservationItemSchema>;
