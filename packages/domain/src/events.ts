export const BUSINESS_EVENT_TYPES = [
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
] as const;
export type BusinessEventType = (typeof BUSINESS_EVENT_TYPES)[number];
export type EventJson =
  null | boolean | number | string | EventJson[] | { [key: string]: EventJson };
export interface BusinessEventInput {
  taskId: string | null;
  chatId: string | null;
  entityId: string | null;
  entityVersion: number | null;
  correlationId: string;
  causationId: string | null;
  type: BusinessEventType;
  payload: { [key: string]: EventJson };
  requiredScopes: string[];
}
export interface BusinessEvent extends BusinessEventInput {
  schemaVersion: 1;
  eventId: string;
  sequence: number;
  createdAt: string;
}
export interface EventQuery {
  after?: number;
  chatId?: string;
  taskId?: string;
  entityId?: string;
  limit?: number;
  allowedScopes: readonly string[];
}
export interface EventPage {
  events: BusinessEvent[];
  nextCursor: number;
  latestSequence: number;
  hasMore: boolean;
}
export interface EventRepository {
  append(input: BusinessEventInput): BusinessEvent;
  read(query: EventQuery): EventPage;
  latestSequence(): number;
  transaction<T>(work: () => T): T;
}
