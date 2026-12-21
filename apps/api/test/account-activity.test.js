import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

import {
  accountActivityFixture,
  readActivity,
  syntheticActivity,
} from '../../../packages/trading/test/account-activity-fixture.js';
async function browserSession(runtime) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'isolated-account-activity-test-token';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const request = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await request('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await request('/api/session', { headers: { cookie } })).json()).data
    .csrfToken;
  const post = (path, data) =>
    request(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return { post, get, ok };
}

const path = '/api/positions/activity';
const select = '/api/session/account-selection';
async function setup(t, custom = false) {
  const home = mkdtempSync(join(tmpdir(), 'activity-http-'));
  const f = accountActivityFixture();
  let allowed = ['DU1', 'DU2'];
  let release;
  const state = { wait: null, calls: 0 };
  const providers = custom
    ? {
        readAccountIds: () => allowed,
        capabilities: () => [],
        request: async (name) => {
          if (name === 'broker.accounts')
            return {
              source: 'fixture',
              mode: 'synthetic',
              asOf: null,
              receivedAt: new Date().toISOString(),
              missing: [],
              data: allowed.map((accountId) => ({ accountId })),
            };
          assert.equal(name, 'broker.snapshot');
          state.calls++;
          if (state.wait) await state.wait;
          const s = syntheticActivity();
          return {
            source: 'fixture',
            mode: 'synthetic',
            environment: 'LOCAL_SIM',
            receivedAt: s.receivedAt,
            asOf: null,
            missing: [],
            data: s.data,
          };
        },
      }
    : f.provider;
  const start = () =>
    createStandaloneRuntime({
      home,
      providers,
      runner: async () => assert.fail('No model call'),
      config: {
        scheduler: { enabled: false },
        strategyMonitoring: { enabled: false },
        orderMonitoring: { enabled: false },
        providers: custom ? { ...f.config, mode: 'synthetic' } : f.config,
        execution: {
          mode: 'IBKR_PAPER',
          ibkr: {
            environment: 'PAPER',
            accountIds: ['DU1'],
            baseUrl: 'http://127.0.0.1:59998/v1/api',
          },
        },
      },
    });
  let runtime = await start();
  t.after(async () => {
    release?.();
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const session = await browserSession(runtime);
  return {
    ...session,
    f,
    state,
    revoke: () => {
      allowed = ['DU2'];
    },
    store: () => runtime.service.store,
    block: () => {
      state.wait = new Promise((resolve) => {
        release = resolve;
      });
    },
    release: () => release(),
    restart: async () => {
      await runtime.close();
      runtime = await start();
      return browserSession(runtime);
    },
  };
}
test('authenticated activity shows explicit permissions plus session and order history without execution access or raw broker data', async (t) => {
  const h = await setup(t);
  assert.equal((await h.post(path, readActivity)).status, 409);
  await h.ok(await h.post(select, { revision: 0, accountId: 'DU1' }));
  const raw = await h.post(path, readActivity);
  assert.match(raw.headers.get('cache-control'), /no-store/);
  const activity = await h.ok(raw);
  assert.equal(activity.executionPolicy, 'IBKR_PAPER_CONFIGURED');
  assert.equal(activity.environment, 'PAPER');
  assert.equal(activity.tradingAuthority, false);
  assert.equal(activity.funds[0].value, '12345678901234567.89');
  assert.equal(activity.cash[0].settledCash, '456.00');
  assert.equal(activity.executions[0].netAmount, '-20.41');
  assert.equal(activity.orders.length, 1);
  assert.doesNotMatch(JSON.stringify(activity), /DUX|private |not-an-output|sessionId|raw/);
  assert.equal(h.store().list('snapshot').length, 1);
  const fixed = await h.ok(
    await h.post(path, { ...readActivity, snapshotId: activity.snapshotId }),
  );
  assert.deepEqual(fixed, { ...activity, readKind: 'FIXED_SNAPSHOT' });
  // The new multi-account read is bracketed by two checks. Replaying the saved record is local.
  assert.equal(h.f.calls.filter((x) => x.path === '/iserver/accounts').length, 2);
  assert.equal(h.f.calls.filter((x) => x.path === '/iserver/account/trades').length, 1);
  assert.deepEqual(h.store().list('tradeIntent'), []);
  assert.equal(h.store().paperOrders().length, 0);
});
test('selection is mandatory and bound across restart, switch and switch-back. Scope widening and revoked fixed reads fail', async (t) => {
  const h = await setup(t, true);
  for (const bad of [
    { allowedScopes: ['broker'] },
    { allowedScopes: ['broker', 'portfolio', 'orders'] },
    { actor: 'model' },
    { executionPolicy: 'IBKR_PAPER_CONFIGURED' },
    { selectionRevision: 0 },
  ])
    assert.equal((await h.post(path, { ...readActivity, ...bad })).status, 400);
  assert.equal(h.state.calls, 0);
  await h.ok(await h.post(select, { revision: 0, accountId: 'DU1' }));
  assert.equal((await h.post(path, { ...readActivity, accountId: 'DU2' })).status, 403);
  const a = await h.ok(await h.post(path, readActivity));
  assert.equal(a.mode, 'synthetic');
  assert.equal(a.environment, 'LOCAL_SIM');
  assert.equal(a.executionPolicy, 'READ_ONLY');
  const input = { ...readActivity, snapshotId: a.snapshotId };
  await h.ok(await h.post(select, { revision: 1, accountId: 'DU2' }));
  assert.equal((await h.post(path, input)).status, 403);
  assert.equal(
    (await h.post(path, { ...input, accountId: 'DU2', selectionRevision: 2 })).status,
    403,
  );
  await h.ok(await h.post(select, { revision: 2, accountId: 'DU1' }));
  assert.equal((await h.post(path, input)).status, 409);
  assert.equal(
    (await h.ok(await h.post(path, { ...input, selectionRevision: 3 }))).snapshotId,
    a.snapshotId,
  );
  const next = await h.restart();
  assert.equal((await next.post(path, input)).status, 409);
  await next.ok(await next.post(select, { revision: 0, accountId: 'DU1' }));
  const b = await next.ok(await next.post(path, input));
  assert.equal(b.readKind, 'FIXED_SNAPSHOT');
  assert.equal(b.snapshotId, a.snapshotId);
  h.revoke();
  assert.equal((await next.post(path, input)).status, 403);
  assert.equal(h.state.calls, 1);
  assert.equal(h.store().list('snapshot').length, 1);
});
test('account change during a delayed broker call prevents publishing or persisting its result', async (t) => {
  const h = await setup(t, true);
  await h.ok(await h.post(select, { revision: 0, accountId: 'DU1' }));
  h.block();
  const pending = h.post(path, readActivity);
  for (let i = 0; i < 100 && h.state.calls === 0; i++)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(h.state.calls, 1);
  await h.ok(await h.post(select, { revision: 1, accountId: 'DU2' }));
  h.release();
  const response = await pending;
  assert.equal(response.ok, false);
  assert.doesNotMatch(await response.text(), /25\.15|503\.24/);
  assert.equal(h.store().list('snapshot').length, 0);
  assert.deepEqual(h.store().list('tradeIntent'), []);
});
