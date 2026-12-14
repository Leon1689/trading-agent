import assert from 'node:assert/strict';
import test from 'node:test';
import { accountActivity } from '../../application/src/account-activity.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';

const baseUrl = 'https://localhost:5000/v1/api';
const accountId = 'DU1';
const endpoint = {
  accounts: '/portfolio/accounts',
  summary: '/portfolio/DU1/summary',
  ledger: '/portfolio/DU1/ledger',
  page: '/portfolio/DU1/positions/0',
  next: '/portfolio/DU1/positions/1',
  session: '/iserver/accounts',
  orders: '/iserver/account/orders',
  trades: '/iserver/account/trades',
};

// All responses are local and synthetic, including the limit price literal on the wire.
function fixture(limits = {}) {
  const calls = [];
  const replies = {
    [endpoint.accounts]: [{ id: accountId, accountId }, { id: 'DU2' }],
    [endpoint.summary]: {
      accountcode: { value: accountId },
      availablefunds: { currency: 'USD', amount: '500.00', timestamp: '1772914200' },
    },
    [endpoint.ledger]: {
      USD: {
        acctcode: accountId,
        currency: 'USD',
        cashbalance: '500.10',
        timestamp: '1772914200000',
      },
    },
    [endpoint.page]: [],
    [endpoint.next]: [],
    [endpoint.session]: { selectedAccount: accountId, accounts: [accountId, 'DU2'], isPaper: true },
    [endpoint.orders]: { snapshot: true, orders: [] },
    [endpoint.trades]: [],
  };
  const provider = createProviders(
    { ibkr: { baseUrl, accountIds: [accountId] }, limits: { minIntervalMs: 0, ...limits } },
    {
      fetchImpl: async (url, init) => {
        assert.equal(init.method, 'GET');
        assert.equal(url.origin, 'https://localhost:5000');
        const path = url.pathname.slice('/v1/api'.length);
        assert.equal(url.search, path === endpoint.orders ? '?accountId=DU1' : '');
        calls.push(path);
        assert(Object.hasOwn(replies, path));
        return new Response(
          JSON.stringify(replies[path]).replace('"RAW_LIMIT"', '12345678901234567.89'),
        );
      },
    },
  );
  return {
    calls,
    replies,
    list: () => provider.request('broker.accounts'),
    read: () => provider.request('broker.snapshot', { accountId }),
  };
}

test('IBKR read-only transport permits only fixed account paths, page indices, query and headers', async () => {
  let requests = 0;
  const transport = new ReadOnlyTransport(
    { ibkrBaseUrl: baseUrl, timeoutMs: 2000, minIntervalMs: 0, maxBytes: 1024 },
    {
      fetchImpl: async () => {
        requests++;
        return Response.json([]);
      },
    },
  );
  for (const [path, query, headers] of [
    ['/iserver/marketdata/snapshot'],
    ['/portfolio/DU1/positions/100'],
    ['/portfolio/DU1/positions/01'],
    [endpoint.ledger, { accountId: 'DU2' }],
    [endpoint.accounts, {}, { custom: 'unexpected' }],
    [endpoint.orders, {}],
    [endpoint.orders, { accountId: 'DU1', filters: 'Filled' }],
    [endpoint.trades, { days: 30 }],
  ]) {
    await assert.rejects(transport.get('ibkr', path, query, headers), { code: 'INVALID_INPUT' });
  }
  assert.equal(requests, 0);
});

