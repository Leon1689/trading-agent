import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCompatibilityHttpHandler } from '../../infrastructure/src/compatibility-http.ts';
import { HTTP_REQUEST_TIMEOUT_MS } from '../../contracts/src/server-runtime.ts';
import { errorBody } from '../errors.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));
function setup(execute) {
  return createCompatibilityHttpHandler({
    requestBytes: 256,
    bootstrap: () => ({}),
    locales: {},
    failure: errorBody,
    execute,
  });
}
function request(body, signal) {
  return new Request('http://localhost/api/trading-workbench', {
    method: 'POST',
    duplex: 'half',
    body,
    signal,
  });
}

test('compatibility cancellation survives collection of caller references in both upload and execution', () => {
  const fixture = fileURLToPath(
    new URL('./compatibility-cancellation-fixture.js', import.meta.url),
  );
  const child = spawnSync(process.execPath, ['--expose-gc', fixture], {
    encoding: 'utf8',
    timeout: 15000,
  });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr + ' ' + child.stdout);
  assert.deepEqual(child.stdout.trim().split(/\s+/), [
    'reading-direct',
    'reading-tracked',
    'reading-shutdown',
    'executing-direct',
    'executing-tracked',
    'executing-shutdown',
  ]);
});

test('one upload deadline includes all chunks and will not wait for a blocked stream cancellation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal(HTTP_REQUEST_TIMEOUT_MS, 30_000);
  let stream;
  let cancelled = 0;
  let executed = 0;
  const input = request(
    new ReadableStream({
      start(controller) {
        stream = controller;
      },
      cancel() {
        cancelled++;
        return new Promise(() => {});
      },
    }),
  );
  const handler = setup(async () => executed++);
  const response = handler(input);
  await tick();
  t.mock.timers.tick(29_999);
  stream.enqueue(new Uint8Array(0));
  stream.enqueue(new TextEncoder().encode('{"operation":"probe"}'));
  await tick();
  assert.equal(cancelled, 0);
  t.mock.timers.tick(1);
  const result = await response;
  assert.equal(result.status, 408);
  assert.equal((await result.json()).error.code, 'REQUEST_TIMEOUT');
  assert.equal(input.body.locked, false);
  assert.throws(() => stream.close(), TypeError);
  assert.equal(cancelled, 1);
  assert.equal(executed, 0);
});

test('abort before the deadline cancels once, suppresses the private reason and releases the stream', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const client = new AbortController();
  let cancelled = 0;
  let executed = 0;
  const handler = setup(async () => executed++);
  const input = request(
    new ReadableStream({
      cancel() {
        cancelled++;
        throw Error('private cancellation');
      },
    }),
    client.signal,
  );
  const pending = handler(input);
  t.mock.timers.tick(29_999);
  client.abort({ status: 409, code: 'ANY', message: 'private reason' });
  const response = await pending;
  t.mock.timers.tick(1);
  assert.equal(response.status, 499);
  const out = await response.json();
  assert.equal(out.error.code, 'CANCELLED');
  assert.doesNotMatch(JSON.stringify(out), /private/);
  assert.equal(input.body.locked, false);
  assert.equal(executed, 0);
  assert.equal(cancelled, 1);
});

test('upload deadline never cancels a running operation, a later client abort still reaches it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const client = new AbortController();
  const events = [];
  const handler = setup(async (_, __, context) => {
    events.push('started');
    await new Promise((resolve) =>
      context.signal.addEventListener('abort', resolve, { once: true }),
    );
    events.push('settled');
    return { result: 'inspected' };
  });
  const pending = handler(request('{"operation":"probe"}', client.signal));
  await tick();
  t.mock.timers.tick(60_000);
  await tick();
  assert.deepEqual(events, ['started']);
  client.abort();
  const response = await pending;
  assert.deepEqual((await response.json()).data, { result: 'inspected' });
  assert.deepEqual(events, ['started', 'settled']);
});

test('a peer that closes its JSON upload just before the deadline can finish exactly once', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  let stream;
  const handler = setup(async (operation) => events.push(operation));
  const pending = handler(
    request(
      new ReadableStream({
        start(c) {
          stream = c;
        },
        cancel() {
          events.push('cancelled');
        },
      }),
    ),
  );
  t.mock.timers.tick(29_999);
  stream.enqueue(new TextEncoder().encode('{"operation":"probe"}'));
  stream.close();
  assert.equal((await pending).status, 200);
  t.mock.timers.tick(1);
  assert.deepEqual(events, ['probe']);
});
