import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingService } from '../service.js';
import { createChatJobs } from '../chat-job-services.js';
import { applyTurnEvent, emptyTurnView } from '../../../apps/web/src/features/chat/turn-state.ts';

const scopes = ['market', 'compute', 'predict'];
const context = (patch = {}) => ({
  humanSessionId: 'browser-1',
  traceId: 'trace-1',
  allowedScopes: scopes,
  ...patch,
});
const turnInput = (patch = {}) => ({
  requestId: crypto.randomUUID(),
  message: 'Research',
  allowedScopes: scopes,
  ...patch,
});
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function fixture(t, run = async () => ({ answer: 'Finished', messages: [], usage: {} })) {
  const directory = mkdtempSync(join(tmpdir(), 'chat-jobs-'));
  let time = Date.parse('2026-12-06T12:00:00Z');
  let calls = 0;
  const service = new TradingService({
    path: join(directory, 'data.sqlite'),
    now: () => time,
    config: {
      pi: {
        enabled: true,
        provider: 'fixture',
        model: 'fixture',
        apiKeyEnv: 'NO_REAL_KEY',
        timeoutMs: 1000,
      },
    },
    runner: async (input) => {
      calls += 1;
      return run(input);
    },
  });
  const chat = service.conversations.create();
  t.after(async () => {
    if (!service.closing) await service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    service,
    chat,
    path: join(directory, 'data.sqlite'),
    calls: () => calls,
    advance: (ms) => {
      time += ms;
    },
  };
}
async function settle(f, turnId) {
  for (let index = 0; index < 100; index += 1) {
    const row = f.service.store.require('chatJob', turnId);
    if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(row.status)) return row;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail('Local background fixture did not settle.');
}

test('idempotent request keys start a single model turn and conflicting retries cannot replace it', async (t) => {
  const wait = deferred();
  const f = fixture(t, async () => {
    await wait.promise;
    return { answer: 'Once', messages: [] };
  });
  const input = turnInput();
  const first = f.service.chatJobs.start(f.chat.id, input, context());
  const same = f.service.chatJobs.start(f.chat.id, input, context());
  assert.equal(same.turnId, first.turnId);
  assert.throws(
    () => f.service.chatJobs.start(f.chat.id, { ...input, message: 'Another' }, context()),
    { code: 'REQUEST_CONFLICT' },
  );
  assert.throws(() => f.service.chatJobs.start(f.chat.id, turnInput(), context()), {
    code: 'CHAT_BUSY',
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.calls(), 1);
  wait.resolve();
  assert.equal((await settle(f, first.turnId)).status, 'COMPLETED');
  assert.equal(f.service.chatJobs.start(f.chat.id, input, context()).status, 'COMPLETED');
  assert.equal(f.calls(), 1);
  assert(!JSON.stringify(f.service.store.list('chatJob')).includes('browser-1'));
});

test('replay uses persisted monotonic cursors and emits only observed tools and assistant text', async (t) => {
  const f = fixture(t, async (input) => {
    input.onEvent({ type: 'tool_inventory', names: ['research_market', 'read'] });
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_delta', delta: 'private reasoning' },
    });
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'First ' },
    });
    input.onEvent({
      type: 'tool_execution_start',
      toolName: 'research_market',
      toolCallId: 'call-1',
      args: { secret: 'not-streamed' },
    });
    input.onEvent({
      type: 'tool_execution_end',
      toolName: 'research_market',
      toolCallId: 'call-1',
      result: { private: 'tool result' },
      isError: false,
    });
    return { answer: 'First answer', messages: [] };
  });
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await settle(f, turn.turnId);
  const first = f.service.chatJobs.read(
    { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 3 },
    context(),
  );
  assert.equal(first.hasMore, true);
  const second = f.service.chatJobs.read(
    { chatId: f.chat.id, turnId: turn.turnId, after: first.events.at(-1).sequence, limit: 100 },
    context(),
  );
  const events = [...first.events, ...second.events];
  assert.equal(new Set(events.map((event) => event.eventId)).size, events.length);
  assert(
    events.every((event, index) => index === 0 || event.sequence > events[index - 1].sequence),
  );
  assert.deepEqual(events.find((event) => event.type === 'chat.tools.inventory').payload.names, [
    'research_market',
    'read',
  ]);
  assert.equal(events.find((event) => event.type === 'chat.turn.delta').payload.text, 'First ');
  assert.equal(
    events.find((event) => event.type === 'chat.message.snapshot').payload.text,
    'First answer',
  );
  assert(!JSON.stringify(events).includes('private reasoning'));
  assert(!JSON.stringify(events).includes('not-streamed'));
  assert(!JSON.stringify(events).includes('tool result'));
  assert.deepEqual(
    f.service.chatJobs.read(
      { chatId: f.chat.id, turnId: turn.turnId, after: second.lastEventId },
      context(),
    ).events,
    [],
  );
  assert.equal(f.calls(), 1);
});

