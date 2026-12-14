import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { checksFixture } from '../../../packages/trading/test/broker-checks-fixture.js';
async function fixture(t) {
  const source = checksFixture();
  const home = mkdtempSync(join(tmpdir(), 'broker-checks-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    providers: source.provider,
    config: { providers: source.config, scheduler: { enabled: false } },
    runner: async () => assert.fail('No model calls'),
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'broker-checks-synthetic-http-fixture-no-real-auth' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=broker-checks-synthetic-http-fixture-no-real-auth');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const get = (path) => raw(path, { headers: { cookie } });
  const post = (path, body) =>
    raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(body),
    });
  return { source, runtime, raw, get, post };
}

const grant = { allowedScopes: ['broker'], humanReviewed: true };
const connect = async (f, revision) =>
  f.post('/api/human/broker-read/connect', { ...grant, revision });
test('broker checks use the current authorized Hono listing and display four outcomes without claiming connection', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.raw('/api/accounts')).status, 401);
  assert.equal(f.source.calls.length, 0);
  const list = (await (await f.get('/api/accounts')).json()).data;
  assert.equal(list.accounts.length, 2);
  assert.equal(list.checks.length, 4);
  assert.deepEqual(
    new Set(list.checks.map((r) => r.outcome)),
    new Set(['ALL_LISTED', 'SOME_LISTED', 'NONE_LISTED', 'UNAVAILABLE']),
  );
  assert.equal(list.checks.find((r) => r.broker === 'ibkr').matched, 1);
  assert.equal(list.checks.find((r) => r.broker === 'rockflow').reason, 'IDENTITY');
  assert(!JSON.stringify(list.checks).includes('DU1'));
  assert(!JSON.stringify(list).includes('ALT-TEST'));
  const before = f.source.calls.length;
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  assert.equal(before, f.source.calls.length);
  assert(
    report.brokerConnections.every(
      (r) => !r.connectionVerified && !r.environmentVerified && !r.liveWritesAllowed,
    ),
  );
  assert(!JSON.stringify(report).includes('DU1'));
});
test('broker checks persist only after an explicit human check and remain historical when disconnected', async (t) => {
  const f = await fixture(t);
  const service = f.runtime.service;
  const before = f.runtime.ledger.view();
  const denied = await f.post('/api/human/broker-read/connect', {
    revision: 0,
    humanReviewed: true,
    allowedScopes: [],
  });
  assert.equal(denied.status, 403);
  assert.equal(f.source.calls.length, 0);
  const verified = (await (await connect(f, 0)).json()).data;
  const record = verified.lastCheck;
  assert.equal(record.checks.length, 4);
  assert.equal(record.accountIds.length, 2);
  assert.equal(record.checks.filter((r) => r.outcome !== 'ALL_LISTED').length, 3);
  const calls = f.source.calls.length;
  const off = await f.post('/api/human/broker-read/disconnect', { ...grant, revision: 1 });
  const detail = (await off.json()).data;
  assert.equal(detail.enabled, false);
  assert.deepEqual(detail.lastCheck, record);
  const deniedList = (await (await f.get('/api/accounts')).json()).data;
  assert.equal(deniedList.unavailable.code, 'BROKER_READ_DISCONNECTED');
  assert.equal(deniedList.checks, undefined);
  assert.equal(calls, f.source.calls.length);
  assert(!JSON.stringify(service.store.events(10)).includes('DEMO-RF-1'));
  assert.deepEqual(service.store.list('tradeIntent'), []);
  assert.deepEqual(f.runtime.ledger.view(), before);
});
test('all broker sources offline have distinct safe failures, no successful record and no stored snapshot', async (t) => {
  const f = await fixture(t);
  f.source.state.mode = 'offline';
  const value = (await (await f.get('/api/accounts')).json()).data;
  assert.deepEqual(value.accounts, []);
  assert.equal(value.checks.length, 4);
  assert(value.checks.every((q) => q.outcome === 'UNAVAILABLE' && q.reason === 'AUTHORIZATION'));
  assert.equal(value.unavailable.code, 'BROKER_SOURCES_UNAVAILABLE');
  assert.doesNotMatch(JSON.stringify(value), /private-diagnostic|TOKEN|DU[12]|\bBearer\b/);
  assert.equal(f.runtime.service.store.get('brokerReadConnection', 'ibkr-read'), null);
  assert.deepEqual(f.runtime.service.store.list('snapshot'), []);
});
test('all configured broker accounts need their own source proof and stay read only after recovery', async (t) => {
  const f = await fixture(t);
  f.source.state.mode = 'full';
  const value = (await (await connect(f, 0)).json()).data;
  assert.equal(value.lastCheck.accountIds.length, 5);
  assert(value.lastCheck.checks.every((r) => r.outcome === 'ALL_LISTED'));
  assert.equal(value.executionManagedSeparately, true);
  assert.equal(value.scope, 'BROKER_READ_ONLY');
  const prior = f.source.calls.length;
  assert.equal((await connect(f, 0)).status, 409);
  assert.equal(f.source.calls.length, prior);
  assert.doesNotMatch(
    JSON.stringify(value),
    /configurationKey|Authorization|credential|accessTokenEnv/,
  );
});
