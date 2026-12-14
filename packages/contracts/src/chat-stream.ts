import { pageInteger } from './http-parameters.ts';
import { z } from 'zod';
import { BusinessEventSchema } from './events.ts';
import { ApiScopesSchema, ResourceIdSchema } from './api.ts';
import { chatJobHistoryCursorSchema } from './chat-jobs.ts';

export const ChatJobMetadataSchema = z.strictObject({
  // Optional for previously exported metadata; no invented historical correlation.
  traceId: z.string().min(1).optional(),
  revision: z.number().int().positive(),
  turnId: ResourceIdSchema,
  chatId: ResourceIdSchema,
  status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  lastEventId: z.number().int().nonnegative(),
  leaseUntil: z.number().int().nonnegative(),
  failureCode: z.string().nullable(),
});
export type ChatJobMetadata = z.infer<typeof ChatJobMetadataSchema>;
export const ChatJobEventsSchema = z.strictObject({
  events: z.array(BusinessEventSchema).max(100),
  status: ChatJobMetadataSchema.shape.status,
  lastEventId: z.number().int().nonnegative(),
  hasMore: z.boolean(),
  resumed: z.literal(true),
});
export const ChatStreamQuerySchema = z.strictObject({
  after: pageInteger(0, Number.MAX_SAFE_INTEGER).default(0),
  allowedScopes: ApiScopesSchema,
});
export type ChatStreamEvent = z.infer<typeof BusinessEventSchema>;

export const ChatHistoryItemSchema = ChatJobMetadataSchema.extend({
  createdAt: z.iso.datetime(),
  requiredScopes: ApiScopesSchema,
  needsReauthorization: z.boolean(),
});
export const ChatHistoryPageSchema = z
  .strictObject({
    items: z.array(ChatHistoryItemSchema).max(50),
    next: chatJobHistoryCursorSchema.nullable(),
  })
  .refine((page) => {
    const last = page.items.at(-1);
    if (page.next && (last?.createdAt !== page.next.createdAt || last.turnId !== page.next.turnId))
      return false;
    if (new Set(page.items.map((row) => row.turnId)).size !== page.items.length) return false;
    return page.items.every((row, i) => {
      const prior = page.items[i - 1];
      return (
        !prior ||
        (row.chatId === prior.chatId &&
          (row.createdAt < prior.createdAt ||
            (row.createdAt === prior.createdAt && row.turnId < prior.turnId)))
      );
    });
  });
export type ChatHistoryItem = z.infer<typeof ChatHistoryItemSchema>;
export type ChatHistoryPage = z.infer<typeof ChatHistoryPageSchema>;
