import assert from 'node:assert/strict';
import test from 'node:test';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { accountActivity } from '../../application/src/account-activity.ts';
import { syntheticActivity, readActivity, observedTime } from './account-activity-fixture.js';

const accountId = 'DU1';
const initial = { accounts: [accountId, 'DU2'], selectedAccount: accountId, isPaper: true };
const validOrder = {
  acct: accountId,
  orderId: 3,
  conid: 34,
  ticker: 'TEST',
  orderType: 'LMT',
  status: 'Submitted',
  cashCcy: 'USD',
  side: 'BUY',
  price: '22.34',
  totalSize: 2,
  filledQuantity: '0.5',
  remainingQuantity: '1.5',
};
const validTrade = {
  account: accountId,
  accountCode: accountId,
  execution_id: 'abc.123.56.01',
  size: '0.5',
  price: '22.34',
  commission: '0.01',
  currency: 'USD',
  conid: 34,
  symbol: 'TEST',
  side: 'B',
  trade_time_r: 1772913900000,
};
const holding = { acctId: accountId, conid: 34, ticker: 'TEST', position: '0.5', currency: 'USD' };

// All observations cross the same GET-only adapter and activity projection as a live snapshot.
function source({
  before = initial,
  after = before,
  orders = [validOrder],
  trades = [validTrade],
  pages = [[holding]],
  accounts = [{ id: accountId }],
  allowed = [accountId, 'DU2'],
} = {}) {
  const paths = [];
  let reads = 0;
  const providers = createProviders(
    {
      ibkr: { baseUrl: 'https://localhost:5000/v1/api', accountIds: allowed },
      limits: { minIntervalMs: 0, maxItems: 2000, maxPages: 3 },
    },
    {
      fetchImpl: async (url, init) => {
        const path = url.pathname.replace('/v1/api', '');
        assert.equal(init.method, 'GET');
        paths.push(path);
        if (path === '/portfolio/accounts') return Response.json(accounts);
        if (path === '/iserver/accounts') return Response.json(++reads === 1 ? before : after);
        if (path.endsWith('/summary')) return Response.json({ accountcode: { value: accountId } });
        if (path.endsWith('/ledger'))
          return Response.json({ USD: { acctcode: accountId, cashbalance: '650.00' } });
        if (path.includes('/positions/'))
          return Response.json(pages[Number(path.split('/').at(-1))] ?? []);
        if (path === '/iserver/account/orders') return Response.json({ orders, snapshot: true });
        if (path === '/iserver/account/trades') return Response.json(trades);
        assert.fail(path);
      },
    },
  );
  const read = async () => {
    const raw = await providers.request('broker.snapshot', { accountId });
    const activity = accountActivity(
      { ...raw, accountId, id: 'read-1', revision: 1, immutable: true },
      readActivity,
      { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
      Date.now(),
    );
    return { raw, activity };
  };
  return { read, paths };
}
test('IBKR keeps the requested cash and positions without querying the active account of a different selection', async () => {
  const f = source({ before: { ...initial, selectedAccount: 'DU2' } });
  const { activity } = await f.read();
  assert.equal(activity.environment, 'UNKNOWN');
  assert.equal(activity.positions[0].quantity, '0.5');
  assert.equal(activity.cash[0].cash, '650.00');
  assert.deepEqual(
    f.paths.filter((p) => p.startsWith('/iserver/account/')),
    [],
  );
  assert.equal(activity.coverage.orders, 'UNAVAILABLE');
  assert.equal(activity.coverage.executions, 'UNAVAILABLE');
  assert.deepEqual(activity.orders, []);
  assert.deepEqual(activity.executions, []);
  assert.equal(activity.tradingAuthority, false);
});
test('IBKR selected read rechecks the account and PAPER flag after activity before returning', async () => {
  for (const after of [
    { ...initial, selectedAccount: 'DU2' },
    { ...initial, isPaper: false },
    { ...initial, accounts: ['DU1', 'DU1'] },
  ]) {
    const f = source({ after });
    await assert.rejects(f.read(), { code: 'IBKR_SESSION_CHANGED' });
    assert.equal(f.paths.at(-1), '/iserver/accounts');
    assert.equal(f.paths.filter((x) => x.endsWith('/trades')).length, 1);
  }
});
test('IBKR rejects conflicting owners even when a recognized account or a nested original appears first', async () => {
  for (const accounts of [
    [{ id: accountId, accountCode: 'DU2' }],
    [{ accountId, acctId: 'DU2' }],
  ]) {
    await assert.rejects(source({ accounts }).read(), { code: 'UPSTREAM_SCHEMA' });
  }
  const { activity } = await source({
    orders: [{ ...validOrder, order_clearing_account: 'DU2' }],
    trades: [{ ...validTrade, accountId: 'DU2' }],
  }).read();
  assert.equal(activity.coverage.orders, 'UNAVAILABLE');
  assert.equal(activity.coverage.executions, 'UNAVAILABLE');
  assert.equal(activity.cash.length, 1);
  for (const key of ['positions', 'orders', 'executions']) {
    const s = syntheticActivity();
    s.data[key] = [{ accountId, raw: { acctId: 'DU2' } }];
    assert.throws(
      () =>
        accountActivity(
          s,
          readActivity,
          { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
          observedTime,
        ),
      { code: 'ACCOUNT_MISMATCH' },
    );
  }
});
test('IBKR rejects overlapping position pages and overfull pages without counting duplicate holdings', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ ...holding, conid: i + 1 }));
  for (const pages of [
    [first, [{ ...holding, conid: '34' }]],
    [[...first, { ...holding, conid: 101 }]],
    [[holding, holding]],
    [[holding, { ...holding, conid: '034' }]],
    [[{ ...holding, conid: [34] }]],
    [[{ ...holding, conid: 0 }]],
    [[{ ...holding, instrumentId: '35' }]],
  ]) {
    await assert.rejects(source({ pages }).read(), { code: 'UPSTREAM_SCHEMA' });
  }
  const { activity } = await source({ pages: [first, [{ ...holding, conid: 101 }]] }).read();
  assert.equal(activity.positions.length, 101);
  assert.equal(activity.coverage.positions, 'REPORTED_COMPLETE');
  assert.equal(activity.orders[0].currency, 'USD');
  assert.equal(activity.orders[0].quantity, '2');
  assert.equal(activity.executions[0].quantity, '0.5');
  assert.equal(activity.executionPolicy, 'READ_ONLY');
});
test('IBKR full gateway page warns even with one owned row and keeps only its own order', async () => {
  const others = Array.from({ length: 999 }, (_, i) => ({ acct: 'DU2', orderId: 1000 + i }));
  const { activity, raw } = await source({ orders: [validOrder, ...others] }).read();
  assert.ok(raw.missing.includes('orders_truncated'));
  assert.ok(activity.warnings.includes('orders_truncated'));
  assert.equal(activity.orders.length, 1);
  assert.equal(activity.orders[0].orderId, '3');
  assert.ok(!JSON.stringify(activity).includes('DU2'));
  assert.ok(
    !(await source({ orders: [validOrder, ...others.slice(1)] }).read()).raw.missing.includes(
      'orders_truncated',
    ),
  );
});

