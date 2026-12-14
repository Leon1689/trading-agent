import { z } from 'zod';
import {
  conditionalCreateSchema,
  conditionalEvaluateSchema,
  conditionalRecordSchema,
  conditionalResultSchema,
} from './conditional-paper.ts';

const scopes = z.array(z.enum(['portfolio', 'compute'])).max(2);
export const ConditionalWorkspaceReadSchema = z.strictObject({
  allowedScopes: scopes,
  limit: z.number().int().min(1).max(50).default(20),
  offset: z.number().int().nonnegative().default(0),
});
export const ConditionalWorkspaceCreateSchema = z.strictObject({
  allowedScopes: scopes,
  acknowledgedLocalOnly: z.literal(true),
  input: conditionalCreateSchema,
});
export const ConditionalWorkspaceCancelSchema = z.strictObject({
  allowedScopes: scopes,
  revision: z.number().int().positive(),
});
export const ConditionalWorkspaceEvaluateSchema = z.strictObject({
  allowedScopes: scopes,
  acknowledgedLocalOnly: z.literal(true),
  input: conditionalEvaluateSchema.omit({ id: true }),
});

/** Explicit HTTP fields; historical metadata is retained in storage, never spread into this DTO. */
export const ConditionalWorkspaceRecordSchema = conditionalRecordSchema
  .pick({
    id: true,
    revision: true,
    name: true,
    kind: true,
    maxAgeMs: true,
    expiresAt: true,
    symbol: true,
    assetClass: true,
    currency: true,
    priceUnit: true,
    accountId: true,
    legs: true,
    status: true,
    createdAt: true,
    mode: true,
    reservesResources: true,
    submitsOrder: true,
    requiresHumanConfirmation: true,
    lastQuote: true,
    lastEventId: true,
    triggeredLegId: true,
    draftId: true,
  })
  .extend({
    legs: z.array(conditionalRecordSchema.shape.legs.element.strict()).min(1).max(2),
    triggerQuote: conditionalRecordSchema.shape.lastQuote,
    triggeredAt: z.iso.datetime().optional(),
    cancelledAt: z.iso.datetime().optional(),
    expiredAt: z.iso.datetime().optional(),
  })
  .strict()
  .superRefine((record, context) => {
    const inconsistent =
      record.legs.length !== (record.kind === 'OCO' ? 2 : 1) ||
      new Set(record.legs.map((leg) => leg.id)).size !== record.legs.length ||
      record.priceUnit !==
        (record.assetClass === 'OPTION' ? 'USD_PER_UNDERLYING_UNIT' : 'USD_PER_SHARE') ||
      record.legs.some(
        (leg) =>
          leg.order.symbol !== record.symbol ||
          leg.order.assetClass !== record.assetClass ||
          leg.order.accountId !== record.accountId ||
          leg.order.currency !== record.currency,
      ) ||
      (record.status !== 'TRIGGERED' && record.legs.some((leg) => leg.status !== record.status)) ||
      (record.status === 'TRIGGERED' &&
        (!record.draftId ||
          !record.triggeredLegId ||
          record.legs.some(
            (leg) =>
              leg.status !== (leg.id === record.triggeredLegId ? 'TRIGGERED' : 'CANCELLED_BY_OCO'),
          ) ||
          record.legs.filter(
            (leg) => leg.status === 'TRIGGERED' && leg.id === record.triggeredLegId,
          ).length !== 1));
    if (inconsistent)
      context.addIssue({
        code: 'custom',
        message: 'Conditional record identity or lifecycle is inconsistent.',
      });
  });
export type ConditionalWorkspaceRecord = z.infer<typeof ConditionalWorkspaceRecordSchema>;
export const ConditionalWorkspaceCapabilitiesSchema = z.strictObject({
  mode: z.literal('LOCAL_CONDITIONAL_PREVIEW'),
  reservesResources: z.literal(false),
  submitsOrder: z.literal(false),
  automaticEvaluation: z.literal(false),
  brokerNativeConditions: z.literal('BLOCKED'),
  brokerOco: z.literal('BLOCKED'),
  brokerMultileg: z.literal('BLOCKED'),
  reason: z.literal('BROKER_CONDITION_ADAPTER_NOT_IMPLEMENTED'),
});
export const ConditionalWorkspacePageSchema = z.strictObject({
  items: z.array(ConditionalWorkspaceRecordSchema).max(50),
  limit: z.number().int().min(1).max(50),
  offset: z.number().int().nonnegative(),
  hasMore: z.boolean(),
  capabilities: ConditionalWorkspaceCapabilitiesSchema,
});
export const ConditionalWorkspaceResultSchema = conditionalResultSchema
  .extend({
    condition: ConditionalWorkspaceRecordSchema,
    confirmationTokenAvailable: z.literal(false),
  })
  .strict()
  .superRefine((result, context) => {
    const leg = result.condition.legs.find((item) => item.id === result.condition.triggeredLegId);
    if (
      result.matched !== (result.condition.status === 'TRIGGERED') ||
      (result.matched &&
        (!result.draft ||
          result.draft.id !== result.condition.draftId ||
          !leg ||
          JSON.stringify(result.draft.order) !== JSON.stringify(leg.order))) ||
      (!result.matched && result.draft) ||
      (result.reason === 'EXPIRED') !== (result.condition.status === 'EXPIRED')
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Conditional result does not match the fixed rule and draft.',
      });
    }
  });