test('IBKR projects native order fields, decimal limits and explicit source times without inferring an execution currency', async () => {
  const f = fixture();
  f.replies[endpoint.orders].orders = [
    {
      acct: accountId,
      orderId: 7,
      ticker: 'TEST',
      cashCcy: 'USD',
      orderType: 'Limit',
      limitPrice: 'RAW_LIMIT',
      lastExecutionTime_r: '1772914200000',
    },
    {
      acct: accountId,
      orderId: 8,
      ticker: 'TEST',
      orderType: 'MKT',
      limitPrice: '13',
      lastExecutionTime_r: '17729142000',
    },
    { acct: 'DU2', orderId: 9 },
  ];
  f.replies[endpoint.trades] = [
    { accountCode: accountId, execution_id: 'one', conid: null, trade_time_r: '1772914200' },
    { accountCode: 'DU2', execution_id: 'other' },
  ];
  const result = await f.read();
  const activity = accountActivity(
    { ...result, id: 'test', accountId, revision: 1, immutable: true },
    { accountId, selectionRevision: 1, allowedScopes: ['broker', 'portfolio'] },
    { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  assert.equal(activity.orders.length, 2);
  assert.equal(activity.orders[0].currency, 'USD');
  assert.equal(activity.orders[0].price, '12345678901234567.89');
  assert.equal(activity.orders[1].price, null);
  assert.equal(activity.orders[1].asOf, null);
  assert.equal(activity.executions.length, 1);
  assert.equal(activity.executions[0].instrumentId, null);
  assert.equal(activity.executions[0].currency, null);
  for (const row of [
    activity.orders[0],
    activity.executions[0],
    activity.cash[0],
    activity.funds[0],
  ])
    assert.equal(row.asOf, new Date(1772914200000).toISOString());
  assert.equal(activity.tradingAuthority, false);
  assert.equal(activity.coverage.executions, 'LIMITED');
});

test('IBKR scopes all retained summary fields and list aliases before requesting private positions', async () => {
  const list = fixture();
  list.replies[endpoint.accounts][0].acctId = 'DU2';
  await assert.rejects(list.list(), { code: 'UPSTREAM_SCHEMA' });
  for (const change of [
    { acctId: 'DU2' },
    { netliquidation: { amount: '999', currency: 'USD', acctcode: 'DU2' } },
    { availablefunds: { amount: '999', currency: 'USD', acctCode: 'DU2' } },
  ]) {
    const f = fixture();
    Object.assign(f.replies[endpoint.summary], change);
    await assert.rejects(f.read(), { code: 'UPSTREAM_SCHEMA' });
    assert.deepEqual(f.calls, [endpoint.accounts, endpoint.summary]);
  }
});

test('IBKR nested foreign account evidence cannot be retained via raw positions, orders or trades', async () => {
  const f = fixture();
  f.replies[endpoint.page] = [{ acctId: accountId, conid: 22, metadata: { accountId: 'DU2' } }];
  await assert.rejects(f.read(), { code: 'UPSTREAM_SCHEMA' });
  const optional = fixture();
  optional.replies[endpoint.orders].orders = [
    { acct: accountId, orderId: 13, allocations: [{ account: 'DU2' }] },
  ];
  optional.replies[endpoint.trades] = [
    { account: accountId, execution_id: 'one', detail: { acctId: 'DU2' } },
  ];
  const result = await optional.read();
  assert.equal(result.data.orders, null);
  assert.equal(result.data.executions, null);
  assert(result.missing.includes('orders_unavailable:UPSTREAM_SCHEMA'));
  assert(result.missing.includes('executions_unavailable:UPSTREAM_SCHEMA'));
  assert(!JSON.stringify(result).includes('DU2'));
});

const fullPage = () =>
  Array.from({ length: 100 }, (_, i) => ({ acctId: accountId, conid: i + 1, position: 1 }));
test('IBKR uses bounded page lookahead to distinguish exactly 100 positions from a truncated report', async () => {
  const read = (next, maxPages) => {
    const f = fixture({ maxItems: 100, maxPages });
    f.replies[endpoint.page] = fullPage();
    f.replies[endpoint.next] = next;
    return f.read();
  };
  const [exact, extra, capped] = await Promise.all([
    read([], 2),
    read([{ acctId: accountId, conid: 101, position: 1 }], 2),
    read([], 1),
  ]);
  assert.equal(exact.data.coverage.positionsComplete, true);
  assert.equal(exact.data.coverage.positionsPages, 2);
  assert.equal(exact.data.positions.length, 100);
  for (const result of [extra, capped]) {
    assert.equal(result.data.coverage.positionsComplete, false);
    assert.equal(result.data.positions.length, 100);
    assert(result.missing.includes('positions_incomplete'));
  }
  assert.equal(capped.data.coverage.positionsPages, 1);
});

test('IBKR rejects overlapping positions across pages rather than inflating reported holdings', async () => {
  const f = fixture({ maxItems: 200 });
  f.replies[endpoint.page] = fullPage();
  f.replies[endpoint.next] = [{ acctId: accountId, conid: '100', position: 3 }];
  await assert.rejects(f.read(), { code: 'DUPLICATE_POSITION' });
  assert(!f.calls.includes(endpoint.orders));
});

test('IBKR option maturity accepts explicit calendar dates and refuses conflicting contract evidence', async () => {
  const f = fixture();
  const contract = {
    acctId: accountId,
    assetClass: 'OPT',
    ticker: 'TEST',
    maturityDate: '20261218',
  };
  f.replies[endpoint.page] = [
    { ...contract, conid: 1 },
    { ...contract, conid: 2, maturityDate: null, maturity: '20261218' },
    { ...contract, conid: 3, expiry: '2026-12-18' },
    { ...contract, conid: 4, maturityDate: '202612' },
  ];
  const invalid = fixture();
  invalid.replies[endpoint.page] = [{ ...contract, conid: 1, expiry: '20261219' }];
  await assert.rejects(invalid.read(), { code: 'UPSTREAM_SCHEMA' });
  const { data } = await f.read();
  assert.deepEqual(
    data.positions.map((p) => p.expiration),
    ['2026-12-18', '2026-12-18', '2026-12-18', null],
  );
  assert.equal(data.positions[0].multiplier, null);
});

test('unresolved BASE or blank summary units do not erase valid IBKR cash or invent available funds', async () => {
  const f = fixture();
  Object.assign(f.replies[endpoint.summary], {
    availablefunds: { currency: 'BASE', amount: '500.00' },
    buyingpower: { currency: '', amount: '0', isNull: true },
  });
  const result = await f.read();
  const activity = accountActivity(
    { ...result, id: 'test', accountId, revision: 1, immutable: true },
    { accountId, selectionRevision: 1, allowedScopes: ['broker', 'portfolio'] },
    { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  assert.equal(activity.cash[0].cash, '500.10');
  assert.deepEqual(
    activity.funds.map((fund) => [fund.currency, fund.value]),
    [
      [null, null],
      [null, null],
    ],
  );
  assert(activity.warnings.includes('available_funds_unreported'));
});

test('malformed option dates, ambiguous numeric clocks and non-string order types remain unknown', async () => {
  const f = fixture();
  f.replies[endpoint.page] = [
    { acctId: accountId, assetClass: 'OPT', conid: 1, expiry: ['20261218'], asOf: 17729142000 },
    { acctId: accountId, assetClass: 'OPT', conid: 2, expiry: '20260229', asOf: 0 },
  ];
  f.replies[endpoint.orders].orders = [
    { acct: accountId, orderId: 10, orderType: ['LMT'], limitPrice: '11' },
  ];
  const { data } = await f.read();
  for (const row of data.positions) {
    assert.equal(row.expiration, null);
    assert.equal(row.asOf, null);
  }
  assert.equal(data.orders[0].price, undefined);
});
