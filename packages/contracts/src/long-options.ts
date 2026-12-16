import { z } from 'zod';
import { LedgerDeliverySourceSchema } from './ledger-delivery.ts';
import { accountIdSchema } from './account-id.ts';

const count = z.number().int().nonnegative().safe();
const signed = z.number().int().safe();
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-]{0,23}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
/** Total USD cents per confirmed receipt. A zero-value expiry is not a sale. */
export const LongOptionReceiptSchema = z.strictObject({
  symbol,
  source: LedgerDeliverySourceSchema,
  asOf: z.iso.date(),
  side: z.enum(['BUY_OPEN', 'SELL_CLOSE', 'EXPIRE']),
  contractRef: z.string().trim().min(1).max(300),
  contracts: count.min(1).max(1000000),
  grossCents: count.max(100000000000000),
  feesCents: count.max(100000000000000),
});
export const LongOptionListSchema = z.array(LongOptionReceiptSchema).max(100000);
export const LongOptionInputSchema = LongOptionReceiptSchema.extend({
  revision: count,
  bindingRevision: count.min(1),
});
export const LongOptionSaveSchema = LongOptionInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
  actualReceiptConfirmed: z.literal(true),
});
const totals = z.strictObject({
  shares: z.number().nonnegative().nullable(),
  nominalCostCents: count.nullable(),
  netOptionCashCents: signed,
});
export const LongOptionPreviewSchema = z.strictObject({
  input: LongOptionInputSchema,
  sourceId: z.string().uuid(),
  digest,
  before: totals,
  after: totals,
  contractsRemaining: count,
  cash: z.strictObject({
    currency: z.literal('USD'),
    netOptionCashCents: signed,
    brokerBalanceChanged: z.literal(false),
  }),
});
export const LongOptionAuditSchema = z.strictObject({
  symbol,
  source: LedgerDeliverySourceSchema,
  side: LongOptionReceiptSchema.shape.side,
  previewDigest: digest,
  netOptionCashCents: signed,
});
export const LongOptionResultSchema = z.strictObject({
  symbol,
  revision: count,
  eventId: z.string().min(1),
  previewDigest: digest,
});
export const LongOptionQuerySchema = z.strictObject({
  symbol,
  offset: count.default(0),
  limit: count.min(1).max(100).default(50),
});
export const LongOptionContextSchema = z.strictObject({
  symbol,
  revision: count,
  receipts: z.array(LongOptionReceiptSchema).max(100),
  total: count,
  nextOffset: count.nullable(),
});
const access = {
  accountId: accountIdSchema,
  expectedBindingRevision: count,
  allowedScopes: z
    .array(z.enum(['ledger', 'broker']))
    .max(2)
    .refine((v) => new Set(v).size === v.length),
};
export const LongOptionReadRequestSchema = z.strictObject({
  ...access,
  input: LongOptionQuerySchema,
});
export const LongOptionPreviewRequestSchema = z.strictObject({
  ...access,
  input: LongOptionInputSchema,
});
export const LongOptionSaveRequestSchema = z.strictObject({
  ...access,
  input: LongOptionSaveSchema,
});
export type LongOptionInput = z.infer<typeof LongOptionInputSchema>;
export type LongOptionPreview = z.infer<typeof LongOptionPreviewSchema>;
export type LongOptionContext = z.infer<typeof LongOptionContextSchema>;
