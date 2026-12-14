import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { moomooFixture, moomooId, moomooAccount } from './moomoo-fixture.js';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import { DeploymentConfigurationSchema } from '../../contracts/src/deployment-config.ts';
import { createBrokerReadConnectionAdapter } from '../../infrastructure/src/broker-read-connection-adapter.ts';
import { TradingStore } from '../storage.js';

test('moomoo preserves uint64 identity, decimal fields and source unknowns through fixed GET endpoints', async () => {
  const f = moomooFixture({
    onFetch: async (_url, init) =>
      assert.equal(init.headers.authorization, 'Bearer synthetic-secret-token'),
  });
  assert.deepEqual(f.provider.readAccountIds(), [moomooAccount]);
  const list = await f.provider.request('broker.accounts');
  assert.equal(list.data[0].accountId, moomooAccount);
  const before = f.calls.length;
  await assert.rejects(
    f.provider.request('broker.snapshot', {
      accountId: moomooAccount,
      baseUrl: 'https://bad.invalid',
      currency: 'JPY',
    }),
    { code: 'INVALID_INPUT' },
  );
  assert.equal(f.calls.length, before);
  const value = await f.provider.request('broker.snapshot', { accountId: moomooAccount });
  assert.equal(value.data.accountId, moomooAccount);
  assert.equal(value.data.positions[0].quantity, '10.5');
  assert.equal(value.data.positions[0].brokerCostBasis, '180.125');
  assert.equal(value.data.positions[0].asOf, null);
  assert.equal(value.data.positions[0].multiplier, null);
  assert.equal(value.data.sourceAccount.sourceAccountId, moomooId);
  assert.equal(value.data.sourceAccount.environment, null);
  assert.equal(value.asOf, null);
  assert.equal(value.complete, false);
  assert.equal(value.data.orders, null);
  assert.equal(value.data.executions, null);
  assert.deepEqual(
    value.data.cash.map((row) => [row.currency, row.cash, row.settledCash]),
    [
      ['HKD', '1560.00', null],
      ['USD', '500.00', null],
      ['MYR', null, null],
    ],
  );
  assert(
    f.calls.every(
      (row) => row.host === 'webapi.moomoo.com' && row.method === 'GET' && row.redirect === 'error',
    ),
  );
  assert.equal(f.calls.at(-1).currency, 'USD');
  assert(f.calls.at(-1).path.includes(moomooId));
  assert(!JSON.stringify(value).includes('synthetic-secret-token'));
});
test('invalid IDs, missing tokens, write operations and cross-provider scope never invoke transport', async () => {
  const f = moomooFixture();
  for (const id of ['1', 'MOOMOO-2', 'DU1', 'MOOMOO-../orders'])
    await assert.rejects(f.provider.request('broker.snapshot', { accountId: id }));
  await assert.rejects(f.provider.request('broker.submit', {}), { code: 'UNSUPPORTED' });
  assert.equal(f.calls.length, 0);
  for (const id of ['abc', '01', '18446744073709551616', '-1', '1.5'])
    assert.equal(
      ProviderSettingsSchema.safeParse({
        ...f.config,
        moomoo: { ...f.config.moomoo, accountIds: [id] },
      }).success,
      false,
    );
  assert.throws(
    () =>
      createProviders({
        ...f.config,
        ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: [moomooAccount] },
      }),
    { code: 'INVALID_CONFIG' },
  );
  const unconfigured = createProviders(f.config, {
    env: {},
    fetchImpl: async () => assert.fail('network'),
  });
  await assert.rejects(unconfigured.request('broker.accounts'), { code: 'UNCONFIGURED' });
});
test('transport rejects non-read moomoo URLs and query overrides, redacts bearer echoes, and preserves exact integers', async () => {
  let calls = 0;
  const transport = new ReadOnlyTransport(
    { timeoutMs: 2000, maxBytes: 10000, minIntervalMs: 0 },
    {
      fetchImpl: async () => {
        calls++;
        return new Response(
          '{"account_id":18446744073709551615,"echo":"synthetic-secret-token","ratio":1.25}',
        );
      },
    },
  );
  for (const [path, params] of [
    ['/api/v1.0/orders', {}],
    ['/oauth2/token', {}],
    ['/api/v1.0/accounts/1/positions', { asset_category: 'DOMESTIC' }],
    ['/api/v1.0/accounts/1/funds', { currency: 'USD', host: 'evil' }],
    ['/api/v1.0/accounts/../orders', {}],
  ])
    await assert.rejects(transport.get('moomoo', path, params), { code: 'INVALID_INPUT' });
  assert.equal(calls, 0);
  const result = await transport.get(
    'moomoo',
    '/api/v1.0/accounts/authorized_trd_accs',
    {},
    { authorization: 'Bearer synthetic-secret-token' },
  );
  assert.equal(result.account_id, '18446744073709551615');
  assert.equal(result.ratio, 1.25);
  assert.equal(result.echo, '[REDACTED]');
});
test('moomoo rejects duplicate/unauthorized identities and unsupported Japanese accounts before funds or positions', async () => {
  for (const setup of [
    (s) => s.accounts.push({ ...s.accounts[0] }),
    (s) => (s.accounts[0].account_id = '2'),
    (s) => (s.accounts[0].security_firm = 'FUTUJP'),
    (s) => (s.accounts[0].sub_accounts = [{ sub_acc_id: 'jp', sub_acc_type: 'General' }]),
  ]) {
    const f = moomooFixture();
    setup(f.state);
    await assert.rejects(f.provider.request('broker.snapshot', { accountId: moomooAccount }));
    assert.equal(f.calls.length, 1);
  }
});
test('unknown SHORT sign, invalid cost and missing quantities/cash stay unknown, without fabricating zero availability', async () => {
  const f = moomooFixture();
  f.state.positions[0].position_side = 'SHORT';
  f.state.positions[0].cost_price_valid = false;
  f.state.funds = { currency: 'USD', cash: '123' };
  const value = await f.provider.request('broker.snapshot', { accountId: moomooAccount });
  assert.equal(value.data.positions[0].quantity, null);
  assert.equal(value.data.positions[0].marketValue, null);
  assert.equal(value.data.positions[0].brokerCostBasis, null);
  assert.equal(value.data.positions[0].sourceObservation.quantity, '10.5');
  assert.deepEqual(value.data.cash, []);
  assert(value.missing.includes('native_currency_cash_missing'));
});
test('truncation remains incomplete and duplicate identities outside the retained slice are refused', async () => {
  const f = moomooFixture({ config: { limits: { maxItems: 1, minIntervalMs: 0 } } });
  f.state.positions.push({ ...f.state.positions[0], code: 'US.MSFT' });
  const value = await f.provider.request('broker.snapshot', { accountId: moomooAccount });
  assert.equal(value.data.positions.length, 1);
  assert.equal(value.data.coverage.positionsComplete, false);
  assert(value.missing.includes('positions_truncated'));
  f.state.positions.push({ ...f.state.positions[0] });
  await assert.rejects(f.provider.request('broker.snapshot', { accountId: moomooAccount }), {
    code: 'DUPLICATE_POSITION',
  });
});
test('malformed funds, numeric money, source error and expired credentials cannot become a valid snapshot', async () => {
  for (const setup of [
    (s) => (s.funds.currency = 'EUR'),
    (s) => (s.positions[0].qty = 10),
    (s) => (s.funds.us_cash = 'NaN'),
    (s) => (s.custom = '{"s":"error","errmsg":"synthetic-secret-token"}'),
    (s) => (s.status = 401),
    (s) => (s.custom = '{"s":"ok","d":{"accounts":[{"account_id":1e30}]}}'),
  ]) {
    const f = moomooFixture();
    setup(f.state);
    await assert.rejects(
      f.provider.request('broker.snapshot', { accountId: moomooAccount }),
      (error) => !JSON.stringify(error).includes('synthetic-secret-token'),
    );
  }
});
test('multi-broker listing preserves provider identities, discloses partial failure and never falls back for snapshots', async () => {
  const f = moomooFixture({
    config: { ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] } },
  });
  assert.deepEqual(f.provider.readAccountIds(), ['DU1', moomooAccount]);
  const result = await f.provider.request('broker.accounts');
  assert.deepEqual(
    result.data.map((row) => row.accountId),
    ['DU1', moomooAccount],
  );
  f.calls.length = 0;
  await f.provider.request('broker.snapshot', { accountId: moomooAccount });
  assert(f.calls.every((row) => row.host === 'webapi.moomoo.com'));
  const partial = moomooFixture({ config: { ibkr: f.config.ibkr } });
  partial.state.ibkrFail = true;
  const value = await partial.provider.request('broker.accounts');
  assert.deepEqual(
    value.data.map((row) => row.accountId),
    [moomooAccount],
  );
  assert(value.missing.includes('ibkr:account_list_unavailable'));
  assert.equal(value.complete, false);
});
test('persisted read gate covers moomoo and invalidates observations when token reference or funds currency changes', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'moomoo-gate-'));
  const store = new TradingStore(join(home, 'db.sqlite'));
  const f = moomooFixture();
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
  assert.deepEqual(connected.lastCheck.accountIds, [moomooAccount]);
  settings.moomoo.fundsCurrency = 'HKD';
  assert.equal(gate.control.read(human).lastCheck, null);
  settings.moomoo.fundsCurrency = 'USD';
  assert.notEqual(gate.control.read(human).lastCheck, null);
  settings.moomoo.accessTokenEnv = 'NEW_TOKEN_REFERENCE';
  assert.equal(gate.control.read(human).lastCheck, null);
});
