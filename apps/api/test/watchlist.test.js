import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

test('authenticated watchlist HTTP persists, rejects CSRF/hidden authority, and never calls providers or broker', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'hono-watchlist-'));
  let calls = 0;
  const runtime = await createStandaloneRuntime({
    home,
    config: { pi: { enabled: false } },
    runner: async () => {
      throw new Error('No model');
    },
    providers: {
      capabilities: () => ({}),
      request: async () => {
        calls++;
        throw new Error('No providers');
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = runtime.service.dispatch = () => {
    throw new Error('Legacy dispatcher is forbidden');
  };
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'watchlist-fixture-launch-token-no-real-account' },
  });
  assert.equal(
    (await app.request(origin + '/api/watchlist', { headers: { host: '127.0.0.1:3100' } })).status,
    401,
  );
  const login = await app.request(
    origin + '/auth?token=watchlist-fixture-launch-token-no-real-account',
    { headers: { host: '127.0.0.1:3100' } },
  );
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const session = await (
    await app.request(origin + '/api/session', { headers: { cookie, host: '127.0.0.1:3100' } })
  ).json();
  const csrf = session.data.csrfToken;
  const get = (path) => app.request(origin + path, { headers: { cookie, host: '127.0.0.1:3100' } });
  const post = (path, input, headers = {}) =>
    app.request(origin + path, {
      method: 'POST',
      headers: {
        cookie,
        host: '127.0.0.1:3100',
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(input),
    });
  const input = {
    platform: 'kalshi',
    marketId: 'SYNTHETIC-EVENT',
    title: 'Offline test reference',
  };
  assert.equal(
    (await post('/api/watchlist/predictions', input, { 'x-trading-csrf': '' })).status,
    403,
  );
  assert.equal(
    (await post('/api/watchlist/predictions', { ...input, actor: 'human' })).status,
    400,
  );
  assert.equal((await get('/api/watchlist?limit=-1')).status, 400);
  const response = await post('/api/watchlist/predictions', input);
  assert.equal(response.status, 200);
  const saved = (await response.json()).data;
  assert.equal(saved.id, 'predict:kalshi:SYNTHETIC-EVENT');
  assert.equal((await (await get('/api/watchlist')).json()).data.total, 1);
  assert.equal(
    (
      await post(`/api/watchlist/${encodeURIComponent(saved.id)}/remove`, {
        revision: saved.revision,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await post(`/api/watchlist/${encodeURIComponent(saved.id)}/remove`, {
        revision: saved.revision,
      })
    ).status,
    409,
  );
  assert.equal((await (await get('/api/watchlist')).json()).data.total, 0);
  assert.equal(runtime.service.store.get('watchlist', saved.id).removed, true);
  assert.equal(calls, 0);
  assert.equal(runtime.service.taskRuntime.inventory().tradingTaskCount, 10);
});
