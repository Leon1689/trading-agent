import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

test('authenticated conversation list observes saved versions, scope filtering, deleted chats and CSRF without a legacy dispatcher', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'conversation-list-api-'));
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('Legacy dispatcher');
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-local-configuration-token' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=synthetic-local-configuration-token');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const request = async (path, input, expected = 200) => {
    const response = await raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(input),
    });
    const body = await response.json();
    assert.equal(response.status, expected, JSON.stringify(body));
    return body.data ?? body.error;
  };
  const chat = await request('/api/chats', { title: 'Strategy conversation' }, 201);
  const route = `/api/chats/${chat.id}/strategies/query`;
  assert.equal((await raw(route, { method: 'POST' })).status, 401);
  assert.equal(
    (
      await raw(route, {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: '{}',
      })
    ).status,
    403,
  );
  await request(route, { allowedScopes: [] }, 403);
  await request(route, { allowedScopes: ['portfolio'], actor: 'human' }, 400);
  const initial = await request(route, { allowedScopes: ['portfolio'] });
  assert.equal(initial.total, 0);
  const result = await request('/api/tasks/design_strategy', {
    chatId: chat.id,
    allowedScopes: ['portfolio', 'files', 'researchWrite'],
    input: {
      intent: 'Keep private research',
      previewOnly: false,
      answers: { name: 'Private input' },
    },
  });
  assert.equal(result.data.strategy.originChatId, chat.id);
  assert.equal((await request(route, { allowedScopes: ['portfolio'] })).total, 0);
  const visible = await request(route, { allowedScopes: ['portfolio', 'files'], limit: 1 });
  assert.equal(visible.items[0].parameterStatus, 'NEEDS_INPUT');
  assert.equal(visible.items[0].name, 'Private input');
  assert.equal(visible.items[0].versionId, result.data.strategy.id);
  assert.deepEqual(visible.items[0].monitors, []);
  runtime.service.store.put(
    'chat',
    chat.id,
    { ...runtime.service.store.require('chat', chat.id), deleted: true },
    chat.revision,
  );
  await request(route, { allowedScopes: ['portfolio', 'files'] }, 409);
  assert.deepEqual(runtime.service.store.list('tradeIntent'), []);
  assert.deepEqual(runtime.service.store.list('strategyMonitor'), []);
});
