import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeEventRelay } from '../../agent-runtime/src/native-event-relay.ts';
import { emptyUsage, redactCredential } from '../../agent-runtime/src/runtime-support.ts';

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};
const message = () => ({
  role: 'assistant',
  content: [{ type: 'text', text: 'SECRET_FIXTURE answer' }],
  usage: {
    ...emptyUsage(),
    input: 3,
    output: 2,
    totalTokens: 5,
    cost: { ...emptyUsage().cost, input: 0.01, total: 0.01 },
  },
});
const ports = (overrides = {}) => ({
  closed: () => false,
  sanitize: (value) => redactCredential(value, 'SECRET_FIXTURE'),
  stop: () => assert.fail('unexpected stop'),
  ...overrides,
});

test('event persistence is awaited and usage snapshots cannot mutate accumulated accounting', async () => {
  const gate = deferred();
  const events = [];
  const relay = createNativeEventRelay(
    new AbortController().signal,
    ports({
      emit: (event) => {
        events.push(event);
        return gate.promise;
      },
    }),
  );
  let done = false;
  const waiting = relay.receive({ type: 'message_end', message: message() }).then(() => {
    done = true;
  });
  await Promise.resolve();
  assert.equal(done, false);
  assert.equal(events[0].message.content[0].text, '[REDACTED] answer');
  const first = relay.usage();
  first.input = 100;
  first.cost.total = 100;
  assert.equal(relay.usage().input, 3);
  assert.equal(relay.usage().cost.total, 0.01);
  gate.resolve();
  await waiting;
  assert.equal(done, true);
});

test('incremental projection emits only text deltas, with no partial message or reasoning delta', async () => {
  const events = [];
  const relay = createNativeEventRelay(
    new AbortController().signal,
    ports({ emit: (event) => events.push(event) }),
  );
  for (const type of ['thinking_delta', 'toolcall_delta', 'text_delta'])
    await relay.receive({
      type: 'message_update',
      message: { secret: 'partial message' },
      assistantMessageEvent: {
        type,
        delta: 'SECRET_FIXTURE delta',
        partial: { reasoning: 'hidden' },
      },
    });
  await relay.receive({ type: 'turn_start' });
  await relay.receive({ type: 'tool_execution_update', partialResult: 'not final' });
  assert.deepEqual(events, [
    {
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: '[REDACTED] delta' },
    },
  ]);
});

test('closed or cancelled turns cannot publish events, including cancellation during projection', async () => {
  let count = 0;
  const controller = new AbortController();
  const closed = createNativeEventRelay(
    controller.signal,
    ports({ closed: () => true, emit: () => count++ }),
  );
  await closed.receive({ type: 'message_end', message: message() });
  assert.equal(closed.usage().totalTokens, 0);
  const relay = createNativeEventRelay(
    controller.signal,
    ports({
      sanitize: (value) => {
        controller.abort();
        return value;
      },
      emit: () => count++,
    }),
  );
  await relay.receive({ type: 'agent_start' });
  await relay.receive({ type: 'agent_end', messages: [] });
  assert.equal(count, 0);
});

test('projection and persistence failures stop the host with a public audit error', async () => {
  for (const mode of ['projection', 'persistence']) {
    const errors = [];
    const relay = createNativeEventRelay(
      new AbortController().signal,
      ports({
        sanitize: (value) => {
          if (mode === 'projection') throw Error('private SECRET_FIXTURE');
          return value;
        },
        emit: async () => {
          throw Error('private SECRET_FIXTURE');
        },
        stop: (error) => errors.push(error),
      }),
    );
    await relay.receive({ type: 'agent_start' });
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'AUDIT_FAILURE');
    assert.equal(errors[0].message.includes('SECRET_FIXTURE'), false);
  }
});

test('cancelling an outstanding audit wait releases the SDK loop and ignores late rejection', async () => {
  const controller = new AbortController();
  const gate = deferred();
  const errors = [];
  const relay = createNativeEventRelay(
    controller.signal,
    ports({ emit: () => gate.promise, stop: (error) => errors.push(error) }),
  );
  const wait = relay.receive({ type: 'agent_start' });
  controller.abort();
  await wait;
  assert.equal(errors.length, 1);
  assert.equal(errors[0].code, 'CANCELLED');
  gate.reject(Error('late private failure'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(errors.length, 1);
});
