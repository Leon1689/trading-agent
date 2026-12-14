import { StrategySettlementSchema } from './strategy-settlement.ts';
import { StrategyFlowAdjustmentSchema } from './strategy-flow-adjustment.ts';
import { z } from 'zod';
import { ArenaListSchema } from './strategy-arena.ts';

const id = z.string().trim().min(1).max(160);
const cents = z.number().int().safe();
export const StrategyRecordSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    versionId: id,
    kind: z.enum(['SIMULATION', 'ACTUAL']),
    sourceId: id,
    sourceLabel: z.string().trim().min(1).max(500),
    accountLabel: z.string().trim().min(1).max(160),
    asOf: z.iso.datetime(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    cashFlows: z.enum(['NONE_CONFIRMED', 'PRESENT', 'UNCONFIRMED']),
    cashFlowAdjustment: StrategyFlowAdjustmentSchema.optional(),
    settlement: StrategySettlementSchema.optional(),
    points: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          valueCents: cents.nonnegative(),
          cashCents: cents,
          positions: z
            .array(
              z.strictObject({
                symbol: id,
                quantity: z
                  .number()
                  .finite()
                  .refine((n) => n !== 0),
                marketValueCents: cents,
              }),
            )
            .max(500),
        }),
      )
      .min(2)
      .max(10000),
    trades: z
      .array(
        z.strictObject({
          executionId: id,
          date: z.iso.date(),
          symbol: id,
          quantity: z
            .number()
            .finite()
            .refine((n) => n !== 0),
          feeCents: cents.nonnegative(),
          reason: z.string().max(1000),
        }),
      )
      .max(100000),
  })
  .refine((value) => value.cashFlowAdjustment === undefined || value.cashFlows === 'PRESENT');
export const StrategyRecordImportSchema = z.strictObject({
  allowedScopes: ArenaListSchema.shape.allowedScopes,
  record: StrategyRecordSchema,
});
export const StrategyRecordImportResultSchema = z.strictObject({
  strategyId: id,
  runId: id,
  kind: StrategyRecordSchema.shape.kind,
  deduplicated: z.boolean(),
});
export const StrategyRecordStoredSchema = z.object({
  id,
  revision: z.literal(1),
  updatedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  record: StrategyRecordSchema,
});
export type StrategyRecord = z.infer<typeof StrategyRecordSchema>;
