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
export const LedgerOptionOpenEvidenceSchema = z.strictObject({
  source: LedgerDeliverySourceSchema,
  asOf: z.iso.date(),
  contracts: safe.min(1),
  grossCents: cents,
  feesCents: cents,
  contractRef: z
    .string()
    .min(1)
    .max(300)
    .refine((value) => value.trim().length > 0),
  relatedTradeId: id.nullable(),
});
export const LedgerOptionOpenInputSchema = LedgerOptionOpenEvidenceSchema.extend({
  revision: safe,
  bindingRevision: safe.min(1),
  symbol,
  strategy: z.enum(['CC', 'CSP']),
  note: z.string().max(2000),
});
const totals = z.strictObject({
  shares: z.number().finite().nonnegative().nullable(),
  nominalCostCents: safe.nullable(),
  netOptionCashCents: signed,
});
export const LedgerOptionOpenPreviewSchema = z.strictObject({
  input: LedgerOptionOpenInputSchema,
  sourceId: z.string().uuid(),
  digest,
  tradeId: id,
  before: totals,
  after: totals,
  cash: z.strictObject({
    currency: z.literal('USD'),
    netOptionCashCents: signed,
    brokerBalanceChanged: z.literal(false),
  }),
});
export const LedgerOptionOpenSaveSchema = LedgerOptionOpenInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
  actualOpeningConfirmed: z.literal(true),
});
export const LedgerOptionOpenResultSchema = z.strictObject({
  symbol,
  tradeId: id,
  revision: safe,
  eventId: z.string().min(1),
  previewDigest: digest,
});
export const LedgerOptionOpenQuerySchema = z.strictObject({
  symbol,
  offset: safe.default(0),
  limit: safe.min(1).max(100).default(50),
});
export const LedgerOptionOpenContextSchema = z.strictObject({
  symbol,
  revision: safe,
  openingCoverage: z.strictObject({ throughDate: z.iso.date(), sourceRef: z.string() }).nullable(),
  trades: z.array(
    z.strictObject({
      id,
      strategy: z.enum(['CC', 'CSP']),
      status: z.enum(['open', 'closed', 'expired', 'assigned']),
      contracts: safe.min(1),
      date: z.iso.date(),
      openEvidence: LedgerOptionOpenEvidenceSchema.nullable(),
    }),
  ),
  total: safe,
  nextOffset: safe.nullable(),
});
export const LedgerOptionOpenAuditSchema = z.strictObject({
  symbol,
  tradeId: id,
  source: LedgerDeliverySourceSchema,
  relatedTradeId: id.nullable(),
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
export const LedgerOptionOpenReadRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionOpenQuerySchema,
});
export const LedgerOptionOpenPreviewRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionOpenInputSchema,
});
export const LedgerOptionOpenSaveRequestSchema = z.strictObject({
  ...access,
  input: LedgerOptionOpenSaveSchema,
});
export type LedgerOptionOpenInput = z.infer<typeof LedgerOptionOpenInputSchema>;
export type LedgerOptionOpenPreview = z.infer<typeof LedgerOptionOpenPreviewSchema>;
export type LedgerOptionOpenContext = z.infer<typeof LedgerOptionOpenContextSchema>;
