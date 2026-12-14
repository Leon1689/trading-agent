import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { webullFixture, webullAccount } from '../../../packages/trading/test/webull-fixture.js';
import { brokerConnections } from '../../../packages/application/src/broker-connections.ts';
import { BrokerConnectionCatalogSchema } from '../../../packages/contracts/src/broker-connections.ts';
async function fixture(t) {
  const source = webullFixture();
  const home = mkdtempSync(join(tmpdir(), 'webull-http-'));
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
    security: { origin, launchToken: 'webull-synthetic-http-fixture-no-real-auth' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=webull-synthetic-http-fixture-no-real-auth');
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
test('actual Hono composition exposes only declared broker capability state without probes or secrets', async (t) => {
  const f = await fixture(t);
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  assert.equal(report.brokerConnections.length, 4);
  assert.equal(
    report.brokerConnections.find((row) => row.id === 'WEBULL').state,
    'CONFIGURED_UNVERIFIED',
  );
  assert(
    report.brokerConnections
      .filter((row) => row.id !== 'WEBULL')
      .every((row) => row.state === 'BLOCKED'),
  );
  assert(!JSON.stringify(report).includes(webullAccount));
  assert(!JSON.stringify(report).includes('SYNTHETIC_WEBULL_TOKEN'));
  assert.equal(f.source.calls.length, 0);
  assert.equal((await f.raw('/api/capabilities/personal')).status, 401);
  const synthetic = brokerConnections({
    mode: 'synthetic',
    ibkr: true,
    moomoo: true,
    webull: true,
  });
  assert(synthetic.every((row) => row.state === 'BLOCKED'));
  const forged = structuredClone(synthetic);
  forged[2].state = 'CONFIGURED_UNVERIFIED';
  assert.equal(BrokerConnectionCatalogSchema.safeParse(forged).success, false);
  forged[2].state = 'BLOCKED';
  forged[0].connectionVerified = true;
  assert.equal(BrokerConnectionCatalogSchema.safeParse(forged).success, false);
});
test('webull account list, scope-checked snapshot and disconnect reach actual application paths without orders or ledger changes', async (t) => {
  const f = await fixture(t);
  const before = f.runtime.ledger.view();
  const listing = (await (await f.get('/api/accounts')).json()).data;
  assert.deepEqual(
    listing.accounts.map((row) => row.accountId),
    [webullAccount],
  );
  assert(listing.sourceWarnings.includes('source_timestamp'));
  const count = f.source.calls.length;
  await assert.rejects(
    f.runtime.service.accounts.capture({ accountId: webullAccount }, { allowedScopes: [] }),
    { code: 'SCOPE_DENIED' },
  );
  assert.equal(f.source.calls.length, count);
  const snapshot = await f.runtime.service.accounts.capture(
    { accountId: webullAccount },
    { allowedScopes: ['broker'] },
  );
  assert.equal(snapshot.quality.complete, false);
  assert.equal(snapshot.data.positions[0].quantity, '10.5');
  assert.equal(snapshot.data.positions[0].marketValue, null);
  assert.equal(snapshot.data.sourceAccount.environment, null);
  assert.equal(snapshot.strategyLedgerUpdated, false);
  const status = (
    await (await f.post('/api/human/broker-read/status', { allowedScopes: ['broker'] })).json()
  ).data;
  assert.equal(status.scope, 'BROKER_READ_ONLY');
  const disconnect = await f.post('/api/human/broker-read/disconnect', {
    allowedScopes: ['broker'],
    revision: status.revision,
    humanReviewed: true,
  });
  assert.equal(disconnect.status, 200);
  const stopped = f.source.calls.length;
  const after = (await (await f.get('/api/accounts')).json()).data;
  assert.equal(after.unavailable.code, 'BROKER_READ_DISCONNECTED');
  assert.equal(f.source.calls.length, stopped);
  assert.deepEqual(f.runtime.service.store.list('tradeIntent'), []);
  assert.deepEqual(f.runtime.ledger.view(), before);
});

test('a Webull balance from another account cannot enter the selected account snapshot history', async (t) => {
  const f = await fixture(t);
  const context = { allowedScopes: ['broker'] };
  const capture = () => f.runtime.service.accounts.capture({ accountId: webullAccount }, context);
  const first = await capture();
  const history = () => f.runtime.service.store.list('snapshot').map((item) => item.id);
  assert.deepEqual(history(), [first.id]);
  f.source.state.balance.account_currency_assets[1].account_id = 'OTHER';
  await assert.rejects(capture(), { code: 'ACCOUNT_IDENTITY' });
  assert.deepEqual(history(), [first.id]);
  delete f.source.state.balance.account_currency_assets[1].account_id;
  const next = await capture();
  assert.deepEqual(new Set(history()), new Set([first.id, next.id]));
});
