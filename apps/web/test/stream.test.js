import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readEventStream } from '../src/shared/sse.ts';
import { ApiClient } from '../src/shared/api.ts';
import {
  applyTurnEvent,
  emptyTurnView,
  observedInventory,
  observedTurnDisplay,
  visibleTurnView,
} from '../src/features/chat/turn-state.ts';

function event(sequence, type, payload) {
  return {
    schemaVersion: 1,
    eventId: `event-${sequence}`,
    sequence,
    createdAt: '2026-12-06T00:00:00Z',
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
function encode(value) {
  return `id: ${value.sequence}\nevent: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`;
}
function stream(parts) {
  return new ReadableStream({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    },
  });
}

const queuedMetadata = () => ({
  revision: 2,
  turnId: 'turn',
  chatId: 'chat',
  status: 'QUEUED',
  lastEventId: 1,
  leaseUntil: 1000,
  failureCode: null,
});

test('persisted running events update the queued display while preserving metadata used for commands', () => {
  const metadata = queuedMetadata();
  const original = structuredClone(metadata);
  let view = applyTurnEvent(
    emptyTurnView(),
    event(1, 'chat.turn.queued', { status: 'QUEUED' }),
    'chat',
    'turn',
  );
  assert.deepEqual(observedTurnDisplay(metadata, view), { status: 'QUEUED', failureCode: null });
  view = applyTurnEvent(view, event(2, 'chat.turn.running', { status: 'RUNNING' }), 'chat', 'turn');
  assert.deepEqual(observedTurnDisplay(metadata, view), { status: 'RUNNING', failureCode: null });
  assert.equal(view.terminal, false);
  assert.deepEqual(metadata, original);
  assert.strictEqual(
    applyTurnEvent(view, event(1, 'chat.turn.queued', { status: 'QUEUED' }), 'chat', 'turn'),
    view,
  );
});

test('newer or terminal HTTP metadata dominates replay and clearing context hides observed lifecycle', () => {
  const metadata = queuedMetadata();
  const running = applyTurnEvent(
    emptyTurnView(),
    event(2, 'chat.turn.running', { status: 'RUNNING' }),
    'chat',
    'turn',
  );
  const cancelled = {
    ...metadata,
    status: 'CANCELLED',
    failureCode: 'USER_CANCELLED',
    lastEventId: 4,
    revision: 7,
  };
  assert.deepEqual(observedTurnDisplay(cancelled, running), {
    status: 'CANCELLED',
    failureCode: 'USER_CANCELLED',
  });
  const unexpectedLater = applyTurnEvent(
    emptyTurnView(),
    event(8, 'chat.turn.completed', {}),
    'chat',
    'turn',
  );
  assert.equal(observedTurnDisplay(cancelled, unexpectedLater).status, 'CANCELLED');
  const newer = { ...metadata, status: 'RUNNING', lastEventId: 3 };
  assert.equal(observedTurnDisplay(newer, running).status, 'RUNNING');
  const hidden = visibleTurnView({ binding: 'old-grants', value: running }, 'new-grants');
  assert.equal(hidden.lifecycle, null);
  assert.equal(observedTurnDisplay(metadata, hidden).status, 'QUEUED');
});

test('only committed lifecycle types change the label, and completion does not create order authority', () => {
  const metadata = queuedMetadata();
  let view = applyTurnEvent(
    emptyTurnView(),
    event(2, 'chat.message.snapshot', { text: 'RUNNING COMPLETED order filled' }),
    'chat',
    'turn',
  );
  assert.equal(view.lifecycle, null);
  view = applyTurnEvent(
    view,
    event(3, 'chat.tools.inventory', { names: ['draft_order', 'read'] }),
    'chat',
    'turn',
  );
  assert.equal(observedTurnDisplay(metadata, view).status, 'QUEUED');
  view = applyTurnEvent(view, event(4, 'chat.turn.completed', {}), 'chat', 'turn');
  assert.equal(view.terminal, true);
  assert.deepEqual(observedTurnDisplay(metadata, view), { status: 'COMPLETED', failureCode: null });
  assert.equal(metadata.revision, 2);
  assert.equal(metadata.status, 'QUEUED');
});

test('failure codes are projected from validated events and malformed or regressing lifecycle is rejected', () => {
  const metadata = queuedMetadata();
  const failed = applyTurnEvent(
    emptyTurnView(),
    event(2, 'chat.turn.failed', { code: 'PROVIDER_ERROR' }),
    'chat',
    'turn',
  );
  assert.deepEqual(observedTurnDisplay(metadata, failed), {
    status: 'FAILED',
    failureCode: 'PROVIDER_ERROR',
  });
  for (const next of [
    event(3, 'chat.turn.running', { status: 'RUNNING' }),
    event(3, 'chat.turn.completed', {}),
    event(3, 'chat.turn.failed', { code: 'OTHER_ERROR' }),
  ])
    assert.throws(() => applyTurnEvent(failed, next, 'chat', 'turn'), /状态顺序/);
  assert.throws(() =>
    applyTurnEvent(
      emptyTurnView(),
      event(2, 'chat.turn.running', { status: 'COMPLETED' }),
      'chat',
      'turn',
    ),
  );
  assert.throws(() =>
    applyTurnEvent(
      emptyTurnView(),
      event(2, 'chat.turn.failed', { code: 'secret text' }),
      'chat',
      'turn',
    ),
  );
  const running = applyTurnEvent(
    emptyTurnView(),
    event(2, 'chat.turn.running', { status: 'RUNNING' }),
    'chat',
    'turn',
  );
  assert.throws(
    () =>
      applyTurnEvent(running, event(3, 'chat.turn.queued', { status: 'QUEUED' }), 'chat', 'turn'),
    /状态顺序/,
  );
});

test('SSE parser handles fragmented Chinese text, keepalive and validates envelope ID', async () => {
  const value = event(3, 'chat.turn.delta', { text: '中文结果' });
  const text = ': keepalive\n\n' + encode(value);
  const received = [];
  await readEventStream(stream(Array.from(text)), (item) => received.push(item));
  assert.deepEqual(received, [value]);
  await assert.rejects(
    readEventStream(stream([encode(value).replace('id: 3', 'id: 4')]), () => assert.fail()),
    /游标/,
  );
  await assert.rejects(
    readEventStream(stream([encode(value).slice(0, -2)]), () => assert.fail()),
    /未完整结束/,
  );
});

test('pending stream read abort cancels reader and does not wait for a further server chunk', async () => {
  const controller = new AbortController();
  let cancelled = false;
  const pending = readEventStream(
    new ReadableStream({
      cancel() {
        cancelled = true;
      },
    }),
    () => assert.fail(),
    controller.signal,
  );
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(cancelled, true);
});

test('cursor reducer deduplicates replay, rejects cross-turn events and reports observed inventory only', () => {
  let state = emptyTurnView();
  const first = event(10, 'chat.turn.delta', { text: 'Partial ' });
  state = applyTurnEvent(state, first, 'chat', 'turn');
  assert.strictEqual(applyTurnEvent(state, first, 'chat', 'turn'), state);
  state = applyTurnEvent(
    state,
    event(15, 'chat.message.snapshot', { text: 'Complete text' }),
    'chat',
    'turn',
  );
  state = applyTurnEvent(
    state,
    event(18, 'chat.tools.inventory', { names: ['draft_order', 'read', 'extension_a'] }),
    'chat',
    'turn',
  );
  assert.equal(state.text, 'Complete text');
  assert.deepEqual(observedInventory(state.toolNames), {
    trading: ['draft_order'],
    additional: ['read', 'extension_a'],
  });
  assert.throws(
    () =>
      applyTurnEvent(
        state,
        { ...event(20, 'chat.turn.completed', {}), chatId: 'other' },
        'chat',
        'turn',
      ),
    /不属于/,
  );
  state = applyTurnEvent(state, event(21, 'chat.turn.completed', {}), 'chat', 'turn');
  assert.equal(state.terminal, true);
});

test('client resumes using GET only and never retries failed or interrupted stream requests', async () => {
  const paths = [];
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    paths.push(path);
    calls.push(init);
    return new Response(encode(event(11, 'chat.turn.completed', {})), {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const observed = [];
  await client.events(
    '/api/chats/chat/turns/turn/events?after=10&allowedScopes=market',
    (item) => observed.push(item),
    new AbortController().signal,
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].credentials, 'same-origin');
  assert.equal(observed[0].sequence, 11);
  await assert.rejects(
    client.events('/api/orders', () => {}, new AbortController().signal),
    /Unsupported/,
  );
  assert.equal(paths.length, 1);
});

test('result replay deduplicates cards and a changed conversation/permission binding hides old data synchronously', () => {
  const result = {
    task: 'assess_position',
    taskId: 'result-1',
    generatedAt: '2026-12-06T00:00:00Z',
    status: 'COMPLETE',
    data: {
      symbol: 'TEST',
      accountId: null,
      snapshotId: null,
      brokerPositions: [],
      ledger: null,
      wheel: null,
      valuation: { price: 12 },
      scenarios: null,
    },
    sources: [],
    missing: [],
    warnings: [],
    nextActions: [],
    effects: [],
    submitted: false,
  };
  const received = event(3, 'chat.task.result', {
    name: 'assess_position',
    callId: 'call-1',
    result,
  });
  let state = applyTurnEvent(emptyTurnView(), received, 'chat', 'turn');
  assert.equal(state.results.length, 1);
  assert.strictEqual(applyTurnEvent(state, received, 'chat', 'turn'), state);
  state = applyTurnEvent(state, { ...received, sequence: 4 }, 'chat', 'turn');
  assert.equal(state.results.length, 1);
  assert.strictEqual(
    visibleTurnView({ binding: 'chat/turn/compute', value: state }, 'chat/turn/compute'),
    state,
  );
  assert.equal(
    visibleTurnView({ binding: 'chat/turn/compute', value: state }, 'chat/turn/no-grants').results
      .length,
    0,
  );
  assert.equal(
    visibleTurnView({ binding: 'chat/turn/compute', value: state }, 'another/turn/compute').results
      .length,
    0,
  );
  state = applyTurnEvent(
    state,
    event(5, 'chat.task.unavailable', {
      name: 'assess_position',
      callId: 'call-1',
      code: 'INVALID_RESULT',
      message: 'No card',
    }),
    'chat',
    'turn',
  );
  assert.equal(state.results.length, 0);
  assert.equal(state.unavailableResults.length, 1);
});

test('SSE limit applies to each frame, not a transport chunk containing several valid frames', async () => {
  const seen = [];
  const text = 'x'.repeat(2_100_000);
  await readEventStream(
    stream([
      encode(event(1, 'chat.turn.delta', { text })) + encode(event(2, 'chat.turn.delta', { text })),
    ]),
    (value) => seen.push(value.sequence),
  );
  assert.deepEqual(seen, [1, 2]);
  await assert.rejects(
    readEventStream(
      stream([encode(event(3, 'chat.turn.delta', { text: 'x'.repeat(4_000_001) }))]),
      () => assert.fail(),
    ),
    /限额/,
  );
});

test('partial, duplicate-field, malformed-UTF8 and ambiguous event frames are rejected before projection', async () => {
  const value = encode(event(5, 'chat.turn.running', { status: 'RUNNING' }));
  let count = 0;
  for (const part of [
    value.replace('id: 5', 'id: 5\nid: 5'),
    value.replace('id: 5', 'unknown: value\nid: 5'),
    value.replace('"sequence":5', '"sequence":5,"sequence":5'),
    ': keepalive\nevent: chat.turn.running\n',
    'event: chat.turn.running\n\n',
  ]) {
    await assert.rejects(readEventStream(stream([part]), () => count++));
  }
  await assert.rejects(
    readEventStream(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array([255]));
          c.close();
        },
      }),
      () => count++,
    ),
  );
  assert.equal(count, 0);
});

