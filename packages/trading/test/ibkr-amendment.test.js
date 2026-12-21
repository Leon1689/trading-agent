import test from 'node:test';
import assert from 'node:assert/strict';
import { IbkrPaperGateway } from '../../infrastructure/src/ibkr-paper-gateway.ts';
import { ibkrExecutionConfig } from '../../application/src/deployment-config.ts';
import { paperConfig, proposal } from './paper-amendment-fixture.js';
const config = paperConfig().execution.ibkr;
const terms = {
  fields: proposal,
  clientOrderId: 'private-identifier',
  brokerOrderId: '901',
  targetLimit: '99.99',
};
const modify = '/iserver/account/DU1/order/901';
const account = '/iserver/accounts';
const book = '/iserver/account/orders';
const status = '/iserver/account/order/status/901';
const estimate = '/iserver/account/DU1/orders/whatif';
function protocol(settings = config) {
  const calls = [];
  const live = {
    orderId: 901,
    order_ref: terms.clientOrderId,
    conid: 1001,
    side: 'BUY',
    secType: 'STK',
    ticker: 'TEST',
    account: 'DU1',
    acct: 'DU1',
    cashCcy: 'USD',
    orderType: 'Limit',
    origOrderType: 'LMT',
    timeInForce: 'DAY',
    totalSize: 3,
    filledQuantity: '0.0',
    remainingQuantity: '3.0',
    price: 100,
    status: 'Submitted',
    outsideRTH: false,
  };
  const detail = {
    order_id: 901,
    account: 'DU1',
    conid: 1001,
    symbol: 'TEST',
    order_type: 'LMT',
    side: 'B',
    sec_type: 'STK',
    currency: 'USD',
    order_status: 'Submitted',
    order_not_editable: false,
    size: '3.0',
    cum_fill: '0.0',
    total_size: '3.0',
    tif: 'DAY',
    editable_fields: 'price,quantity',
  };
  const data = {
    [account]: { accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true },
    [book]: { snapshot: true, orders: [live] },
    [status]: detail,
    '/iserver/contract/1001/info-and-rules': {
      con_id: 1001,
      symbol: 'TEST',
      currency: 'USD',
      instrument_type: 'STK',
    },
    '/portfolio/accounts': [{ accountId: 'DU1' }],
    '/portfolio/DU1/positions/0': [],
    '/iserver/marketdata/snapshot': [{ conid: 1001 }],
    [estimate]: { amount: { commission: '0.951', currency: 'USD' }, warn: 'Test calculation' },
    [modify]: [{ order_id: '901', order_status: 'Submitted' }],
  };
  const state = { blank: false };
  const gateway = new IbkrPaperGateway(settings, {
    pacing: false,
    fetchImpl: async (url, init) => {
      const path = url.pathname.slice('/v1/api'.length);
      assert.equal(url.origin, 'http://127.0.0.1:59999');
      const row = {
        path,
        method: init.method,
        query: Object.fromEntries(url.searchParams),
        body: init.body ? JSON.parse(init.body) : null,
      };
      calls.push(row);
      assert.equal(init.redirect, 'error');
      assert(path in data, path);
      if (state.blank && path === book && row.query.force === 'true')
        return Response.json({ orders: [] });
      if (state.drop && path === modify) throw Error('Synthetic interruption');
      return Response.json(data[path]);
    },
  });
  return { gateway, calls, live, detail, data, state };
}
test('a separate opt-in subset is required and all transport writes are restricted to a single defined order', async () => {
  const original = { ...config };
  delete original.amendmentAccountIds;
  assert.deepEqual(ibkrExecutionConfig(original), original);
  for (const amendmentAccountIds of [['DU1', 'DU1'], ['U1'], ['DU999'], ['DU1/..'], [1], true])
    assert.throws(() => ibkrExecutionConfig({ ...original, amendmentAccountIds }), {
      code: 'INVALID_CONFIG',
    });
  for (const mode of [original, { ...original, amendmentAccountIds: [] }]) {
    const f = protocol(mode);
    await assert.rejects(f.gateway.modifyPrice(terms), { code: 'AMENDMENT_DISABLED' });
    await assert.rejects(f.gateway.inspectAmendment(terms));
    await assert.rejects(
      f.gateway.request('POST', modify, { body: f.gateway.payload(proposal, terms.clientOrderId) }),
    );
    await assert.rejects(f.gateway.request('GET', status));
    assert.equal(f.calls.length, 0);
  }
  const f = protocol();
  assert(Object.isFrozen(f.gateway.config.amendmentAccountIds));
  const body = f.gateway.payload(proposal, terms.clientOrderId);
  for (const path of [
    '/iserver/account/U1/order/901',
    modify + '/..',
    modify + '?live=1',
    modify.replace('901', '0'),
    modify.replace('DU1', 'DU2'),
  ])
    await assert.rejects(f.gateway.request('POST', path, { body }));
  for (const patch of [
    { acctId: 'DU2' },
    { isCcyConv: true },
    { outsideRTH: true },
    { secType: '1001:OPT' },
    { price: 1.00001 },
    { price: 0 },
    { orderType: 'MKT' },
    { orders: [body] },
  ])
    await assert.rejects(f.gateway.request('POST', modify, { body: { ...body, ...patch } }));
  assert.equal(f.calls.length, 0);
});
test('the amendment protocol reads the selected session, contract and position, prices a what-if and sends the original fields with only limit price changed', async () => {
  const f = protocol();
  f.state.blank = true;
  const quote = await f.gateway.estimateAmendment(terms, 'new-whatif');
  assert.equal(f.calls.at(-2).path, '/iserver/marketdata/snapshot');
  assert.equal(f.calls.at(-1).path, estimate);
  assert.equal(quote.feeMinor, '96');
  assert.equal(quote.position, 0);
  assert.equal(quote.warning, 'Test calculation');
  const checked = await f.gateway.inspectAmendment(terms);
  assert.equal(checked.limitPrice, '100');
  assert.equal(checked.editable, true);
  assert.deepEqual(
    f.calls.filter((x) => x.path === book).map((x) => x.query.force),
    ['true', 'false'],
  );
  assert.equal(f.calls.filter((x) => x.path === modify).length, 0);
  assert.equal(f.calls.find((x) => x.path === estimate).body.orders[0].cOID, 'new-whatif');
  await f.gateway.modifyPrice(terms);
  assert.deepEqual(
    f.calls.slice(-2).map((x) => [x.method, x.path]),
    [
      ['GET', account],
      ['POST', modify],
    ],
  );
  const payload = f.calls.at(-1).body;
  assert.deepEqual(payload, { ...f.gateway.payload(proposal, terms.clientOrderId), price: 99.99 });
  assert(!('orders' in payload));
  assert.equal(f.calls.filter((x) => x.path.endsWith('/orders') && x.method === 'POST').length, 0);
});
test('ambiguous book, missing machine-readable price, wrong identity, inactive or non-editable sources cannot authorize modification', async () => {
  for (const patch of [
    { acct: 'DU2' },
    { account: 'DU2' },
    { orderId: '0901' },
    { order_ref: 'mismatch' },
    { conid: '1002' },
    { conidex: '1002' },
    { side: 'SELL' },
    { secType: 'OPT' },
    { cashCcy: 'CAD' },
    { orderType: 'Market' },
    { origOrderType: 'STP' },
    { timeInForce: 'GTC' },
    { ticker: 'BAD' },
    { price: undefined, orderDesc: 'Buy 3 @ 100', avgPrice: '100' },
    { price: '1e2' },
    { limitPrice: '99.99' },
    { outsideRTH: true },
    { parentId: 777 },
    { ocaGroup: 'named' },
    { totalSize: 4 },
    { filledQuantity: 0.125 },
    { remainingQuantity: 2 },
    { status: 'Filled' },
  ]) {
    const f = protocol();
    Object.assign(f.live, patch);
    await assert.rejects(f.gateway.inspectAmendment(terms), { code: 'AMENDMENT_OBSERVATION' });
    assert(!f.calls.some((x) => x.method === 'POST'));
  }
  for (const patch of [
    { order_not_editable: true },
    { editable_fields: 'quantity' },
    { deactivate_order: true },
  ]) {
    const f = protocol();
    Object.assign(f.detail, patch);
    assert.equal((await f.gateway.inspectAmendment(terms)).editable, false);
  }
  for (const patch of [
    { order_id: 902 },
    { cum_fill: 1 },
    { side: 'S' },
    { account: 'U1' },
    { currency: 'JPY' },
    { tif: 'GTC' },
    { limit_price: 98.99 },
    { order_status: 'Filled' },
    { size: 0 },
    { order_not_editable: undefined },
  ]) {
    const f = protocol();
    Object.assign(f.detail, patch);
    await assert.rejects(f.gateway.inspectAmendment(terms), { code: 'AMENDMENT_OBSERVATION' });
  }
  for (const patch of [
    {},
    { order_ref: 'another', orderId: 902 },
    { orderId: 902, conid: 1002 },
    { order_ref: 'another', orderId: 902, conid: 1002, acct: 'DU2' },
  ]) {
    const f = protocol();
    f.data[book].orders.push({ ...f.live, ...patch });
    await assert.rejects(f.gateway.inspectAmendment(terms));
  }
  const f = protocol();
  f.data[book].snapshot = false;
  await assert.rejects(f.gateway.inspectAmendment(terms));
});
test('IBKR: ambiguous identities or amounts on either observation cannot support a price change', async () => {
  for (const [source, patches] of [
    [
      'live',
      [
        { acctId: 'DU2' },
        { order_id: '902' },
        { orderRef: 'another' },
        { conidEx: '999' },
        { quantity: '30' },
        { filled: '0.000001' },
        { order_status: 'Cancelled' },
        { symbol: 'OTHER' },
      ],
    ],
    [
      'detail',
      [
        { acctId: 'DU2' },
        { orderId: '902' },
        { order_clearing_account: 'DU2' },
        { limitPrice: '101.00' },
        { timeInForce: 'GTC' },
        { orderType: 'Market' },
        { order_ref: 'another' },
        { ticker: 'OTHER' },
        { conidex: '888' },
        { totalSize: 30 },
        { filledQuantity: '0.000001' },
        { remainingQuantity: 0 },
        { status: 'Cancelled' },
      ],
    ],
  ]) {
    for (const patch of patches) {
      const f = protocol();
      Object.assign(f[source], patch);
      await assert.rejects(
        f.gateway.inspectAmendment(terms),
        { code: 'AMENDMENT_OBSERVATION' },
        JSON.stringify(patch),
      );
      assert.ok(f.calls.every((x) => x.method === 'GET'));
    }
  }
  const f = protocol();
  Object.assign(f.live, {
    order_id: '901',
    conidex: '1001',
    quantity: '3.000000',
    order_ccp_status: 'PreSubmitted',
  });
  Object.assign(f.detail, {
    orderId: 901,
    orderRef: terms.clientOrderId,
    cum_fill: '0.0',
    filledQuantity: 0,
    totalSize: '3',
    remainingQuantity: '3.00',
  });
  assert.equal((await f.gateway.inspectAmendment(terms)).editable, true);
});
test('paper session and position controls run before any amendment write and transport does not retry', async () => {
  for (const patch of [
    { isPaper: false },
    { selectedAccount: 'DU2' },
    { accounts: ['DU1', 'DU1'] },
    { accounts: ['DU2'] },
  ]) {
    const f = protocol();
    Object.assign(f.data[account], patch);
    await assert.rejects(f.gateway.modifyPrice(terms));
    assert.deepEqual(
      f.calls.map((x) => x.method),
      ['GET'],
    );
  }
  const f = protocol();
  f.data['/portfolio/DU1/positions/0'] = [{ acctId: 'DU1', conid: 1001, position: -1 }];
  await assert.rejects(f.gateway.estimateAmendment(terms, 'preview'), {
    code: 'AMENDMENT_POSITION',
  });
  assert(!f.calls.some((x) => x.method === 'POST'));
  f.data['/portfolio/DU1/positions/0'] = [];
  f.data[estimate].amount.currency = 'EUR';
  await assert.rejects(f.gateway.estimateAmendment(terms, 'preview'), { code: 'AMENDMENT_FEES' });
  f.state.drop = true;
  await assert.rejects(f.gateway.modifyPrice(terms), { code: 'IBKR_TRANSPORT' });
  assert.equal(f.calls.filter((x) => x.path === modify).length, 1);
});

