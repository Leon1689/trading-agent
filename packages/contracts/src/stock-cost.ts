import { z } from 'zod';

const amount = z
  .string()
  .max(28)
  .regex(/^\d{1,14}(?:\.\d{1,2})?$/);
const signed = z
  .string()
  .max(28)
  .regex(/^-?\d{1,14}(?:\.\d{1,2})?$/);
const shares = z.string().regex(/^\d{1,13}(?:\.\d{1,6})?$/);
const decimal = z
  .string()
  .max(50)
  .regex(/^-?\d+(?:\.\d{1,8})?$/);
const flows = z.strictObject({
  openingNet: signed,
  shortSales: amount,
  shortBuybacks: amount,
  longBuys: amount,
  longSales: amount,
  optionFees: amount,
});
/** Whole-position totals only. Passing a net amount and its components together is invalid. */
export const CostScenarioSchema = z.strictObject({
  currency: z.literal('USD'),
  shares,
  nominalCost: amount,
  optionCash: z.union([z.strictObject({ netPremium: signed }), flows]),
});
export const CostAnalysisSchema = z.strictObject({
  basis: z.enum(['HYPOTHETICAL', 'PERSONAL_LEDGER']),
  currency: z.literal('USD'),
  shares: decimal,
  nominalCost: decimal,
  netPremium: decimal,
  flows: flows.nullable(),
  adjustedTotal: decimal.nullable(),
  nominalPerShare: decimal.nullable(),
  actualPerShare: decimal.nullable(),
  offsetPerShare: decimal.nullable(),
});
export type CostScenario = z.infer<typeof CostScenarioSchema>;
export type CostAnalysis = z.infer<typeof CostAnalysisSchema>;
