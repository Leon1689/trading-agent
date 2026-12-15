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
function fixture(overrides = {}) {
  const calls = [];
  const gateway = new IbkrPaperGateway(config, {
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
