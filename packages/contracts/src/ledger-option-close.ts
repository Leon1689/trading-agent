import { z } from 'zod';
import { accountIdSchema } from './accounts.ts';
import { LedgerDeliverySourceSchema } from './ledger-delivery.ts';
const safe = z.number().int().nonnegative().safe();
const cents = safe.max(100000000000000);
const signed = z.number().int().safe();
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const id = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[\w-]+$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const LedgerOptionCloseEvidenceSchema = z.strictObject({
  source: LedgerDeliverySourceSchema,
  sourceTradeId: id,
  asOf: z.iso.date(),
  contracts: safe.min(1),
  openingGrossCents: cents,
  openingFeesCents: cents,
  buybackCents: cents,
  closingFeesCents: cents,
});
export const LedgerOptionCloseInputSchema = z.strictObject({
  revision: safe,
  bindingRevision: safe.min(1),
  symbol,
  tradeId: id,
  source: LedgerDeliverySourceSchema,
  asOf: z.iso.date(),
  contracts: safe.min(1),
  openingGrossCents: cents,
  openingFeesCents: cents,
  buybackCents: cents,
  closingFeesCents: cents,
});
const totals = z.strictObject({
  shares: z.number().finite().nonnegative().nullable(),
  nominalCostCents: safe.nullable(),
  netOptionCashCents: signed,
});
export const LedgerOptionClosePreviewSchema = z.strictObject({
  input: LedgerOptionCloseInputSchema,
  sourceId: z.string().uuid(),
  digest,
  closedTradeId: id,
  remainingContracts: safe,
  before: totals,
  after: totals,
  cash: z.strictObject({
    currency: z.literal('USD'),
    buybackCents: cents,
    closingFeesCents: cents,
    netOptionCashCents: signed,
    brokerBalanceChanged: z.literal(false),
  }),
});
export const LedgerOptionCloseSaveSchema = LedgerOptionCloseInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
  actualBuybackConfirmed: z.literal(true),
});
export const LedgerOptionCloseResultSchema = z.strictObject({
  symbol,
  tradeId: id,
  closedTradeId: id,
  revision: safe,
  eventId: z.string().min(1),
  previewDigest: digest,
});
export const LedgerOptionCloseQuerySchema = z.strictObject({
  symbol,
  offset: safe.default(0),
  limit: safe.min(1).max(100).default(50),
});
export const LedgerOptionCloseContextSchema = z.strictObject({
  symbol,
  revision: safe,
  trades: z.array(
    z.strictObject({
      id,
      strategy: z.enum(['CC', 'CSP']),
      status: z.enum(['open', 'closed', 'expired', 'assigned']),
      contracts: safe.min(1),
      date: z.iso.date(),
      grossCents: cents,
      feesCents: safe,
      buybackCents: cents,
      eligible: z.boolean(),
      closeEvidence: LedgerOptionCloseEvidenceSchema.nullable(),
    }),
  ),
  total: safe,
  nextOffset: safe.nullable(),
});
export const LedgerOptionCloseAuditSchema = z.strictObject({
  symbol,
  tradeId: id,
  closedTradeId: id,
  source: LedgerDeliverySourceSchema,
  previewDigest: digest,
  netOptionCashCents: signed,
});
const access = {
  accountId: accountIdSchema,
  expectedBindingRevision: safe,
  allowedScopes: z
    .array(z.enum(['ledger', 'broker']))
    .max(2)
    .refine((v) => new Set(v).size === v.length),
};
export const LedgerOptionCloseReadRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionCloseQuerySchema,
});
export const LedgerOptionClosePreviewRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionCloseInputSchema,
});
export const LedgerOptionCloseSaveRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionCloseSaveSchema,
});
export type LedgerOptionCloseInput = z.infer<typeof LedgerOptionCloseInputSchema>;
export type LedgerOptionClosePreview = z.infer<typeof LedgerOptionClosePreviewSchema>;
export type LedgerOptionCloseContext = z.infer<typeof LedgerOptionCloseContextSchema>;
