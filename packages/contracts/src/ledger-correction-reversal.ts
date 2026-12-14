import { z } from 'zod';
import { LedgerCorrectionPreviewSchema, LedgerCorrectionAuditSchema } from './ledger-correction.ts';
const revision = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const symbol = z.string().regex(/^[A-Z0-9][A-Z0-9.\-^/]{0,23}$/);
const reference = z.string().trim().min(1).max(500);
const eventId = z.string().regex(/^[a-f0-9-]{36}:[1-9]\d{0,15}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const LedgerCorrectionReversalQuerySchema = z.strictObject({ symbol });
export const LedgerCorrectionReversalContextSchema = z.strictObject({
  symbol,
  revision,
  limitation: z.literal('LATEST_LEDGER_CHANGE_ONLY'),
  candidate: z
    .strictObject({
      eventId,
      revision,
      createdAt: z.iso.datetime(),
      correction: LedgerCorrectionAuditSchema,
    })
    .nullable(),
});
export const LedgerCorrectionReversalInputSchema = z.strictObject({
  symbol,
  revision,
  sourceEventId: eventId,
  reason: reference,
  sourceRef: reference,
});
export const LedgerCorrectionReversalPreviewSchema = z.strictObject({
  input: LedgerCorrectionReversalInputSchema,
  sourceId: z.string().uuid(),
  digest,
  original: LedgerCorrectionReversalContextSchema.shape.candidate.unwrap(),
  differences: LedgerCorrectionPreviewSchema.shape.differences,
  before: LedgerCorrectionPreviewSchema.shape.before,
  after: LedgerCorrectionPreviewSchema.shape.after,
});
export const LedgerCorrectionReversalSaveSchema = LedgerCorrectionReversalInputSchema.extend({
  digest,
  humanReviewed: z.literal(true),
});
export const LedgerCorrectionReversalResultSchema = z.strictObject({
  symbol,
  revision,
  eventId,
  reversedEventId: eventId,
  previewDigest: digest,
});
export const LedgerCorrectionReversalAuditSchema = z.strictObject({
  symbol,
  reversedEventId: eventId,
  reason: reference,
  sourceRef: reference,
  previewDigest: digest,
});
export type LedgerCorrectionReversalInput = z.infer<typeof LedgerCorrectionReversalInputSchema>;
export type LedgerCorrectionReversalPreview = z.infer<typeof LedgerCorrectionReversalPreviewSchema>;
export type LedgerCorrectionReversalContext = z.infer<typeof LedgerCorrectionReversalContextSchema>;
