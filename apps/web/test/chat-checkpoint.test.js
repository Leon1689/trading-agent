import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkpointEvent,
  checkpointEnvelope,
} from '../../../packages/application/src/chat-checkpoint.ts';
import { applyTurnEvent, emptyTurnView } from '../src/features/chat/turn-state.ts';
import { createTurnProjection } from '../src/features/chat/turn-projection.ts';
const event = (sequence, type, payload) => ({
  schemaVersion: 1,
  eventId: `e-${sequence}`,
  sequence,
  createdAt: '2026-12-08T00:00:00Z',
  taskId: 'turn',
  chatId: 'chat',
  entityId: 'turn',
  entityVersion: 1,
  correlationId: 'trace',
  causationId: null,
  type,
  payload,
  requiredScopes: ['market'],
});
function rowFrom(events) {
  let row = {
    id: 'turn',
    revision: 1,
    chatId: 'chat',
    lastEventId: 0,
    originalScopes: ['market'],
    correlationId: 'trace',
    requestId: null,
  };
  for (const item of events)
    row = { ...row, checkpoint: checkpointEvent(row, item), lastEventId: item.sequence };
  return row;
}
test('checkpoint replaces stale partial state atomically and preserves all accepted cursors on validation failure', () => {
  const row = rowFrom([
    event(1, 'chat.turn.running', { status: 'RUNNING' }),
    event(3, 'chat.turn.delta', { text: 'Recovered ' }),
    event(5, 'chat.turn.delta', { text: 'answer' }),
  ]);
  const envelope = checkpointEnvelope(row);
  const old = applyTurnEvent(
    emptyTurnView(),
    event(2, 'chat.turn.delta', { text: 'wrong prefix' }),
    'chat',
    'turn',
  );
  const projection = createTurnProjection({
    chatId: 'chat',
    turnId: 'turn',
    initial: old,
    onAccepted: () => {},
    onPaint: () => {},
  });
  const foreign = structuredClone(envelope);
  foreign.payload.checkpoint.events[0].taskId = 'foreign';
  assert.throws(() => projection.accept(foreign), /不属于/);
  assert.equal(projection.current(), old);
  const nested = structuredClone(envelope);
  nested.payload.checkpoint.events[0].type = 'chat.turn.checkpoint';
  assert.throws(() => projection.accept(nested));
  assert.equal(projection.current(), old);
  const badCursor = structuredClone(envelope);
  badCursor.payload.checkpoint.throughSequence = 6;
  assert.throws(() => projection.accept(badCursor), /游标/);
  projection.accept(envelope);
  assert.equal(projection.current().text, 'Recovered answer');
  assert.equal(projection.current().historyRecovery, 'CHECKPOINT');
  projection.accept(event(6, 'chat.turn.delta', { text: ' more' }));
  assert.equal(projection.current().text, 'Recovered answer more');
  projection.dispose();
});
test('bounded checkpoints explicitly mark omitted observations and do not expose another scope', () => {
  const row = rowFrom(
    Array.from({ length: 130 }, (_, i) =>
      event(i + 1, 'chat.tool.started', { name: 'read', callId: `c-${i}` }),
    ),
  );
  assert.equal(row.checkpoint.events.length, 120);
  assert.equal(row.checkpoint.partial, true);
  const envelope = checkpointEnvelope(row);
  assert.equal(
    applyTurnEvent(emptyTurnView(), envelope, 'chat', 'turn').historyRecovery,
    'PARTIAL',
  );
  const privateEnvelope = structuredClone(envelope);
  privateEnvelope.payload.checkpoint.events[0].requiredScopes.push('broker');
  assert.throws(() => applyTurnEvent(emptyTurnView(), privateEnvelope, 'chat', 'turn'), /权限/);
  assert.throws(() => checkpointEnvelope({ ...row, originalScopes: [] }), /scope/);
  const huge = rowFrom([event(1, 'chat.turn.delta', { text: 'x'.repeat(500_001) })]);
  assert.equal(huge.checkpoint.partial, true);
  assert.equal(huge.checkpoint.events[0].payload.text.length, 500_000);
});
