import { z } from 'zod';

/** An explicit source attestation, never an inferred timing or a broker certification. */
export const StrategyFlowAdjustmentSchema = z.strictObject({
  timing: z.literal('BEFORE_END_VALUATION'),
  complete: z.literal(true),
  sourceRef: z.string().trim().min(1).max(500),
  flows: z
    .array(
      z.strictObject({
        id: z.string().trim().min(1).max(160),
        date: z.iso.date(),
        amountCents: z
          .number()
          .int()
          .safe()
          .refine((value) => value !== 0),
      }),
    )
    .min(1)
    .max(10000),
});
export const StrategyAdjustedValuationsSchema = z.strictObject({
  adjustment: StrategyFlowAdjustmentSchema,
  points: z
    .array(
      z.strictObject({ date: z.iso.date(), valueCents: z.number().int().safe().nonnegative() }),
    )
    .min(2)
    .max(10000),
});
export const StrategyFlowSummarySchema = z.strictObject({
  timing: z.literal('BEFORE_END_VALUATION'),
  sourceRef: z.string().min(1).max(500),
  count: z.number().int().nonnegative().max(10000),
  netCents: z.string().regex(/^-?(?:0|[1-9]\d{0,30})$/),
});

export const StrategyFlowDetailSchema = StrategyFlowAdjustmentSchema.extend({
  flows: z.array(StrategyFlowAdjustmentSchema.shape.flows.element).max(10000),
});
