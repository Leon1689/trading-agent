import { IbkrPaperAccountIdSchema } from './account-id.ts';
import { OrderRecordSchema, OrderStateSchema } from './orders.ts';
import { PaperOrderSchema } from './ibkr-paper.ts';
import { ChatContextFields } from './chat-context.ts';
import { pageInteger } from './http-parameters.ts';
import { AccessScopeSchema, AccessScopesSchema } from './access-scopes.ts';
import { WheelOrderResourceLinksSchema } from './order-resources.ts';
import { ChatImageSchema } from './image-input.ts';
import { z } from 'zod';
import { DailyScheduleSchema } from './daily-schedule.ts';

export const JsonValueSchema = z.json();
export type JsonValue = z.infer<typeof JsonValueSchema>;
export const JsonObjectSchema = z.record(z.string(), JsonValueSchema);
export type JsonObject = z.infer<typeof JsonObjectSchema>;
export const ResourceIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/);
export const RevisionSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
export const ApiScopeSchema = AccessScopeSchema;
export const ApiScopesSchema = AccessScopesSchema.refine(
  (scopes) => new Set(scopes).size === scopes.length,
  'Scopes must be unique.',
);
export type ApiScope = z.infer<typeof ApiScopeSchema>;
export const EmptyBodySchema = z.strictObject({});
export const RevisionBodySchema = z.strictObject({ revision: RevisionSchema });
export const PageQuerySchema = z.strictObject({
  limit: pageInteger(1, 200).default(50),
  offset: pageInteger(0, 1_000_000).default(0),
});
export const ChatListQuerySchema = PageQuerySchema.extend({
  query: z.string().max(300).optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
});
export const CreateChatSchema = z.strictObject({
  title: z.string().trim().min(1).max(200).optional(),
});
export const UpdateChatSchema = z
  .strictObject({
    revision: RevisionSchema,
    title: z.string().trim().min(1).max(200).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .refine(
    (input) =>
      input.title !== undefined || input.pinned !== undefined || input.archived !== undefined,
    'At least one change is required.',
  );
export const ChatAttachmentSchema = ChatImageSchema;
export const SendChatSchema = z.strictObject({
  ...ChatContextFields,
  memoryRevision: z.number().int().nonnegative().safe().optional(),
  message: z.string().trim().min(1).max(20_000),
  allowedScopes: ApiScopesSchema.default(['market', 'compute', 'predict']),
  attachments: z.array(ChatAttachmentSchema).max(4).default([]),
});
export const TaskInvocationSchema = z.strictObject({
  input: JsonObjectSchema,
  allowedScopes: ApiScopesSchema.default(['market', 'compute', 'predict']),
  chatId: ResourceIdSchema.optional(),
});
export const AccountQuerySchema = z.strictObject({
  accountId: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,40}$/)
    .optional(),
});
export const PositionBriefQuerySchema = z.strictObject({
  accountId: z
    .string()
    .regex(/^[A-Za-z0-9-]{1,40}$/)
    .optional(),
  snapshotId: ResourceIdSchema.optional(),
});
export const OrderListQuerySchema = z.strictObject({ chatId: ResourceIdSchema.optional() });
const price = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,4})?$/)
  .refine((value) => Number(value) > 0);
