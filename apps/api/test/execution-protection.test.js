import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

import {
  accountProvider,
  check,
  sample,
  budget,
  providerConfig,
} from '../../../packages/trading/test/execution-protection-fixture.js';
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
  const post = (path, data, method = 'POST', headers = {}) =>
    request(path, {
      method,
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return { post, get, ok, request };
}

const endpoint = '/api/execution-budgets/check';
const choose = '/api/session/account-selection';
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'protection-http-'));
  const state = { snapshots: 0, at: Date.parse('2026-12-12T05:00:00.000Z') };
  const runtime = await createStandaloneRuntime({
    home,
    now: () => state.at,
    config: providerConfig(),
    runner: async () => assert.fail('No model'),
    providers: accountProvider(async () => {
      state.snapshots++;
      if (state.delay) await state.delay();
      return sample(new Date(state.at).toISOString());
    }),
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const api = await browserSession(runtime);
  const save = async (input = budget) =>
    api.ok(await api.post('/api/execution-budgets', input, 'PUT'));
  const select = async (accountId = 'DU1', revision = 0) =>
    api.ok(await api.post(choose, { accountId, revision }));
  await save();
  return { ...api, state, save, select, store: runtime.service.store, service: runtime.service };
}
test('execution protection HTTP requires human authority, selected revision, scopes, strict fields and CSRF before any broker read', async (t) => {
  const f = await setup(t);
  assert.equal((await f.request(endpoint, { method: 'POST' })).status, 401);
  assert.equal(
    (await f.post(endpoint, check, 'POST', { 'x-trading-csrf': 'invalid' })).status,
    403,
  );
  assert.equal((await f.post(endpoint, check)).status, 409);
  await f.select();
  for (const [change, status] of [
    [{ accountId: 'DU2' }, 403],
    [{ selectionRevision: 2 }, 409],
    [{ revision: 9 }, 409],
    [{ allowedScopes: ['trade', 'broker'] }, 400],
    [{ allowExecution: true }, 400],
    [{ snapshotId: 'manual' }, 400],
    [{ accepted: true }, 400],
  ]) {
    const response = await f.post(endpoint, { ...check, ...change });
    assert.equal(response.status, status, await response.text());
  }
  assert.equal((await f.post(endpoint + '?accountId=DU2', check)).status, 400);
  assert.equal(f.state.snapshots, 0);
  const v = await f.ok(await f.post(endpoint, check));
  assert.equal(v.status, 'CHECKED');
  assert.equal(v.netMinor, '1000000');
  assert.equal(v.source, 'SYNTHETIC_FIXTURE');
  assert.equal(v.orderSubmitted, false);
  assert.equal(v.executionAuthorized, false);
  assert.doesNotMatch(JSON.stringify(v), /PRIVATE-NOT-EXPORTED|1001|brokerSession/);
  const saved = await f.ok(await f.post(endpoint, { ...check, refresh: false }));
  assert.deepEqual(saved, v);
  assert.equal(f.state.snapshots, 1);
  f.state.at += 300000;
  const stale = await f.ok(await f.post(endpoint, { ...check, refresh: false }));
  assert.deepEqual(stale.issues, ['TIME']);
  assert.equal(stale.netMinor, null);
  await f.select('DU2', 1);
  assert.equal((await f.post(endpoint, check)).status, 403);
  assert.equal(f.state.snapshots, 1);
  assert.equal(f.service.modelTools(['trade']).length, 10);
  for (const kind of ['tradeIntent', 'paperAccount', 'paperOrder', 'paperFill', 'strategyMonitor'])
    assert.deepEqual(f.store.list(kind), []);
});
test('execution protection HTTP selection changes interrupt pending reads without leaking the former account or creating an order', async (t) => {
  const f = await setup(t);
  await f.select();
  let start;
  let release;
  const started = new Promise((resolve) => {
    start = resolve;
  });
  f.state.delay = () =>
    new Promise((resolve) => {
      release = resolve;
      start();
    });
  const pending = f.post(endpoint, check);
  await started;
  await f.select('DU2', 1);
  release();
  const late = await pending;
  assert([409, 499].includes(late.status), await late.clone().text());
  assert.doesNotMatch(await late.text(), /PRIVATE-NOT-EXPORTED|peakMinor|1000000/);
  assert.deepEqual(f.store.list('snapshot'), []);
  await f.select('DU1', 2);
  const result = await f.ok(
    await f.post(endpoint, { ...check, selectionRevision: 3, refresh: false }),
  );
  assert.equal(result.status, 'BLOCKED');
  assert.deepEqual(result.issues, ['READ_FAILED']);
  assert.deepEqual(f.store.list('tradeIntent'), []);
});
test('execution protection HTTP cannot discard the stop with a stale form or a changed policy revision', async (t) => {
  const f = await setup(t);
  await f.select();
  await f.ok(await f.post(endpoint, check));
  const omit = { ...budget, revision: 1 };
  delete omit.protection;
  delete omit.acknowledgeProtection;
  assert.equal((await f.post('/api/execution-budgets', omit, 'PUT')).status, 409);
  await f.save({ ...budget, revision: 1, status: 'PAUSED' });
  assert.equal((await f.post(endpoint, check)).status, 409);
  const paused = await f.ok(await f.post(endpoint, { ...check, revision: 2, refresh: false }));
  assert.deepEqual(paused.issues, ['PAUSED', 'NO_READ']);
  assert.equal(f.state.snapshots, 1);
  assert.deepEqual(f.store.list('tradeIntent'), []);
});

test('execution protection HTTP outages invalidate the previous quote and expose only the safe failure code', async (t) => {
  const f = await setup(t);
  await f.select();
  await f.ok(await f.post(endpoint, check));
  f.state.delay = async () => {
    throw Error('secret upstream detail');
  };
  const r = await f.post(endpoint, check);
  assert.equal(r.status, 409);
  const denied = await r.json();
  assert.equal(denied.error.code, 'PROTECTION_READ_FAILED');
  assert.doesNotMatch(JSON.stringify(denied), /secret upstream/);
  const blocked = await f.ok(await f.post(endpoint, { ...check, refresh: false }));
  assert.deepEqual(blocked.issues, ['READ_FAILED']);
  assert.equal(blocked.freeMinor, null);
  assert.deepEqual(f.store.list('tradeIntent'), []);
});
