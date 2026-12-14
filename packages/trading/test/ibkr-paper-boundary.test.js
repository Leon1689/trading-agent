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

const bookPath = '/iserver/account/orders';
const reported = {
  account: 'DU1',
  orderId: '101',
  order_ref: 'test-local',
  conid: order.conid,
  side: order.side,
  status: 'Submitted',
  totalSize: '2.0',
  filledQuantity: '0.5',
  remainingQuantity: '1.5',
  secType: 'STK',
  ticker: order.symbol,
  cashCcy: order.currency,
  timeInForce: order.timeInForce,
};
function observation(orders, extra = {}) {
  return fixture({ [bookPath]: () => Response.json({ orders, snapshot: true, ...extra }) });
}
test('a forced cache reset is followed by one unforced GET before claiming no match or no pending order', async () => {
  for (const action of ['lookup', 'preview', 'absent']) {
    const reads = [];
    const f = fixture({
      [bookPath]: (url) => {
        assert.equal(url.searchParams.get('accountId'), 'DU1');
        const force = url.searchParams.get('force');
        reads.push(force);
        return Response.json(
          force === 'true'
            ? { orders: [] }
            : {
                snapshot: true,
                orders:
                  action === 'absent'
                    ? []
                    : [
                        {
                          ...reported,
                          account: undefined,
                          acct: 'DU1',
                          acctId: 'DU1',
                          acctCode: 'DU1',
                          acct_id: 'DU1',
                          accountcode: { value: 'DU1' },
                        },
                      ],
              },
        );
      },
    });
    if (action === 'preview')
      await assert.rejects(f.gateway.preview(order, 'other'), { code: 'POSITION_ORDER_CONFLICT' });
    else {
      const receipt = await f.gateway.find(order, 'test-local', undefined);
      if (action === 'lookup') assert.equal(receipt?.orderId, '101');
      else assert.equal(receipt, null);
    }
    assert.deepEqual(reads, ['true', 'false']);
    assert(f.calls.every((q) => q.method === 'GET'));
  }
});
test('incomplete books, conflicting account aliases and reported gateway errors cannot become preview or receipt evidence', async () => {
  for (const values of [
    { '/iserver/accounts': { ...session, error: 'Synthetic service unavailable' } },
    { '/iserver/accounts': { ...session, acct_id: 'DU2' } },
    { [bookPath]: { orders: [{ ...reported, accountcode: { value: 'DU2' } }], snapshot: true } },
    { [bookPath]: { orders: [reported], snapshot: false } },
    { [bookPath]: { orders: [reported], snapshot: true, acctCode: 'DU2' } },
    { [bookPath]: { orders: [], snapshot: false } },
    { [bookPath]: { orders: [], snapshot: true, error: 'Synthetic service unavailable' } },
    ...[
      'acctId',
      'accountId',
      'acct',
      'accountCode',
      'acctcode',
      'account_id',
      'acct_id',
      'acctCode',
      'accountcode',
    ].map((key) => ({
      [bookPath]: { orders: [{ ...reported, [key]: 'DU2' }], snapshot: true },
    })),
  ]) {
    const f = fixture(
      Object.fromEntries(
        Object.entries(values).map(([path, value]) => [path, () => Response.json(value)]),
      ),
    );
    await assert.rejects(f.gateway.find(order, 'test-local', '101'));
    await assert.rejects(f.gateway.preview(order, 'other'));
    assert(f.calls.every((q) => q.method === 'GET'));
  }
});
test('a paper lookup binds known broker and client references and explicit instrument metadata on the same row', async () => {
  for (const diff of [
    { order_ref: 'unrelated' },
    { orderId: '102' },
    { account: undefined },
    { account: undefined, acctCode: 'DU1' },
    { secType: 'OPT' },
    { ticker: 'OTHER' },
    { cashCcy: 'CAD' },
    { timeInForce: 'GTC' },
    { totalSize: '2.00000000000000001' },
    { totalSize: '2e0' },
    { status: 'PartiallyFilled', filledQuantity: '0', remainingQuantity: '2' },
    { filledQuantity: '1.1', remainingQuantity: '1.5' },
  ]) {
    const f = observation([{ ...reported, ...diff }]);
    await assert.rejects(
      f.gateway.find(order, 'test-local', '101'),
      undefined,
      JSON.stringify(diff),
    );
    assert(f.calls.every((q) => q.method === 'GET'));
  }
  const duplicate = observation([reported, { ...reported, orderId: '102' }]);
  await assert.rejects(duplicate.gateway.find(order, 'test-local', '101'), {
    code: 'IBKR_RECONCILIATION',
  });
  const unrelated = { ...reported, account: 'DU2' };
  const f = observation([unrelated, { ...reported, order_ref: undefined }]);
  assert.equal((await f.gateway.find(order, 'test-local', '101')).filledQuantity, '0.5');
  assert.equal(await f.gateway.find(order, 'test-local', undefined), null);
});
test('wire order IDs, average prices and size evidence cannot round into a different order or a full fill', async () => {
  const sample = (filledQuantity, remainingQuantity) =>
    fixture({
      [bookPath]: () =>
        new Response(
          '{"snapshot":true,"orders":[{"acct":"DU1","orderId":9007199254740993,"order_ref":"test-local","conid":265598,"side":"BUY","totalSize":2,"status":"Filled","filledQuantity":' +
            filledQuantity +
            ',"remainingQuantity":' +
            remainingQuantity +
            ',"avgPrice":99.1234567890123456789}]}',
        ),
    });
  const f = sample('2', '0');
  const result = await f.gateway.find(order, 'test-local', undefined);
  assert.equal(result.orderId, '9007199254740993');
  assert.equal(result.avgPrice, '99.1234567890123456789');
  await assert.rejects(f.gateway.find(order, 'test-local', '9007199254740992'));
  for (const [filled, remaining] of [
    ['1.99999999999999999', '0'],
    ['2', '1e-500'],
  ])
    await assert.rejects(sample(filled, remaining).gateway.find(order, 'test-local', undefined));
});
test('the portfolio check rejects duplicate account records, ambiguous position owners and blank quantities before what-if', async () => {
  for (const [path, rows] of [
    ['/portfolio/accounts', [{ accountId: 'DU1', id: 'DU2' }]],
    ['/portfolio/accounts', [{ accountId: 'DU1', accountcode: { value: 'DU2' } }]],
    ['/portfolio/accounts', [{ acctCode: 'DU1' }]],
    ['/portfolio/accounts', [{ accountId: 'DU1' }, { id: 'DU1' }]],
    ['/portfolio/DU1/positions/0', [{ acctId: 'DU1', account: 'DU2', conid: 265598, position: 2 }]],
    ['/portfolio/DU1/positions/0', [{ accountId: 'DU2', conid: 265598, position: 2 }]],
    ['/portfolio/DU1/positions/0', [{ acctId: 'DU1', conid: 265598, position: '' }]],
  ]) {
    const f = fixture({ [path]: () => Response.json(rows) });
    await assert.rejects(f.gateway.preview(order, 'test-local'));
    assert(f.calls.every((q) => q.method === 'GET'));
  }
});

test('an empty but wrong-account or failed forced response cannot trigger a second GET', async () => {
  for (const patch of [{ accountcode: { value: 'DU2' } }, { error: 'Gateway error' }]) {
    const f = observation([], patch);
    await assert.rejects(f.gateway.find(order, 'test-local', '101'));
    assert.equal(f.calls.filter((q) => q.path === bookPath).length, 1);
  }
});
