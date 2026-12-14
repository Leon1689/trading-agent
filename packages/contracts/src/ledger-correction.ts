import { z } from 'zod';

const cents = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const signed = z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER);
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const reference = z.string().trim().min(1).max(500);
const tradeId = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[\w-]+$/);
export const LedgerCorrectionInputSchema = z.strictObject({
  revision: cents,
  symbol,
  reason: reference,
  sourceRef: reference,
  correction: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('POSITION'),
      shares: z
        .number()
        .finite()
        .nonnegative()
        .max(1e12)
        .refine((value) => Math.abs(Math.round(value * 1e6) / 1e6 - value) <= 1e-9),
      nominalCostCents: cents,
      openingNetCents: signed,
      asOf: z.iso.date(),
      note: z.string().max(500),
    }),
    z.strictObject({
      kind: z.literal('OPTION_CASH_FLOW'),
      tradeId,
      grossCents: cents,
      buybackCents: cents,
      feesCents: cents,
      date: z.iso.date(),
      note: z.string().max(500),
    }),
  ]),
});
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const totals = z.strictObject({
  shares: z.number().finite().nonnegative().nullable(),
  nominalCostCents: cents.nullable(),
  netOptionCashCents: signed,
});
export const LedgerCorrectionPreviewSchema = z.strictObject({
  input: LedgerCorrectionInputSchema,
  sourceId: z.string().uuid(),
  digest,
  differences: z
    .array(
      z.strictObject({
        field: z.enum([
          'shares',
          'nominalCostCents',
          'openingNetCents',
          'asOf',
          'note',
          'grossCents',
          'buybackCents',
          'feesCents',
          'date',
        ]),
        before: z.union([z.string(), z.number().finite()]),
        after: z.union([z.string(), z.number().finite()]),
      }),
    )
    .min(1)
    .max(5),
  before: totals,
  after: totals,
});
export const LedgerCorrectionSaveSchema = LedgerCorrectionInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
});
export const LedgerCorrectionResultSchema = z.strictObject({
  symbol,
  revision: cents,
  eventId: z.string().min(1),
  previewDigest: digest,
});
export const LedgerCorrectionAuditSchema = z.strictObject({
  kind: z.enum(['POSITION', 'OPTION_CASH_FLOW']),
  symbol,
  tradeId: tradeId.nullable(),
  reason: reference,
  sourceRef: reference,
  previewDigest: digest,
});
export const LedgerCorrectionContextInputSchema = z.strictObject({
  symbol,
  offset: cents.default(0),
  limit: cents.min(1).max(100).default(50),
});
export const LedgerCorrectionContextSchema = z.strictObject({
  symbol,
  revision: cents,
  position: z
    .strictObject({
      shares: z.number().finite().nonnegative(),
      nominalCostCents: cents,
      openingNetCents: signed,
      asOf: z.iso.date(),
      note: z.string(),
    })
    .nullable(),
  trades: z
    .array(
      z.strictObject({
        id: tradeId,
        strategy: z.enum(['CC', 'CSP']),
        status: z.enum(['open', 'closed', 'expired', 'assigned']),
        contracts: cents.min(1),
        grossCents: cents,
        buybackCents: cents,
        feesCents: cents,
        date: z.iso.date(),
        note: z.string(),
      }),
    )
    .max(100),
  total: cents,
  nextOffset: cents.nullable(),
});
export type LedgerCorrectionPreview = z.infer<typeof LedgerCorrectionPreviewSchema>;
export type LedgerCorrectionContext = z.infer<typeof LedgerCorrectionContextSchema>;
