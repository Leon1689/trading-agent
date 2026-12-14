import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { ApiClient } from '../src/shared/api.ts';

function response(data, status = 200) {
  return new Response(
    JSON.stringify(
      status === 200
        ? { ok: true, data, traceId: 'test-trace' }
        : {
            ok: false,
            error: { code: 'AUTH_REQUIRED', message: '请认证', details: {} },
            traceId: 'test-trace',
          },
    ),
    { status, headers: { 'content-type': 'application/json' } },
  );
}

test('default fetch is called with the browser global receiver', async () => {
  const previous = globalThis.fetch;
  try {
    globalThis.fetch = function () {
      assert.equal(this, globalThis, 'browser fetch rejects an ApiClient receiver');
      return Promise.resolve(
        response({ csrfToken: 'csrf-browser', expiresAt: '2026-12-06T00:00:00Z' }),
      );
    };
    await new ApiClient().connect();
  } finally {
    globalThis.fetch = previous;
  }
});

test('mutations require an in-memory session, send CSRF once and never retry', async () => {
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    calls.push({ path, init });
    return path === '/api/session'
      ? response({ csrfToken: 'session-only', expiresAt: '2026-12-06T00:00:00Z' })
      : response({ id: 'draft-1', submitted: false });
  });
  await assert.rejects(client.write('/api/orders', {}, z.object({})), { code: 'AUTH_REQUIRED' });
  assert.equal(calls.length, 0);
  await client.connect();
  await client.write(
    '/api/orders',
    { fields: { symbol: 'AAPL' } },
    z.object({ id: z.string(), submitted: z.literal(false) }),
  );
  assert.equal(calls.length, 2);
  assert.equal(calls[1].init.headers['x-trading-csrf'], 'session-only');
  assert.equal(calls[1].init.credentials, 'same-origin');
  assert.equal(calls[1].init.cache, 'no-store');
  assert.equal(calls[1].init.body.includes('session-only'), false);
  assert.deepEqual(
    calls.map((call) => call.path),
    ['/api/session', '/api/orders'],
  );
});

test('expired session clears authorization; malformed responses and external paths fail closed', async () => {
  let count = 0;
  const client = new ApiClient(async (path) => {
    count++;
    return path === '/api/session'
      ? response({ csrfToken: 'csrf', expiresAt: '2026-12-06T00:00:00Z' })
      : response(null, 401);
  });
  await client.connect();
  await assert.rejects(client.write('/api/orders', {}, z.object({})), { code: 'AUTH_REQUIRED' });
  await assert.rejects(client.write('/api/orders', {}, z.object({})), { code: 'AUTH_REQUIRED' });
  assert.equal(count, 2);
  await assert.rejects(
    client.get('https://example.com/api/steal', z.object({})),
    /local explicit API/,
  );
  const malformed = new ApiClient(async () => response({ missing: 'data' }));
  await assert.rejects(malformed.connect(), { code: 'INVALID_RESPONSE' });
});

test('cancellation is propagated and no response initiates an order confirmation', async () => {
  const controller = new AbortController();
  const paths = [];
  const client = new ApiClient(async (path, init) => {
    paths.push(path);
    if (path === '/api/session')
      return response({ csrfToken: 'csrf', expiresAt: '2026-12-06T00:00:00Z' });
    assert.equal(init.signal.aborted, false);
    controller.abort();
    assert.equal(init.signal.aborted, true);
    throw new DOMException('cancelled', 'AbortError');
  });
  await client.connect();
  await assert.rejects(
    client.write('/api/tasks/draft_order', {}, z.object({}), 'POST', controller.signal),
    { name: 'AbortError' },
  );
  assert.deepEqual(paths, ['/api/session', '/api/tasks/draft_order']);
});

