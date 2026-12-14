import { z } from 'zod';
const symbol = z.string().regex(/^[A-Z0-9.-]{1,24}$/);
const text = (max: number): z.ZodString =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((value) => value.trim().length > 0);
export const planFieldsSchema = z
  .object({
    name: text(120).optional(),
    objective: text(2000).optional(),
    note: text(2000).optional(),
    riskTolerance: z.enum(['CONSERVATIVE', 'MODERATE', 'AGGRESSIVE']).optional(),
    horizonMonths: z.number().int().min(1).max(600).optional(),
    budget: z.number().positive().max(1e9).optional(),
    maxPositionWeight: z.number().positive().max(1).optional(),
    weights: z.record(symbol, z.number().positive().max(1)).optional(),
    excludedSymbols: z.array(symbol).max(100).optional(),
  })
  .strict();
export const planInputSchema = z
  .object({
    id: z.string().min(1).max(160).optional(),
    revision: z.number().int().positive().optional(),
    fields: planFieldsSchema,
    clear: z.array(planFieldsSchema.keyof()).optional(),
    sourceText: text(10_000).optional(),
  })
  .strict();
export const planIdSchema = z.string().min(1).max(160);
export const planAcceptSchema = z
  .object({ id: planIdSchema, revision: z.number().int().positive() })
  .strict();
export const planListSchema = z
  .object({
    limit: z.number().int().min(1).max(1000).optional(),
    offset: z.number().int().nonnegative().optional(),
  })
  .strict();
export const holdingsInputSchema = z.object({ snapshotId: planIdSchema }).strict();
export const opportunitiesInputSchema = z
  .object({ category: z.string().optional(), limit: z.number().int().positive().optional() })
  .strict();
export const predictionBoardInputSchema = z
  .object({
    platform: z.enum(['kalshi', 'polymarket']),
    ranking: z.enum(['volume', 'lowPrice', 'movers']),
    limit: z.number().int().positive().optional(),
  })
  .strict();
