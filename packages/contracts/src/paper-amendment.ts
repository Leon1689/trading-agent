import { z } from 'zod';
import { PaperAccountSchema, PaperReplyIdSchema, ClientOrderIdSchema } from './ibkr-paper.ts';
import {
  AmendmentStateSchema,
  AmendmentActionSchema,
  AmendmentMessageSchema,
  AmendmentPriceSchema,
} from './amendment-state.ts';
import { OrderFieldsSchema } from './orders.ts';
const revision = z.number().int().positive().safe();
const identity = z.string().min(1).max(160);
const amount = z.string().regex(/^(?:0|[1-9]\d{0,29})$/);
const stamp = z.iso.datetime();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const binding = z.strictObject({
  accountId: PaperAccountSchema,
  selectionRevision: revision,
  orderId: identity,
  revision,
});
const price = AmendmentPriceSchema;
const challengeId = digest;
export const AmendmentRequestSchema = binding.extend({ humanReviewed: z.literal(true) });
export const AmendmentReviewRequestSchema = z.discriminatedUnion('action', [
  AmendmentRequestSchema.extend({ action: z.literal('MODIFY'), targetLimit: price }),
  AmendmentRequestSchema.extend({ action: z.enum(['ACCEPT', 'DECLINE']) }),
]);
export const AmendmentReleaseSchema = binding.extend({ challengeId });
export const AmendmentReleaseResultSchema = binding.extend({ released: z.literal(true) });
export const AmendmentConfirmSchema = AmendmentReleaseSchema.extend({
  humanConfirmed: z.literal(true),
  acknowledgeWorkingOrder: z.literal(true),
});
export const AmendmentStatusSchema = binding
  .extend({
    environment: z.literal('PAPER'),
    canAmend: z.boolean(),
    canReply: z.boolean(),
    canDecline: z.boolean(),
    canReconcile: z.boolean(),
    issue: z
      .enum([
        'DISABLED',
        'UNSUPPORTED',
        'LINKED',
        'READ_REQUIRED',
        'BUSY',
        'UNCERTAIN',
        'CLOSED',
        'EXPIRED',
      ])
      .nullable(),
    amendment: AmendmentStateSchema.nullable(),
  })
  .refine(
    (x) =>
      (!x.canAmend || (!x.issue && !x.canReply && !x.canDecline && !x.canReconcile)) &&
      (!x.canReply || (x.canDecline && !x.issue)) &&
      (!x.canReconcile ||
        (x.amendment !== null &&
          ['SUBMITTING', 'UNKNOWN', 'ACKNOWLEDGED', 'AWAITING_REPLY'].includes(
            x.amendment.stage,
          ))) &&
      (!x.canAmend ||
        !x.amendment ||
        !['SUBMITTING', 'UNKNOWN', 'ACKNOWLEDGED', 'AWAITING_REPLY'].includes(x.amendment.stage)) &&
      (!x.canDecline || x.amendment?.stage === 'AWAITING_REPLY'),
  );
export const AmendmentFieldsSchema = OrderFieldsSchema.required({
  accountId: true,
  symbol: true,
  side: true,
  positionEffect: true,
  quantity: true,
  limitPrice: true,
  timeInForce: true,
  conid: true,
})
  .extend({
    assetClass: z.literal('STOCK'),
    type: z.literal('LIMIT'),
    currency: z.literal('USD'),
    session: z.literal('REGULAR'),
  })
  .refine(
    (v) =>
      v.expiration === undefined &&
      v.right === undefined &&
      v.strike === undefined &&
      v.multiplier === undefined &&
      (v.side === 'BUY' ? v.positionEffect === 'OPEN' : v.positionEffect === 'CLOSE'),
  );
export const AmendmentTermsSchema = z
  .strictObject({
    fields: AmendmentFieldsSchema,
    brokerOrderId: z.string().regex(/^[1-9]\d{0,29}$/),
    clientOrderId: ClientOrderIdSchema,
    targetLimit: price,
  })
  .refine((v) =>
    v.fields.side === 'BUY'
      ? Number(v.targetLimit) < Number(v.fields.limitPrice)
      : Number(v.targetLimit) > Number(v.fields.limitPrice),
  );
