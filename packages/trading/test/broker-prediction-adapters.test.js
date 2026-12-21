import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProviders } from '../providers.js';
import { kalshiDepth, polymarketDepth } from '../prediction-depth.js';

const limits = { minIntervalMs: 0, timeoutMs: 2500, maxBytes: 100000, maxItems: 100, maxPages: 3 };
function brokerFixture(change = {}) {
  const calls = [];
  const provider = createProviders(
    {
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] },
      limits: { ...limits, timeoutMs: 7500 },
    },
    {
      fetchImpl: async (url, init) => {
        calls.push({ path: url.pathname, method: init.method });
        const data = {
          '/v1/api/portfolio/accounts': [{ id: 'DU1' }, { id: 'DU2' }],
          '/v1/api/iserver/accounts': {
            accounts: ['DU1', 'DU2'],
            selectedAccount: 'DU1',
            isPaper: true,
            sessionId: 'not-for-output',
          },
          '/v1/api/portfolio/DU1/summary': { accountcode: { value: 'DU1' } },
          '/v1/api/portfolio/DU1/ledger': { USD: { acctcode: 'DU1', cashbalance: 123 } },
          '/v1/api/portfolio/DU1/positions/0': [{ acctId: 'DU1', ticker: 'TEST', position: 2 }],
          '/v1/api/iserver/account/orders': {
            snapshot: true,
            orders: [
              { account: 'DU1', orderId: 1 },
              { account: 'DU2', orderId: 2 },
            ],
          },
          '/v1/api/iserver/account/trades': [
            { account: 'DU1', execution_id: 'e1' },
            { account: 'DU2', execution_id: 'e2' },
          ],
          ...change,
        };
        assert.ok(Object.hasOwn(data, url.pathname));
        return Response.json(data[url.pathname]);
      },
    },
  );
  return { provider, calls };
}

test('typed broker adapter preserves account isolation and makes only GET requests without claiming atomic completeness', async () => {
  const { provider, calls } = brokerFixture();
  await assert.rejects(provider.request('broker.snapshot', { accountId: 'DU2' }), {
    code: 'ACCOUNT_SCOPE',
  });
  for (const operation of [
    'broker.submit',
    'broker.selectAccount',
    'broker.transfer',
    'predict.placeOrder',
  ]) {
    await assert.rejects(provider.request(operation, {}), { code: 'UNSUPPORTED' });
  }
  assert.equal(calls.length, 0);
  const result = await provider.request('broker.snapshot', { accountId: 'DU1' });
  assert.equal(result.data.cash[0].cash, '123');
  assert.equal(result.data.orders.length, 1);
  assert.equal(result.data.executions[0].executionId, 'e1');
  assert.equal(result.data.coverage.accountAtomic, false);
  assert.equal(result.data.coverage.executionsComplete, false);
  assert.equal(result.complete, false);
  assert.ok(calls.every((call) => call.method === 'GET'));
  assert.ok(!JSON.stringify(result).includes('DU2'));
});