test('IBKR activity accepts a broker-reported clearing owner for orders only and rejects conflicting amounts or aliases', async () => {
  const { acct: ignored, ...unbound } = validOrder;
  assert.equal(ignored, accountId);
  const [{ activity }, { activity: bad }] = await Promise.all([
    source({ orders: [{ ...unbound, order_clearing_account: accountId }] }).read(),
    source({
      orders: [{ ...validOrder, currency: 'CAD' }],
      trades: [{ ...validTrade, executionId: 'another-id' }],
    }).read(),
  ]);
  assert.equal(activity.orders.length, 1);
  assert.equal(activity.orders[0].currency, 'USD');
  assert.equal(bad.coverage.orders, 'UNAVAILABLE');
  assert.equal(bad.coverage.executions, 'UNAVAILABLE');
  assert.equal(bad.positions.length, 1);
});

test('IBKR: a single local permission does not prove that the actual gateway has a single account', async () => {
  const one = [accountId];
  const many = [{ id: accountId }, { id: 'DU2' }];
  const single = { ...initial, accounts: one };
  await Promise.all(
    [
      { accounts: many, before: single, after: { ...single, isPaper: false } },
      {
        accounts: [{ id: accountId }],
        before: initial,
        after: { ...initial, selectedAccount: 'DU2' },
      },
      { accounts: many, before: initial, after: {} },
    ].map(async (input) => {
      const f = source({ ...input, allowed: one });
      await assert.rejects(f.read(), { code: 'IBKR_SESSION_CHANGED' });
      assert.equal(f.paths.filter((path) => path === '/iserver/accounts').length, 2);
      assert.equal(f.paths.filter((path) => path.endsWith('/trades')).length, 1);
    }),
  );
});