export const OrderFieldsSchema = z.strictObject({
  accountId: IbkrPaperAccountIdSchema.optional(),
  symbol: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9.-]{0,23}$/)
    .optional(),
  assetClass: z.enum(['STOCK', 'OPTION']).optional(),
  side: z.enum(['BUY', 'SELL']).optional(),
  positionEffect: z.enum(['OPEN', 'CLOSE']).optional(),
  quantity: z.number().int().min(1).max(1_000_000).optional(),
  type: z.literal('LIMIT').optional(),
  limitPrice: price.optional(),
  currency: z.literal('USD').optional(),
  timeInForce: z.enum(['DAY', 'GTC']).optional(),
  session: z.literal('REGULAR').optional(),
  conid: z.number().int().min(1).max(1_000_000_000_000).optional(),
  expiration: z.iso.date().optional(),
  right: z.enum(['CALL', 'PUT']).optional(),
  strike: price.optional(),
  multiplier: z.number().int().min(1).max(1_000_000).optional(),
});
export const CreateOrderDraftSchema = z.strictObject({
  fields: OrderFieldsSchema,
  chatId: ResourceIdSchema.optional(),
});
export const UpdateOrderDraftSchema = z.strictObject({
  revision: RevisionSchema,
  fields: OrderFieldsSchema,
  clear: z.array(OrderFieldsSchema.keyof()).max(18).default([]),
});
export const HumanActionSchema = z.enum(['SUBMIT', 'REPLY', 'CANCEL', 'DECLINE']);
export const HumanReviewSchema = z.strictObject({
  resourceLinks: WheelOrderResourceLinksSchema.optional(),
  revision: RevisionSchema,
  action: HumanActionSchema,
  // The existing deterministic Wheel service remains authoritative during migration.
  wheelEvidence: JsonObjectSchema.optional(),
});
export const HumanConfirmSchema = z.strictObject({
  revision: RevisionSchema,
  challengeId: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  accepted: z.literal(true),
});
export const HumanReleaseSchema = HumanConfirmSchema.omit({ accepted: true });
export const HumanReleaseResultSchema = z.strictObject({
  id: ResourceIdSchema,
  revision: RevisionSchema,
  reviewReleased: z.literal(true),
  orderSubmitted: z.literal(false),
});
export const ReviewedLimitFieldsSchema = PaperOrderSchema.refine(
  (f) =>
    f.assetClass === 'OPTION' ||
    [f.expiration, f.right, f.strike, f.multiplier].every((value) => value === undefined),
);
export function reviewDeadline(expiresAt: string, fields: { expiration?: string }): number {
  return Math.min(
    Date.parse(expiresAt),
    fields.expiration ? Date.parse(fields.expiration) : Infinity,
  );
}
export function canRestUntilExpiry(action: z.infer<typeof HumanActionSchema>): boolean {
  return action === 'SUBMIT' || action === 'REPLY';
}

// Only these values may be carried over from the requested version. The review adds
// a new revision, a pending action and fresh budget, collateral and resource assessments.
const reviewTerms = z.object({
  id: ResourceIdSchema,
  revision: RevisionSchema,
  mode: z.literal('IBKR_PAPER'),
  synthetic: z.boolean().optional(),
  requiresHumanConfirmation: z.literal(true),
  status: OrderRecordSchema.shape.status,
  state: OrderStateSchema,
  fields: OrderFieldsSchema.required({ accountId: true }),
  clientOrderId: OrderRecordSchema.shape.clientOrderId.optional(),
  brokerOrderId: OrderRecordSchema.shape.brokerOrderId,
  preview: JsonObjectSchema.nullish(),
  previewHash: OrderRecordSchema.shape.previewHash,
  expiresAt: z.iso.datetime({ offset: true }).nullish(),
  receipt: JsonObjectSchema.nullish(),
  warnings: OrderRecordSchema.shape.warnings,
  lookupGap: z.never().optional(),
});
export function matchesReviewedOrder(before: unknown, frozen: unknown): boolean {
  const source = reviewTerms.safeParse(before);
  const next = reviewTerms.safeParse(frozen);
  if (!source.success || !next.success || next.data.revision !== source.data.revision + 1)
    return false;
  const terms = ({ revision: _revision, state, ...rest }: z.infer<typeof reviewTerms>): string =>
    JSON.stringify({ ...rest, state: state.kind === 'AWAITING_HUMAN' ? state.previous : state });
  return terms(source.data) === terms(next.data);
}

const review = reviewTerms
  .extend({
    confirmAction: HumanActionSchema,
    confirmationExpiresAt: z.iso.datetime(),
    executionResultIsFill: z.literal(false).optional(),
  })
  .catchall(JsonValueSchema);