test('HTTP disconnection does not cancel the independent model worker', async (t) => {
  const wait = deferred();
  const f = fixture(t, async (input) => {
    await wait.promise;
    assert.equal(input.signal.aborted, false);
    return { answer: 'Survived disconnect', messages: [] };
  });
  const request = new AbortController();
  const turn = f.service.chatJobs.start(
    f.chat.id,
    turnInput(),
    context({ signal: request.signal }),
  );
  request.abort();
  wait.resolve();
  assert.equal((await settle(f, turn.turnId)).status, 'COMPLETED');
  assert.equal(
    f.service.conversations.get(f.chat.id).messages.at(-1).content,
    'Survived disconnect',
  );
});

test('explicit cancellation invalidates late events and response writes without pretending a broker order was cancelled', async (t) => {
  const entered = deferred();
  const wait = deferred();
  const f = fixture(t, async (input) => {
    entered.resolve();
    await wait.promise;
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'too late' },
    });
    return { answer: 'Too late', messages: [] };
  });
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await entered.promise;
  assert.throws(
    () =>
      f.service.chatJobs.cancel(
        { chatId: f.chat.id, turnId: turn.turnId },
        context({ humanSessionId: 'other' }),
      ),
    { code: 'TURN_NOT_FOUND' },
  );
  const cancelled = f.service.chatJobs.cancel(
    { chatId: f.chat.id, turnId: turn.turnId },
    context(),
  );
  assert.equal(cancelled.status, 'CANCELLED');
  wait.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.service.store.require('chatJob', turn.turnId).status, 'CANCELLED');
  assert.equal(
    f.service.conversations.get(f.chat.id).messages.filter((row) => row.role === 'assistant')
      .length,
    0,
  );
  const events = f.service.chatJobs.read(
    { chatId: f.chat.id, turnId: turn.turnId },
    context(),
  ).events;
  assert(!JSON.stringify(events).includes('too late'));
  assert.equal(f.service.store.list('tradeIntent').length, 0);
});

test('scope revocation and browser-session changes stop replay even though the saved job exists', async (t) => {
  const f = fixture(t);
  const turn = f.service.chatJobs.start(
    f.chat.id,
    turnInput({ allowedScopes: ['broker', 'portfolio'] }),
    context(),
  );
  await settle(f, turn.turnId);
  assert.throws(
    () => f.service.chatJobs.read({ chatId: f.chat.id, turnId: turn.turnId }, context()),
    { code: 'SCOPE_DENIED' },
  );
  assert.throws(
    () =>
      f.service.chatJobs.read(
        { chatId: f.chat.id, turnId: turn.turnId },
        context({ humanSessionId: 'other', allowedScopes: ['broker', 'portfolio'] }),
      ),
    { code: 'TURN_NOT_FOUND' },
  );
  assert.equal(
    f.service.chatJobs.read(
      { chatId: f.chat.id, turnId: turn.turnId },
      context({ allowedScopes: ['broker', 'portfolio'] }),
    ).status,
    'COMPLETED',
  );
  assert.throws(
    () =>
      f.service.chatJobs.read(
        { chatId: f.chat.id, turnId: turn.turnId, after: 999999 },
        context({ allowedScopes: ['broker', 'portfolio'] }),
      ),
    { code: 'CURSOR_AHEAD' },
  );
});

