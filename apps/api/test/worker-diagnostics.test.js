import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

test('authenticated manual job HTTP trace survives composed background services, audit, reload and forbidden body fields', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'worker-trace-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      scheduler: { enabled: false },
      providers: {
        mode: 'synthetic',
        ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1'] },
        fixtures: { 'broker.snapshot': { accountId: 'DU1', positions: [], cash: [] } },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const token = 'isolated-worker-trace-fixture-token-32';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=' + token);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, extra = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...extra,
      },
      body: JSON.stringify(body),
    });
  const input = { kind: 'HOLDINGS_BRIEF', accountId: 'DU1', intervalMs: 60000, enabled: true };
  const created = await (await post('/api/monitoring/jobs', input)).json();
  assert.equal(created.ok, true, JSON.stringify(created));
  const path = '/api/monitoring/jobs/' + created.data.id + '/run';
  assert.equal((await post(path, { traceId: 'model-forged' })).status, 400);
  assert.equal((await post(path, {}, { 'x-trading-csrf': 'wrong' })).status, 403);
  assert.equal(
    runtime.service.store.events().filter((row) => row.operation === 'assistant.job').length,
    0,
  );
  const response = await (await post(path, {}, { 'x-trace-id': 'caller-forged' })).json();
  assert.equal(response.ok, true, JSON.stringify(response));
  assert.equal(response.data.lastError, null);
  const diagnostics = response.data.diagnostics;
  assert.equal(diagnostics.traceId, response.traceId);
  assert.notEqual(diagnostics.traceId, 'caller-forged');
  assert.equal(diagnostics.trigger, 'MANUAL');
  assert.equal(diagnostics.accounts[0].environment, 'SYNTHETIC');
  const saved = (await (await raw('/api/monitoring', { headers: { cookie } })).json()).data.jobs[0];
  assert.deepEqual(saved.diagnostics, diagnostics);
  const events = runtime.service.store.events().filter((row) => row.taskId === diagnostics.taskId);
  assert.deepEqual(events.map((row) => row.status).sort(), ['OK', 'STARTED']);
  assert(events.every((row) => row.traceId === response.traceId));
  assert.equal(runtime.service.store.list('tradeIntent').length, 0);
});