function consistentReview(order: z.infer<typeof review>): boolean {
  const { state, status, confirmAction: action, fields } = order;
  if (state.kind !== 'AWAITING_HUMAN' || state.action !== action) return false;
  const previous = state.previous.kind;
  if (action === 'CANCEL')
    return (
      status === 'ACKNOWLEDGED' &&
      !!order.brokerOrderId &&
      (previous === 'ACKNOWLEDGED' || previous === 'PARTIALLY_FILLED')
    );
  if (action === 'SUBMIT') {
    if (status !== 'PREVIEWED' || previous !== 'PREVIEWED') return false;
  } else if (
    status !== 'AWAITING_BROKER_REPLY' ||
    previous !== 'AWAITING_BROKER_REPLY' ||
    !order.warnings?.some((warning) => warning.trim())
  )
    return false;
  if (action === 'DECLINE') return true;
  const until = Date.parse(order.confirmationExpiresAt);
  return (
    ReviewedLimitFieldsSchema.safeParse(fields).success &&
    !!order.preview &&
    !!order.expiresAt &&
    until <= reviewDeadline(order.expiresAt, fields)
  );
}
export const HumanReviewResultSchema = review
  .extend({
    confirmationToken: z.string().min(32).max(256),
  })
  .refine(consistentReview);
const frozenOrder = review
  .extend({
    confirmationToken: z.never().optional(),
    approval: z.never().optional(),
    replyId: z.never().optional(),
  })
  .refine(consistentReview);
export const HumanChallengeSchema = z
  .strictObject({
    triggerScope: z.strictObject({
      orderType: z.literal('LIMIT'),
      maxLegs: z.literal(1),
      brokerTriggers: z.literal('NONE'),
      automaticOrders: z.literal(0),
      canRestUntilExpiry: z.boolean(),
    }),
    id: ResourceIdSchema,
    revision: RevisionSchema,
    action: HumanActionSchema,
    challengeId: HumanConfirmSchema.shape.challengeId,
    expiresAt: z.iso.datetime(),
    order: frozenOrder,
  })
  .refine(
    (v) =>
      v.triggerScope.canRestUntilExpiry === canRestUntilExpiry(v.action) &&
      v.id === v.order.id &&
      v.revision === v.order.revision &&
      v.action === v.order.confirmAction &&
      Date.parse(v.expiresAt) <= Date.parse(v.order.confirmationExpiresAt),
  );
export type HumanChallenge = z.infer<typeof HumanChallengeSchema>;
export const SettingsSchema = z.strictObject({
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  language: z.enum(['zh', 'zh-TW', 'en']),
  timezone: z
    .string()
    .min(1)
    .max(100)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Unknown IANA timezone.'),
});
export const ApiErrorSchema = z.strictObject({
  ok: z.literal(false),
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
    details: JsonObjectSchema,
  }),
  traceId: z.string(),
});
export type ApiErrorResponse = z.infer<typeof ApiErrorSchema>;

export const OrderWatchSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  enabled: z.boolean(),
  intervalMs: z.number().int().min(1000).max(86_400_000).optional(),
});
export const JobConfigureSchema = z.strictObject({
  kind: z.enum(['HOLDINGS_BRIEF', 'CONDITION']),
  accountId: ResourceIdSchema.optional(),
  conditionId: ResourceIdSchema.optional(),
  intervalMs: z
    .number()
    .int()
    .min(1000)
    .max(30 * 86_400_000)
    .optional(),
  dailySchedule: DailyScheduleSchema.nullable().optional(),
  enabled: z.boolean(),
});
export const JobUpdateSchema = JobConfigureSchema.extend({ revision: z.number().int().positive() });
export const ProfileUpdateSchema = z.strictObject({
  revision: z.number().int().nonnegative(),
  displayName: z.string().trim().min(1).max(80),
  bio: z.string().max(500).optional(),
});
export const LedgerBindingSchema = z.strictObject({
  symbol: z.string().regex(/^[A-Z0-9][A-Z0-9.-]{0,23}$/),
  ledgerRevision: z.number().int().nonnegative(),
  accountId: ResourceIdSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  expectedBindingRevision: z.number().int().nonnegative(),
});
export const LedgerUnbindSchema = LedgerBindingSchema.omit({
  accountId: true,
  currency: true,
  symbol: true,
});

export const WorkspaceChatQuerySchema = PageQuerySchema.extend({
  query: z.string().max(300).default(''),
  includeArchived: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .default(false),
  includeDeleted: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .default(false),
});