test('single-user recovery requires expired lease and exact version, audits hashed ownership, and never re-executes', async (t) => {
  const f = fixture(t);
  const requestId = crypto.randomUUID();
  const row = f.service.store.put(
    'chatJob',
    'orphan-turn',
    {
      chatId: f.chat.id,
      requestId,
      ownerSessionHash: createHash('sha256').update('old-browser-cookie-value').digest('hex'),
      inputHash: 'a'.repeat(64),
      status: 'RUNNING',
      originalScopes: scopes,
      correlationId: 'old-trace',
      createdAt: '2026-12-06T12:00:00Z',
      leaseUntil: Date.parse('2026-12-06T12:00:05Z'),
      lastEventId: 0,
      failureCode: null,
    },
    0,
  );
  assert.throws(
    () =>
      f.service.chatJobs.recover(
        { chatId: f.chat.id, turnId: row.id, expectedRevision: row.revision },
        context(),
      ),
    { code: 'TURN_ACTIVE' },
  );
  f.advance(6000);
  const current = f.service.chatJobs.current(f.chat.id, context());
  assert.equal(current.turnId, row.id);
  assert.equal(current.ownerSessionHash, undefined);
  assert.throws(
    () =>
      f.service.chatJobs.recover(
        { chatId: f.chat.id, turnId: row.id, expectedRevision: row.revision + 1 },
        context(),
      ),
    { code: 'VERSION_CONFLICT' },
  );
  const recovered = f.service.chatJobs.recover(
    { chatId: f.chat.id, turnId: row.id, expectedRevision: row.revision },
    context(),
  );
  assert.equal(recovered.status, 'FAILED');
  assert.equal(recovered.failureCode, 'INTERRUPTED');
  assert.equal(f.calls(), 0);
  assert.equal(
    f.service.chatJobs.read({ chatId: f.chat.id, turnId: row.id }, context()).events.at(-1).payload
      .code,
    'INTERRUPTED',
  );
  const audit = f.service.store.events().find((event) => event.operation === 'chat.job.recover');
  assert.match(audit.previousSessionHash, /^[a-f0-9]{64}$/);
  assert(!JSON.stringify(audit).includes('old-browser-cookie-value'));
  assert(!JSON.stringify(audit).includes('browser-1'));
});

test('failure to durably append queued event rolls back the job before any worker starts', (t) => {
  const f = fixture(t);
  const badEvents = {
    ...f.service.businessEvents,
    append: () => {
      throw new Error('disk full');
    },
  };
  const jobs = createChatJobs({
    store: f.service.store,
    database: f.service.store.db,
    events: badEvents,
    now: Date.now,
    settings: { enabled: true, timeoutMs: 1000, maxInputBytes: 10000 },
    run: () => assert.fail('Runner cannot start without durable queue event'),
    recoverConversation: () => {},
    fail: (code, message) => Object.assign(new Error(message), { code }),
  });
  assert.throws(() => jobs.start(f.chat.id, turnInput(), context()), /disk full/);
  assert.equal(f.service.store.list('chatJob').length, 0);
  assert.equal(f.calls(), 0);
  jobs.close();
});

test('reopening SQLite retains events and idempotency without restarting the model turn', async (t) => {
  const f = fixture(t);
  const input = turnInput();
  const turn = f.service.chatJobs.start(f.chat.id, input, context());
  await settle(f, turn.turnId);
  const before = f.service.chatJobs.read({ chatId: f.chat.id, turnId: turn.turnId }, context());
  f.service.close();
  let called = 0;
  const reopened = new TradingService({
    path: f.path,
    config: {
      pi: { enabled: true, provider: 'fixture', model: 'fixture', apiKeyEnv: 'NO_REAL_KEY' },
    },
    runner: async () => {
      called += 1;
      return { answer: 'Must not run', messages: [] };
    },
  });
  try {
    const restored = reopened.chatJobs.read({ chatId: f.chat.id, turnId: turn.turnId }, context());
    assert.deepEqual(restored.events, before.events);
    assert.equal(reopened.chatJobs.start(f.chat.id, input, context()).status, 'COMPLETED');
    assert.equal(called, 0);
  } finally {
    reopened.close();
  }
});

test('shutdown settles a runner that ignores abort before closing SQLite and fences its late callbacks', async (t) => {
  const entered = deferred();
  const response = deferred();
  let late;
  const f = fixture(t, async (input) => {
    late = input.onEvent;
    entered.resolve();
    await response.promise;
    return { answer: 'Too late', messages: [] };
  });
  f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await entered.promise;
  await f.service.close();
  assert.throws(
    () =>
      late({
        type: 'message_update',
        assistantMessageEvent: { type: 'text_delta', delta: 'after shutdown' },
      }),
    { name: 'AbortError' },
  );
  response.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  const reopened = new TradingService({ path: f.path });
  try {
    assert.equal(reopened.store.list('chatJob')[0].status, 'FAILED');
    assert.equal(reopened.conversations.get(f.chat.id).status, 'FAILED');
    assert.equal(
      reopened.conversations.get(f.chat.id).messages.filter((row) => row.role === 'assistant')
        .length,
      0,
    );
    assert.equal(
      reopened.store.events().filter((event) => event.code === 'TURN_PERSISTENCE_FAILED').length,
      0,
    );
  } finally {
    reopened.close();
  }
});