test('the synchronous dispatch check runs after session checks before both transport writes', async () => {
  const f = protocol();
  let guards = 0;
  const block = () => {
    guards += 1;
    assert.equal(f.calls.at(-1).path, account);
    throw Error('stopped before dispatch');
  };
  await assert.rejects(f.gateway.modifyPrice(terms, undefined, block), /stopped before dispatch/);
  await assert.rejects(
    f.gateway.reply('answer', true, undefined, block),
    /stopped before dispatch/,
  );
  assert.equal(guards, 2);
  assert.equal(f.calls.filter((row) => row.method === 'POST').length, 0);
});

test('IBKR: a matching detail can supply a structured limit and nullable UI fields without reusing execution prices', async () => {
  const f = protocol();
  delete f.live.price;
  f.live.avgPrice = '90';
  f.detail.limit_price = '100.00';
  f.detail.editable_fields = null;
  const row = await f.gateway.inspectAmendment(terms);
  assert.equal(row.limitPrice, '100.00');
  assert.equal(row.editable, true);
  f.detail.order_not_editable = true;
  assert.equal((await f.gateway.inspectAmendment(terms)).editable, false);
  f.detail.order_not_editable = false;
  delete f.detail.limit_price;
  await assert.rejects(f.gateway.inspectAmendment(terms), { code: 'AMENDMENT_OBSERVATION' });
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});
test('IBKR: a conflicting live price or unrelated status detail cannot supply the original limit', async () => {
  const f = protocol();
  f.detail.limit_price = '99.99';
  await assert.rejects(f.gateway.inspectAmendment(terms), { code: 'AMENDMENT_OBSERVATION' });
  delete f.live.price;
  f.detail.order_id = 902;
  await assert.rejects(f.gateway.inspectAmendment(terms), { code: 'AMENDMENT_OBSERVATION' });
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});
