import { accountIdSchema } from './account-id.ts';
import { AccessScopesSchema } from './access-scopes.ts';
import { z } from 'zod';
import { chatTurnInputSchema } from './chat-turn.ts';
import { ChatCheckpointSchema } from './chat-checkpoint.ts';
export const chatJobStartSchema = chatTurnInputSchema
  .omit({ id: true })
  .extend({ requestId: z.uuid() })
  .strict();
export const chatJobIdSchema = z.string().min(1).max(160);
export const chatJobReadSchema = z
  .object({
    chatId: chatJobIdSchema,
    turnId: chatJobIdSchema,
    after: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0),
    limit: z.number().int().min(1).max(200).default(100),
  })
  .strict();
export const chatJobActionSchema = z
  .object({ chatId: chatJobIdSchema, turnId: chatJobIdSchema })
  .strict();
export const chatJobRecoverSchema = chatJobActionSchema.extend({
  expectedRevision: z.number().int().positive(),
});
export const chatJobRecordSchema = z.object({
  selectedAccountId: accountIdSchema.optional(),
  id: chatJobIdSchema,
  revision: z.number().int().positive(),
  chatId: chatJobIdSchema,
  requestId: z.uuid(),
  ownerSessionHash: z.string().regex(/^[a-f0-9]{64}$/),
  inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum(['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  originalScopes: AccessScopesSchema.refine((items) => new Set(items).size === items.length),
  correlationId: z.string().min(1),
  createdAt: z.iso.datetime(),
  leaseUntil: z.number().int().nonnegative(),
  lastEventId: z.number().int().nonnegative(),
  failureCode: z.string().nullable(),
  checkpoint: ChatCheckpointSchema.optional(),
});

export const chatJobHistoryCursorSchema = z.strictObject({
  createdAt: z.iso.datetime(),
  turnId: chatJobIdSchema,
});
export const chatJobHistoryInputSchema = z.strictObject({
  chatId: chatJobIdSchema,
  limit: z.number().int().min(1).max(50).default(20),
  before: chatJobHistoryCursorSchema.optional(),
});
