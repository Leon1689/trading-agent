import { z } from 'zod';

const finite = z.number().finite();
const timing = z.enum(['END_OF_YEAR', 'START_OF_YEAR']);
export const CompoundingInputSchema = z.strictObject({
  principal: finite.nonnegative(),
  annualRate: finite.min(-1),
  years: finite.int().min(0).max(100),
  annualContribution: finite.nonnegative().optional(),
  contributionTiming: timing.optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  priorResult: finite.optional(),
});
export const CompoundingResultSchema = z.strictObject({
  calculationVersion: z.literal('annual-compounding-v1'),
  principal: finite.nonnegative(),
  annualRate: finite.min(-1),
  years: finite.int().min(0).max(100),
  annualContribution: finite.nonnegative(),
  contributionTiming: timing,
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  formula: z.enum(['B[t] = B[t-1] × (1 + r) + A', 'B[t] = (B[t-1] + A) × (1 + r)']),
  result: finite,
  totalContributions: finite,
  contributedCapital: finite,
  totalGrowth: finite,
  series: z
    .array(
      z.strictObject({
        year: finite.int().min(0).max(100),
        openingBalance: finite,
        contribution: finite,
        growth: finite,
        balance: finite,
      }),
    )
    .min(1)
    .max(101),
  assumptions: z.array(z.string()).max(3),
  comparison: z
    .strictObject({
      providedResult: finite,
      recalculatedResult: finite,
      difference: finite,
      absoluteTolerance: finite.positive(),
      status: z.enum(['MATCH_WITHIN_TOLERANCE', 'DIFFERENT']),
      reason: z.string(),
    })
    .nullable(),
});
