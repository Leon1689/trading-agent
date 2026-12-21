import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { AmendmentStateSchema } from './amendment-state.ts';
import { WheelOrderResourceLinksSchema } from './order-resources.ts';
import { z } from 'zod';
import { BudgetAssessmentSchema, BudgetCommitmentSchema } from './execution-budget.ts';
import { OrderResourceReviewSchema } from './order-resources.ts';

const id = z.string().min(1).max(160);
const revision = z.number().int().positive();
const price = z
  .string()
  .regex(/^\d{1,8}(?:\.\d{1,4})?$/)
  .refine((value) => Number(value) > 0);
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value,
  );
export const HumanOrderActionSchema = z.enum(['SUBMIT', 'REPLY', 'DECLINE', 'CANCEL']);
export const OrderFieldsSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema.optional(),
  symbol: z
    .string()
    .regex(/^[A-Z][A-Z0-9.\-]{0,23}$/)
    .optional(),
  assetClass: z.enum(['STOCK', 'OPTION']).optional(),
  side: z.enum(['BUY', 'SELL']).optional(),
  positionEffect: z.enum(['OPEN', 'CLOSE']).optional(),
  quantity: z.number().int().positive().max(1000000).optional(),
  type: z.literal('LIMIT').optional(),
  limitPrice: price.optional(),
  currency: z.literal('USD').optional(),
  timeInForce: z.enum(['DAY', 'GTC']).optional(),
  session: z.literal('REGULAR').optional(),
  conid: z.number().int().positive().max(1e12).optional(),
  expiration: day.optional(),
  right: z.enum(['CALL', 'PUT']).optional(),
  strike: price.optional(),
  multiplier: z.number().int().positive().max(1000000).optional(),
});
export const OrderEditRecordSchema = z.strictObject({
  fromRevision: z.number().int().positive(),
  at: z.iso.datetime(),
  before: OrderFieldsSchema,
  after: OrderFieldsSchema,
});
export const OrderEditPreviewSchema = z.strictObject({
  id,
  revision,
  before: OrderFieldsSchema,
  after: OrderFieldsSchema,
});
export type OrderFields = z.infer<typeof OrderFieldsSchema>;
export type OrderFieldName = keyof OrderFields;
export const OrderFieldNameSchema = OrderFieldsSchema.keyof();
export const UpsertOrderSchema = z.strictObject({
  id: id.optional(),
  revision: revision.optional(),
  fields: z.record(z.string(), z.unknown()),
  clear: z.array(OrderFieldNameSchema).default([]),
});
export const VersionedOrderSchema = z.strictObject({ id, revision });
export const ReplacementPlanRequestSchema = z.strictObject({
  revision,
  targetTotalQuantity: z.number().int().positive().max(1000000),
  limitPrice: price,
});
export const ReplacementPlanSchema = z.strictObject({
  id,
  sourceFieldsHash: z.string().regex(/^[a-f0-9]{64}$/),
  targetTotalQuantity: z.number().int().positive().max(1000000),
  limitPrice: price,
  createdAt: z.iso.datetime(),
  replacementOrderId: id.nullable(),
});
export const ReplacementOriginSchema = z.strictObject({
  sourceOrderId: id,
  sourceRevision: revision,
  sourceFieldsHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceReceiptHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceClientOrderId: id,
  sourceBrokerOrderId: id,
  planId: id,
  targetTotalQuantity: z.number().int().positive().max(1000000),
  filledQuantity: z.number().int().nonnegative().max(1000000),
});
export const OrderIdSchema = z.strictObject({ id });
export const OrderListSchema = z.strictObject({ chatId: id.optional() });
export const HumanReviewSchema = z.strictObject({
  resourceLinks: WheelOrderResourceLinksSchema.optional(),
  id,
  revision,
  action: HumanOrderActionSchema,
  wheelEvidence: z.record(z.string(), z.unknown()).optional(),
});
export const HumanConfirmSchema = z.strictObject({
  id,
  revision,
  confirmationToken: z.string().min(1).max(1000),
});

const receiptValue = z.union([z.string(), z.number().finite()]).nullable().optional();
const reportedTif = z.enum(['DAY', 'GTC', 'CLOSE']).nullable();
const inactiveDetail = z.union([
  z.strictObject({
    kind: z.literal('MATCHED'),
    notSubmitted: z.boolean(),
    cannotCancel: z.boolean().nullable(),
    listTif: reportedTif,
    detailTif: reportedTif,
  }),
  z.strictObject({ kind: z.enum(['UNAVAILABLE', 'MISMATCH']) }),
]);
export const LookupStatusSchema = z.enum([
  'Inactive',
  'PendingSubmit',
  'PreSubmitted',
  'Submitted',
  'PartiallyFilled',
  'Partially Filled',
  'PendingCancel',
  'PreCancelled',
  'Cancelled',
  'Canceled',
  'Rejected',
  'Expired',
  'Filled',
]);
/** A submission acknowledgment may precede the first complete book. A pending
 * cancellation, a final-looking status or zero remaining cannot begin another one. */
