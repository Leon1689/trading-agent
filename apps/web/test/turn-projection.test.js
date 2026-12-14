import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTurnProjection } from '../src/features/chat/turn-projection.ts';
import { emptyTurnView, visibleTurnView } from '../src/features/chat/turn-state.ts';
import { nextPaint } from '../src/shared/next-paint.ts';
import { ApiClient } from '../src/shared/api.ts';

function event(sequence, type = 'chat.turn.delta', payload = { text: `${sequence},` }) {
  return {
    schemaVersion: 1,
    eventId: `event-${sequence}`,
    sequence,
    createdAt: '2026-12-07T00:00:00Z',
    taskId: 'turn',
    chatId: 'chat',
    entityId: 'turn',
    entityVersion: 1,
    correlationId: 'trace',
    causationId: null,
    type,
    payload,
    requiredScopes: ['market'],
  };
}

function fixture(initial = emptyTurnView()) {
  const frames = [];
  const accepted = [];
  const painted = [];
  const projection = createTurnProjection({
    chatId: 'chat',
    turnId: 'turn',
    initial,
    onAccepted: (value) => accepted.push(value),
    onPaint: (value) => painted.push(value),
    schedule: (callback) => {
      const frame = { callback, cancelled: false };
      frames.push(frame);
      return () => {
        frame.cancelled = true;
      };
    },
  });
  return { projection, frames, accepted, painted };
}

test('a burst reduces every event in order with one pending paint and deduplicates replay', () => {
  const f = fixture();
  for (let sequence = 1; sequence <= 1000; sequence++) f.projection.accept(event(sequence));
  assert.equal(f.frames.length, 1);
  assert.equal(f.painted.length, 0);
  assert.equal(f.accepted.length, 1000);
  assert.equal(f.projection.current().cursor, 1000);
  assert.equal(
    f.projection.current().text,
    Array.from({ length: 1000 }, (_, i) => `${i + 1},`).join(''),
  );
  f.projection.accept(event(1000));
  assert.equal(f.accepted.length, 1000);
  f.frames[0].callback();
  assert.equal(f.painted.length, 1);
  assert.strictEqual(f.painted[0], f.projection.current());
});

test('invalid payload and wrong turn cannot advance the accepted cursor', () => {
  const f = fixture();
  f.projection.accept(event(1));
  const before = f.projection.current();
  assert.throws(() => f.projection.accept(event(2, 'chat.turn.delta', { text: 12 })));
  assert.throws(() => f.projection.accept({ ...event(3), taskId: 'another' }), /不属于/);
  assert.strictEqual(f.projection.current(), before);
  assert.equal(f.accepted.length, 1);
  f.projection.flush();
  assert.equal(f.painted[0].cursor, 1);
  f.projection.accept(event(2));
  f.projection.flush();
  assert.equal(f.painted[1].text, '1,2,');
});

test('snapshot, tool result and terminal events paint immediately after earlier text', () => {
  const f = fixture();
  f.projection.accept(event(1));
  f.projection.accept(event(2, 'chat.message.snapshot', { text: '权威结果' }));
  assert.equal(f.painted[0].text, '权威结果');
  f.projection.accept(event(3));
  f.projection.accept(
    event(4, 'chat.task.unavailable', {
      name: 'assess_position',
      callId: 'call-1',
      code: 'INVALID_RESULT',
      message: '数据缺失',
    }),
  );
  assert.equal(f.painted[1].text, '权威结果3,');
  assert.equal(f.painted[1].unavailableResults.length, 1);
  f.projection.accept(event(5));
  f.projection.accept(event(6, 'chat.turn.completed', {}));
  assert.equal(f.painted[2].terminal, true);
  assert.equal(f.painted[2].text, '权威结果3,5,');
  for (const frame of f.frames) frame.callback();
  assert.equal(f.painted.length, 3);
  assert.ok(f.frames.every((frame) => frame.cancelled));
});

