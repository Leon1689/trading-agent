import test from 'node:test';
import assert from 'node:assert/strict';
import { IbkrPaperGateway } from '../ibkr-execution.js';
import { IbkrPaperTransport } from '../../infrastructure/src/ibkr-paper-transport.ts';
const config = {
  baseUrl: 'http://127.0.0.1:59999/v1/api',
  environment: 'PAPER',
  accountIds: ['DU1'],
};
const order = {
  accountId: 'DU1',
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 2,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 265598,
};
const session = { accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true };
test('PAPER execution and monitor reads both reject duplicate or malformed session identities before preview', async () => {
  for (const accounts of [
    ['DU1', 'DU1'],
    ['DU1', ''],
    ['DU1', 'bad account'],
    ['DU1', 'DU1.1'],
  ]) {
    const f = fixture({ '/iserver/accounts': () => Response.json({ ...session, accounts }) });
    await assert.rejects(f.gateway.preview(order, 'local'), { code: 'IBKR_SCHEMA' });
    assert.deepEqual(
      f.calls.map((row) => row.path),
      ['/iserver/accounts'],
    );
  }
});
function fixture(overrides = {}, settings = config) {
  const calls = [];
  const gateway = new IbkrPaperGateway(settings, {
    pacing: false,
    fetchImpl: async (url, init) => {
      const path = url.pathname.replace('/v1/api', '');
      calls.push({ path, method: init.method, body: init.body, redirect: init.redirect });
      if (overrides[path]) return overrides[path](url, init);
      const values = {
        '/iserver/accounts': session,
        '/portfolio/accounts': [{ accountId: 'DU1' }],
        '/portfolio/DU1/positions/0': [],
        '/iserver/account/orders': { orders: [], snapshot: true },
        '/iserver/contract/265598/info-and-rules': {
          con_id: 265598,
          symbol: 'AAPL',
          currency: 'USD',
          instrument_type: 'STK',
          local_symbol: 'AAPL',
        },
        '/iserver/marketdata/snapshot': [{ conid: 265598, 31: '100', 84: '99', 86: '101' }],
        '/iserver/account/DU1/orders/whatif': { amount: { amount: '200 USD' } },
        '/iserver/account/DU1/orders': [{ order_id: '101', order_status: 'Submitted' }],
        '/iserver/reply/fixture': [{ order_id: '101', order_status: 'Submitted' }],
        '/iserver/account/DU1/order/101': { msg: 'Request was submitted' },
      };
      assert.ok(Object.hasOwn(values, path), path);
      return Response.json(values[path]);
    },
  });
  return { gateway, calls };
}
test('typed gateway preserves preview, exact payload and fixed endpoints; native/model authority is absent', async () => {
  const f = fixture();
  const preview = await f.gateway.preview(order, 'local-fixture-1');
  assert.equal(preview.session.isPaper, true);
  assert.equal(preview.instrument.conid, order.conid);
  assert.equal(preview.quote[0].conid, order.conid);
  assert.equal(preview.position.atomic, false);
  assert.equal(f.calls.filter((x) => x.method === 'POST').length, 1);
  assert.ok(f.calls.every((x) => x.redirect === 'error'));
  assert.deepEqual(JSON.parse(f.calls.at(-1).body), {
    orders: [
      {
        acctId: 'DU1',
        conid: 265598,
        secType: '265598:STK',
        cOID: 'local-fixture-1',
        orderType: 'LMT',
        side: 'BUY',
        tif: 'DAY',
        quantity: 2,
        price: 100,
        outsideRTH: false,
      },
    ],
  });
  assert.throws(() => {
    f.gateway.config.baseUrl = 'http://remote.test';
  }, TypeError);
  assert.throws(() => f.gateway.config.accountIds.push('DU2'), TypeError);
});
test('malformed order, option query, method/path or non-whitelisted account cannot issue any request', async () => {
  const f = fixture();
  await assert.rejects(f.gateway.preview({ ...order, quantity: NaN }, 'local'), {
    code: 'INVALID_ORDER',
  });
  await assert.rejects(f.gateway.preview({ ...order, confirm: true }, 'local'), {
    code: 'INVALID_ORDER',
  });
  await assert.rejects(f.gateway.options({ symbol: 'AAPL', underlyingConid: 1, month: 'BAD26' }), {
    code: 'INVALID_CONTRACT',
  });
  assert.throws(() => f.gateway.submit({ ...order, accountId: 'LIVE1' }, 'local'), {
    code: 'INVALID_ORDER',
  });
  assert.throws(() => f.gateway.reply('fixture', 'yes'), { code: 'IBKR_SCHEMA' });
  for (const [method, path, options] of [
    ['POST', '/iserver/auth/ssodh/init', {}],
    ['GET', '/../secret', {}],
    ['GET', '/iserver/account/orders', { query: { url: 'https://external.test' } }],
    ['DELETE', '/iserver/account/DU2/order/1', {}],
    ['PUT', '/iserver/accounts', {}],
    ['POST', '/iserver/reply/fixture', { body: { confirmed: true, suppress: true } }],
  ])
    await assert.rejects(f.gateway.request(method, path, options));
  assert.equal(f.calls.length, 0);
});
test('incorrect quote identity and schema fail before what-if; malformed session remains fail closed', async () => {
  for (const quote of [[{ conid: 999, 31: '100' }], [{ conid: 265598, 31: { price: 100 } }], []]) {
    const f = fixture({ '/iserver/marketdata/snapshot': () => Response.json(quote) });
    await assert.rejects(f.gateway.preview(order, 'local'));
    assert.equal(f.calls.filter((x) => x.method === 'POST').length, 0);
  }
  const f = fixture({ '/iserver/accounts': () => Response.json({ ...session, isPaper: 'true' }) });
  await assert.rejects(f.gateway.session('DU1'), { code: 'IBKR_SCHEMA' });
  assert.equal(f.calls.length, 1);
});
test('POST uncertainty never retries and releases queue; cancel and warning replies remain distinct explicit writes', async () => {
  let count = 0;
  const f = fixture({
    '/iserver/account/DU1/orders': () => {
      count++;
      throw new Error('private provider diagnostics');
    },
  });
  await assert.rejects(
    f.gateway.submit(order, 'local'),
    (e) => e.code === 'IBKR_TRANSPORT' && !e.message.includes('private'),
  );
  assert.equal(count, 1);
  await f.gateway.session('DU1');
  await f.gateway.cancel('DU1', '101');
  await f.gateway.reply('fixture', false);
  assert.deepEqual(
    f.calls.map((x) => x.method),
    ['POST', 'GET', 'DELETE', 'POST'],
  );
  assert.equal(JSON.parse(f.calls.at(-1).body).confirmed, false);
});
test('stream abort, oversized response and nonfinite JSON are bounded, cancelled and do not retry', async () => {
  let cancelled = false;
  let calls = 0;
  const controller = new AbortController();
  const transport = new IbkrPaperTransport(config, {
    pacing: false,
    fetchImpl: async () => {
      calls++;
      return new Response(
        new ReadableStream({
          start() {
            setTimeout(() => controller.abort(), 10);
          },
          cancel() {
            cancelled = true;
          },
        }),
      );
    },
  });
  await assert.rejects(
    transport.request('GET', '/iserver/accounts', { signal: controller.signal }),
    { code: 'IBKR_TRANSPORT' },
  );
  assert.equal(calls, 1);
  assert.equal(cancelled, true);
  for (const [body, code] of [
    ['1e999', 'IBKR_SCHEMA'],
    ['x'.repeat(2 * 1024 * 1024 + 1), 'IBKR_RESPONSE_LIMIT'],
    ['{', 'IBKR_SCHEMA'],
  ]) {
    let n = 0;
    const g = new IbkrPaperGateway(config, {
      pacing: false,
      fetchImpl: async () => {
        n++;
        return new Response(body);
      },
    });
    await assert.rejects(g.session('DU1'), { code });
    assert.equal(n, 1);
  }
});
test('invalid streamed POST response keeps uncertainty explicit and does not send again', async () => {
  const f = fixture({ '/iserver/account/DU1/orders': () => new Response('{"order_id":') });
  await assert.rejects(f.gateway.submit(order, 'local'), { code: 'IBKR_SCHEMA' });
  assert.equal(f.calls.length, 1);
});