export const CancellableReceiptSchema = z.object({
  status: LookupStatusSchema.extract([
    'PendingSubmit',
    'PreSubmitted',
    'Submitted',
    'PartiallyFilled',
    'Partially Filled',
  ]),
  remainingQuantity: z
    .union([z.number().positive(), z.string().regex(/^(?!0+(?:\.0+)?$)\d{1,16}(?:\.\d{1,6})?$/)])
    .nullish(),
});
const LookupDetailSchema = z.union([
  z.strictObject({ kind: z.enum(['UNAVAILABLE', 'UNVERIFIED', 'NOT_REQUESTED']) }),
  z.strictObject({ kind: z.literal('DETAIL_ONLY'), status: LookupStatusSchema }),
]);
export const MissingOrderObservationSchema = z.strictObject({ lookupMiss: LookupDetailSchema });
export const OrderLookupGapSchema = z.strictObject({
  since: z.iso.datetime(),
  detail: LookupDetailSchema,
});
export const OrderReceiptSchema = z
  .object({
    inactiveDetail: inactiveDetail.optional(),
    orderId: receiptValue,
    status: z.string().nullable().optional(),
    filledQuantity: receiptValue,
    remainingQuantity: receiptValue,
    avgPrice: receiptValue,
    snapshot: z.boolean().nullable().optional(),
  })
  .passthrough();
const approval = z
  .object({
    accountResourceVersion: z.string().min(1).max(256).optional(),
    tokenHash: z.string(),
    termsHash: z.string().min(1).optional(),
    budgetPolicyRevision: z.number().int().positive().nullable().optional(),
    protectionVersion: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    action: HumanOrderActionSchema,
    expiresAt: z.number().finite(),
    previewHash: z.string().optional(),
    wheel: z.record(z.string(), z.unknown()).nullable(),
  })
  .passthrough();
/** Additional old metadata survives read/modify/write during incremental migration. */
export const OrderRecordSchema = z
  .object({
    id,
    revision,
    fields: OrderFieldsSchema,
    replacementPlan: ReplacementPlanSchema.optional(),
    amendment: AmendmentStateSchema.optional(),
    replacementOrigin: ReplacementOriginSchema.optional(),
    accountResourceReview: OrderResourceReviewSchema.nullable().optional(),
    lastEdit: OrderEditRecordSchema.optional(),
    status: z.enum([
      'NEEDS_INPUT',
      'READY',
      'PREVIEWED',
      'SUBMITTING',
      'UNKNOWN',
      'AWAITING_BROKER_REPLY',
      'ACKNOWLEDGED',
      'CANCEL_PENDING',
      'REJECTED',
      'DECLINED',
      'DISCARDED',
    ]),
    clientOrderId: z.string().min(1),
    budgetCommitment: BudgetCommitmentSchema.optional(),
    budgetSubmittedAt: z.iso.datetime().optional(),
    budgetAssessment: BudgetAssessmentSchema.nullable().optional(),
    chatId: z.string().nullable().optional(),
    sources: z
      .array(
        z
          .object({ actor: z.string(), message: z.string().nullable(), at: z.string() })
          .passthrough(),
      )
      .optional(),
    missing: z
      .array(z.object({ field: OrderFieldNameSchema, question: z.string() }).passthrough())
      .optional(),
    approval: approval.nullable().optional(),
    preview: z.record(z.string(), z.unknown()).nullable().optional(),
    previewHash: z.string().optional(),
    expiresAt: z.string().optional(),
    brokerOrderId: z.string().optional(),
    replyId: z.string().nullable().optional(),
    warnings: z.array(z.string()).optional(),
    pendingAction: HumanOrderActionSchema.nullable().optional(),
    submissionStartedAt: z.string().optional(),
    receipt: OrderReceiptSchema.nullable().optional(),
    lookupGap: OrderLookupGapSchema.optional(),
    wheel: z.record(z.string(), z.unknown()).nullable().optional(),
  })
  .passthrough();

const reviewableState = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('PREVIEWED') }),
  z.strictObject({ kind: z.literal('AWAITING_BROKER_REPLY') }),
  z.strictObject({ kind: z.literal('ACKNOWLEDGED') }),
  z.strictObject({
    kind: z.literal('PARTIALLY_FILLED'),
    filledQuantity: z.number().positive(),
    remainingQuantity: z.number().positive(),
  }),
]);
export const OrderStateSchema = z.union([
  reviewableState,
  z.strictObject({ kind: z.literal('INACTIVE') }),
  z.strictObject({ kind: z.literal('UNMATCHED') }),
  z.strictObject({ kind: z.literal('NEEDS_INPUT') }),
  z.strictObject({ kind: z.literal('READY') }),
  z.strictObject({
    kind: z.literal('AWAITING_HUMAN'),
    action: HumanOrderActionSchema,
    previous: reviewableState,
  }),
  z.strictObject({ kind: z.literal('SUBMITTING'), action: HumanOrderActionSchema.nullable() }),
  z.strictObject({ kind: z.literal('UNKNOWN'), action: HumanOrderActionSchema.nullable() }),
  z.strictObject({
    kind: z.literal('FILLED'),
    filledQuantity: z.number().nonnegative(),
    remainingQuantity: z.literal(0),
  }),
  z.strictObject({ kind: z.literal('CANCEL_PENDING') }),
  z.strictObject({ kind: z.literal('CANCELLED') }),
  z.strictObject({ kind: z.literal('EXPIRED'), reason: z.literal('BROKER_REPORTED') }),
  z.strictObject({ kind: z.literal('REJECTED') }),
  z.strictObject({ kind: z.literal('DECLINED') }),
  z.strictObject({ kind: z.literal('DISCARDED') }),
]);
