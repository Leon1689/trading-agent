import { z } from 'zod';
import { AccountSelectionSchema } from './account-selection.ts';
import { CostAnalysisSchema } from './stock-cost.ts';

export const PERSONAL_USD_BOOK = 'PERSONAL-USD';
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/);
export const StockCostRequestSchema = z.strictObject({
  selection: AccountSelectionSchema,
  symbol: symbol.optional(),
  snapshotId: z.string().min(1).max(160).optional(),
  allowedScopes: z
    .array(z.enum(['ledger', 'broker']))
    .min(1)
    .max(2)
    .refine((v) => new Set(v).size === v.length),
});
const nullable = z.string().max(120).nullable();
const record = z.strictObject({
  symbol,
  asOf: z.iso.date().nullable(),
  throughDate: z.iso.date().nullable(),
  lastOptionDate: z.iso.date().nullable(),
  status: z.enum([
    'READY',
    'REBIND',
    'COVERAGE_REQUIRED',
    'NO_LEDGER',
    'QUANTITY_MISMATCH',
    'REVIEW_SOURCE',
    'NO_SHARES',
  ]),
  cost: CostAnalysisSchema.nullable(),
  longContracts: z.number().int().nonnegative().nullable(),
  broker: z
    .strictObject({
      asOf: nullable,
      receivedAt: nullable,
      shares: nullable,
      costBasis: nullable,
      unit: nullable,
      mode: z.enum(['live', 'synthetic', 'unknown']),
    })
    .nullable(),
});
export const StockCostReportSchema = z.strictObject({
  selection: AccountSelectionSchema,
  revision: z.number().int().nonnegative().nullable(),
  scope: z.enum(['ACCOUNT', 'LOCAL_ONLY', 'NOT_SELECTED']),
  rows: z.array(record).max(20000),
});
export type StockCostRequest = z.infer<typeof StockCostRequestSchema>;
export type StockCostReport = z.infer<typeof StockCostReportSchema>;
export type StockCostRow = z.infer<typeof record>;
