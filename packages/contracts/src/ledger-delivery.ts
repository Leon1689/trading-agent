import { z } from 'zod';
import { accountIdSchema } from './accounts.ts';
const cents = z.number().int().nonnegative().max(100000000000000);
const safe = z.number().int().nonnegative().safe();
const signed = z.number().int().safe();
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const tradeId = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[\w-]+$/);
export const LedgerDeliverySourceSchema = z.strictObject({
  kind: z.literal('HUMAN_RECONCILED'),
  accountId: accountIdSchema,
  eventId: z.string().trim().min(1).max(160),
  sourceRef: z.string().trim().min(1).max(500),
});
export const LedgerDeliveryInputSchema = z.strictObject({
  revision: safe,
  bindingRevision: safe.min(1),
  symbol,
  tradeId,
  source: LedgerDeliverySourceSchema,
  asOf: z.iso.date(),
  strikeCents: cents,
  stockFeesCents: cents,
  assignedNominalCostCents: cents.nullable(),
  multiplier: safe.min(1).max(1000000),
  standardDeliverableVerified: z.literal(true),
});
const totals = z.strictObject({
  shares: z.number().finite().nonnegative().nullable(),
  nominalCostCents: safe.nullable(),
  netOptionCashCents: signed,
  personalCostPerShare: z.number().finite().nullable(),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const LedgerDeliveryPreviewSchema = z.strictObject({
  input: LedgerDeliveryInputSchema,
  sourceId: z.string().uuid(),
  digest,
  strategy: z.enum(['CC', 'CSP']),
  contracts: safe.min(1),
  deliveredShares: z.number().int().positive().safe(),
  transferredLossCents: safe,
  before: totals,
  after: totals,
  cash: z.strictObject({
    currency: z.literal('USD'),
    grossStockCashCents: signed,
    stockFeesCents: cents,
    netStockCashCents: signed,
    basis: z.literal('CALCULATED_FROM_REVIEWED_DELIVERY'),
    brokerBalanceChanged: z.literal(false),
  }),
});
export const LedgerDeliverySaveSchema = LedgerDeliveryInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
  actualDeliveryConfirmed: z.literal(true),
});
export const LedgerDeliveryResultSchema = z.strictObject({
  symbol,
  tradeId,
  revision: safe,
  eventId: z.string().min(1),
  previewDigest: digest,
});
export const LedgerDeliveryContextInputSchema = z.strictObject({
  symbol,
  offset: safe.default(0),
  limit: safe.min(1).max(100).default(50),
});
export const LedgerDeliveryContextSchema = z.strictObject({
  symbol,
  revision: safe,
  trades: z.array(
    z.strictObject({
      id: tradeId,
      strategy: z.enum(['CC', 'CSP']),
      status: z.enum(['open', 'closed', 'expired', 'assigned']),
      contracts: safe.min(1),
      date: z.iso.date(),
      deliverySource: LedgerDeliverySourceSchema.nullable(),
      hasAssignment: z.boolean(),
    }),
  ),
  total: safe,
  nextOffset: safe.nullable(),
});
export const LedgerDeliveryAuditSchema = z.strictObject({
  symbol,
  tradeId,
  source: LedgerDeliverySourceSchema,
  previewDigest: digest,
  netStockCashCents: signed,
});
export type LedgerDeliveryInput = z.infer<typeof LedgerDeliveryInputSchema>;
export type LedgerDeliveryPreview = z.infer<typeof LedgerDeliveryPreviewSchema>;
export type LedgerDeliveryContext = z.infer<typeof LedgerDeliveryContextSchema>;
const access = {
  accountId: accountIdSchema,
  expectedBindingRevision: safe,
  allowedScopes: z
    .array(z.enum(['ledger', 'broker']))
    .max(2)
    .refine((values) => new Set(values).size === values.length),
};
export const LedgerDeliveryReadRequestSchema = z.strictObject({
  ...access,
  input: LedgerDeliveryContextInputSchema,
});
export const LedgerDeliveryPreviewRequestSchema = z.strictObject({
  ...access,
  input: LedgerDeliveryInputSchema,
});
export const LedgerDeliverySaveRequestSchema = z.strictObject({
  ...access,
  input: LedgerDeliverySaveSchema,
});
