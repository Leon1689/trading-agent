import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { createNativeTurnLifecycle } from '../../agent-runtime/src/native-turn-lifecycle.ts';
import { PiRunError } from '../../agent-runtime/src/runtime-support.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function resource() {
  const calls = [];
  const session = {
    agent: {
      abort: () => calls.push('abort'),
      waitForIdle: async () => calls.push('idle'),
    },
    dispose: () => calls.push('dispose'),
  };
  return { session, calls };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('completed turns release their subscription and session once and remove the external listener', async () => {
  const external = new AbortController();
  const turn = createNativeTurnLifecycle(10000, external.signal);
  const item = resource();
  assert.equal(getEventListeners(external.signal, 'abort').length, 1);
  assert.equal((await turn.acquire(() => item)).session, item.session);
  turn.subscribe(() => () => item.calls.push('unsubscribe'));
  turn.close();
  turn.close();
  external.abort();
  assert.deepEqual(item.calls, ['unsubscribe', 'dispose']);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
  assert.equal(turn.closed(), true);
  assert.equal(turn.failure(), undefined);
  assert.equal(turn.signal.aborted, false);
});

test('pre-cancelled turns do not start SDK creation or subscriptions', async () => {
  const external = new AbortController();
  external.abort();
  const turn = createNativeTurnLifecycle(10000, external.signal);
  let calls = 0;
  await assert.rejects(
    turn.acquire(() => calls++),
    { code: 'CANCELLED' },
  );
  assert.throws(() => turn.subscribe(() => calls++), { code: 'CANCELLED' });
  assert.equal(calls, 0);
  turn.close();
});

test('cancellation settles the wait and disposes an SDK session that resolves afterward', async () => {
  const external = new AbortController();
  const turn = createNativeTurnLifecycle(10000, external.signal);
  const waiting = deferred();
  const started = deferred();
  const result = turn.acquire(() => {
    started.resolve();
    return waiting.promise;
  });
  await started.promise;
  external.abort();
  await assert.rejects(result, { code: 'CANCELLED' });
  turn.close();
  const late = resource();
  waiting.resolve(late);
  await flush();
  assert.deepEqual(late.calls, ['abort', 'dispose']);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('explicit close interrupts pending acquisition and late creation is still observed', async () => {
  const turn = createNativeTurnLifecycle(10000);
  const waiting = deferred();
  const started = deferred();
  const result = turn.acquire(() => {
    started.resolve();
    return waiting.promise;
  });
  await started.promise;
  turn.close();
  await assert.rejects(result, { code: 'CANCELLED' });
  const late = resource();
  waiting.resolve(late);
  await flush();
  assert.deepEqual(late.calls, ['abort', 'dispose']);
});

test('a factory that cancels before returning cannot activate its session', async () => {
  const external = new AbortController();
  const turn = createNativeTurnLifecycle(10000, external.signal);
  const item = resource();
  await assert.rejects(
    turn.acquire(() => {
      external.abort();
      return item;
    }),
    { code: 'CANCELLED' },
  );
  await flush();
  assert.deepEqual(item.calls, ['abort', 'dispose']);
  turn.close();
});

test('late creation failure after cancellation is consumed and does not reactivate a turn', async () => {
  const external = new AbortController();
  const turn = createNativeTurnLifecycle(10000, external.signal);
  const waiting = deferred();
  const started = deferred();
  const result = turn.acquire(() => {
    started.resolve();
    return waiting.promise;
  });
  await started.promise;
  external.abort();
  await assert.rejects(result, { code: 'CANCELLED' });
  turn.close();
  waiting.reject(Error('late fixture failure'));
  await flush();
  assert.equal(turn.failure().code, 'CANCELLED');
  assert.equal(turn.closed(), true);
});

test(
  'timeouts stop the owned session and allow it to drain before disposal',
  { timeout: 2000 },
  async () => {
    const turn = createNativeTurnLifecycle(20);
    const item = resource();
    await turn.acquire(() => item);
    await new Promise((resolve) => turn.signal.addEventListener('abort', resolve, { once: true }));
    assert.equal(turn.failure().code, 'TIMEOUT');
    await turn.drainOnAbort();
    turn.close();
    assert.deepEqual(item.calls, ['abort', 'abort', 'idle', 'dispose']);
  },
);

test('the first failure remains authoritative and remembering it alone does not abort SDK recovery', () => {
  const turn = createNativeTurnLifecycle(10000);
  const first = new PiRunError('MODEL_CALL_LIMIT', 'fixture budget', 429);
  turn.rememberFailure(first);
  assert.equal(turn.signal.aborted, false);
  turn.stop(new PiRunError('CANCELLED', 'later cancellation', 499));
  assert.equal(turn.failure(), first);
  assert.equal(turn.signal.reason, first);
  turn.close();
  turn.rememberFailure(new PiRunError('AUDIT_FAILURE', 'late persistence', 500));
  assert.equal(turn.failure(), first);
});

test('a failed unsubscribe still disposes the owned SDK session and cleanup stays idempotent', async () => {
  const turn = createNativeTurnLifecycle(10000);
  const item = resource();
  await turn.acquire(() => item);
  turn.subscribe(() => () => {
    item.calls.push('unsubscribe');
    throw Error('fixture release failure');
  });
  assert.throws(() => turn.close(), /fixture release failure/);
  turn.close();
  assert.deepEqual(item.calls, ['unsubscribe', 'dispose']);
});

test('duplicate acquisition/subscription and malformed timeout are refused before a second resource starts', async () => {
  for (const timeout of [0, -1, 0.5, Infinity, NaN, 3600001])
    assert.throws(() => createNativeTurnLifecycle(timeout));
  const turn = createNativeTurnLifecycle(10000);
  const item = resource();
  await turn.acquire(() => item);
  let second = 0;
  await assert.rejects(
    turn.acquire(() => second++),
    { code: 'PI_RUNTIME_ERROR' },
  );
  turn.subscribe(() => () => {});
  assert.throws(() => turn.subscribe(() => second++), { code: 'PI_RUNTIME_ERROR' });
  assert.equal(second, 0);
  turn.close();
});
