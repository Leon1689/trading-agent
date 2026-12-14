import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { webullFixture, webullId, webullAccount, webullEnvironment } from './webull-fixture.js';
import { moomooFixture, moomooAccount } from './moomoo-fixture.js';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { webullSignature } from '../../infrastructure/src/webull-signature.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import { DeploymentConfigurationSchema } from '../../contracts/src/deployment-config.ts';
import { createBrokerReadConnectionAdapter } from '../../infrastructure/src/broker-read-connection-adapter.ts';
import { TradingStore } from '../storage.js';

test('Webull signature matches official public worked bytes without performing the example trade', () => {
  // Public documentation example, not a user's key. This pure function does no I/O.
  assert.equal(
    webullSignature({
      path: '/trade/place_order',
      query: { a1: 'webull', a2: '123', a3: 'xxx', q1: 'yyy' },
      appKey: '776da210ab4a452795d74e726ebd74b6',
      appSecret: '0f50a2e853334a9aae1a783bee120c1f',
      host: 'api.webull.com',
      timestamp: '2022-01-04T03:55:31Z',
      nonce: '48ef5afed43d4d91ae514aaeafbc29ba',
      body: '{"k1":123,"k2":"this is the api request body","k3":true,"k4":{"foo":[1,2]}}',
    }),
    'WmKFpDtQMSUhCYjmgA66EX5dQo+pS4qOwu3Kl0tb6KU=',
  );
});
test('signed fixed GET reads preserve exact decimals and unknown valuation, environment and per-currency cash', async () => {
  const nonces = new Set();
  const f = webullFixture({
    onFetch: async (url, init) => {
      assert.equal(init.headers['x-app-secret'], undefined);
      assert(!JSON.stringify(init).includes(webullEnvironment.SYNTHETIC_WEBULL_SECRET));
      assert.equal(init.headers['x-access-token'], webullEnvironment.SYNTHETIC_WEBULL_TOKEN);
      assert.equal(init.headers['x-signature-algorithm'], 'HMAC-SHA256');
      assert.match(init.headers['x-timestamp'], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
      assert(!nonces.has(init.headers['x-signature-nonce']));
      nonces.add(init.headers['x-signature-nonce']);
      assert.equal(
        init.headers['x-signature'],
        webullSignature({
          path: url.pathname,
          query: Object.fromEntries(url.searchParams),
          host: url.hostname,
          appKey: webullEnvironment.SYNTHETIC_WEBULL_KEY,
          appSecret: webullEnvironment.SYNTHETIC_WEBULL_SECRET,
          timestamp: init.headers['x-timestamp'],
          nonce: init.headers['x-signature-nonce'],
        }),
      );
    },
  });
  assert.deepEqual(f.provider.readAccountIds(), [webullAccount]);
  const list = await f.provider.request('broker.accounts');
  assert.deepEqual(list.data, [{ accountId: webullAccount, currency: null, accountType: 'CASH' }]);
  assert(!JSON.stringify(list).includes('private-not-retained'));
  const before = f.calls.length;
  await assert.rejects(
    f.provider.request('broker.snapshot', {
      accountId: webullAccount,
      baseUrl: 'https://bad.invalid',
    }),
    { code: 'INVALID_INPUT' },
  );
  assert.equal(f.calls.length, before);
  const value = await f.provider.request('broker.snapshot', { accountId: webullAccount });
  const row = value.data.positions[0];
  assert.equal(row.quantity, '10.5');
  assert.equal(row.marketPrice, '201.05');
  assert.equal(row.marketValue, null);
  assert.equal(row.brokerCostBasis, '180.125');
  assert.equal(row.asOf, null);
  assert.equal(row.multiplier, null);
  assert.equal(row.identityKind, 'SOURCE_POSITION_ID');
  assert.equal(value.asOf, null);
  assert.equal(value.complete, false);
  assert.equal(value.data.sourceAccount.environment, null);
  assert.equal(value.data.sourceAccount.configuredEndpoint, 'SANDBOX');
  assert.equal(value.data.orders, null);
  assert.equal(value.data.executions, null);
  assert.deepEqual(
    value.data.cash.map((r) => [r.currency, r.cash, r.settledCash]),
    [
      ['USD', '1050', '1000'],
      ['HKD', '1560', null],
    ],
  );
  assert(
    f.calls.every(
      (r) => r.host === 'api.sandbox.webull.com' && r.method === 'GET' && r.redirect === 'error',
    ),
  );
  assert.equal(f.calls.at(-1).accountId, webullId);
});
test('Webull rejects unconfigured keys, cross-environment IDs, URL overrides and write endpoints without network', async () => {
  const f = webullFixture();
  for (const id of ['WEBULL-P-' + webullId, 'DU1', 'MOOMOO-1', 'WEBULL-S-OTHER'])
    await assert.rejects(f.provider.request('broker.snapshot', { accountId: id }));
  await assert.rejects(f.provider.request('broker.submit'), { code: 'UNSUPPORTED' });
  assert.equal(f.calls.length, 0);
  const transport = new ReadOnlyTransport(
    { timeoutMs: 1000, minIntervalMs: 0, maxBytes: 10000 },
    { fetchImpl: async () => assert.fail('network') },
  );
  for (const [path, params] of [
    ['/trade/place_order', {}],
    ['/trading/accounts/list', { account_id: webullId }],
    ['/trading/assets/balances/get', { account_id: webullId, host: 'evil' }],
    ['/trading/assets/positions/list', {}],
    ['/oauth/token', {}],
    ['/trading/../orders', {}],
  ])
    await assert.rejects(transport.get('webull', path, params), { code: 'INVALID_INPUT' });
  const unavailable = createProviders(f.config, {
    env: {},
    fetchImpl: async () => assert.fail('network'),
  });
  await assert.rejects(unavailable.request('broker.accounts'), { code: 'UNCONFIGURED' });
  for (const patch of [
    { environment: undefined },
    { environment: 'LIVE' },
    { baseUrl: 'https://evil.invalid' },
    { accountIds: ['a'.repeat(32)] },
    { accountIds: [webullId, webullId] },
    { accountIds: ['../x'] },
  ])
    assert.equal(
      ProviderSettingsSchema.safeParse({ ...f.config, webull: { ...f.config.webull, ...patch } })
        .success,
      false,
    );
});
test('production endpoint is explicit and optional 2FA omission never initiates token lifecycle or retries', async () => {
  const base = webullFixture().config.webull;
  const f = webullFixture({
    config: { webull: { ...base, environment: 'PRODUCTION', accessTokenEnv: undefined } },
    onFetch: async (_url, init) => assert.equal(init.headers['x-access-token'], undefined),
  });
  await f.provider.request('broker.accounts');
  assert.equal(f.calls[0].host, 'api.webull.com');
  assert.deepEqual(f.provider.readAccountIds(), ['WEBULL-P-' + webullId]);
  f.state.status = 401;
  await assert.rejects(f.provider.request('broker.accounts'), { code: 'AUTH_REQUIRED' });
  assert.equal(f.calls.length, 2);
});
test('Webull scientific decimals are expanded exactly, missing values remain null and malformed money is rejected', async () => {
  for (const [input, expected] of [
    ['-1.2345e-4', '-0.00012345'],
    ['1E24', '1000000000000000000000000'],
    ['0.000000000000000000000001', '0.000000000000000000000001'],
    ['-0.00', '0'],
    ['', null],
    [null, null],
  ]) {
    const f = webullFixture();
    f.state.balance.account_currency_assets[0].cash_balance = input;
    const value = await f.provider.request('broker.snapshot', { accountId: webullAccount });
    assert.equal(value.data.cash[0].cash, expected);
  }
  for (const input of ['1e32', '1e-25', '1e999', '01', 'Infinity', 'NaN', '1_000', ' 1', 1.05]) {
    const f = webullFixture();
    f.state.balance.account_currency_assets[0].cash_balance = input;
    await assert.rejects(f.provider.request('broker.snapshot', { accountId: webullAccount }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
});
test('option combos retain source legs while refusing fabricated share quantities, multipliers and market values', async () => {
  const f = webullFixture();
  Object.assign(f.state.positions[0], {
    instrument_type: 'OPTION',
    option_strategy: 'VERTICAL',
    legs: [
      { leg_id: 'leg1', symbol: 'AAPL_CALL', quantity: '1', option_contract_multiplier: '100' },
      { leg_id: 'leg2', symbol: 'AAPL_CALL2', quantity: '-1', option_contract_multiplier: '100' },
    ],
  });
  const value = await f.provider.request('broker.snapshot', { accountId: webullAccount });
  const row = value.data.positions[0];
  assert.equal(row.quantity, null);
  assert.equal(row.marketValue, null);
  assert.equal(row.multiplier, null);
  assert.equal(row.sourceObservation.legs.length, 2);
  assert.equal(row.sourceObservation.legs[1].quantity, '-1');
  assert(value.missing.some((x) => x.includes('quantity_units_and_legs_unresolved')));
});
test('duplicate identities and currencies are rejected including rows outside the visible slice; missing account blocks later reads', async () => {
  for (const setup of [
    (s) => s.accounts.push({ ...s.accounts[0] }),
    (s) => (s.accounts[0].account_id = 'OTHER'),
  ]) {
    const f = webullFixture();
    setup(f.state);
    await assert.rejects(f.provider.request('broker.snapshot', { accountId: webullAccount }));
    assert.equal(f.calls.length, 1);
  }
  const f = webullFixture({ config: { limits: { maxItems: 1, minIntervalMs: 0 } } });
  f.state.positions.push({ ...f.state.positions[0], position_id: 'second' });
  const truncated = await f.provider.request('broker.snapshot', { accountId: webullAccount });
  assert.equal(truncated.data.positions.length, 1);
  assert.equal(truncated.data.coverage.positionsComplete, false);
  assert(truncated.missing.includes('positions_truncated'));
  f.state.positions.push({ ...f.state.positions[0] });
  await assert.rejects(f.provider.request('broker.snapshot', { accountId: webullAccount }), {
    code: 'DUPLICATE_POSITION',
  });
  const duplicateCash = webullFixture();
  duplicateCash.state.balance.account_currency_assets.push({
    ...duplicateCash.state.balance.account_currency_assets[0],
  });
  await assert.rejects(
    duplicateCash.provider.request('broker.snapshot', { accountId: webullAccount }),
    { code: 'UPSTREAM_SCHEMA' },
  );
});
test('signed headers are prepared after queue release; aborted queued reads neither sign nor fetch', async () => {
  const order = [];
  let finishFirst;
  const pending = new Promise((resolve) => {
    finishFirst = resolve;
  });
  const transport = new ReadOnlyTransport(
    { timeoutMs: 2000, minIntervalMs: 0, maxBytes: 10000 },
    {
      fetchImpl: async (_url, init) => {
        order.push('fetch-' + init.headers['x-app-key']);
        if (init.headers['x-app-key'] === 'one') await pending;
        return Response.json({ price: '1.05', echo: init.headers['x-app-key'] });
      },
    },
  );
  const first = transport.get('webull', '/trading/accounts/list', {}, {}, undefined, () => {
    order.push('sign-one');
    return { 'x-app-key': 'one', 'x-signature-version': '1.0' };
  });
  await new Promise((resolve) => setImmediate(resolve));
  const second = transport.get('webull', '/trading/accounts/list', {}, {}, undefined, () => {
    order.push('sign-two');
    return { 'x-app-key': 'two', 'x-signature-version': '1.0' };
  });
  const abort = new AbortController();
  const third = transport.get('webull', '/trading/accounts/list', {}, {}, abort.signal, () =>
    assert.fail('aborted signing'),
  );
  const rejection = assert.rejects(third, { code: 'ABORTED' });
  abort.abort();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(order, ['sign-one', 'fetch-one']);
  finishFirst();
  assert.deepEqual(await first, { price: '1.05', echo: '[REDACTED]' });
  await second;
  await rejection;
  assert.deepEqual(order, ['sign-one', 'fetch-one', 'sign-two', 'fetch-two']);
  await assert.rejects(
    transport.get('webull', '/trading/accounts/list', {}, {}, undefined, () => ({ broken: 2 })),
    { code: 'INVALID_INPUT' },
  );
  assert.equal(order.length, 4);
});
test('three brokers preserve identities and partial failure; snapshot has no provider fallback and collisions are refused', async () => {
  const webull = webullFixture();
  const moomoo = moomooFixture({
    config: { ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] } },
  });
  const config = { ...moomoo.config, webull: webull.config.webull };
  const provider = createProviders(config, {
    env: { ...webullEnvironment, SYNTHETIC_MOOMOO_TOKEN: 'synthetic-secret-token' },
    fetchImpl: (url, init) =>
      url.hostname.includes('webull') ? webull.fetchImpl(url, init) : moomoo.fetchImpl(url, init),
  });
  assert.deepEqual(provider.readAccountIds(), ['DU1', moomooAccount, webullAccount]);
  const list = await provider.request('broker.accounts');
  assert.deepEqual(
    list.data.map((r) => r.accountId),
    ['DU1', moomooAccount, webullAccount],
  );
  moomoo.calls.length = 0;
  await provider.request('broker.snapshot', { accountId: webullAccount });
  assert.equal(moomoo.calls.length, 0);
  webull.state.status = 403;
  await assert.rejects(provider.request('broker.snapshot', { accountId: webullAccount }), {
    code: 'ACCESS_DENIED',
  });
  assert.equal(moomoo.calls.length, 0);
  // Independent transport avoids unrelated IBKR five-second list throttling in this fixture.
  const partial = createProviders(
    { ...webull.config, moomoo: moomoo.config.moomoo },
    {
      env: { ...webullEnvironment, SYNTHETIC_MOOMOO_TOKEN: 'synthetic-secret-token' },
      fetchImpl: (url, init) =>
        url.hostname.includes('webull') ? webull.fetchImpl(url, init) : moomoo.fetchImpl(url, init),
    },
  );
  const result = await partial.request('broker.accounts');
  assert.deepEqual(
    result.data.map((r) => r.accountId),
    [moomooAccount],
  );
  assert(result.missing.includes('webull:account_list_unavailable'));
  assert.throws(
    () =>
      createProviders({
        ...webull.config,
        ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: [webullAccount] },
      }),
    { code: 'INVALID_CONFIG' },
  );
});
test('persisted gate covers Webull reads and invalidates checks when endpoint or credential references change', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'webull-gate-'));
  const store = new TradingStore(join(home, 'db.sqlite'));
  const f = webullFixture();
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
  const connected = await gate.control.connect({ revision: 1, humanReviewed: true }, human);
  assert.deepEqual(connected.lastCheck.accountIds, [webullAccount]);
  settings.webull.environment = 'PRODUCTION';
  assert.equal(gate.control.read(human).lastCheck, null);
  settings.webull.environment = 'SANDBOX';
  assert.notEqual(gate.control.read(human).lastCheck, null);
  settings.webull.appSecretEnv = 'NEW_SECRET_REFERENCE';
  assert.equal(gate.control.read(human).lastCheck, null);
});
