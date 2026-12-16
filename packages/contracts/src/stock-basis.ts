import { z } from 'zod';
import { CostAnalysisSchema } from './stock-cost.ts';
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/);
const revision = z.number().int().nonnegative().safe();
export const StockBasisInputSchema = z.strictObject({
  symbol,
  revision,
  currency: z.literal('USD'),
  shares: z.string().regex(/^\d{1,13}(?:\.\d{1,6})?$/),
  nominalCost: z.string().regex(/^\d{1,13}(?:\.\d{1,2})?$/),
  openingNetPremium: z.string().regex(/^-?\d{1,13}(?:\.\d{1,2})?$/),
  asOf: z.iso.date(),
  throughDate: z.iso.date(),
  sourceRef: z.string().trim().min(1).max(300),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const StockBasisSaveSchema = StockBasisInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
  coverageConfirmed: z.literal(true),
});
export const StockBasisPreviewSchema = z.strictObject({
  input: StockBasisInputSchema,
  digest,
  cost: CostAnalysisSchema,
});
export const StockBasisResultSchema = z.strictObject({ symbol, revision, previewDigest: digest });
export type StockBasisPreview = z.infer<typeof StockBasisPreviewSchema>;
export type StockBasisInput = z.infer<typeof StockBasisInputSchema>;