test('GET deadline covers an ignored-abort transport and never retries the request', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const calls = [];
  const client = new ApiClient((path, init) => {
    calls.push({ path, init });
    return gate.promise;
  });
  const pending = client.get('/api/inbox', z.object({ count: z.number() }));
  const rejected = assert.rejects(pending, { name: 'RequestFailure', code: 'READ_TIMEOUT' });
  t.mock.timers.tick(29999);
  assert.equal(calls[0].init.signal.aborted, false);
  t.mock.timers.tick(1);
  await rejected;
  assert.equal(calls[0].init.signal.aborted, true);
  assert.equal(calls.length, 1);
  gate.resolve(response({ count: 1 }));
  await Promise.resolve();
  assert.equal(calls.length, 1);
});

test('GET deadline includes response JSON consumption and discards a late complete body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stream;
  let signal;
  const body = new ReadableStream({
    start(controller) {
      stream = controller;
    },
  });
  const client = new ApiClient(async (_path, init) => {
    signal = init.signal;
    return new Response(body, { headers: { 'content-type': 'application/json' } });
  });
  const pending = client.get('/api/slow-body', z.object({ count: z.number() }));
  const rejected = assert.rejects(pending, { code: 'READ_TIMEOUT' });
  await Promise.resolve();
  assert.equal(body.locked, true, 'Response JSON parsing must already be waiting');
  stream.enqueue(new TextEncoder().encode('{"ok":true,"data":'));
  t.mock.timers.tick(30000);
  await rejected;
  assert.equal(signal.aborted, true);
  stream.enqueue(new TextEncoder().encode('{"count":1},"traceId":"late"}'));
  stream.close();
  await Promise.resolve();
});

test('explicit cancellation settles noncooperative GETs immediately and pre-cancelled reads do not send', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const controller = new AbortController();
  let calls = 0;
  let transportSignal;
  const client = new ApiClient((_path, init) => {
    calls++;
    transportSignal = init.signal;
    return gate.promise;
  });
  const pending = client.get('/api/inbox', z.object({}), controller.signal);
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  controller.abort();
  await rejected;
  assert.equal(transportSignal.aborted, true);
  t.mock.timers.tick(60000);
  await assert.rejects(client.get('/api/inbox', z.object({}), controller.signal), {
    name: 'AbortError',
  });
  assert.equal(calls, 1);
  gate.reject(new Error('LATE_TRANSPORT_FAILURE'));
  await Promise.resolve();
});

test('cancelling an in-flight JSON body remains AbortError rather than invalid response', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stream;
  const body = new ReadableStream({
    start(controller) {
      stream = controller;
    },
  });
  const controller = new AbortController();
  const client = new ApiClient(async () => new Response(body));
  const pending = client.get('/api/inbox', z.object({}), controller.signal);
  const rejected = assert.rejects(pending, { name: 'AbortError' });
  await Promise.resolve();
  controller.abort();
  await rejected;
  stream.error(new Error('LATE_BODY_ERROR'));
  await Promise.resolve();
  t.mock.timers.tick(30000);
});

test('timed-out and cancelled connection responses cannot install authorization', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const cancelled of [false, true]) {
    const gate = Promise.withResolvers();
    let calls = 0;
    const client = new ApiClient(() => {
      calls++;
      return gate.promise;
    });
    const controller = new AbortController();
    const pending = client.connect(controller.signal);
    const rejected = assert.rejects(
      pending,
      cancelled ? { name: 'AbortError' } : { code: 'READ_TIMEOUT' },
    );
    if (cancelled) controller.abort();
    else t.mock.timers.tick(30000);
    await rejected;
    gate.resolve(response({ csrfToken: 'LATE_TOKEN', expiresAt: '2026-12-12T00:00:00Z' }));
    await Promise.resolve();
    await assert.rejects(client.write('/api/tasks/draft_order', {}, z.object({})), {
      code: 'AUTH_REQUIRED',
    });
    assert.equal(calls, 1);
  }
});

