import { chatReadScopes } from '../../domain/src/chat-jobs.ts';
import { ChatCheckpointSchema } from '../../contracts/src/chat-checkpoint.ts';
import type { ChatJobCheckpoint, ChatJobRecord } from '../../domain/src/chat-jobs.ts';
import type { BusinessEvent } from '../../domain/src/events.ts';

const textTypes = new Set(['chat.turn.delta', 'chat.message.snapshot']);
const lifecycle = new Set([
  'chat.turn.queued',
  'chat.turn.running',
  'chat.turn.completed',
  'chat.turn.failed',
  'chat.turn.cancelled',
]);
const toolTypes = new Set(['chat.tool.started', 'chat.tool.completed']);
const resultTypes = new Set(['chat.task.result', 'chat.task.unavailable']);
const bytes = (value: unknown): number => new TextEncoder().encode(JSON.stringify(value)).length;

/** A bounded display projection, committed with the event and job. It is not an audit-log replacement. */
export function checkpointEvent(row: ChatJobRecord, event: BusinessEvent): ChatJobCheckpoint {
  const previous = row.checkpoint;
  let partial = previous?.partial ?? row.lastEventId !== 0;
  let events = [...(previous?.events ?? [])];
  let next = event;
  if (textTypes.has(event.type)) {
    const text = event.payload.text;
    if (typeof text !== 'string') throw new Error('Invalid checkpoint text');
    const old = events.find((item) => textTypes.has(item.type))?.payload.text;
    const combined =
      event.type === 'chat.turn.delta' ? (typeof old === 'string' ? old : '') + text : text;
    partial ||= combined.length > 500_000;
    next = {
      ...event,
      type: 'chat.message.snapshot',
      payload: { text: combined.slice(0, 500_000) },
    };
    while (bytes(next.payload) > 1_500_000) {
      const retained = String(next.payload.text);
      next = { ...next, payload: { text: retained.slice(0, Math.floor(retained.length / 2)) } };
      partial = true;
    }
    events = events.filter((item) => !textTypes.has(item.type));
  } else if (lifecycle.has(event.type)) {
    events = events.filter((item) => !lifecycle.has(item.type));
  } else if (event.type === 'chat.tools.inventory') {
    events = events.filter((item) => item.type !== event.type);
  } else if (toolTypes.has(event.type) || resultTypes.has(event.type)) {
    const types = toolTypes.has(event.type) ? toolTypes : resultTypes;
    events = events.filter(
      (item) => !(types.has(item.type) && item.payload.callId === event.payload.callId),
    );
  }
  events.push(next);
  // Keep the newest text/lifecycle even when many large task cards exceed the presentation budget.
  while (events.length > 120 || bytes(events) > 3_000_000) {
    const index = events.findIndex(
      (item) => !textTypes.has(item.type) && !lifecycle.has(item.type),
    );
    if (index < 0) throw new Error('Checkpoint exceeds display budget');
    events.splice(index, 1);
    partial = true;
  }
  return ChatCheckpointSchema.parse({
    throughSequence: event.sequence,
    baseSequence: previous?.baseSequence ?? row.lastEventId,
    eventCount: (previous?.eventCount ?? 0) + 1,
    createdAt: event.createdAt,
    partial,
    events,
  });
}

export function checkpointEnvelope(row: ChatJobRecord): BusinessEvent {
  const checkpoint = ChatCheckpointSchema.parse(row.checkpoint);
  if (
    checkpoint.throughSequence !== row.lastEventId ||
    checkpoint.events.some(
      (event) =>
        event.chatId !== row.chatId ||
        event.taskId !== row.id ||
        event.requiredScopes.some((scope) => !row.originalScopes.includes(scope)),
    )
  )
    throw new Error('Checkpoint identity or scope mismatch');
  return {
    schemaVersion: 1,
    eventId: `checkpoint-${row.id}-${row.lastEventId}`,
    sequence: row.lastEventId,
    createdAt: checkpoint.createdAt,
    taskId: row.id,
    chatId: row.chatId,
    entityId: row.id,
    entityVersion: row.revision,
    correlationId: row.correlationId,
    causationId: row.requestId,
    type: 'chat.turn.checkpoint',
    requiredScopes: chatReadScopes(row),
    payload: {
      reason: 'EVENT_HISTORY_TRIMMED',
      checkpoint: { ...checkpoint, events: checkpoint.events.map((event) => ({ ...event })) },
    },
  };
}