const book = '/iserver/account/orders';
const openOrder = {
  account: 'DU1',
  acct: 'DU1',
  orderId: 101,
  order_ref: 'test-01',
  conid: 265598,
  side: 'BUY',
  totalSize: 2,
  filledQuantity: 0,
  remainingQuantity: 2,
  status: 'PreSubmitted',
};
test('IBKR: a forced empty order cache is read once without forcing before reporting a missing order', async () => {
  const flags = [];
  const f = fixture({
    [book]: (url) => {
      const force = url.searchParams.get('force');
      flags.push(force);
      return Response.json(
        force === 'true' ? { orders: [], snapshot: true } : { orders: [openOrder], snapshot: true },
      );
    },
  });
  const receipt = await f.gateway.find(order, 'test-01', '101');
  assert.equal(receipt?.status, 'PreSubmitted');
  assert.equal(receipt.snapshot, true);
  assert.deepEqual(flags, ['true', 'false']);
  assert.ok(f.calls.every((v) => v.method === 'GET'));
});
test('IBKR: a working order in the second snapshot blocks a conflicting preview', async () => {
  const f = fixture({
    [book]: (url) =>
      Response.json(
        url.searchParams.get('force') === 'true'
          ? { orders: [], snapshot: true }
          : { orders: [openOrder], snapshot: true },
      ),
  });
  await assert.rejects(f.gateway.preview(order, 'test-02'), { code: 'POSITION_ORDER_CONFLICT' });
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});
test('IBKR: two empty snapshots stay unresolved without retrying a write or declaring cancellation', async () => {
  const f = fixture();
  assert.equal(await f.gateway.find(order, 'test-01', '101'), null);
  assert.equal(f.calls.filter((x) => x.path === book).length, 2);
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});
test('IBKR: order lookups reject conflicting account aliases, local references and recycled identifiers', async () => {
  for (const rows of [
    [{ ...openOrder, acct: 'DU2' }],
    [{ ...openOrder, order_ref: 'another-ref' }],
    [{ ...openOrder, orderId: 102 }],
    [openOrder, { ...openOrder, orderId: 102 }],
    [{ ...openOrder, orderId: '101', totalSize: '2.0000000000000001' }],
  ]) {
    const f = fixture({ [book]: () => Response.json({ orders: rows, snapshot: true }) });
    await assert.rejects(f.gateway.find(order, 'test-01', '101'), { code: 'IBKR_RECONCILIATION' });
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
});
test('IBKR: an unconfirmed empty snapshot cannot clear a prior order conflict', async () => {
  const f = fixture({ [book]: () => Response.json({ orders: [], snapshot: false }) });
  await assert.rejects(f.gateway.preview(order, 'test-02'), { code: 'IBKR_POSITION_UNAVAILABLE' });
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});

const inactiveDetailPath = '/iserver/account/order/status/101';
const inactiveRow = { ...openOrder, status: 'Inactive', timeInForce: 'CLOSE' };
test('IBKR: contradictory original order aliases cannot certify a zero-fill cancellation', async () => {
  for (const patch of [
    { acctId: 'DU2' },
    { accountCode: 'DU2' },
    { acctcode: 'DU2' },
    { orderType: 'Market' },
    { timeInForce: 'DAY', tif: 'GTC' },
    { account_id: 'DU2' },
    { order_id: 102 },
    { order_id: '0101' },
    { orderRef: 'another' },
    { clientOrderId: 'another' },
    { order_ref: undefined, cOID: 'another' },
    { local_order_id: 'another' },
    { ticker: 'OTHER' },
    { symbol: 'OTHER' },
    { sec_type: 'OPT' },
    { secType: 'OPT' },
    { currency: 'JPY' },
    { cashCcy: 'JPY' },
    { conidex: '1234' },
    { conidEx: '1234' },
    { instrumentId: 1234 },
    { quantity: '2.000001' },
    { total_size: 20 },
    { filled: '1' },
    { cum_fill: '0.01' },
    { remaining: '1' },
    { order_status: 'Submitted' },
    { filled: '0.000000001' },
  ]) {
    const row = { ...openOrder, remainingQuantity: 0, status: 'Cancelled', ...patch };
    const f = fixture({ [book]: () => Response.json({ orders: [row], snapshot: true }) });
    assert.deepEqual(
      await f.gateway.find(order, 'test-01', '101'),
      { lookupMiss: { kind: 'UNVERIFIED' } },
      JSON.stringify(patch),
    );
    assert.deepEqual(
      f.calls.map((x) => x.path),
      ['/iserver/accounts', book],
    );
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
});

test('IBKR: optional aliases can veto but cannot identify an order or hide a second conflicting row', async () => {
  for (const rows of [
    [{ ...openOrder, orderId: 102, order_ref: 'other', order_id: '101' }],
    [openOrder, { ...openOrder, orderId: 102, order_ref: undefined, orderRef: 'test-01' }],
  ]) {
    const f = fixture(
      { [book]: () => Response.json({ orders: rows, snapshot: true }) },
      { ...config, amendmentAccountIds: ['DU1'] },
    );
    assert.deepEqual(await f.gateway.find(order, 'test-01', '101'), {
      lookupMiss: { kind: 'UNVERIFIED' },
    });
    assert.equal(f.calls.length, 2);
  }
});

test('IBKR: comparable spellings and absent secondary aliases preserve the canonical stock observation', async () => {
  for (const [status, alias, filledQuantity, remainingQuantity] of [
    ['Cancelled', 'Canceled', 0, 0],
    ['Canceled', 'Cancelled', 0, 0],
    ['Partially Filled', 'PartiallyFilled', '0.125', '1.875'],
    ['Filled', 'Filled', '2.0', 0],
    ['PreSubmitted', null, 0, 2],
  ]) {
    const row = {
      ...openOrder,
      status,
      order_status: alias,
      order_ccp_status: 'Submitted',
      order_id: '101',
      filledQuantity,
      remainingQuantity,
      remaining: Number(remainingQuantity),
      cum_fill: Number(filledQuantity),
      filled: null,
      quantity: '2.000000',
      total_size: '2.0',
      conidex: '265598',
      conidEx: null,
      account_id: null,
      orderRef: null,
      acctId: 'DU1',
      order_status_description: 'not an order status',
      ticker: 'AAPL',
      secType: 'STK',
      cashCcy: 'USD',
      avgPrice: 95.4,
      price: 100,
      size: 25,
    };
    const f = fixture({ [book]: () => Response.json({ orders: [row], snapshot: true }) });
    const observation = await f.gateway.find(order, 'test-01', '101');
    assert.equal(observation.status, status);
    assert.equal(observation.filledQuantity, filledQuantity);
    assert.equal(observation.remainingQuantity, remainingQuantity);
    assert.equal(observation.order_ccp_status, undefined);
    assert.equal(observation.order_status_description, undefined);
  }
});

test('IBKR: option contracts are counted separately from multipliers, descriptions and quoted sizes', async () => {
  const option = {
    ...order,
    assetClass: 'OPTION',
    expiration: '2027-06-18',
    right: 'CALL',
    strike: '100',
    multiplier: 100,
  };
  const row = {
    ...openOrder,
    ticker: 'AAPL',
    secType: 'OPT',
    multiplier: 100,
    description1: 'synthetic option',
    localSymbol: 'AAPL  270618C00100000',
    size: 200,
    quantity: 2,
  };
  const f = fixture({ [book]: () => Response.json({ orders: [row], snapshot: true }) });
  assert.equal((await f.gateway.find(option, 'test-01', '101')).status, 'PreSubmitted');
  row.quantity = 200;
  assert.deepEqual(await f.gateway.find(option, 'test-01', '101'), {
    lookupMiss: { kind: 'UNVERIFIED' },
  });
});

test('IBKR: conflicting order status aliases stop a second what-if preview', async () => {
  const row = {
    ...openOrder,
    status: 'Cancelled',
    order_status: 'Submitted',
    remainingQuantity: 0,
  };
  const f = fixture({ [book]: () => Response.json({ orders: [row], snapshot: true }) });
  await assert.rejects(f.gateway.preview(order, 'test-02'), { code: 'IBKR_POSITION_UNAVAILABLE' });
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});

const detailForInactive = {
  account: 'DU1',
  order_id: 101,
  conid: 265598,
  symbol: 'AAPL',
  side: 'B',
  sec_type: 'STK',
  currency: 'USD',
  order_type: 'LIMIT',
  order_status: 'Inactive',
  order_status_description: 'Order Not Submitted',
  tif: 'DAY',
  total_size: '2.0',
  size: '2.0',
  cum_fill: '0.0',
  cannot_cancel_order: true,
};
function inactiveFixture(detail, settings = { ...config, amendmentAccountIds: ['DU1'] }) {
  return fixture(
    {
      [book]: () => Response.json({ orders: [inactiveRow], snapshot: true }),
      [inactiveDetailPath]: () => (detail instanceof Response ? detail : Response.json(detail)),
    },
    settings,
  );
}
test('IBKR: missing and inactive orders reject contradictory single-order aliases without importing broker prose', async () => {
  for (const patch of [
    { account_id: 'DU2' },
    { acctId: 'DU2' },
    { orderId: '201' },
    { order_clearing_account: 'DU2' },
    { orderType: 'Market' },
    { order_ref: 'different' },
    { clientOrderId: 'different' },
    { orderRef: 'different' },
    { conidex: '1234' },
    { ticker: 'OTHER' },
    { cashCcy: 'CAD' },
    { secType: 'OPT' },
    { totalSize: 20 },
    { filledQuantity: 1 },
    { remainingQuantity: 0 },
    { remaining: 0 },
    { status: 'Submitted' },
  ]) {
    const detail = { ...detailForInactive, ...patch };
    const first = inactiveFixture(detail);
    const list = await first.gateway.find(order, 'test-01', '101');
    assert.equal(list.status, 'Inactive');
    assert.deepEqual(list.inactiveDetail, { kind: 'MISMATCH' }, JSON.stringify(patch));
    const second = fixture(
      { [inactiveDetailPath]: () => Response.json(detail) },
      { ...config, amendmentAccountIds: ['DU1'] },
    );
    assert.deepEqual(await second.gateway.find(order, 'test-01', '101'), {
      lookupMiss: { kind: 'UNVERIFIED' },
    });
    assert.ok([...first.calls, ...second.calls].every((x) => x.method === 'GET'));
  }
});
test('IBKR: an inactive same-contract order blocks a second preview even when the list reports no fill', async () => {
  const f = inactiveFixture(detailForInactive);
  await assert.rejects(f.gateway.preview(order, 'another'), { code: 'POSITION_ORDER_CONFLICT' });
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});
test('IBKR: inactive order detail must match the original and keep conflicting time-in-force fields separate', async () => {
  const f = inactiveFixture({ ...detailForInactive, secret_other_field: 'do-not-propagate' });
  const r = await f.gateway.find(order, 'test-01', '101');
  assert.equal(r.status, 'Inactive');
  assert.equal(r.snapshot, true);
  assert.deepEqual(r.inactiveDetail, {
    kind: 'MATCHED',
    cannotCancel: true,
    notSubmitted: true,
    listTif: 'CLOSE',
    detailTif: 'DAY',
  });
  assert.ok(!JSON.stringify(r).includes('do-not-propagate'));
  assert.deepEqual(
    f.calls.map((v) => v.path),
    ['/iserver/accounts', book, inactiveDetailPath],
  );
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});
test('IBKR: missing, conflicting or disallowed inactive details preserve the primary snapshot without copying claims', async () => {
  for (const patch of [
    { account: 'DU2' },
    { order_id: 102 },
    { symbol: 'TSLA' },
    { conid: 123 },
    { side: 'S' },
    { total_size: 3 },
    { size: '1.99999999999999999' },
    { cum_fill: '0.0000001' },
    { order_status: 'Submitted' },
    { cannot_cancel_order: 'false' },
    { currency: 'JPY' },
    { sec_type: 'OPT' },
    { order_type: 'MKT' },
  ]) {
    const f = inactiveFixture({ ...detailForInactive, ...patch });
    const r = await f.gateway.find(order, 'test-01', '101');
    assert.equal(r.status, 'Inactive');
    assert.deepEqual(r.inactiveDetail, { kind: 'MISMATCH' });
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
  const missing = inactiveFixture(new Response(null, { status: 503 }));
  assert.deepEqual((await missing.gateway.find(order, 'test-01', '101')).inactiveDetail, {
    kind: 'UNAVAILABLE',
  });
  const disabled = inactiveFixture(detailForInactive, config);
  assert.equal((await disabled.gateway.find(order, 'test-01', '101')).inactiveDetail, undefined);
  assert.equal(
    disabled.calls.some((x) => x.path === inactiveDetailPath),
    false,
  );
});

test('IBKR: only a complete inactive snapshot for the configured account can trigger one detail read', async () => {
  for (const [snapshot, orderId, amendmentAccountIds] of [
    [false, 101, ['DU1']],
    [true, 0, ['DU1']],
    [true, 101, ['DU2']],
  ]) {
    const f = fixture(
      { [book]: () => Response.json({ orders: [{ ...inactiveRow, orderId }], snapshot }) },
      { ...config, accountIds: ['DU1', 'DU2'], amendmentAccountIds },
    );
    const r = await f.gateway.find(order, 'test-01', String(orderId));
    assert.equal(r.status, 'Inactive');
    assert.equal(f.calls.length, 2);
    assert.ok(f.calls.every((x) => x.method === 'GET'));
    assert.notEqual(r.inactiveDetail?.kind, 'MATCHED');
  }
  const f = inactiveFixture({
    ...detailForInactive,
    cannot_cancel_order: false,
    order_status_description: 'free text withheld',
  });
  const r = await f.gateway.find(order, 'test-01', '101');
  assert.equal(r.inactiveDetail.notSubmitted, false);
  assert.equal(r.inactiveDetail.cannotCancel, false);
  assert.ok(!JSON.stringify(r).includes('free text'));
});

test('IBKR reconnect: an empty list and a single-order HTTP 503 return an unconfirmed observation with no retry of a write', async () => {
  const f = fixture(
    { [inactiveDetailPath]: () => new Response('untrusted text', { status: 503 }) },
    { ...config, amendmentAccountIds: ['DU1'] },
  );
  const result = await f.gateway.find(order, 'test-01', '101');
  assert.deepEqual(result, { lookupMiss: { kind: 'UNAVAILABLE' } });
  assert.deepEqual(
    f.calls.map((c) => c.path),
    ['/iserver/accounts', book, book, inactiveDetailPath],
  );
  assert.ok(f.calls.every((c) => c.method === 'GET'));
});
test('IBKR reconnect: a separate status is advisory only and must identify the same typed order with consistent quantities', async () => {
  const lookup = async (patch) => {
    const f = fixture(
      {
        [inactiveDetailPath]: () =>
          Response.json({
            ...detailForInactive,
            order_status_description: 'sensitive vendor text',
            ...patch,
          }),
      },
      { ...config, amendmentAccountIds: ['DU1'] },
    );
    return await f.gateway.find(order, 'test-01', '101');
  };
  for (const change of [
    { account: 'DU2' },
    { order_id: '102' },
    { symbol: 'TEST' },
    { side: 'SELL' },
    { currency: 'CAD' },
    { sec_type: 'OPT' },
    { order_type: 'MKT' },
    { total_size: 3 },
    { size: '1.99999999999' },
    { order_status: 'Filled' },
    { order_status: 'Unfamiliar' },
    { cum_fill: 1 },
    { conid: 1234 },
    { accountId: 'DU2' },
    { order_ref: 'other' },
  ]) {
    assert.deepEqual(await lookup(change), { lookupMiss: { kind: 'UNVERIFIED' } });
  }
  for (const [status, size, cum_fill] of [
    ['Inactive', 2, 0],
    ['Submitted', 2, 0],
    ['Filled', 0, 2],
    ['Cancelled', 0, 0],
  ]) {
    assert.deepEqual(await lookup({ order_status: status, size, cum_fill }), {
      lookupMiss: { kind: 'DETAIL_ONLY', status },
    });
  }
});
test('IBKR: a detail distinguishes unfilled size, order total, cumulative fill and request identifiers', async () => {
  const detail = {
    ...detailForInactive,
    order_ref: 'test-01',
    request_id: 'not-the-client-ref',
    conidex: '265598',
    status: 'PartiallyFilled',
    order_status: 'Partially Filled',
    order_ccp_status: '999',
    total_size: '2.0',
    totalSize: 2,
    size: '1.75',
    remainingQuantity: '1.750000',
    cum_fill: '0.25',
    filledQuantity: 0.25,
  };
  const f = fixture(
    { [inactiveDetailPath]: () => Response.json(detail) },
    { ...config, amendmentAccountIds: ['DU1'] },
  );
  assert.deepEqual(await f.gateway.find(order, 'test-01', '101'), {
    lookupMiss: { kind: 'DETAIL_ONLY', status: 'Partially Filled' },
  });
  detail.order_ref = 'different';
  detail.request_id = 'test-01';
  assert.deepEqual(await f.gateway.find(order, 'test-01', '101'), {
    lookupMiss: { kind: 'UNVERIFIED' },
  });
  assert.ok(f.calls.every((x) => x.method === 'GET'));
});
test('IBKR reconnect: a missing order cannot expand detail access or read a different account by reusing an identifier', async () => {
  for (const [raw, settings, value] of [
    [undefined, { ...config, amendmentAccountIds: ['DU1'] }, []],
    ['101', config, []],
    [
      '101',
      { ...config, amendmentAccountIds: ['DU1'] },
      [{ ...openOrder, account: 'DU2', acct: 'DU2' }],
    ],
  ]) {
    const f = fixture({ [book]: () => Response.json({ orders: value, snapshot: true }) }, settings);
    assert.equal(await f.gateway.find(order, 'test-01', raw), null);
    assert.ok(!f.calls.some((c) => c.path === inactiveDetailPath));
  }
});

test('PAPER stock and option searches skip only the anonymous BOND group, preserving explicit contracts', async () => {
  const bond = {
    conid: '999',
    symbol: null,
    description: null,
    companyName: null,
    sections: [{ secType: 'BOND' }],
    issuers: ['do not publish'],
  };
  const stock = {
    conid: '265598',
    symbol: 'AAPL',
    description: 'NASDAQ',
    companyName: 'Apple',
    sections: [{ secType: 'STK' }, { secType: 'OPT', months: 'JAN27' }],
  };
  const another = { ...stock, conid: 55, description: 'another venue' };
  const f = fixture({
    '/iserver/secdef/search': () => Response.json([bond, stock, another]),
    '/iserver/secdef/strikes': (u) => {
      assert.equal(u.searchParams.get('conid'), '265598');
      return Response.json({ call: [200, 210], put: [200] });
    },
  });
  assert.deepEqual(await f.gateway.search('AAPL'), [stock, another]);
  const opt = await f.gateway.options({ symbol: 'AAPL', underlyingConid: 265598, month: 'JAN27' });
  assert.deepEqual(opt.strikes.call, [200, 210]);
  await assert.rejects(
    f.gateway.options({ symbol: 'AAPL', underlyingConid: 999, month: 'JAN27' }),
    { code: 'CONTRACT_MISMATCH' },
  );
  assert.equal(f.calls.filter((c) => c.path.endsWith('strikes')).length, 1);
  assert(f.calls.every((c) => c.method === 'GET'));
});
test('PAPER anonymous rows never conceal a colliding contract, unknown metadata or mixed stock and bond identities', async () => {
  const bond = {
    conid: '999',
    symbol: null,
    description: null,
    companyName: null,
    sections: [{ secType: 'BOND' }],
  };
  const stock = { conid: 265598, symbol: 'AAPL' };
  for (const x of [
    { conid: '265598' },
    { conid: 0 },
    { sections: [] },
    { sections: null },
    { sections: [{ secType: 'STK' }] },
    { sections: [{ secType: 'BOND' }, { secType: 'OPT' }] },
    { symbol: undefined },
    { companyName: 'named issuer' },
    { description: 'meaningful venue' },
    { symbol: 123 },
  ]) {
    const f = fixture({
      '/iserver/secdef/search': () => Response.json([stock, { ...bond, ...x }]),
    });
    await assert.rejects(
      f.gateway.options({ symbol: 'AAPL', underlyingConid: 265598, month: 'JAN27' }),
      { code: 'IBKR_SCHEMA' },
    );
    assert.deepEqual(
      f.calls.map((x) => x.path),
      ['/iserver/secdef/search'],
    );
  }
});

test('IBKR: initial recovery by customer reference must not bind a recycled or ambiguous broker id', async () => {
  for (const other of [
    { ...openOrder, order_ref: 'other' },
    { ...openOrder, order_ref: 'other', orderId: 222, order_id: 101 },
    { ...openOrder, order_ref: 'other', orderId: 222, cOID: 'test-01' },
  ]) {
    const f = fixture({
      [book]: () => Response.json({ orders: [openOrder, other], snapshot: true }),
    });
    assert.deepEqual(await f.gateway.find(order, 'test-01', undefined), {
      lookupMiss: { kind: 'UNVERIFIED' },
    });
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
  const other = { ...openOrder, order_ref: 'other', orderId: 222 };
  const f = fixture({
    [book]: () => Response.json({ orders: [openOrder, other], snapshot: true }),
  });
  assert.equal((await f.gateway.find(order, 'test-01', undefined)).orderId, '101');
});

test('IBKR: a truncated book or an incomplete terminal row cannot clear a same-contract preflight', async () => {
  const cancelled = { ...openOrder, status: 'Cancelled', remainingQuantity: 0 };
  for (const patch of [
    { remainingQuantity: 1 },
    { filledQuantity: undefined },
    { filledQuantity: 3 },
    { totalSize: undefined },
    { status: 'Filled', filledQuantity: 1 },
    { conid: 999, conidex: String(order.conid) },
    { cashCcy: 'USD', currency: 'CAD' },
  ]) {
    const f = fixture({
      [book]: () => Response.json({ orders: [{ ...cancelled, ...patch }], snapshot: true }),
    });
    await assert.rejects(f.gateway.preview(order, 'test-02'));
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
  const page = Array.from({ length: 1000 }, (_, i) => ({
    ...cancelled,
    orderId: i + 1,
    order_ref: 'client-' + i,
  }));
  const f = fixture({ [book]: () => Response.json({ orders: page, snapshot: true }) });
  await assert.rejects(f.gateway.preview(order, 'test-02'));
  assert.ok(f.calls.every((x) => x.method === 'GET'));
  const g = fixture({ [book]: () => Response.json({ orders: [cancelled], snapshot: true }) });
  assert.ok((await g.gateway.preview(order, 'test-02')).session.isPaper);
});

test('IBKR: wire numbers cannot round a fractional identity, total or nonzero fill to a clean cancellation', async () => {
  for (const [name, numeric] of [
    ['orderId', '101.000000000000000001'],
    ['order_id', '101.000000000000000001'],
    ['conid', '265598.0000000000001'],
    ['totalSize', '2.0000000000000001'],
    ['total_size', '2.0000000000000001'],
    ['filled', '1e-999'],
    ['filledQuantity', '1e-999'],
  ]) {
    const row = { ...openOrder, status: 'Cancelled', remainingQuantity: 0, [name]: 'wire-value' };
    const body = JSON.stringify({ orders: [row], snapshot: true }).replace('"wire-value"', numeric);
    const f = fixture({ [book]: () => new Response(body) });
    await assert.rejects(f.gateway.find(order, 'test-01', '101'), { code: 'IBKR_SCHEMA' }, name);
    assert.ok(f.calls.every((x) => x.method === 'GET'));
  }
  const body = JSON.stringify({ orders: [openOrder], snapshot: true }).replace(
    '"totalSize":2',
    '"totalSize":2.000000',
  );
  const f = fixture({ [book]: () => new Response(body) });
  assert.equal((await f.gateway.find(order, 'test-01', '101')).status, 'PreSubmitted');
});
