import { z } from 'zod';
export const localMoneySchema = z.union([z.string(), z.number().finite()]);
export const localOptionInputSchema = z
  .object({
    right: z.enum(['CALL', 'PUT']),
    underlying: z.string().regex(/^[A-Z0-9.-]{1,24}$/),
    multiplier: z.number().int().min(1).max(1000000),
    strike: localMoneySchema,
    expiration: z.iso.date(),
    standardDeliverableVerified: z.literal(true),
  })
  .strict();
export const localOrderInputSchema = z
  .object({
    accountId: z.string().min(1).max(160).nullable().optional(),
    symbol: z.string().regex(/^[A-Z0-9.-]{1,40}$/),
    assetClass: z.enum(['STOCK', 'OPTION']),
    side: z.enum(['BUY', 'SELL']),
    positionEffect: z.enum(['OPEN', 'CLOSE']),
    quantity: z.number().int().min(1).max(1000000),
    type: z.literal('LIMIT'),
    limitPrice: localMoneySchema,
    currency: z.literal('USD'),
    timeInForce: z.enum(['DAY', 'GTC']),
    session: z.literal('REGULAR'),
    estimatedFees: localMoneySchema,
    contract: localOptionInputSchema.nullable().optional(),
  })
  .strict();
const orderCommon = localOrderInputSchema
  .omit({
    assetClass: true,
    contract: true,
    accountId: true,
    limitPrice: true,
    estimatedFees: true,
  })
  .extend({
    accountId: z.string().nullable(),
    limitPrice: z.string().regex(/^\d{1,10}\.\d{2}$/),
    estimatedFees: z.string().regex(/^\d{1,10}\.\d{2}$/),
    mode: z.literal('LOCAL_PAPER'),
  });
export const localPaperOrderSchema = z.discriminatedUnion('assetClass', [
  orderCommon.extend({ assetClass: z.literal('STOCK'), contract: z.null() }).strict(),
  orderCommon
    .extend({
      assetClass: z.literal('OPTION'),
      contract: localOptionInputSchema.extend({ strike: z.string() }),
    })
    .strict(),
]);
export const localPreviewSchema = z
  .object({
    id: z.string(),
    confirmationToken: z.string(),
    expiresAt: z.iso.datetime(),
    order: localPaperOrderSchema,
    status: z.literal('DRAFT'),
    executionEnabled: z.boolean(),
    requiresHumanConfirmation: z.literal(true),
  })
  .strict();
export const localOrderRecordSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    order: localPaperOrderSchema,
    status: z.enum(['DRAFT', 'OPEN', 'PARTIALLY_FILLED', 'FILLED', 'CANCELLED', 'EXPIRED']),
    expiresAt: z.iso.datetime().optional(),
    acceptedAt: z.iso.datetime().optional(),
    tokenHash: z.string().optional(),
    accountRevision: z.number().int().positive().nullable().optional(),
    remainingQuantity: z.number().int().nonnegative().optional(),
    filledQuantity: z.number().int().nonnegative().optional(),
    paidFeesCents: z.number().int().nonnegative().optional(),
  })
  .passthrough();

const idSchema = z.string().min(1).max(160);
const revisionSchema = z.number().int().positive();
const centsSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const amountSchema = z.string().regex(/^\d{1,14}\.\d{2}$/);
export const localAccountCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(160),
    currency: z.literal('USD'),
    initialCash: localMoneySchema,
  })
  .strict();
export const localConfirmSchema = z
  .object({ id: idSchema, confirmationToken: z.string().min(1).max(160) })
  .strict();
export const localRevisionSchema = z.object({ id: idSchema, revision: revisionSchema }).strict();
export const localFillInputSchema = localRevisionSchema
  .extend({
    quantity: z.number().int().min(1).max(1000000),
    price: localMoneySchema,
    fee: localMoneySchema,
    eventId: z.string().min(1).max(120),
  })
  .strict();
export const localIdSchema = idSchema;
export const localPolicySchema = z
  .object({
    mode: z.enum(['READ_ONLY', 'LOCAL_PAPER', 'IBKR_PAPER']),
    orderPreviewTtlMs: z.number().int().positive().max(86400000),
  })
  .strict();
const positionCommon = z.object({
  symbol: z.string().regex(/^[A-Z0-9.-]{1,40}$/),
  quantity: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
});
export const localPositionSchema = z.discriminatedUnion('assetClass', [
  positionCommon.extend({ assetClass: z.literal('STOCK'), contract: z.null() }).passthrough(),
  positionCommon
    .extend({
      assetClass: z.literal('OPTION'),
      contract: localOptionInputSchema.extend({ strike: amountSchema }),
    })
    .passthrough(),
]);
export const localAccountRecordSchema = z
  .object({
    id: idSchema,
    revision: revisionSchema,
    name: z.string(),
    currency: z.literal('USD'),
    cashCents: centsSchema,
    positions: z.record(z.string(), localPositionSchema),
    mode: z.literal('LOCAL_PAPER'),
    initialCash: amountSchema,
  })
  .passthrough()
  .refine(
    (row) => Object.entries(row.positions).every(([key, p]) => key === p.symbol),
    'Position keys must match symbols.',
  );
export const localFillRecordSchema = z
  .object({
    id: idSchema,
    revision: revisionSchema,
    orderId: idSchema,
    accountId: idSchema,
    symbol: z.string(),
    quantity: z.number().int().positive(),
    price: amountSchema,
    fee: amountSchema,
    synthetic: z.literal(true),
    source: z.literal('USER_SIMULATION_INPUT'),
    occurredAt: z.iso.datetime(),
  })
  .passthrough();

export const localReplaceInputSchema = localRevisionSchema
  .extend({ patch: localOrderInputSchema.partial().strict() })
  .strict();
export const localAccountViewSchema = localAccountRecordSchema.and(
  z.object({ cash: z.string(), synthetic: z.literal(true) }),
);
export const localPaperStatusSchema = z
  .object({
    mode: z.enum(['READ_ONLY', 'LOCAL_PAPER', 'IBKR_PAPER']),
    enabled: z.boolean(),
    synthetic: z.literal(true),
  })
  .strict();
export const localPaperChallengeSchema = z
  .object({
    id: localIdSchema,
    challengeId: z.string().min(32),
    expiresAt: z.iso.datetime(),
    order: localPaperOrderSchema,
    synthetic: z.literal(true),
  })
  .strict();
export const localPaperConfirmInputSchema = z
  .object({ challengeId: z.string().min(32).max(160) })
  .strict();
export const localPaperOrderListSchema = z.array(localOrderRecordSchema.omit({ tokenHash: true }));