export const AmendmentSnapshotSchema = z.strictObject({
  brokerOrderId: z.string().regex(/^[1-9]\d{0,29}$/),
  accountId: PaperAccountSchema,
  clientOrderId: ClientOrderIdSchema,
  observedAt: stamp,
  limitPrice: price,
  filledQuantity: z.number().int().nonnegative().safe(),
  remainingQuantity: z.number().int().nonnegative().safe(),
  status: z.enum([
    'Submitted',
    'PreSubmitted',
    'PartiallyFilled',
    'Filled',
    'Cancelled',
    'Canceled',
    'Expired',
    'Rejected',
  ]),
  editable: z.boolean(),
  isPaper: z.literal(true),
});
export const AmendmentEstimateSchema = z.strictObject({
  feeMinor: amount,
  observedAt: stamp,
  position: z.number().int().nonnegative().safe(),
  warning: AmendmentMessageSchema.nullable(),
});
function exactMinor(value: string, qty: number): string {
  if (!/^\d{1,8}(?:\.\d{1,4})?$/.test(value) || !Number.isSafeInteger(qty)) return '';
  const [integer = '', fraction = ''] = value.split('.');
  return String((BigInt(integer + fraction.padEnd(4, '0')) * BigInt(qty) + 99n) / 100n);
}
export const AmendmentBasisSchema = z
  .strictObject({
    terms: AmendmentTermsSchema,
    estimate: AmendmentEstimateSchema,
    observed: AmendmentSnapshotSchema,
    approvedLimitMinor: amount,
    proposedLimitMinor: amount,
    budgetRevision: revision.nullable(),
    feeCeilingMinor: amount,
    otherOrders: z.number().int().nonnegative().safe(),
  })
  .refine(
    ({
      terms: t,
      observed: o,
      estimate: e,
      feeCeilingMinor,
      approvedLimitMinor,
      proposedLimitMinor,
    }) =>
      exactMinor(t.fields.limitPrice, t.fields.quantity) === approvedLimitMinor &&
      exactMinor(t.targetLimit, t.fields.quantity) === proposedLimitMinor &&
      (t.fields.side !== 'SELL' || e.position >= t.fields.quantity) &&
      o.accountId === t.fields.accountId &&
      o.brokerOrderId === t.brokerOrderId &&
      o.clientOrderId === t.clientOrderId &&
      o.filledQuantity === 0 &&
      o.remainingQuantity === t.fields.quantity &&
      o.editable &&
      ['PreSubmitted', 'Submitted'].includes(o.status) &&
      Number(o.limitPrice) === Number(t.fields.limitPrice) &&
      BigInt(e.feeMinor) <= BigInt(feeCeilingMinor),
  );
export const AmendmentChallengeSchema = binding
  .extend({
    challengeId,
    expiresAt: stamp,
    environment: z.literal('PAPER'),
    action: AmendmentActionSchema,
    basis: AmendmentBasisSchema,
    warningMessages: z.array(AmendmentMessageSchema).max(10),
    changesQuantity: z.literal(false),
    newOrder: z.literal(false),
  })
  .refine(
    (v) =>
      v.basis.terms.fields.accountId === v.accountId &&
      (v.action === 'MODIFY') === (v.warningMessages.length === 0),
  );
export const AmendmentJournalSchema = z
  .strictObject({
    orderId: identity,
    accountId: PaperAccountSchema,
    orderRevision: revision,
    amendment: AmendmentStateSchema,
    basis: AmendmentBasisSchema,
    gatewayKey: digest,
    replyId: PaperReplyIdSchema.nullable(),
    previousHash: digest.nullable(),
    hash: digest,
  })
  .refine(
    (v) =>
      (v.amendment.stage === 'AWAITING_REPLY') === (v.replyId !== null) &&
      v.accountId === v.basis.terms.fields.accountId &&
      v.amendment.originalLimit === v.basis.terms.fields.limitPrice &&
      v.amendment.targetLimit === v.basis.terms.targetLimit &&
      (v.previousHash === null) === (v.amendment.revision === 1),
  );
export type AmendmentRequest = z.infer<typeof AmendmentRequestSchema>;
export type AmendmentReviewRequest = z.infer<typeof AmendmentReviewRequestSchema>;
export type AmendmentBasis = z.infer<typeof AmendmentBasisSchema>;
export type AmendmentTerms = z.infer<typeof AmendmentTermsSchema>;
export type AmendmentSnapshot = z.infer<typeof AmendmentSnapshotSchema>;
export type AmendmentEstimate = z.infer<typeof AmendmentEstimateSchema>;
export type AmendmentChallenge = z.infer<typeof AmendmentChallengeSchema>;
export type AmendmentStatus = z.infer<typeof AmendmentStatusSchema>;
export type AmendmentJournal = z.infer<typeof AmendmentJournalSchema>;