test('cancelling a batch between frames prevents later callbacks even when reader cancellation never resolves', async () => {
  const cancel = new AbortController();
  let count = 0;
  const body = new ReadableStream({
    start(c) {
      c.enqueue(
        new TextEncoder().encode(
          encode(event(1, 'chat.turn.running', {})) + encode(event(2, 'chat.turn.completed', {})),
        ),
      );
    },
    cancel() {
      return new Promise(() => {});
    },
  });
  const pending = readEventStream(
    body,
    () => {
      count++;
      cancel.abort();
    },
    cancel.signal,
  );
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(count, 1);
  assert.equal(body.locked, false);
});

test('event headers, error bodies and stalled streams time out without reconnecting or starting another command', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const mode of ['headers', 'failure', 'stream']) {
    const requests = [];
    const client = new ApiClient(async (_path, init) => {
      requests.push(init);
      if (mode === 'headers') return new Promise(() => {});
      return new Response(new ReadableStream({}), {
        status: mode === 'failure' ? 403 : 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    });
    const pending = client.events(
      '/api/chats/chat/turns/turn/events?after=0&allowedScopes=market',
      () => assert.fail(),
      new AbortController().signal,
    );
    const failure = assert.rejects(pending, { code: 'READ_TIMEOUT' });
    await Promise.resolve();
    await Promise.resolve();
    t.mock.timers.tick(30000);
    await failure;
    assert.deepEqual(
      requests.map((x) => x.method),
      ['GET'],
    );
    assert.equal(requests[0].signal.aborted, true);
  }
});