test('a late unauthorized GET body cannot revoke a newer successful session', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    calls.push({ path, init });
    if (path === '/api/old-read')
      return { ok: false, status: 401, arrayBuffer: () => gate.promise };
    if (path === '/api/session')
      return response({ csrfToken: 'NEW_TOKEN', expiresAt: '2026-12-12T00:00:00Z' });
    return response({ saved: true });
  });
  const pending = client.get('/api/old-read', z.object({}));
  const rejected = assert.rejects(pending, { code: 'READ_TIMEOUT' });
  await Promise.resolve();
  t.mock.timers.tick(30000);
  await rejected;
  await client.connect();
  gate.resolve(
    new TextEncoder().encode(
      JSON.stringify({
        ok: false,
        error: { code: 'AUTH_REQUIRED', message: 'old', details: {} },
        traceId: 'old',
      }),
    ).buffer,
  );
  await Promise.resolve();
  await Promise.resolve();
  await client.write('/api/settings/profile', { name: 'local' }, z.object({ saved: z.boolean() }));
  assert.equal(calls.at(-1).init.headers['x-trading-csrf'], 'NEW_TOKEN');
  assert.equal(calls.length, 3);
});

test('successful or invalid GET responses clear their timers; writes retain their explicit lifetime and do not retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mutation = Promise.withResolvers();
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    calls.push({ path, init });
    if (path === '/api/session')
      return response({ csrfToken: 'csrf', expiresAt: '2026-12-12T00:00:00Z' });
    if (path === '/api/invalid') return response({ other: 'bad' });
    return mutation.promise;
  });
  await client.connect();
  await assert.rejects(client.get('/api/invalid', z.object({ required: z.number() })), {
    code: 'INVALID_RESPONSE',
  });
  t.mock.timers.tick(60000);
  assert(calls.every((x) => !x.init.signal.aborted));
  let settled = false;
  const pending = client
    .write('/api/settings/profile', {}, z.object({ saved: z.boolean() }))
    .then((value) => {
      settled = true;
      return value;
    });
  t.mock.timers.tick(60000);
  await Promise.resolve();
  assert.equal(settled, false);
  assert.equal(calls.length, 3);
  mutation.resolve(response({ saved: true }));
  assert.deepEqual(await pending, { saved: true });
});

test('a timed-out write is explicitly unresolved, cancels transport and cannot install a late success or retry', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const gate = Promise.withResolvers();
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    calls.push({ path, init });
    return path === '/api/session'
      ? response({ csrfToken: 'session', expiresAt: '2026-12-12T00:00:00Z' })
      : gate.promise;
  });
  await client.connect();
  const pending = client.write(
    '/api/tasks/draft_order',
    {},
    z.strictObject({ submitted: z.literal(false) }),
  );
  const failed = assert.rejects(pending, { code: 'WRITE_OUTCOME_UNKNOWN' });
  t.mock.timers.tick(119999);
  assert(!calls[1].init.signal.aborted);
  t.mock.timers.tick(1);
  await failed;
  assert(calls[1].init.signal.aborted);
  gate.resolve(response({ submitted: false }));
  await Promise.resolve();
  t.mock.timers.tick(300000);
  assert.deepEqual(
    calls.map((c) => c.init.method),
    ['GET', 'POST'],
  );
});

test('pre-cancelled and nonfinite writes are never sent, a hanging body stops waiting on cancel', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const gate = Promise.withResolvers();
  const client = new ApiClient(async (path, init) => {
    calls.push(init);
    return path === '/api/session'
      ? response({ csrfToken: 'session', expiresAt: '2026-12-12T00:00:00Z' })
      : gate.promise;
  });
  await client.connect();
  const cancel = new AbortController();
  await assert.rejects(
    client.write('/api/tasks/draft_order', {}, z.object({}), 'POST', AbortSignal.abort()),
    { name: 'AbortError' },
  );
  await assert.rejects(
    client.write('/api/tasks/draft_order', { nested: [NaN] }, z.object({})),
    RangeError,
  );
  const pending = client.write('/api/tasks/draft_order', {}, z.object({}), 'POST', cancel.signal);
  cancel.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(calls.length, 2);
  assert(calls[1].signal.aborted);
  gate.reject(new Error('late write failure'));
  await Promise.resolve();
  t.mock.timers.tick(120000);
});

