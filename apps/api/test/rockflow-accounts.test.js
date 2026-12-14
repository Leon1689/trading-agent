import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  rockflowFixture,
  rockflowAccount,
} from '../../../packages/trading/test/rockflow-fixture.js';
import { brokerConnections } from '../../../packages/application/src/broker-connections.ts';
import { BrokerConnectionCatalogSchema } from '../../../packages/contracts/src/broker-connections.ts';
async function fixture(t) {
  const source = rockflowFixture();
  const home = mkdtempSync(join(tmpdir(), 'rockflow-http-'));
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
    security: { origin, launchToken: 'rockflow-synthetic-http-fixture-no-real-auth' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=rockflow-synthetic-http-fixture-no-real-auth');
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
test('RockFlow catalog stays credential free and all four synthetic brokers reject forged connection claims', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.raw('/api/capabilities/personal')).status, 401);
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  const row = report.brokerConnections.find((r) => r.id === 'ROCKFLOW');
  assert.equal(row.state, 'CONFIGURED_UNVERIFIED');
  assert.equal(row.inputMode, 'live');
  assert.equal(row.connectionVerified, false);
  assert.equal(f.source.calls.length, 0);
  assert(!JSON.stringify(report).includes(rockflowAccount));
  assert(!JSON.stringify(report).includes(f.source.config.rockflow.accessTokenEnv));
  assert(!JSON.stringify(report).includes(f.source.config.rockflow.reviewedCatalogSha256));
  const synthetic = brokerConnections({
    mode: 'synthetic',
    ibkr: true,
    moomoo: true,
    webull: true,
    rockflow: true,
  });
  for (const [i, item] of synthetic.entries()) {
    assert.equal(item.state, 'BLOCKED');
    const forged = structuredClone(synthetic);
    forged[i].state = 'CONFIGURED_UNVERIFIED';
    assert.equal(BrokerConnectionCatalogSchema.safeParse(forged).success, false);
    forged[i].inputMode = 'live';
    assert.equal(BrokerConnectionCatalogSchema.safeParse(forged).success, false);
  }
});
test('RockFlow Hono and SQLite reject mixed account snapshots, require private scope and keep execution unavailable', async (t) => {
  const f = await fixture(t);
  const before = f.runtime.ledger.view();
  const listing = (await (await f.get('/api/accounts')).json()).data;
  assert.deepEqual(
    listing.accounts.map((r) => r.accountId),
    [rockflowAccount],
  );
  assert(listing.sourceWarnings.includes('rockflow_paper_reported_grant_and_region_unverified'));
  const count = f.source.calls.length;
  const capture = (scopes) =>
    f.runtime.service.accounts.capture({ accountId: rockflowAccount }, { allowedScopes: scopes });
  await assert.rejects(capture([]), { code: 'SCOPE_DENIED' });
  assert.equal(f.source.calls.length, count);
  f.source.state.get_assets.owner.environment = 'LIVE';
  await assert.rejects(capture(['broker']), { code: 'ACCOUNT_IDENTITY' });
  assert.deepEqual(f.runtime.service.store.list('snapshot'), []);
  f.source.state.get_assets.owner.environment = 'PAPER';
  const snapshot = await capture(['broker']);
  assert.equal(snapshot.quality.complete, false);
  assert.equal(snapshot.data.positions[0].quantity, '12.50123');
  assert.equal(snapshot.data.positions[1].quantity, null);
  assert.equal(snapshot.data.sourceAccount.environment, null);
  assert.equal(snapshot.strategyLedgerUpdated, false);
  const response = await f.post('/api/human/broker-read/disconnect', {
    revision: 0,
    humanReviewed: true,
    allowedScopes: ['broker'],
  });
  assert.equal(response.status, 200);
  const calls = f.source.calls.length;
  assert.equal(
    (await (await f.get('/api/accounts')).json()).data.unavailable.code,
    'BROKER_READ_DISCONNECTED',
  );
  assert.equal(f.source.calls.length, calls);
  assert.deepEqual(f.runtime.service.store.list('tradeIntent'), []);
  assert.deepEqual(f.runtime.ledger.view(), before);
});
