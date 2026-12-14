import { z } from 'zod';
import { AccessScopesSchema } from './access-scopes.ts';
import { StrategyRecordSchema } from './strategy-records.ts';
const id = z.string().trim().min(1).max(160);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const StrategyLocalMarksSchema = z.strictObject({
  sourceRef: id,
  asOf: z.iso.datetime(),
  points: z
    .array(
      z.strictObject({
        date: z.iso.date(),
        marks: z
          .array(
            z.strictObject({
              symbol: id,
              priceCents: z.number().int().safe().nonnegative(),
            }),
          )
          .max(500),
      }),
    )
    .min(2)
    .max(10000),
});
export const StrategyLocalInputSchema = z.strictObject({
  allowedScopes: AccessScopesSchema,
  versionId: id,
  accountId: id,
  revision: z.number().int().positive().safe(),
  valuations: StrategyLocalMarksSchema,
});
export const StrategyLocalSaveSchema = StrategyLocalInputSchema.extend({
  digest,
  confirmedDedicatedAccount: z.literal(true),
});
export const StrategyLocalResultSchema = z.strictObject({
  strategyId: id,
  name: z.string(),
  version: z.number().int().positive(),
  runId: id,
  accountId: id,
  revision: z.number().int().positive().safe(),
  digest,
  authority: z.literal('LOCAL_PAPER_FILLS'),
  record: StrategyRecordSchema.refine((r) => r.kind === 'SIMULATION' && r.settlement !== undefined),
  saved: z.boolean(),
  deduplicated: z.boolean(),
});
export const StrategyLocalProofSchema = z.strictObject({
  authority: z.literal('LOCAL_PAPER_FILLS'),
  accountId: id,
  revision: z.number().int().positive().safe(),
  confirmedDedicatedAccount: z.literal(true),
  inputHash: digest,
  feedHash: digest,
});
export type StrategyLocalInput = z.infer<typeof StrategyLocalInputSchema>;
export type StrategyLocalSave = z.infer<typeof StrategyLocalSaveSchema>;
export type StrategyLocalResult = z.infer<typeof StrategyLocalResultSchema>;
export type StrategyLocalProof = z.infer<typeof StrategyLocalProofSchema>;
