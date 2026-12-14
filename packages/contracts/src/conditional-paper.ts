import { z } from 'zod';
import {
  localMoneySchema,
  localOptionInputSchema,
  localOrderInputSchema,
  localPaperOrderSchema,
  localPreviewSchema,
} from './local-paper.ts';
const id = z.string().min(1).max(160);
const revision = z.number().int().positive();
const kind = z.enum(['SINGLE', 'OCO']);
const legType = z.enum(['STOP_LIMIT', 'TAKE_PROFIT_LIMIT']);
const legStatus = z.enum(['ARMED', 'TRIGGERED', 'EXPIRED', 'CANCELLED', 'CANCELLED_BY_OCO']);
export const conditionalCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    kind,
    maxAgeMs: z.number().int().min(1).max(86400000),
    expiresAt: z.string(),
    legs: z
      .array(
        z
          .object({ type: legType, triggerPrice: localMoneySchema, order: localOrderInputSchema })
          .strict(),
      )
      .min(1)
      .max(2),
  })
  .strict();
export const conditionalPageSchema = z
  .object({
    limit: z.number().int().min(1).max(1000).default(200),
    offset: z.number().int().nonnegative().default(0),
  })
  .strict();
export const conditionalIdSchema = id;
export const conditionalRevisionSchema = z.object({ id, revision }).strict();
export const conditionalQuoteSchema = z
  .object({
    symbol: z.string().regex(/^[A-Z0-9.-]{1,40}$/),
    assetClass: z.enum(['STOCK', 'OPTION']),
    currency: z.literal('USD'),
    priceUnit: z.enum(['USD_PER_SHARE', 'USD_PER_UNDERLYING_UNIT']),
    contract: localOptionInputSchema
      .extend({ strike: localMoneySchema.transform(String) })
      .nullable()
      .optional(),
    price: localMoneySchema,
    asOf: z.string(),
    source: z.string().trim().min(1).max(300),
    synthetic: z.boolean(),
  })
  .strict();
export const conditionalEvaluateSchema = conditionalRevisionSchema
  .extend({ eventId: z.string().trim().min(1).max(120), quote: conditionalQuoteSchema })
  .strict();
const normalizedQuote = conditionalQuoteSchema.extend({
  price: z.string(),
  contract: localOptionInputSchema.extend({ strike: z.string() }).nullable(),
});
export const conditionalRecordSchema = z
  .object({
    id,
    revision,
    name: z.string(),
    kind,
    maxAgeMs: z.number().int().positive().max(86400000),
    expiresAt: z.iso.datetime(),
    symbol: z.string(),
    assetClass: z.enum(['STOCK', 'OPTION']),
    currency: z.literal('USD'),
    priceUnit: z.enum(['USD_PER_SHARE', 'USD_PER_UNDERLYING_UNIT']),
    accountId: z.string().nullable(),
    legs: z
      .array(
        z.object({
          id,
          type: legType,
          triggerPrice: z.string(),
          order: localPaperOrderSchema,
          status: legStatus,
        }),
      )
      .min(1)
      .max(2),
    status: z.enum(['ARMED', 'TRIGGERED', 'EXPIRED', 'CANCELLED']),
    createdAt: z.string(),
    mode: z.literal('LOCAL_CONDITIONAL_PREVIEW'),
    reservesResources: z.literal(false),
    submitsOrder: z.literal(false),
    requiresHumanConfirmation: z.literal(true),
    lastQuote: normalizedQuote.optional(),
    lastEventId: z.string().optional(),
    triggeredLegId: z.string().optional(),
    draftId: z.string().optional(),
  })
  .passthrough();
export const conditionalResultSchema = z.object({
  condition: conditionalRecordSchema,
  matched: z.boolean(),
  orderSubmitted: z.literal(false),
  draft: localPreviewSchema.omit({ confirmationToken: true }).optional(),
  requiresHumanConfirmation: z.literal(true).optional(),
  quoteAuthority: z.enum(['SYNTHETIC_SCENARIO', 'USER_REPORTED_QUOTE_UNVERIFIED']).optional(),
  reason: z.literal('EXPIRED').optional(),
  repeated: z.literal(true).optional(),
  confirmationTokenAvailable: z.literal(false).optional(),
});
export const conditionalEvaluationRecordSchema = z.object({
  inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  result: conditionalResultSchema,
});