test('recovery invalidates the old worker before its response can write messages or events', async (t) => {
  const entered = deferred();
  const response = deferred();
  const f = fixture(t, async () => {
    entered.resolve();
    await response.promise;
    return { answer: 'Obsolete answer', messages: [] };
  });
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await entered.promise;
  f.advance(12000);
  const current = f.service.chatJobs.current(f.chat.id, context({ humanSessionId: 'new-browser' }));
  f.service.chatJobs.recover(
    { chatId: f.chat.id, turnId: turn.turnId, expectedRevision: current.revision },
    context({ humanSessionId: 'new-browser' }),
  );
  response.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.service.store.require('chatJob', turn.turnId).failureCode, 'INTERRUPTED');
  assert.equal(
    f.service.conversations.get(f.chat.id).messages.filter((row) => row.role === 'assistant')
      .length,
    0,
  );
  assert(
    !JSON.stringify(
      f.service.chatJobs.read(
        { chatId: f.chat.id, turnId: turn.turnId },
        context({ humanSessionId: 'new-browser' }),
      ).events,
    ).includes('Obsolete answer'),
  );
});

test('explicit reauthorization restores completed history after a new browser session without replaying the model', async (t) => {
  const f = fixture(t);
  const started = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  const completed = await settle(f, started.turnId);
  const action = { chatId: f.chat.id, turnId: completed.id, expectedRevision: completed.revision };
  const query = { chatId: f.chat.id, turnId: completed.id };
  const fresh = context({ humanSessionId: 'new-browser' });
  const beforeEvents = f.service.chatJobs.read(query, context()).events;
  assert.throws(() => f.service.chatJobs.read(query, fresh), { code: 'TURN_NOT_FOUND' });
  assert.throws(() => f.service.chatJobs.recover(action, { ...fresh, allowedScopes: [] }), {
    code: 'SCOPE_DENIED',
  });
  const restored = f.service.chatJobs.recover(action, fresh);
  assert.equal(restored.status, 'COMPLETED');
  assert.equal(restored.lastEventId, completed.lastEventId);
  assert.deepEqual(f.service.chatJobs.read(query, fresh).events, beforeEvents);
  assert.equal(f.calls(), 1);
  assert.throws(() => f.service.chatJobs.read(query, context()), { code: 'TURN_NOT_FOUND' });
  assert.throws(() => f.service.chatJobs.recover(action, fresh), { code: 'VERSION_CONFLICT' });
  assert.equal(
    f.service.store.events().filter((event) => event.operation === 'chat.job.recover').length,
    1,
  );
});

test('real task details persist with the turn, replay without execution and retain session/scope checks after reopen', async (t) => {
  let taskCalls = 0;
  const f = fixture(t, async (input) => {
    input.onEvent({
      type: 'tool_execution_start',
      toolName: 'assess_position',
      toolCallId: 'price-call',
    });
    taskCalls++;
    const result = await input.tools
      .find((tool) => tool.name === 'assess_position')
      .execute('price-call', {
        symbol: 'TEST',
        valuation: {
          model: 'BLACK_SCHOLES',
          right: 'CALL',
          spot: 100,
          strike: 100,
          timeYears: 1,
          rate: 0.05,
          dividendYield: 0,
          volatility: 0.2,
        },
      });
    input.onEvent({
      type: 'tool_execution_end',
      toolName: 'assess_position',
      toolCallId: 'price-call',
      result,
      isError: false,
    });
    return { answer: 'Read the calculated card', messages: [] };
  });
  const input = turnInput({ allowedScopes: ['compute'] });
  const grants = context({ allowedScopes: ['compute'] });
  const turn = f.service.chatJobs.start(f.chat.id, input, grants);
  assert.equal((await settle(f, turn.turnId)).status, 'COMPLETED');
  const query = { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 };
  const first = f.service.chatJobs.read(query, grants);
  const card = first.events.find((event) => event.type === 'chat.task.result');
  assert.ok(Math.abs(card.payload.result.data.valuation.price - 10.450584) < 0.000001);
  assert.deepEqual(card.requiredScopes, ['compute']);
  assert.deepEqual(f.service.chatJobs.read(query, grants), first);
  assert.throws(() => f.service.chatJobs.read(query, context({ allowedScopes: [] })), {
    code: 'SCOPE_DENIED',
  });
  assert.throws(
    () =>
      f.service.chatJobs.read(
        query,
        context({ humanSessionId: 'other-browser', allowedScopes: ['compute'] }),
      ),
    { code: 'TURN_NOT_FOUND' },
  );
  await f.service.close();
  const reopened = new TradingService({ path: f.path });
  try {
    assert.deepEqual(reopened.chatJobs.read(query, grants), first);
    assert.equal(reopened.store.list('order').length, 0);
    assert.equal(reopened.store.list('tradeIntent').length, 0);
  } finally {
    await reopened.close();
  }
  assert.equal(f.calls(), 1);
  assert.equal(taskCalls, 1);
});