test('malformed and cross-account identity in broker summary/cash/positions is rejected instead of used as scoped data', async () => {
  for (const change of [
    { '/v1/api/portfolio/DU1/summary': { accountcode: 'DU1' } },
    { '/v1/api/portfolio/DU1/summary': { accountcode: { value: 'DU2' } } },
    { '/v1/api/portfolio/DU1/ledger': { USD: { acctcode: ['DU1'], cashbalance: 100 } } },
    { '/v1/api/portfolio/DU1/ledger': { USD: { acctcode: 'DU2', cashbalance: 100 } } },
    { '/v1/api/portfolio/DU1/positions/0': [{ acctId: {}, ticker: 'TEST' }] },
    { '/v1/api/portfolio/DU1/positions/0': [{ acctId: 'DU2', ticker: 'TEST' }] },
  ]) {
    const { provider } = brokerFixture(change);
    await assert.rejects(provider.request('broker.snapshot', { accountId: 'DU1' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
});

test('prediction detail must match the requested market before any orderbook lookup', async () => {
  for (const platform of ['kalshi', 'polymarket']) {
    const calls = [];
    const provider = createProviders(
      { predict: { enabled: true }, limits },
      {
        fetchImpl: async (url) => {
          calls.push(url.pathname);
          return Response.json(
            platform === 'kalshi'
              ? { market: { ticker: 'OTHER' } }
              : { id: '2', outcomes: '["Yes","No"]', outcomePrices: '["0.4","0.6"]' },
          );
        },
      },
    );
    await assert.rejects(
      provider.request('predict.orderbook', {
        platform,
        id: platform === 'kalshi' ? 'TEST' : '1',
        outcomeIndex: 0,
      }),
      { code: 'UPSTREAM_SCHEMA' },
    );
    assert.equal(calls.length, 1);
    assert.ok(!calls[0].includes('orderbook'));
  }
});

test('prediction text/array/cursor fields and both sides of a typed depth book reject malformed source data', async () => {
  for (const value of [
    { id: {}, outcomes: ['Yes'], outcomePrices: ['0.5'] },
    { id: '1', outcomes: [{}], outcomePrices: ['0.5'] },
    { id: '1', outcomes: ['Yes'], outcomePrices: '[1e999]' },
    { id: '1', question: {}, outcomes: ['Yes'], outcomePrices: ['0.5'] },
  ]) {
    const provider = createProviders(
      { predict: { enabled: true }, limits },
      { fetchImpl: async () => Response.json([value]) },
    );
    await assert.rejects(provider.request('predict.markets', { platform: 'polymarket' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
  const cursor = createProviders(
    { predict: { enabled: true }, limits },
    { fetchImpl: async () => Response.json({ markets: [], cursor: {} }) },
  );
  await assert.rejects(cursor.request('predict.markets', { platform: 'kalshi' }), {
    code: 'UPSTREAM_SCHEMA',
  });
  assert.throws(
    () =>
      kalshiDepth(
        { orderbook_fp: { yes_dollars: [['0.4', '10']], no_dollars: [['1.1', '2']] } },
        0,
      ),
    { code: 'UPSTREAM_SCHEMA' },
  );
  assert.throws(
    () =>
      polymarketDepth({ asset_id: '123', market: 'other', bids: [], asks: [] }, '123', 'expected'),
    { code: 'UPSTREAM_SCHEMA' },
  );
  const book = polymarketDepth(
    {
      asset_id: '123',
      market: 'expected',
      timestamp: 123,
      bids: [{ price: '0.40', size: '3' }],
      asks: [{ price: '0.6', size: '4' }],
    },
    '123',
    'expected',
  );
  assert.equal(book.asOf, null);
  assert.ok(book.missing.includes('source_timestamp_unknown_units'));
  assert.equal(book.bestBid, '0.4');
  assert.equal(book.spread, '0.2');
});

test('gateway snapshots reject conflicting aliases, duplicate accounts and incorrect balance dimensions', async () => {
  for (const change of [
    { '/v1/api/portfolio/accounts': [{ id: 'DU1', accountId: 'DU2' }] },
    { '/v1/api/portfolio/accounts': [{ id: 'DU1' }, { id: 'DU1' }] },
    { '/v1/api/portfolio/DU1/ledger': { USD: { currency: 'JPY', cashbalance: 123 } } },
    {
      '/v1/api/portfolio/DU1/ledger': {
        USD: { acctcode: 'DU1', accountId: 'DU2', cashbalance: 123 },
      },
    },
    { '/v1/api/portfolio/DU1/ledger': { USD: { cashbalance: '0x100' } } },
    { '/v1/api/portfolio/DU1/positions/0': [{ acctId: 'DU1', accountCode: 'DU2', position: 1 }] },
    { '/v1/api/portfolio/DU1/positions/0': [{ acctId: 'DU1', position: 'ten shares' }] },
  ]) {
    const { provider } = brokerFixture(change);
    await assert.rejects(provider.request('broker.snapshot', { accountId: 'DU1' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
});
test('optional orders and trades with contradictory owners remain unknown instead of trusting the first alias', async () => {
  const { provider } = brokerFixture({
    '/v1/api/iserver/account/orders': { snapshot: true, orders: [{ account: 'DU1', acct: 'DU2' }] },
    '/v1/api/iserver/account/trades': [{ account: 'DU1', accountCode: 'DU2' }],
  });
  const result = await provider.request('broker.snapshot', { accountId: 'DU1' });
  assert.equal(result.data.orders, null);
  assert.equal(result.data.executions, null);
  assert.ok(result.missing.includes('orders_unavailable:UPSTREAM_SCHEMA'));
  assert.ok(result.missing.includes('executions_unavailable:UPSTREAM_SCHEMA'));
});