test('IBKR: an unverified multi-account gateway supplies scoped cash and positions without requesting account-wide activity', async () => {
  const allowed = [accountId];
  const cases = [
    { accounts: [{ id: accountId }, { id: 'DU2' }], before: {} },
    { accounts: [{ id: accountId }, { id: 'DU2' }], before: [{ id: accountId }, { id: 'DU2' }] },
    { before: { ...initial, selectedAccount: null } },
    { before: { ...initial, selectedAccount: 'DU2' } },
  ];
  await Promise.all(
    cases.map(async (options) => {
      const f = source({ allowed, ...options });
      const { activity } = await f.read();
      assert.equal(activity.cash[0].cash, '650.00');
      assert.equal(activity.positions[0].quantity, '0.5');
      assert.equal(activity.environment, 'UNKNOWN');
      assert.equal(activity.coverage.orders, 'UNAVAILABLE');
      assert.equal(activity.coverage.executions, 'UNAVAILABLE');
      assert.ok(activity.warnings.includes('orders_and_fills_not_requested'));
      assert.deepEqual(
        f.paths.filter((path) => path.startsWith('/iserver/account/')),
        [],
      );
      assert.equal(f.paths.filter((path) => path === '/iserver/accounts').length, 1);
    }),
  );
});

test('IBKR: equivalent execution aliases preserve the original size and conflicting aliases invalidate only the execution section', async () => {
  const alias = {
    ...validTrade,
    order_ref: 'client-A',
    orderId: 12,
    executionId: validTrade.execution_id,
    quantity: '0.50000',
    totalSize: '2',
    conidEx: '34',
    instrumentId: '34',
    clientOrderId: 'client-A',
    order_id: '12',
  };
  const before = { ...initial, accounts: [accountId] };
  const read = (patch) =>
    source({ allowed: [accountId], before, trades: [{ ...alias, ...patch }] });
  await Promise.all(
    [
      {},
      { quantity: '0.500001' },
      { conidEx: '35' },
      { instrumentId: '99' },
      { order_id: '13' },
      { clientOrderId: 'other' },
      { cOID: 'other' },
      { local_order_id: 'other' },
    ].map(async (patch) => {
      const f = read(patch);
      const { activity } = await f.read();
      assert.equal(f.paths.filter((path) => path === '/iserver/accounts').length, 2);
      assert.equal(activity.orders.length, 1);
      assert.equal(activity.cash.length, 1);
      if (Object.keys(patch).length === 0) {
        assert.equal(activity.executions[0].quantity, '0.5');
        assert.equal(activity.executions[0].orderRef, 'client-A');
      } else {
        assert.equal(activity.coverage.executions, 'UNAVAILABLE', JSON.stringify(patch));
        assert.deepEqual(activity.executions, []);
        assert.ok(activity.warnings.includes('executions_unavailable:UPSTREAM_SCHEMA'));
      }
    }),
  );
});

