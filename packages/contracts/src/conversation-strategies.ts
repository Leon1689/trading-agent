import { z } from 'zod';
import { ApiScopesSchema, ResourceIdSchema } from './api.ts';
import { LibraryListSchema } from './trading-library.ts';

export const ConversationStrategiesQuerySchema = LibraryListSchema.extend({
  allowedScopes: ApiScopesSchema,
});
export const ConversationStrategyCardSchema = z.strictObject({
  strategyId: ResourceIdSchema,
  versionId: z.string().min(1).max(160),
  version: z.number().int().positive(),
  name: z.string().max(200),
  parameterStatus: z.enum(['READY', 'NEEDS_INPUT']),
  archivedAt: z.string().datetime().nullable(),
  linkedVersionIds: z.array(z.string().min(1).max(160)),
  monitors: z.array(
    z.strictObject({
      id: ResourceIdSchema,
      versionId: z.string().min(1).max(160),
      status: z.enum(['RUNNING', 'WAITING_DATA', 'PAUSED', 'ERROR', 'ENDED']),
      mode: z.enum(['LOCAL_MONITOR', 'PAPER_DRAFT_ONLY']),
    }),
  ),
});
export const ConversationStrategiesSchema = z.strictObject({
  chatId: ResourceIdSchema,
  items: z.array(ConversationStrategyCardSchema),
  total: z.number().int().nonnegative(),
  offset: z.number().int().nonnegative(),
  limit: z.number().int().min(1).max(200),
  hasMore: z.boolean(),
});
export type ConversationStrategies = z.infer<typeof ConversationStrategiesSchema>;
export type ConversationStrategyCard = z.infer<typeof ConversationStrategyCardSchema>;