test('tool completion metadata and structured result roll back together if result persistence fails', async (t) => {
  const f = fixture(t, async (input) => {
    const result = await input.tools
      .find((tool) => tool.name === 'assess_position')
      .execute('failed-result', { symbol: 'TEST' });
    input.onEvent({
      type: 'tool_execution_end',
      toolName: 'assess_position',
      toolCallId: 'failed-result',
      result,
    });
    return { answer: 'must not complete', messages: [] };
  });
  f.service.store.db.exec(
    `CREATE TRIGGER reject_result BEFORE INSERT ON business_events WHEN json_extract(NEW.body,'$.type')='chat.task.result' BEGIN SELECT RAISE(ABORT,'result write failed'); END;`,
  );
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  assert.equal((await settle(f, turn.turnId)).status, 'FAILED');
  const read = f.service.chatJobs.read(
    { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 },
    context(),
  );
  assert.equal(
    read.events.some((event) => ['chat.task.result', 'chat.tool.completed'].includes(event.type)),
    false,
  );
});

test('history uses stable creation cursors, exposes only metadata and never runs a model', async (t) => {
  const f = fixture(t);
  for (let index = 0; index < 23; index++) {
    f.service.store.put(
      'chatJob',
      `history-${String(index).padStart(2, '0')}`,
      {
        chatId: f.chat.id,
        requestId: crypto.randomUUID(),
        ownerSessionHash: createHash('sha256').update('browser-1').digest('hex'),
        inputHash: 'a'.repeat(64),
        status: 'COMPLETED',
        originalScopes: ['portfolio'],
        correlationId: 'private-trace',
        createdAt: '2026-12-06T10:00:00.000Z',
        leaseUntil: 0,
        lastEventId: 0,
        failureCode: null,
      },
      0,
    );
  }
  const first = f.service.chatJobs.history({ chatId: f.chat.id, limit: 20 }, context());
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].turnId, 'history-22');
  assert.equal(first.next.turnId, 'history-03');
  const serialized = JSON.stringify(first);
  for (const field of ['inputHash', 'ownerSessionHash', 'private-trace', 'requestId'])
    assert.equal(serialized.includes(field), false);
  // Reauthorizing one old record changes updated_at/revision, never the creation cursor.
  f.service.chatJobs.recover(
    { chatId: f.chat.id, turnId: 'history-00', expectedRevision: 1 },
    context({ humanSessionId: 'browser-2', allowedScopes: ['portfolio'] }),
  );
  const second = f.service.chatJobs.history(
    { chatId: f.chat.id, limit: 20, before: first.next },
    context(),
  );
  assert.deepEqual(
    second.items.map((row) => row.turnId),
    ['history-02', 'history-01', 'history-00'],
  );
  assert.equal(second.next, null);
  assert.equal(second.items[2].needsReauthorization, true);
  assert.equal(f.service.chatJobs.current(f.chat.id, context()).turnId, 'history-22');
  assert.equal(f.calls(), 0);
});

test('history metadata never grants result access and invalid or foreign cursors do not cross chats', async (t) => {
  const f = fixture(t);
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await settle(f, turn.turnId);
  const other = f.service.conversations.create();
  assert.deepEqual(f.service.chatJobs.history({ chatId: other.id }, context()).items, []);
  const rows = f.service.chatJobs.history(
    { chatId: f.chat.id },
    context({ humanSessionId: 'browser-2' }),
  );
  assert.equal(rows.items[0].needsReauthorization, true);
  assert.throws(
    () =>
      f.service.chatJobs.read(
        { chatId: f.chat.id, turnId: turn.turnId },
        context({ humanSessionId: 'browser-2' }),
      ),
    { code: 'TURN_NOT_FOUND' },
  );
  assert.throws(
    () =>
      f.service.chatJobs.read(
        { chatId: f.chat.id, turnId: turn.turnId },
        context({ allowedScopes: [] }),
      ),
    { code: 'SCOPE_DENIED' },
  );
  for (const input of [
    { chatId: f.chat.id, limit: 0 },
    { chatId: f.chat.id, limit: 51 },
    { chatId: f.chat.id, before: { turnId: turn.turnId, createdAt: 'yesterday' } },
    { chatId: f.chat.id, ownerSessionHash: 'forged' },
  ]) {
    assert.throws(() => f.service.chatJobs.history(input, context()), { code: 'INVALID_INPUT' });
  }
  assert.equal(f.calls(), 1);
});

