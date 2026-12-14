import { AccessScopeSchema as scope } from './access-scopes.ts';
import { z } from 'zod';
const id = z.string().min(1).max(160);
export const BusinessEventTypeSchema = z.enum([
  'chat.turn.queued',
  'chat.turn.running',
  'chat.turn.delta',
  'chat.turn.completed',
  'chat.turn.failed',
  'chat.turn.cancelled',
  'chat.message.snapshot',
  'chat.turn.checkpoint',
  'chat.tools.inventory',
  'chat.tool.started',
  'chat.tool.completed',
  'chat.task.result',
  'chat.task.unavailable',
  'order.state.changed',
  'order.review.released',
  'order.approval.consumed',
  'order.warning.received',
  'ledger.state.changed',
  'ledger.proposal.created',
  'ledger.proposal.confirmed',
  'reconciliation.completed',
]);
const forbidden =
  /^(?:confirmationToken|challengeId|nonceDigest|csrfToken|api[_-]?key|authorization|password|secret|credentials?|access[_-]?token|refresh[_-]?token)$/i;
function containsSecret(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSecret);
  if (value && typeof value === 'object')
    return Object.entries(value).some(([key, item]) => forbidden.test(key) || containsSecret(item));
  return false;
}
export const EventPayloadSchema = z
  .record(z.string(), z.json())
  .refine(
    (value) => !containsSecret(value),
    'Event payload must not contain credentials or approval capabilities',
  );
export const BusinessEventInputSchema = z.strictObject({
  taskId: id.nullable(),
  chatId: id.nullable(),
  entityId: id.nullable(),
  entityVersion: z.number().int().nonnegative().nullable(),
  correlationId: id,
  causationId: id.nullable(),
  type: BusinessEventTypeSchema,
  payload: EventPayloadSchema,
  requiredScopes: z.array(scope).max(scope.options.length),
});
export const BusinessEventSchema = BusinessEventInputSchema.extend({
  schemaVersion: z.literal(1),
  eventId: id,
  sequence: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  createdAt: z.string().datetime(),
});
export const EventQuerySchema = z.strictObject({
  after: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).default(0),
  chatId: id.optional(),
  taskId: id.optional(),
  entityId: id.optional(),
  limit: z.number().int().min(1).max(500).default(200),
  allowedScopes: z.array(scope).max(scope.options.length),
});
