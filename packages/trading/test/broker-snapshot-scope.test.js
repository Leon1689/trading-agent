import assert from 'node:assert/strict';
import test from 'node:test';
import { createMultiBrokerRead } from '../../infrastructure/src/multi-broker-read.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { moomooAccount, moomooFixture, moomooId } from './moomoo-fixture.js';
import { webullAccount, webullFixture, webullId } from './webull-fixture.js';

const narrow = { config: { limits: { maxItems: 1, minIntervalMs: 0 } } };
const snapshot = (f, accountId) => f.provider.request('broker.snapshot', { accountId });

test('moomoo rejects conflicting owners before projection or truncation, preserving exact uint64 identity', async () => {
  const good = moomooFixture();
  good.state.positions[0].account_id = moomooId;
  good.state.funds.account_id = moomooId;
  const result = await snapshot(good, moomooAccount);
  assert.equal(result.data.positions[0].quantity, '10.5');
  assert.equal(result.data.summary.available_funds, '99999');
  assert.equal(result.data.summary.account_id, undefined);
  for (const change of [
    (s) =>
      s.positions.push({ ...s.positions[0], code: 'US.TEST', account_id: '281756476993717635' }),
    (s) => Object.assign(s.positions[0], { account_id: moomooId, accountId: '1' }),
    (s) => (s.funds.account_id = '2'),
    (s) => (s.funds.account_id = null),
  ]) {
    const f = moomooFixture(narrow);
    change(f.state);
    await assert.rejects(snapshot(f, moomooAccount), { code: 'ACCOUNT_IDENTITY' });
    assert.equal(f.calls.length, Object.hasOwn(f.state.funds, 'account_id') ? 3 : 2);
  }
});

test('Webull binds positions, legs, totals and per-currency balances to the requested native account', async () => {
  const good = webullFixture();
  good.state.positions[0].account_id = webullId;
  good.state.balance.account_id = webullId;
  good.state.balance.account_currency_assets[0].accountId = webullId;
  const result = await snapshot(good, webullAccount);
  assert.equal(result.data.cash[0].cash, '1050');
  assert.equal(result.data.summary.account_id, undefined);
  for (const change of [
    (s) => s.positions.push({ ...s.positions[0], position_id: 'second', account_id: 'OTHER' }),
    (s) => (s.positions[0].legs = [{ leg_id: 'one', symbol: 'TEST', accountId: 'OTHER' }]),
    (s) => (s.balance.account_id = 'OTHER'),
    (s) => (s.balance.account_currency_assets[1].account_id = 'OTHER'),
    (s) => (s.balance.account_currency_assets[0].account_id = 1),
  ]) {
    const f = webullFixture(narrow);
    change(f.state);
    await assert.rejects(snapshot(f, webullAccount), { code: 'ACCOUNT_IDENTITY' });
    assert(f.calls.every((call) => call.method === 'GET'));
  }
});

test('single and combined broker snapshot routes check the configured owner and source before returning', async () => {
  const selected = { name: 'ibkr', accountIds: ['DU1', 'DU2'] };
  const other = {
    name: 'webull',
    accountIds: [webullAccount],
    read: () => assert.fail('fallback'),
  };
  for (const additional of [[], [other]]) {
    let calls = 0;
    let response;
    const route = createMultiBrokerRead(
      [
        {
          ...selected,
          read: async () => {
            calls++;
            return response;
          },
        },
        ...additional,
      ],
      () => assert.fail('fallback'),
    );
    const read = (accountId) => route('broker.snapshot', { accountId });
    await assert.rejects(read('DU3'), { code: 'ACCOUNT_SCOPE' });
    assert.equal(calls, 0);
    const expected = {
      mode: 'live',
      source: 'ibkr',
      accessMode: 'READ_ONLY',
      data: { accountId: 'DU1' },
    };
    for (const mismatch of [
      { source: 'webull' },
      { mode: 'synthetic' },
      { accessMode: undefined },
      { data: { accountId: 'DU2' } },
      { data: null },
    ]) {
      response = { ...expected, ...mismatch };
      await assert.rejects(read('DU1'), { code: 'ACCOUNT_IDENTITY' });
    }
    response = expected;
    assert.deepEqual(await read('DU1'), expected);
  }
});

test('IBKR preserves exact net liquidation and reports activity truncation per selected account', async () => {
  const activity = [
    { account: 'DU1', orderId: 1 },
    { account: 'DU2', orderId: 2 },
  ];
  const read = async (rows) => {
    const provider = createProviders(
      {
        ibkr: { baseUrl: 'https://localhost:5000/v1/api', accountIds: ['DU1'] },
        limits: { minIntervalMs: 0, maxItems: 1 },
      },
      {
        fetchImpl: async (url) => {
          if (url.pathname.endsWith('/portfolio/accounts')) return Response.json([{ id: 'DU1' }]);
          if (url.pathname.endsWith('/summary')) return Response.json({});
          if (url.pathname.endsWith('/ledger'))
            return new Response(
              '{"USD":{"acctcode":"DU1","netliquidationvalue":12345678901234567.89}}',
            );
          if (url.pathname.endsWith('/positions/0')) return Response.json([]);
          if (url.pathname.endsWith('/iserver/accounts'))
            return Response.json({ accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true });
          if (url.pathname.endsWith('/orders'))
            return Response.json({ snapshot: true, orders: rows });
          if (url.pathname.endsWith('/trades'))
            return Response.json(
              rows.map((r) => ({ account: r.account, execution_id: String(r.orderId) })),
            );
          assert.fail(url.pathname);
        },
      },
    );
    return snapshot({ provider }, 'DU1');
  };
  const [exact, limited] = await Promise.all([
    read(activity),
    read([...activity, { account: 'DU1', orderId: 3 }]),
  ]);
  assert.equal(exact.data.cash[0].netLiquidation, '12345678901234567.89');
  for (const key of ['orders', 'executions']) {
    assert.equal(exact.data[key].length, 1);
    assert.equal(limited.data[key].length, 1);
    assert(!exact.missing.includes(key + '_truncated'));
    assert(limited.missing.includes(key + '_truncated'));
  }
});

test('broker snapshots reject over-deep ownership metadata at the bounded JSON boundary', async () => {
  const f = moomooFixture();
  let nested = { account_id: moomooId };
  for (let i = 0; i < 130; i++) nested = { nested };
  f.state.positions[0].extra = nested;
  await assert.rejects(snapshot(f, moomooAccount), { code: 'UPSTREAM_SCHEMA' });
  assert.equal(f.calls.length, 2);
});
