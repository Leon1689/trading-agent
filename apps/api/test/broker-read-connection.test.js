import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'broker-read-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      scheduler: { enabled: false },
      providers: {
        mode: 'synthetic',
        fixtures: {
          'broker.accounts': [{ accountId: 'DU1', currency: 'USD' }],
          'broker.snapshot': {
            accountId: 'DU1',
            positions: [],
            cash: [],
            orders: [],
            executions: [],
          },
        },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.store.put(
    'profile',
    'local',
    { displayName: 'Private fixture name', bio: 'Private fixture bio', mode: 'LOCAL_SINGLE_USER' },
    0,
  );
  runtime.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 100,
      nominalCost: 10000,
      openingNetPremium: 0,
      asOf: '2026-12-09',
    },
  });
  const before = runtime.ledger.read();
  const origin = 'http://127.0.0.1:3100';
  const token = 'personal-data-synthetic-fixture-token-32';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, headers = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { runtime, before, raw, post, home };
}

const scope = { allowedScopes: ['broker'] };
const change = (revision) => ({ ...scope, revision, humanReviewed: true });
test('human broker connection routes enforce session, origin, CSRF, scope and exact reviewed version', async (t) => {
  const f = await fixture(t);
  const base = '/api/human/broker-read/';
  assert.equal((await f.raw(base + 'status', { method: 'POST' })).status, 401);
  assert.equal(
    (await f.post(base + 'status', scope, { origin: 'http://evil.example' })).status,
    403,
  );
  assert.equal((await f.post(base + 'status', scope, { 'x-trading-csrf': '' })).status, 403);
  assert.equal((await f.post(base + 'status', { allowedScopes: [] })).status, 403);
  assert.equal((await f.post(base + 'connect', { ...change(0), actor: 'human' })).status, 400);
  assert.equal(
    (await f.post(base + 'disconnect', { ...change(0), humanReviewed: false })).status,
    400,
  );
  const status = (await (await f.post(base + 'status', scope)).json()).data;
  assert.equal(status.revision, 0);
  assert.equal(status.lastCheck, null);
  const off = await f.post(base + 'disconnect', change(0));
  assert.equal(off.status, 200);
  assert.equal((await off.json()).data.status, 'DISCONNECTED');
  const stale = await f.post(base + 'connect', change(0));
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error.message, /请刷新/);
  await assert.rejects(f.runtime.service.accounts.list(), { code: 'BROKER_READ_DISCONNECTED' });
  assert.deepEqual(f.runtime.ledger.read(), f.before);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  const on = await f.post(base + 'connect', change(1));
  assert.equal(on.status, 200);
  const data = (await on.json()).data;
  assert.equal(data.status, 'ENABLED');
  assert.equal(data.lastCheck.mode, 'synthetic');
  assert.deepEqual(data.lastCheck.accountIds, ['DU1']);
  assert.doesNotMatch(JSON.stringify(data), /baseUrl|launchToken|csrfToken|configurationKey/);
  assert.deepEqual(
    (await f.runtime.service.accounts.list()).data.map((row) => row.accountId),
    ['DU1'],
  );
  assert.equal(f.runtime.service.capabilities().execution, 'READ_ONLY');
});
test('host wraps account capture and background broker reads, and a fresh runtime keeps disconnect policy', async (t) => {
  const f = await fixture(t);
  const snapshot = await f.runtime.service.accounts.capture({ accountId: 'DU1' });
  assert.equal(snapshot.mode, 'synthetic');
  const before = f.runtime.service.store.list('snapshot');
  await f.post('/api/human/broker-read/disconnect', change(0));
  await assert.rejects(f.runtime.service.accounts.capture({ accountId: 'DU1' }), {
    code: 'ACCOUNT_SCOPE',
  });
  await assert.rejects(
    f.runtime.service.providers.request('broker.snapshot', { accountId: 'DU1' }, {}),
    { code: 'BROKER_READ_DISCONNECTED' },
  );
  const restarted = await createStandaloneRuntime({ home: f.home, config: f.runtime.config });
  try {
    assert.equal(
      restarted.service.brokerReadConnection.control.read({ authority: 'HUMAN_UI', ...scope })
        .status,
      'DISCONNECTED',
    );
    await assert.rejects(restarted.service.accounts.list(), { code: 'BROKER_READ_DISCONNECTED' });
    assert.deepEqual(restarted.service.store.list('snapshot'), before);
    assert.deepEqual(restarted.ledger.read(), f.before);
    assert.equal(
      restarted.service
        .modelTools(['broker'])
        .some((tool) => /connect|disconnect/i.test(tool.name)),
      false,
    );
  } finally {
    await restarted.close();
  }
});