test('durable checkpoints restore a fully trimmed turn after restart without replay and preserve session/scope checks', async (t) => {
  const f = fixture(t, async (input) => {
    input.onEvent({ type: 'tool_inventory', names: ['read', 'research_market'] });
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'partial text' },
    });
    input.onEvent({ type: 'tool_execution_start', toolName: 'read', toolCallId: 'read-one' });
    input.onEvent({
      type: 'tool_execution_end',
      toolName: 'read',
      toolCallId: 'read-one',
      result: {},
    });
    return { answer: 'Authoritative final text', messages: [] };
  });
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  const row = await settle(f, turn.turnId);
  assert.equal(row.checkpoint.partial, false);
  assert.equal(row.checkpoint.throughSequence, row.lastEventId);
  assert.equal(
    row.checkpoint.eventCount,
    f.service.store.db
      .prepare('SELECT COUNT(*) AS n FROM business_events WHERE task_id=?')
      .get(turn.turnId).n,
  );
  f.service.store.db.prepare('DELETE FROM business_events WHERE task_id=?').run(turn.turnId);
  await f.service.close();
  const reopened = new TradingService({ path: f.path });
  t.after(() => reopened.close());
  const query = { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 };
  assert.throws(() => reopened.chatJobs.read(query, context({ humanSessionId: 'stranger' })), {
    code: 'TURN_NOT_FOUND',
  });
  assert.throws(() => reopened.chatJobs.read(query, context({ allowedScopes: ['market'] })), {
    code: 'SCOPE_DENIED',
  });
  const page = reopened.chatJobs.read(query, context());
  assert.equal(page.events.length, 1);
  assert.equal(page.events[0].type, 'chat.turn.checkpoint');
  const view = applyTurnEvent(emptyTurnView(), page.events[0], f.chat.id, turn.turnId);
  assert.equal(view.text, 'Authoritative final text');
  assert.equal(view.historyRecovery, 'CHECKPOINT');
  assert.equal(view.lifecycle.status, 'COMPLETED');
  assert.deepEqual(view.toolNames, ['read', 'research_market']);
  assert.equal(view.tools[0].status, '已完成');
  assert.deepEqual(
    reopened.chatJobs.read({ ...query, after: row.lastEventId }, context()).events,
    [],
  );
  assert.equal(f.calls(), 1);
  assert.deepEqual(reopened.store.list('tradeIntent'), []);
});

test('a mid-turn trim replaces partial text once and subsequent deltas continue without duplication', async (t) => {
  const waiting = deferred();
  let observer;
  const f = fixture(t, async (input) => {
    observer = input;
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'one ' },
    });
    await waiting.promise;
    return { answer: 'one two', messages: [] };
  });
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  await new Promise((resolve) => setImmediate(resolve));
  const query = { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 };
  f.service.store.db
    .prepare(
      'DELETE FROM business_events WHERE task_id=? AND sequence=(SELECT MIN(sequence) FROM business_events WHERE task_id=?)',
    )
    .run(turn.turnId, turn.turnId);
  const checkpoint = f.service.chatJobs.read(query, context()).events[0];
  const view = applyTurnEvent(emptyTurnView(), checkpoint, f.chat.id, turn.turnId);
  assert.equal(view.text, 'one ');
  observer.onEvent({
    type: 'message_update',
    assistantMessageEvent: { type: 'text_delta', delta: 'two' },
  });
  const next = f.service.chatJobs.read({ ...query, after: view.cursor }, context()).events[0];
  const updated = applyTurnEvent(view, next, f.chat.id, turn.turnId);
  assert.equal(updated.text, 'one two');
  assert.equal(applyTurnEvent(updated, next, f.chat.id, turn.turnId), updated);
  waiting.resolve();
  await settle(f, turn.turnId);
  assert.equal(f.calls(), 1);
});

