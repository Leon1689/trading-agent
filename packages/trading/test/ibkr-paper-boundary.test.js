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