test('IBKR: legacy fixed snapshots cannot expose a foreign activity row without stored session metadata', () => {
  for (const [section, row] of [
    ['orders', { accountId, order_clearing_account: 'DU2', orderId: '312' }],
    ['executions', { accountId, executionId: 'old', raw: { account: 'DU2' } }],
    ['positions', { accountId, quantity: '2', raw: { acctId: 'DU2' } }],
  ]) {
    const s = syntheticActivity();
    delete s.data.brokerSession;
    s.data[section] = [row];
    assert.throws(
      () =>
        accountActivity(
          s,
          { ...readActivity, snapshotId: s.id },
          { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
          observedTime,
        ),
      { code: 'ACCOUNT_MISMATCH' },
    );
  }
});

test('IBKR: fixed activity does not silently choose one inconsistent value or modify historical evidence', () => {
  const s = syntheticActivity();
  s.data.orders = [{ ...validOrder, filled: 2 }];
  s.data.executions = [{ accountId, quantity: '2', raw: { account: accountId, size: '3' } }];
  const original = structuredClone(s);
  const r = accountActivity(
    s,
    { ...readActivity, snapshotId: s.id },
    { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
    observedTime,
  );
  assert.equal(r.coverage.orders, 'UNAVAILABLE');
  assert.equal(r.coverage.executions, 'UNAVAILABLE');
  assert.deepEqual(r.orders, []);
  assert.deepEqual(r.executions, []);
  assert.equal(r.cash.length, 1);
  assert.deepEqual(s, original);
});

test('IBKR: an incomplete selection for another account cannot fall back to single-account activity', async () => {
  for (const before of [
    { accounts: ['DU2'], selectedAccount: 'DU2' },
    { accounts: ['DU2'] },
    { accounts: [accountId], selectedAccount: 'DU2', isPaper: true },
  ]) {
    const f = source({ allowed: [accountId], before });
    const { activity } = await f.read();
    assert.equal(activity.positions[0].quantity, '0.5');
    assert.equal(activity.coverage.orders, 'UNAVAILABLE');
    assert.equal(activity.coverage.executions, 'UNAVAILABLE');
    assert.deepEqual(
      f.paths.filter((path) => path.startsWith('/iserver/account/')),
      [],
    );
  }
});

test('IBKR: clearing ownership on its own attributes an order, never an execution', async () => {
  const f = source({
    allowed: [accountId],
    before: { ...initial, accounts: [accountId] },
    trades: [validTrade, { order_clearing_account: accountId, execution_id: 'unowned', size: '4' }],
  });
  const { activity, raw } = await f.read();
  assert.equal(raw.data.executions.length, 1);
  assert.equal(activity.executions[0].executionId, validTrade.execution_id);
  assert.ok(activity.warnings.includes('unattributed_executions_excluded'));
  assert.ok(!JSON.stringify(activity).includes('unowned'));
});

test('IBKR: a fixed execution keeps exact amounts and rejects opposing side or price in the original trade', () => {
  const s = syntheticActivity();
  const entry = {
    accountId,
    quantity: '0.5000000000001',
    side: 'BUY',
    price: '34.253',
    currency: 'USD',
    raw: {
      account: accountId,
      size: '0.50000000000010',
      side: 'B',
      price: '34.2530',
      currency: 'USD',
    },
  };
  const project = (patch) => {
    s.data.executions = [{ ...entry, raw: { ...entry.raw, ...patch } }];
    return accountActivity(
      s,
      { ...readActivity, snapshotId: s.id },
      { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
      observedTime,
    );
  };
  assert.equal(project({}).executions[0]?.quantity, entry.quantity);
  for (const patch of [
    { side: 'SLD' },
    { price: '34.254' },
    { currency: 'CAD' },
    { size: '0.500000000000109' },
  ]) {
    const result = project(patch);
    assert.equal(result.coverage.executions, 'UNAVAILABLE');
    assert.deepEqual(result.executions, []);
  }
});

test('a gateway with one account also discards a snapshot if the account or environment changed during the read', async () => {
  const before = { ...initial, accounts: [accountId] };
  for (const after of [
    { ...before, isPaper: false },
    { ...before, accounts: ['DU2'], selectedAccount: 'DU2' },
    { ...before, accounts: [accountId, 'DU2'] },
    {},
  ]) {
    const f = source({ allowed: [accountId], before, after });
    await assert.rejects(f.read(), { code: 'IBKR_SESSION_CHANGED' });
  }
});

test('duplicate or corrected activities cannot be counted as independent orders or fills', async () => {
  for (const execution_id of [validTrade.execution_id, 'abc.123.56.02']) {
    const { activity, raw } = await source({
      orders: [validOrder, { ...validOrder, orderId: '3' }],
      trades: [validTrade, { ...validTrade, execution_id }],
    }).read();
    assert.equal(raw.data.orders, null);
    assert.equal(raw.data.executions, null);
    assert.equal(activity.coverage.orders, 'UNAVAILABLE');
    assert.equal(activity.coverage.executions, 'UNAVAILABLE');
    assert.equal(activity.positions.length, 1);
    assert.equal(activity.cash.length, 1);
  }
});
