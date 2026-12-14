import { ExecutionResolutionRecordSchema } from './execution-resolution-record.ts';
import { z } from 'zod';
const id = z.string().min(1).max(160);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const text = z.string().max(512).nullable();
const scalar = z.union([z.string().max(256), z.number().finite()]).nullable();
export const ExecutionNamespaceSchema = z.strictObject({
  provider: z.enum(['IBKR', 'ROCKFLOW', 'MOOMOO', 'WEBULL', 'OTHER']),
  environment: z.enum(['PAPER', 'LIVE', 'LOCAL_SIM']),
  namespace: z
    .string()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/),
  confirmed: z.literal(true),
});
export const ExecutionFactsSchema = z.strictObject({
  executionId: text,
  accountId: text,
  orderRef: text,
  instrumentId: text,
  side: text,
  quantity: scalar,
  price: scalar,
  commission: scalar,
  netAmount: scalar,
  currency: text,
  asOf: text,
});
export const ExecutionObservationSchema = z.strictObject({
  key: hash,
  revision: z.number().int().nonnegative(),
  identity: ExecutionNamespaceSchema.extend({
    authority: z.literal('USER_DECLARED'),
    accountId: id,
    source: z.string().min(1).max(512),
    sourceMode: z.string().min(1).max(80),
    inputAuthority: z.string().min(1).max(80),
    executionId: id,
  }),
  variants: z
    .array(
      z.strictObject({
        fingerprint: hash,
        facts: ExecutionFactsSchema,
        references: z
          .array(
            z.strictObject({
              snapshotId: id,
              snapshotRevision: z.number().int().positive(),
              rowIndex: z.number().int().nonnegative().max(999),
              firstReportId: id,
            }),
          )
          .min(1)
          .max(1000),
      }),
    )
    .min(1)
    .max(100),
});
export const ExecutionObservationReportSchema = z.strictObject({
  namespace: ExecutionNamespaceSchema,
  authority: z.literal('USER_DECLARED'),
  items: z
    .array(
      ExecutionObservationSchema.extend({
        status: z.enum(['NEW', 'REPEAT', 'CONFLICT']),
        resolution: ExecutionResolutionRecordSchema.optional(),
      }),
    )
    .max(1000),
  unresolved: z
    .array(
      z.strictObject({
        rowIndex: z.number().int().nonnegative(),
        reason: z.string().max(80),
        facts: ExecutionFactsSchema,
      }),
    )
    .max(1000),
  summary: z.strictObject({
    uniqueKeys: z.number().int().nonnegative(),
    conflicts: z.number().int().nonnegative(),
    unresolved: z.number().int().nonnegative(),
  }),
  posted: z.literal(false),
});
export type ExecutionObservationReportDto = z.infer<typeof ExecutionObservationReportSchema>;