test('browser rejects duplicate, malformed UTF8, nonfinite, invalid-date and unexpected session fields', async () => {
  const valid =
    '{"ok":true,"data":{"csrfToken":"test","expiresAt":"2026-12-12T00:00:00Z"},"traceId":"trace"}';
  for (const body of [
    valid.replace('test', 'test","csrfToken":"late'),
    valid.replace('2026-12-12', '2026-02-30'),
    valid.replace('00Z', '00'),
    valid.replace('test"', 'test","extra":true'),
    valid.replace('true', 'true,"other":true'),
    valid.replace('true', 'true,"other":1e400'),
    new Uint8Array([0xff]),
  ]) {
    const client = new ApiClient(async () => new Response(body));
    await assert.rejects(client.connect(), { code: 'INVALID_RESPONSE' });
    await assert.rejects(client.write('/api/settings', {}, z.object({})), {
      code: 'AUTH_REQUIRED',
    });
  }
});

test('an older connection cannot replace a newer session even when its transport never timed out', async () => {
  const gate = Promise.withResolvers();
  let reads = 0;
  const client = new ApiClient(async (path, init) => {
    if (path === '/api/session')
      return ++reads === 1
        ? gate.promise
        : response({ csrfToken: 'second', expiresAt: '2026-12-12T00:00:00Z' });
    assert.equal(init.headers['x-trading-csrf'], 'second');
    return response({ saved: true });
  });
  const first = client.connect();
  await client.connect();
  gate.resolve(response({ csrfToken: 'first', expiresAt: '2026-12-12T00:00:00Z' }));
  await assert.rejects(first, { name: 'AbortError' });
  assert.equal(
    (await client.write('/api/settings', {}, z.strictObject({ saved: z.literal(true) }))).saved,
    true,
  );
});

test('a lost write connection reports an unknown outcome, and a failed read has a separate code', async () => {
  const calls = [];
  const client = new ApiClient(async (path, init) => {
    calls.push(init.method);
    if (path === '/api/session')
      return response({ csrfToken: 'test', expiresAt: '2026-12-12T00:00:00Z' });
    throw new TypeError('transport only');
  });
  await client.connect();
  await assert.rejects(client.write('/api/settings', {}, z.object({})), {
    code: 'WRITE_INTERRUPTED',
  });
  await assert.rejects(client.get('/api/settings', z.object({})), { code: 'READ_INTERRUPTED' });
  assert.deepEqual(calls, ['GET', 'POST', 'GET']);
});

function activeSession(expiresAt = Date.now() + 60000) {
  return response({ csrfToken: 'session-only', expiresAt: new Date(expiresAt).toISOString() });
}