test('legacy history never claims completeness and an empty legacy history fails without rerunning', async (t) => {
  const f = fixture(t);
  const turn = f.service.chatJobs.start(f.chat.id, turnInput(), context());
  const row = await settle(f, turn.turnId);
  const { checkpoint: _checkpoint, ...legacy } = row;
  f.service.store.put('chatJob', row.id, legacy, row.revision);
  const query = { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 };
  const page = f.service.chatJobs.read(query, context());
  assert.equal(page.events[0].payload.checkpoint.partial, true);
  assert.equal(
    applyTurnEvent(emptyTurnView(), page.events[0], f.chat.id, turn.turnId).historyRecovery,
    'PARTIAL',
  );
  f.service.store.db.prepare('DELETE FROM business_events WHERE task_id=?').run(turn.turnId);
  assert.throws(() => f.service.chatJobs.read(query, context()), {
    code: 'TURN_HISTORY_UNAVAILABLE',
  });
  assert.equal(f.calls(), 1);
});

test('queued chat keeps the original request trace through model task audits and reconnects without rerunning', async (t) => {
  const results = [];
  const f = fixture(t, async (input) => {
    assert.equal(input.traceId, 'original-request');
    const tool = input.tools.find((item) => item.name === 'assess_position');
    for (const callId of ['first-call', 'second-call']) {
      const result = await tool.execute(callId, { symbol: 'AAA' });
      results.push(result.details);
      input.onEvent({
        type: 'tool_execution_end',
        toolName: tool.name,
        toolCallId: callId,
        result,
      });
    }
    return { answer: 'Synthetic diagnosis complete', messages: [] };
  });
  const input = turnInput();
  const started = f.service.chatJobs.start(
    f.chat.id,
    input,
    context({ traceId: 'original-request' }),
  );
  assert.equal(started.traceId, 'original-request');
  assert.equal((await settle(f, started.turnId)).status, 'COMPLETED');
  assert.equal(results.length, 2);
  assert.notEqual(results[0].taskId, results[1].taskId);
  const events = f.service.chatJobs.read(
    { chatId: f.chat.id, turnId: started.turnId, after: 0, limit: 100 },
    context({ traceId: 'reconnect-request' }),
  ).events;
  assert.ok(events.every((event) => event.correlationId === 'original-request'));
  const cards = events.filter((event) => event.type === 'chat.task.result');
  assert.equal(cards.length, 2);
  for (const result of results) {
    assert.equal(result.diagnostics.traceId, 'original-request');
    const audit = f.service.store.events().filter((row) => row.taskId === result.taskId);
    assert.equal(audit.length, 2);
    assert.ok(audit.every((row) => row.traceId === 'original-request'));
  }
  const chat = f.service.store.require('chat', f.chat.id);
  const native = f.service.store.events().filter((row) => row.operation === 'pi.event');
  assert.ok(native.every((row) => row.traceId === 'original-request' && row.runId === chat.runId));
  const duplicate = f.service.chatJobs.start(
    f.chat.id,
    input,
    context({ traceId: 'retry-request' }),
  );
  assert.equal(duplicate.traceId, 'original-request');
  assert.equal(
    f.service.chatJobs.current(f.chat.id, context({ allowedScopes: [] })).traceId,
    undefined,
  );
  const other = context({ humanSessionId: 'other-browser', traceId: 'reader-request' });
  assert.equal(f.service.chatJobs.current(f.chat.id, other).traceId, undefined);
  assert.equal(
    f.service.chatJobs.history({ chatId: f.chat.id, limit: 20 }, other).items[0].traceId,
    undefined,
  );
  const current = f.service.store.require('chatJob', started.turnId);
  const rebound = f.service.chatJobs.recover(
    { chatId: f.chat.id, turnId: started.turnId, expectedRevision: current.revision },
    other,
  );
  assert.equal(rebound.traceId, 'original-request');
  assert.equal(f.service.chatJobs.current(f.chat.id, context()).traceId, undefined);
  assert.equal(f.service.chatJobs.current(f.chat.id, other).traceId, 'original-request');
  assert.equal(f.calls(), 1);
  assert.equal(f.service.store.list('tradeIntent').length, 0);
});

test('model trace fields and invalid trusted diagnostics are refused before a chat job is queued', (t) => {
  const f = fixture(t);
  for (const patch of [{ traceId: 'forged' }, { runId: 'forged' }]) {
    assert.throws(() => f.service.chatJobs.start(f.chat.id, turnInput(patch), context()), {
      code: 'INVALID_INPUT',
    });
  }
  assert.throws(
    () => f.service.chatJobs.start(f.chat.id, turnInput(), context({ traceId: 'private\nsecret' })),
    { code: 'INVALID_INPUT' },
  );
  assert.equal(f.service.store.list('chatJob').length, 0);
  assert.equal(f.calls(), 0);
});