test('cancelled and failed turns flush pending text without granting an order action', () => {
  for (const type of ['chat.turn.cancelled', 'chat.turn.failed']) {
    const f = fixture();
    f.projection.accept(event(1));
    f.projection.accept(event(2, type, { code: 'USER_CANCELLED' }));
    assert.equal(f.painted.length, 1);
    assert.equal(f.painted[0].text, '1,');
    assert.equal(f.painted[0].terminal, true);
    assert.equal(f.painted[0].results.length, 0);
  }
});

test('disposing prevents late frames and events; reconnect uses the accepted unpainted view', () => {
  const old = fixture();
  old.projection.accept(event(1));
  old.projection.dispose();
  old.frames[0].callback();
  old.projection.accept(event(2));
  old.projection.flush();
  assert.equal(old.painted.length, 0);
  assert.equal(old.accepted.length, 1);
  const resumed = fixture(old.projection.current());
  resumed.projection.accept(event(2));
  resumed.projection.flush();
  assert.equal(resumed.painted[0].text, '1,2,');
  const switched = visibleTurnView(
    { binding: 'chat/market', value: old.projection.current() },
    'chat/compute',
  );
  assert.equal(switched.cursor, 0);
  assert.equal(switched.text, '');
});

test('a synchronous scheduler cannot strand the following paint', () => {
  const painted = [];
  let cancelled = 0;
  const projection = createTurnProjection({
    chatId: 'chat',
    turnId: 'turn',
    initial: emptyTurnView(),
    onAccepted: () => {},
    onPaint: (value) => painted.push(value),
    schedule: (callback) => {
      callback();
      return () => {
        cancelled++;
      };
    },
  });
  projection.accept(event(1));
  projection.accept(event(2));
  assert.equal(painted.length, 2);
  assert.equal(cancelled, 2);
});

test('invalid streamed payload stops parsing and GET resume starts at the last accepted event', async () => {
  const f = fixture();
  const requests = [];
  const batches = [
    [event(1), event(2, 'chat.turn.delta', { text: null }), event(3)],
    [event(2), event(3, 'chat.turn.completed', {})],
  ];
  const client = new ApiClient(async (path, init) => {
    requests.push({ path, method: init.method });
    const body = batches
      .shift()
      .map((item) => `id: ${item.sequence}\nevent: ${item.type}\ndata: ${JSON.stringify(item)}\n\n`)
      .join('');
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
  const read = () =>
    client.events(
      `/api/chats/chat/turns/turn/events?after=${f.projection.current().cursor}&allowedScopes=market`,
      f.projection.accept,
      new AbortController().signal,
    );
  await assert.rejects(read());
  assert.equal(f.projection.current().cursor, 1);
  await read();
  assert.deepEqual(
    requests.map((item) => item.method),
    ['GET', 'GET'],
  );
  assert.match(requests[1].path, /after=1&/);
  assert.equal(f.painted[0].text, '1,2,');
  assert.equal(f.painted[0].terminal, true);
});

test('paint fallback fires once when animation frames pause; cancellation also blocks queued callbacks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const previousRequest = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const previousCancel = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  const frames = [];
  const cancelled = [];
  Object.defineProperty(globalThis, 'requestAnimationFrame', {
    configurable: true,
    value: (run) => {
      frames.push(run);
      return frames.length;
    },
  });
  Object.defineProperty(globalThis, 'cancelAnimationFrame', {
    configurable: true,
    value: (id) => cancelled.push(id),
  });
  t.after(() => {
    if (previousRequest)
      Object.defineProperty(globalThis, 'requestAnimationFrame', previousRequest);
    else delete globalThis.requestAnimationFrame;
    if (previousCancel) Object.defineProperty(globalThis, 'cancelAnimationFrame', previousCancel);
    else delete globalThis.cancelAnimationFrame;
  });
  let painted = 0;
  nextPaint(() => painted++);
  t.mock.timers.tick(100);
  frames[0]();
  assert.equal(painted, 1);
  const stop = nextPaint(() => painted++);
  stop();
  frames[1]();
  t.mock.timers.tick(100);
  assert.equal(painted, 1);
  nextPaint(() => painted++);
  frames[2]();
  t.mock.timers.tick(100);
  assert.equal(painted, 2);
  assert.deepEqual(cancelled, [1, 2, 3]);
});
