import { z } from 'zod';
import { LedgerOpeningCoverageSchema } from './options-ledger.ts';
export const OpeningCoverageInputSchema = z.strictObject({
  symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  coverage: LedgerOpeningCoverageSchema,
});
export const OpeningCoveragePreviewSchema = z.strictObject({
  symbol: OpeningCoverageInputSchema.shape.symbol,
  revision: OpeningCoverageInputSchema.shape.revision,
  before: LedgerOpeningCoverageSchema.nullable(),
  after: LedgerOpeningCoverageSchema,
  positionAsOf: z.iso.date(),
  unchanged: z.strictObject({
    shares: z.number().finite().nonnegative(),
    nominalCostCents: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    openingNetCents: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    tradeCount: z.number().int().nonnegative(),
  }),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
});
export const OpeningCoverageSaveSchema = OpeningCoverageInputSchema.extend({
  digest: OpeningCoveragePreviewSchema.shape.digest,
  humanReviewed: z.literal(true),
});
export const OpeningCoverageResultSchema = z.strictObject({
  symbol: OpeningCoverageInputSchema.shape.symbol,
  revision: OpeningCoverageInputSchema.shape.revision,
  coverage: LedgerOpeningCoverageSchema,
  changed: z.boolean(),
});
export type OpeningCoverageInput = z.infer<typeof OpeningCoverageInputSchema>;
export type OpeningCoveragePreview = z.infer<typeof OpeningCoveragePreviewSchema>;