test('a completed turn can be replayed without write permission but still needs every original read grant', async (t) => {
  const f = fixture(t);
  const read = [...scopes, 'portfolio', 'files'].sort();
  const write = [...read, 'researchWrite'];
  const turn = f.service.chatJobs.start(
    f.chat.id,
    turnInput({ allowedScopes: write }),
    context({ allowedScopes: write }),
  );
  const row = await settle(f, turn.turnId);
  assert.equal(row.status, 'COMPLETED');
  assert.deepEqual(row.originalScopes, write);
  const query = { chatId: f.chat.id, turnId: turn.turnId, after: 0, limit: 100 };
  const replay = f.service.chatJobs.read(query, context({ allowedScopes: read }));
  assert.ok(replay.events.length > 0);
  assert.ok(replay.events.every((e) => !e.requiredScopes.includes('researchWrite')));
  assert.deepEqual(
    f.service.chatJobs.history({ chatId: f.chat.id, limit: 1 }, context({ allowedScopes: read }))
      .items[0].requiredScopes,
    read,
  );
  assert.throws(
    () =>
      f.service.chatJobs.read(
        query,
        context({ allowedScopes: write.filter((k) => k !== 'files') }),
      ),
    { code: 'SCOPE_DENIED' },
  );
  assert.equal(f.calls(), 1);
});

test('account change stops an in-flight research worker and fences event, replay and adoption under a different selection', async (t) => {
  const gate = deferred();
  const ready = deferred();
  const abort = new AbortController();
  const f = fixture(t, async (input) => {
    ready.resolve();
    await gate.promise;
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'STALE-DATA' },
    });
    return { answer: 'STALE-DATA', messages: [] };
  });
  const scoped = f.service.conversations.create({}, 'DU1');
  const one = context({ selectedAccountId: 'DU1', selectionSignal: abort.signal });
  const other = context({ selectedAccountId: 'DU2' });
  const input = turnInput({
    message: 'SYNTHETIC-ONLY',
    expectedChatRevision: 1,
    selection: { accountId: 'DU1', revision: 1 },
    constraint: 'PIN',
  });
  const jobs = f.service.chatJobs;
  assert.throws(() => jobs.start(scoped.id, input, other), { code: 'ACCOUNT_SELECTION_CHANGED' });
  const row = jobs.start(scoped.id, input, one);
  await ready.promise;
  abort.abort(Object.assign(new Error('change'), { code: 'ACCOUNT_SELECTION_CHANGED' }));
  gate.resolve();
  const end = await settle(f, row.turnId);
  assert.equal(end.status, 'FAILED');
  assert.equal(end.selectedAccountId, 'DU1');
  assert(!JSON.stringify(f.service.store.require('chat', scoped.id)).includes('STALE-DATA'));
  assert.equal(jobs.current(scoped.id, other), null);
  const id = { chatId: scoped.id, turnId: row.turnId };
  assert.throws(() => jobs.read({ ...id, after: 0, limit: 100 }, other), {
    code: 'TURN_NOT_FOUND',
  });
  assert.throws(() => jobs.history({ chatId: scoped.id, limit: 10 }, other), {
    code: 'CHAT_ACCOUNT_CHANGED',
  });
  assert.throws(() => jobs.recover({ ...id, expectedRevision: end.revision }, other), {
    code: 'TURN_NOT_FOUND',
  });
  assert.throws(
    () => jobs.start(scoped.id, turnInput({ selection: { accountId: 'DU2', revision: 2 } }), other),
    { code: 'CHAT_ACCOUNT_CHANGED' },
  );
  const back = context({ selectedAccountId: 'DU1' });
  const events = jobs.read({ ...id, after: 0, limit: 100 }, back);
  assert.ok(JSON.stringify(events).includes('SYNTHETIC-ONLY'));
  assert(!JSON.stringify(events).includes('STALE-DATA'));
  assert.equal(f.calls(), 1);
  assert.equal(f.service.store.list('chatJob').length, 1);
});
test('selection revocation while queued prevents model launch and confirmed text persistence', async (t) => {
  const f = fixture(t);
  const controller = new AbortController();
  const row = f.service.chatJobs.start(
    f.chat.id,
    turnInput({ message: 'AAA', constraint: 'PIN', expectedChatRevision: f.chat.revision }),
    context({ selectionSignal: controller.signal }),
  );
  controller.abort();
  assert.equal((await settle(f, row.turnId)).status, 'FAILED');
  assert.equal(f.calls(), 0);
  assert.deepEqual(f.service.conversations.get(f.chat.id).messages, []);
});
