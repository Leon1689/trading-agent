import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

async function fixture(t, configure) {
  const home = mkdtempSync(join(tmpdir(), 'request-trace-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: { scheduler: { enabled: false } },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const token = 'synthetic-request-audit-token-32-characters';
  const ports = createApiPorts(runtime);
  const app = createTradingApi({ ports, security: { origin, launchToken: token } });
  configure?.({ app, store: runtime.service.store });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=' + token);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const get = (path, extra = {}) => raw(path, { headers: { cookie, ...extra } });
  const post = (path, body = {}, method = 'POST', extra = {}) =>
    raw(path, {
      method,
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...extra,
      },
      body: JSON.stringify(body),
    });
  return { runtime, store: runtime.service.store, ports, app, raw, get, post, cookie, csrf, token };
}
function eventsFor(store, response) {
  return store
    .events(1000)
    .filter(
      (x) =>
        x.operation === 'http.request' &&
        x.diagnostics.traceId === response.headers.get('x-trading-trace-id'),
    );
}

test('authenticated management requests correlate headers, safe errors and registered route templates', async (t) => {
  const f = await fixture(t);
  const created = await f.post('/api/chats', { title: 'SYNTHETIC management diagnostic' }, 'POST', {
    'x-trading-trace-id': 'forged',
    'x-trading-request-id': 'forged',
  });
  const body = await created.json();
  assert.equal(body.ok, true);
  assert.equal(created.headers.get('x-trading-trace-id'), body.traceId);
  assert.notEqual(body.traceId, 'forged');
  assert.notEqual(created.headers.get('x-trading-request-id'), body.traceId);
  assert.equal(created.headers.get('x-trading-audit-status'), 'recorded');
  const read = await f.get('/api/chats/' + body.data.id);
  const missing = await f.get('/api/chats/nonexistent');
  assert.equal(read.status, 200);
  assert.equal(missing.status, 404);
  for (const response of [created, read, missing]) {
    const events = eventsFor(f.store, response);
    assert.equal(events.length, 2);
    assert.deepEqual(events.map((x) => x.phase).sort(), ['RESPONSE_READY', 'STARTED']);
    assert(
      events.every((x) => x.diagnostics.taskId === response.headers.get('x-trading-request-id')),
    );
    assert.equal(events.find((x) => x.phase === 'RESPONSE_READY').status, response.status);
  }
  assert(eventsFor(f.store, read).every((x) => x.route === '/api/chats/:id'));
  assert(eventsFor(f.store, read).every((x) => !JSON.stringify(x).includes(body.data.id)));
  assert.equal(f.store.list('tradeIntent').length, 0);
});

test('diagnostic audit excludes bodies, raw paths, query values, credentials and upstream error messages', async (t) => {
  const f = await fixture(t);
  const marker = 'DO_NOT_LOG_secret_42';
  const unknown = await f.get('/api/' + marker + '?token=' + marker);
  assert.equal(unknown.status, 404);
  assert(eventsFor(f.store, unknown).every((x) => x.route === 'UNMATCHED'));
  const invalid = await f.post('/api/chats', { title: marker, traceId: marker });
  assert.equal(invalid.status, 400);
  f.ports.settings.get = () => {
    throw new Error(marker);
  };
  const invalidQuery = await f.get('/api/settings?token=' + marker);
  assert.equal(invalidQuery.status, 400);
  assert(!(await invalidQuery.text()).includes(marker));
  const failed = await f.get('/api/settings');
  assert.equal(failed.status, 500);
  assert(!(await failed.text()).includes(marker));
  const text = JSON.stringify(f.store.events(1000).filter((x) => x.operation === 'http.request'));
  for (const secret of [marker, f.token, f.cookie, f.csrf]) assert(!text.includes(secret));
  const before = f.store.events(1000).length;
  const denied = await f.raw('/api/settings');
  assert.equal(denied.status, 401);
  assert(denied.headers.get('x-trading-request-id'));
  assert.equal(f.store.events(1000).length, before);
});

test('session-selected account is explicitly request-only UNKNOWN and management audit inherits only this request', async (t) => {
  const f = await fixture(t);
  f.ports.positions.accounts = () => ({ accounts: [{ accountId: 'DU1' }], unavailable: null });
  const selected = await f.post('/api/session/account-selection', {
    accountId: 'DU1',
    revision: 0,
  });
  assert.equal(selected.status, 200, await selected.clone().text());
  f.ports.settings.get = async () => {
    await Promise.resolve();
    f.store.append({ operation: 'test.management' });
    return { revision: 0, language: 'zh', timezone: 'Asia/Shanghai' };
  };
  const response = await f.get('/api/settings');
  assert.equal(response.status, 200);
  const row = eventsFor(f.store, response)[0];
  assert.equal(row.accountScope, 'SESSION_SELECTION');
  assert.deepEqual(row.diagnostics.accounts, [
    { accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
  ]);
  const event = f.store.events().find((x) => x.operation === 'test.management');
  assert.equal(event.request.diagnostics.traceId, response.headers.get('x-trading-trace-id'));
});

test('start audit failure prevents mutation and terminal failure never turns a committed mutation into a retryable error', async (t) => {
  const f = await fixture(t);
  const append = f.store.append.bind(f.store);
  let fault = 'STARTED';
  let writes = 0;
  f.ports.settings.update = () => {
    writes++;
    f.store.put('fixture', 'mutation', { writes }, 0);
    return { revision: 1, language: 'en', timezone: 'Asia/Shanghai' };
  };
  f.store.append = (event) => {
    if (event.operation === 'http.request' && event.phase === fault) throw new Error('private-db');
    append(event);
  };
  const first = await f.post(
    '/api/settings',
    { revision: 0, language: 'en', timezone: 'Asia/Shanghai' },
    'PATCH',
  );
  assert.equal(first.status, 503);
  assert.equal(writes, 0);
  fault = 'RESPONSE_READY';
  const second = await f.post(
    '/api/settings',
    { revision: 0, language: 'en', timezone: 'Asia/Shanghai' },
    'PATCH',
  );
  assert.equal(second.status, 200, await second.clone().text());
  assert.equal(writes, 1);
  assert.equal(f.store.require('fixture', 'mutation').writes, 1);
  assert.equal(second.headers.get('x-trading-audit-status'), 'incomplete');
  assert.equal(eventsFor(f.store, second).length, 1);
});

test('response-ready auditing does not wait for a stream or mislabel detached work as the HTTP request', async (t) => {
  let release;
  const delayed = new Promise((resolve) => {
    release = resolve;
  });
  const f = await fixture(t, ({ app, store }) =>
    app.get(
      '/api/diagnostic-stream',
      () =>
        new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('begin\n'));
              void delayed.then(() => {
                store.append({
                  operation: 'test.stream.detached',
                  diagnostics: { taskId: 'own-stream-run' },
                });
                controller.enqueue(new TextEncoder().encode('end\n'));
                controller.close();
              });
            },
          }),
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    ),
  );
  const response = await f.get('/api/diagnostic-stream');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-trading-audit-status'), 'recorded');
  assert.equal(eventsFor(f.store, response).find((x) => x.phase === 'RESPONSE_READY').status, 200);
  release();
  assert.equal(await response.text(), 'begin\nend\n');
  const row = f.store.events().find((x) => x.operation === 'test.stream.detached');
  assert.equal(row.request, undefined);
  assert.equal(row.diagnostics.taskId, 'own-stream-run');
});

test('authenticated static assets keep response IDs without creating financial audit rows', async (t) => {
  const f = await fixture(t, ({ app }) => app.get('/fixture.txt', () => new Response('static')));
  const before = f.store.events();
  const response = await f.get('/fixture.txt');
  assert.equal(await response.text(), 'static');
  assert(response.headers.get('x-trading-trace-id'));
  assert(response.headers.get('x-trading-request-id'));
  assert.equal(response.headers.get('x-trading-audit-status'), null);
  assert.deepEqual(f.store.events(), before);
});