test('JSON and stream rejection headers hide the private view before their error bodies finish', async (t) => {
  for (const stream of [false, true]) {
    const gate = Promise.withResolvers();
    const reading = Promise.withResolvers();
    const old = Promise.withResolvers();
    const client = new ApiClient(async (path) => {
      if (path === '/api/session') return activeSession();
      if (path === '/api/old') return old.promise;
      return {
        ok: false,
        status: 401,
        arrayBuffer: () => {
          reading.resolve();
          return gate.promise;
        },
      };
    });
    await client.connect();
    const ends = [];
    t.after(client.observeSession((reason) => ends.push(reason)));
    const stale = assert.rejects(client.get('/api/old', z.object({ secret: z.string() })), {
      name: 'AbortError',
    });
    const rejected = assert.rejects(
      stream
        ? client.events(
            '/api/chats/chat/turns/turn/events?after=0&allowedScopes=market',
            () => assert.fail('stale stream'),
            new AbortController().signal,
          )
        : client.get('/api/new', z.object({})),
      { code: 'AUTH_REQUIRED' },
    );
    await reading.promise;
    assert.deepEqual(ends, ['expired']);
    await assert.rejects(client.write('/api/orders', {}, z.unknown()), { code: 'AUTH_REQUIRED' });
    old.resolve(response({ secret: 'never render' }));
    gate.resolve(await response(null, 401).arrayBuffer());
    await Promise.all([rejected, stale]);
    assert.deepEqual(ends, ['expired']);
  }
});
test('local expiry hides an idle workbench once and revokes writes without polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-13T00:00:00Z') });
  const client = new ApiClient(async (path) => {
    assert.equal(path, '/api/session');
    return activeSession(Date.now() + 3000);
  });
  await client.connect();
  const ends = [];
  const stop = client.observeSession((reason) => ends.push(reason));
  t.mock.timers.tick(2999);
  assert.deepEqual(ends, []);
  t.mock.timers.tick(1);
  assert.deepEqual(ends, ['expired']);
  await assert.rejects(client.write('/api/settings', {}, z.unknown()), { code: 'AUTH_REQUIRED' });
  stop();
  t.mock.timers.tick(5000);
  assert.deepEqual(ends, ['expired']);
});
test('reconnect disposes old deadlines and cannot be signed out by delayed unauthorized headers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-13T00:00:00Z') });
  const gate = Promise.withResolvers();
  let sessions = 0;
  const client = new ApiClient(async (path) => {
    if (path === '/api/session') return activeSession(Date.now() + ++sessions * 2000);
    if (path === '/api/old') return gate.promise;
    return response({ saved: true });
  });
  const ends = [];
  await client.connect();
  const old = client.observeSession((r) => ends.push(r));
  const delayed = assert.rejects(client.get('/api/old', z.unknown()), { name: 'AbortError' });
  await client.connect();
  const stop = client.observeSession((r) => ends.push(r));
  t.after(stop);
  old();
  gate.resolve(response(null, 401));
  await delayed;
  t.mock.timers.tick(2000);
  assert.deepEqual(ends, []);
  await client.write('/api/settings', {}, z.object({ saved: z.literal(true) }));
  stop();
  t.mock.timers.tick(2001);
  assert.deepEqual(ends, []);
  client.observeSession((r) => ends.push(r))();
  assert.deepEqual(ends, ['expired']);
});
test('a local logout locks sibling views with the same deadline and transmits no capability', async (t) => {
  const same = Date.now() + 45000;
  const end = Promise.withResolvers();
  const create = async (deadline) => {
    const client = new ApiClient(async (path, init) => {
      if (path === '/api/session') return activeSession(deadline);
      assert.equal(path, '/api/logout');
      assert.equal(init.headers['x-trading-csrf'], 'session-only');
      return response({ loggedOut: true });
    });
    await client.connect();
    return client;
  };
  const a = await create(same);
  const b = await create(same);
  const c = await create(same + 1000);
  const probe = new BroadcastChannel('trading-agent-session');
  t.after(() => probe.close());
  const copies = [];
  const observed = Promise.withResolvers();
  probe.onmessage = (e) => {
    copies.push(e.data);
    observed.resolve();
  };
  const ends = [];
  t.after(a.observeSession((r) => ends.push('a-' + r)));
  t.after(
    b.observeSession((r) => {
      ends.push('b-' + r);
      end.resolve();
    }),
  );
  t.after(c.observeSession((r) => ends.push('c-' + r)));
  const done = a.logout();
  assert.deepEqual(ends, ['a-logout']);
  await Promise.all([done, end.promise, observed.promise]);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ends, ['a-logout', 'b-peer']);
  assert.deepEqual(copies, [{ type: 'end', expiresAt: new Date(same).toISOString() }]);
  await assert.rejects(b.write('/api/settings', {}, z.unknown()), { code: 'AUTH_REQUIRED' });
});
test('a failed logout cannot leave a usable local token or retry a mutation', async (t) => {
  let calls = 0;
  const client = new ApiClient(async (path) => {
    if (path === '/api/session') return activeSession();
    calls++;
    throw new TypeError('offline');
  });
  await client.connect();
  const ends = [];
  t.after(client.observeSession((r) => ends.push(r)));
  await assert.rejects(client.logout(), { code: 'WRITE_INTERRUPTED' });
  await assert.rejects(client.write('/api/settings', {}, z.unknown()), { code: 'AUTH_REQUIRED' });
  assert.equal(calls, 1);
  assert.deepEqual(ends, ['logout']);
});