test('complete keepalive frames extend idle time while partial data cannot keep a stalled event alive', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let send;
  let signal;
  const body = new ReadableStream({
    start(c) {
      send = (text) => c.enqueue(new TextEncoder().encode(text));
    },
  });
  const client = new ApiClient(async (_path, init) => {
    signal = init.signal;
    return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
  });
  const pending = client.events(
    '/api/chats/chat/turns/turn/events?after=0&allowedScopes=market',
    () => assert.fail(),
    new AbortController().signal,
  );
  const failure = assert.rejects(pending, { code: 'READ_TIMEOUT' });
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(29000);
  send(': keepalive\n\n');
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(29000);
  assert.equal(signal.aborted, false);
  send('id: 1\n');
  await Promise.resolve();
  await Promise.resolve();
  t.mock.timers.tick(1000);
  await failure;
  assert.equal(signal.aborted, true);
});

test('event client binds turn, chat, allowed scopes and last accepted cursor before every callback', async () => {
  let count = 0;
  for (const bad of [
    { sequence: 4 },
    { chatId: 'someone' },
    { taskId: 'else' },
    { requiredScopes: ['trade'] },
  ]) {
    const client = new ApiClient(
      async () =>
        new Response(encode({ ...event(5, 'chat.turn.completed', {}), ...bad }), {
          headers: { 'content-type': 'text/event-stream' },
        }),
    );
    await assert.rejects(
      client.events(
        '/api/chats/chat/turns/turn/events?after=4&allowedScopes=market',
        () => count++,
        new AbortController().signal,
      ),
      { code: 'INVALID_RESPONSE' },
    );
  }
  assert.equal(count, 0);
});

test('a socket loss produces a bounded recovery message without copying transport internals or retrying a turn', async () => {
  for (const failedBody of [true, false]) {
    let calls = 0;
    const client = new ApiClient(async () => {
      calls++;
      if (!failedBody) throw new TypeError('source-only');
      return new Response(
        new ReadableStream({
          start(c) {
            c.error(new TypeError('source-only'));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    });
    await assert.rejects(
      client.events(
        '/api/chats/chat/turns/turn/events?after=4&allowedScopes=market',
        () => assert.fail(),
        new AbortController().signal,
      ),
      (error) => error.code === 'STREAM_INTERRUPTED' && !error.message.includes('source-only'),
    );
    assert.equal(calls, 1);
  }
});
