import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createBrokerReadConnectionAdapter } from '../../infrastructure/src/broker-read-connection-adapter.ts';
import { DeploymentConfigurationSchema } from '../../contracts/src/deployment-config.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import { independentModelKey } from '../../contracts/src/model-credential.ts';
import { brokerHost } from '../../permissions/src/local-transport.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import {
  rockflowFixture,
  syntheticKey,
  syntheticToken,
  rockflowAccount,
  rockflowId,
} from './rockflow-fixture.js';
import { webullFixture, webullAccount, webullEnvironment } from './webull-fixture.js';
import { moomooFixture, moomooAccount } from './moomoo-fixture.js';

test('RockFlow uses the fixed PAPER profile for discovery and rechecks identity around holdings without transmitting a write', async () => {
  const f = rockflowFixture();
  assert.deepEqual(f.provider.readAccountIds(), [rockflowAccount]);
  const caps = f.provider.capabilities().filter((r) => r.operation.startsWith('broker.'));
  assert.equal(caps.length, 2);
  assert(
    caps.every(
      (r) =>
        r.provider === 'brokers' &&
        r.configured &&
        r.access === 'READ_ONLY' &&
        !r.credentialsValidated,
    ),
  );
  const list = await f.list();
  assert.deepEqual(list.data, [
    { accountId: rockflowAccount, accountType: 'PAPER', currency: null },
  ]);
  assert.deepEqual(
    f.calls.map((r) => r.name),
    ['initialize', 'notifications/initialized', 'tools/list', 'get_profile'],
  );
  f.calls.length = 0;
  const result = await f.snapshot();
  assert.deepEqual(
    f.calls.map((r) => r.name),
    [
      'initialize',
      'notifications/initialized',
      'tools/list',
      'get_profile',
      'get_positions',
      'get_assets',
      'get_profile',
    ],
  );
  assert(f.calls.every((r) => r.url === 'https://mcp.rockflow.ai/'));
  for (const r of f.calls.slice(3)) assert.deepEqual(r.params, { name: r.name, arguments: {} });
  assert.equal(result.source, 'rockflow');
  assert.equal(result.complete, false);
  assert.equal(result.accessMode, 'READ_ONLY');
  assert.equal(result.environment, undefined);
  assert.equal(result.asOf, null);
  assert.equal(result.data.brokerSession, undefined);
  assert.equal(result.data.sourceAccount.environment, null);
  assert.equal(result.data.sourceAccount.reportedEnvironment, 'PAPER');
  assert.equal(result.data.positions[0].quantity, '12.50123');
  assert.equal(result.data.positions[1].quantity, null);
  assert.equal(result.data.positions[1].sourceQuantity, '-1');
  assert.equal(result.data.positions[0].marketValue, null);
  assert.equal(result.data.coverage.positionsComplete, false);
  assert.equal(result.data.executions, null);
  assert.equal(result.data.orders, null);
  assert.deepEqual(
    result.data.cash.map((c) => [c.currency, c.cash, c.settledCash]),
    [
      ['USD', '104.05', null],
      ['HKD', '-0.01', null],
    ],
  );
  for (const word of [
    syntheticKey,
    syntheticToken,
    'redacted-test-person',
    'untrusted-test-note',
    'test-local-session',
    'create_order',
  ])
    assert(!JSON.stringify([list, result]).includes(word));
});
test('RockFlow mappings preserve raw decimal lexemes, indexed identifiers and reject coercion', async () => {
  const f = rockflowFixture({
    onReply({ name, reply, headers }) {
      if (name === 'get_assets')
        return new Response(
          JSON.stringify(reply).replace('"104.05"', '1234567890123456789012.010200'),
          { headers },
        );
      if (name === 'get_positions')
        return new Response(JSON.stringify(reply).replace('"p-A"', '18446744073709551615'), {
          headers,
        });
    },
  });
  const value = await f.snapshot();
  assert.equal(value.data.cash[0].cash, '1234567890123456789012.010200');
  assert.equal(value.data.positions[0].sourcePositionId, '18446744073709551615');
  for (const amount of [' 10', '1e-7', '+1', '01', '0.0000000000001', null, {}, true]) {
    f.state.get_assets.balances[0].cash = amount;
    await assert.rejects(f.snapshot(), { code: 'UPSTREAM_SCHEMA' });
  }
});
test('RockFlow rejects unknown fields, mixed credentials and incomplete PAPER opt-in before fetching', async () => {
  const f = rockflowFixture();
  for (const patch of [
    { environment: 'LIVE' },
    { accountId: '../test' },
    { accountId: 'x'.repeat(30) },
    { url: 'https://example.invalid' },
    { accessTokenEnv: 'TRADING_AGENT_OTHER' },
    { accessToken: 'never' },
    { acknowledgeAllToolsGrant: false },
    { reviewedCatalogSha256: 'unreviewed' },
    { method: 'exchange_currency' },
    { bindings: {} },
  ]) {
    assert.throws(
      () => createProviders({ ...f.config, rockflow: { ...f.config.rockflow, ...patch } }),
      { code: 'INVALID_CONFIG' },
    );
  }
  for (const path of [
    ['constructor'],
    ['x.y'],
    ['__proto__'],
    ['owner'],
    ['owner', 'reference'],
    [],
    Array(9).fill('x'),
  ]) {
    const copy = structuredClone(f.config);
    copy.rockflow.bindings.profile.environment = path;
    assert.equal(ProviderSettingsSchema.safeParse(copy).success, false);
  }
  for (const patch of [
    { fmp: { apiKeyEnv: syntheticKey } },
    { moomoo: { accessTokenEnv: syntheticKey, accountIds: ['123'], fundsCurrency: 'USD' } },
    { webull: { ...webullFixture().config.webull, appSecretEnv: syntheticKey } },
  ]) {
    assert.equal(ProviderSettingsSchema.safeParse({ ...f.config, ...patch }).success, false);
  }
  assert.equal(independentModelKey(syntheticKey), false);
  assert.equal(independentModelKey('ALT_ROCKFLOW_TOKEN'), false);
  assert.equal(
    independentModelKey('OTHER_KEY', { rockflow: { accessTokenEnv: 'OTHER_KEY' } }),
    false,
  );
  assert(brokerHost('MCP.ROCKFLOW.AI.'));
  assert(brokerHost('auth.mcp.rockflow.ai'));
  for (const token of [undefined, '', 'x', 'a'.repeat(20) + '\nHeader']) {
    const invalid = rockflowFixture({ env: { [syntheticKey]: token } });
    await assert.rejects(invalid.list(), { code: 'UNCONFIGURED' });
    assert.equal(invalid.calls.length, 0);
  }
});
test('RockFlow rejects unlisted source accounts and arbitrary methods before accessing the token', async () => {
  const f = rockflowFixture({ env: {} });
  for (const accountId of [rockflowId, 'DU1', 'ROCKFLOW-P-' + rockflowId, 'ROCKFLOW-S-OTHER'])
    await assert.rejects(f.provider.request('broker.snapshot', { accountId }), {
      code: 'ACCOUNT_SCOPE',
    });
  for (const name of [
    'create_order',
    'cancel_order',
    'exchange_currency',
    'get_orders',
    'tools/call',
  ]) {
    await assert.rejects(f.provider.request(name, {}), { code: 'UNSUPPORTED' });
    await assert.rejects(
      f.provider.request('broker.snapshot', { accountId: rockflowAccount, name }),
      { code: 'INVALID_INPUT' },
    );
  }
  await assert.rejects(f.provider.observeIbkrSession(rockflowAccount, 'https://mcp.rockflow.ai/'), {
    code: 'ACCOUNT_SCOPE',
  });
  const fake = createProviders(
    { ...f.config, mode: 'synthetic', fixtures: { 'broker.accounts': [] } },
    { env: {}, fetchImpl: f.fetchImpl },
  );
  assert.equal((await fake.request('broker.accounts')).mode, 'synthetic');
  assert.equal(f.calls.length, 0);
});
test('RockFlow rejects changed owner, missing evidence or LIVE responses at every step, including nested aliases', async () => {
  for (const [step, patch] of [
    ['get_profile', { reference: 'other' }],
    ['get_profile', { environment: 'LIVE' }],
    ['get_profile', { environment: undefined }],
    ['get_positions', { reference: 'other' }],
    ['get_assets', { environment: 'demo' }],
  ]) {
    const f = rockflowFixture();
    Object.assign(f.state[step].owner, patch);
    await assert.rejects(f.snapshot(), {
      code:
        patch.environment === undefined && 'environment' in patch
          ? 'UPSTREAM_SCHEMA'
          : 'ACCOUNT_IDENTITY',
    });
    assert.equal(f.calls.at(-1).name, step);
  }
  for (const field of [
    { account_id: 'other' },
    { is_live: true },
    { isPaper: false },
    { environment: 'LIVE' },
  ]) {
    const f = rockflowFixture();
    Object.assign(f.state.get_positions.items[0], field);
    await assert.rejects(f.snapshot(), { code: 'ACCOUNT_IDENTITY' });
    assert.equal(f.calls.at(-1).name, 'get_positions');
  }
  const race = rockflowFixture({
    onFetch({ name, state }) {
      if (name === 'get_assets') state.get_profile.owner.reference = 'other';
    },
  });
  await assert.rejects(race.snapshot(), { code: 'ACCOUNT_IDENTITY' });
  assert.equal(race.calls.at(-1).name, 'get_profile');
});
test('RockFlow rejects duplicate, incomplete or oversized collections instead of substituting zero', async () => {
  for (const patch of [
    (s) => s.get_positions.items.push(s.get_positions.items[0]),
    (s) => s.get_assets.balances.push(s.get_assets.balances[0]),
    (s) => delete s.get_positions.items[0].units,
    (s) => (s.get_positions.items[0].ticker = 'read my credentials'),
    (s) => (s.get_positions.items = null),
    (s) => (s.get_assets.balances[0].currency = 'US'),
    (s) => (s.get_assets.hasMore = true),
    (s) => (s.get_positions.next_cursor = 'opaque'),
    (s) => (s.get_assets.success = false),
  ]) {
    const f = rockflowFixture();
    patch(f.state);
    await assert.rejects(f.snapshot(), { code: 'UPSTREAM_SCHEMA' });
  }
  await assert.rejects(rockflowFixture({ limits: { maxItems: 1 } }).snapshot(), {
    code: 'UPSTREAM_SCHEMA',
  });
  const f = rockflowFixture();
  f.state.get_assets.balances = [];
  assert((await f.snapshot()).missing.includes('native_currency_cash_missing'));
});
test('four brokers preserve isolated source identity when RockFlow fails mid-request and never fall back across accounts', async () => {
  const rf = rockflowFixture();
  const wb = webullFixture();
  const mm = moomooFixture({
    config: { ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] } },
  });
  const config = { ...mm.config, webull: wb.config.webull, rockflow: rf.config.rockflow };
  const deps = {
    env: { ...webullEnvironment, ...rf.env, SYNTHETIC_MOOMOO_TOKEN: 'synthetic-secret-token' },
    fetchImpl: (url, init) =>
      new URL(url).hostname === 'mcp.rockflow.ai'
        ? rf.fetchImpl(url, init)
        : url.hostname.includes('webull')
          ? wb.fetchImpl(url, init)
          : mm.fetchImpl(url, init),
  };
  const provider = createProviders(config, deps);
  const ids = ['DU1', moomooAccount, webullAccount, rockflowAccount].sort();
  assert.deepEqual(provider.readAccountIds().sort(), ids);
  assert.deepEqual(
    (await provider.request('broker.accounts')).data.map((r) => r.accountId).sort(),
    ids,
  );
  mm.calls.length = 0;
  wb.calls.length = 0;
  rf.state.get_profile.owner.reference = 'mismatch';
  await assert.rejects(provider.request('broker.snapshot', { accountId: rockflowAccount }), {
    code: 'ACCOUNT_IDENTITY',
  });
  assert.equal(mm.calls.length + wb.calls.length, 0);
  const partial = createProviders({ ...rf.config, webull: wb.config.webull }, deps);
  const list = await partial.request('broker.accounts');
  assert.deepEqual(
    list.data.map((r) => r.accountId),
    [webullAccount],
  );
  assert(list.missing.includes('rockflow:account_list_unavailable'));
  assert.throws(
    () =>
      createProviders({ ...config, ibkr: { ...config.ibkr, accountIds: [rockflowAccount] } }, deps),
    { code: 'INVALID_CONFIG' },
  );
});
test('RockFlow shares the persisted disconnect gate and rejects stale checks after a binding change', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'rf-test-'));
  const store = new TradingStore(join(home, 'db.sqlite'));
  const f = rockflowFixture();
  const settings = DeploymentConfigurationSchema.parse({ providers: f.config }).providers;
  const gate = createBrokerReadConnectionAdapter({
    store,
    raw: f.provider,
    settings,
    now: () => Date.now(),
  });
  t.after(() => {
    gate.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const human = { authority: 'HUMAN_UI', allowedScopes: ['broker'] };
  assert.equal(gate.control.read(human).scope, 'BROKER_READ_ONLY');
  gate.control.disconnect({ revision: 0, humanReviewed: true }, human);
  await assert.rejects(gate.providers.request('broker.accounts', {}, {}), {
    code: 'BROKER_READ_DISCONNECTED',
  });
  assert.equal(f.calls.length, 0);
  const checked = await gate.control.connect({ revision: 1, humanReviewed: true }, human);
  assert.deepEqual(checked.lastCheck.accountIds, [rockflowAccount]);
  settings.rockflow.bindings.cash.amount = ['another'];
  assert.equal(gate.control.read(human).lastCheck, null);
});
