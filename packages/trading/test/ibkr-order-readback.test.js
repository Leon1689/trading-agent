import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recheckPaperOrder } from '../../infrastructure/src/ibkr-order-readback.ts';
import {
  describeReadback,
  needsReconciliation,
  recheck,
} from '../../../scripts/ibkr-paper-recheck.mjs';

const selected = 'DU1';
const fields = {
  accountId: selected,
  symbol: 'TEST',
  side: 'BUY',
  type: 'LIMIT',
  assetClass: 'STOCK',
  positionEffect: 'OPEN',
  session: 'REGULAR',
  currency: 'USD',
  timeInForce: 'DAY',
  quantity: 2,
  limitPrice: '10.25',
  conid: 1001,
};
const record = {
  fields,
  brokerOrderId: '1234501',
  clientOrderId: 'hidden-ref',
  receipt: { status: 'Inactive', filledQuantity: '0' },
  approval: { secret: 'not-for-display' },
};
const listed = {
  acct: selected,
  account: selected,
  orderId: '1234501',
  order_ref: 'hidden-ref',
  side: 'BUY',
  ticker: 'TEST',
  secType: 'STK',
  conid: 1001,
  status: 'Inactive',
  totalSize: 2,
  filledQuantity: 0,
  remainingQuantity: 2,
  timeInForce: 'CLOSE',
  cashCcy: 'USD',
};
const trade = {
  account: selected,
  order_ref: 'hidden-ref',
  conid: 1001,
  side: 'B',
  symbol: 'TEST',
  size: 2,
  execution_id: 'never-printed',
};
const hash = (v) => createHash('sha256').update(v).digest('hex');
const api = {
  accounts: '/iserver/accounts',
  orders: '/iserver/account/orders',
  trades: '/iserver/account/trades',
  detail: '/iserver/account/order/status/1234501',
};
function fixture(t, records = [record]) {
  const root = mkdtempSync(join(tmpdir(), 'paper-lookup-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const folder = join(root, '.trading-agent-ibkr-paper', hash(selected));
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const path = join(folder, 'workbench.sqlite');
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE records(kind TEXT, body TEXT)');
  for (const row of records)
    db.prepare('INSERT INTO records VALUES(?,?)').run('tradeIntent', JSON.stringify(row));
  db.close();
  const calls = [];
  const state = { orders: [], trades: [], snapshot: true };
  let session = 0;
  const reader = {
    get: async (source, path, params = {}) => {
      assert.equal(source, 'ibkr');
      calls.push([path, params]);
      if (path === api.accounts) {
        session++;
        if (state.switch === session)
          return { accounts: ['DU2'], selectedAccount: 'DU2', isPaper: true };
        return { accounts: [selected], selectedAccount: selected, isPaper: !state.live };
      }
      if (path === api.orders) {
        if (state.bookError) throw Error('private data');
        if (params.force === true) return { orders: [], snapshot: true };
        return { orders: state.orders, snapshot: state.snapshot };
      }
      if (path === api.detail) {
        if (!state.detail) throw Error('unavailable');
        return state.detail;
      }
      if (path === api.trades) {
        if (state.tradeError) throw Error('private data');
        return state.trades;
      }
      assert.fail('unexpected endpoint');
    },
  };
  return { root, path, folder, calls, state, run: () => recheckPaperOrder(root, selected, reader) };
}
test('IBKR reconnect: read-only original lookup keeps the local file unchanged and never converts empty reports to a decision', async (t) => {
  const f = fixture(t);
  const before = hash(readFileSync(f.path));
  const r = await f.run();
  assert.equal(r.order, 'MISSING');
  assert.equal(r.executions, 'NO_MATCH');
  assert.equal(hash(readFileSync(f.path)), before);
  assert.deepEqual(
    f.calls.map((x) => x[0]),
    [
      api.accounts,
      api.orders,
      api.orders,
      api.accounts,
      api.detail,
      api.accounts,
      api.trades,
      api.accounts,
    ],
  );
  assert.deepEqual(
    f.calls.filter((c) => c[0] === api.orders).map((x) => x[1].force),
    [true, false],
  );
  assert.deepEqual(f.calls.find((c) => c[0] === api.trades)[1], { days: 7 });
  assert.equal(r.detail.kind, 'UNAVAILABLE');
  assert.match(describeReadback(r), /单笔接口暂不可用/);
  assert.match(describeReadback(r), /状态未知/);
  assert.match(describeReadback(r), /不能据此断定未成交/);
  assert.doesNotMatch(
    describeReadback(r) + JSON.stringify(r),
    /hidden-ref|1234501|DU1|not-for-display|never-printed/,
  );
});
test('IBKR reconnect: the one-shot reader distinguishes linked executions, validity differences and reports without attribution', async (t) => {
  const f = fixture(t);
  f.state.orders = [listed];
  f.state.trades = [trade];
  const r = await f.run();
  assert.equal(r.order, 'MATCHED');
  assert.equal(r.status, 'Inactive');
  assert.ok(!f.calls.some(([path]) => path === api.detail));
  assert.equal(r.validityDiffers, true);
  assert.equal(r.filled, '0');
  assert.equal(r.remaining, '2');
  assert.equal(r.executions, 'LINKED');
  assert.match(describeReadback(r), /有效期不一致/);
  assert.doesNotMatch(
    describeReadback(r) + JSON.stringify(r),
    /hidden-ref|1234501|DU1|never-printed/,
  );
  for (const patch of [
    { order_id: '54321' },
    { symbol: 'OTHER' },
    { acctId: 'DU2' },
    { order_ref: null },
    { side: 'S' },
    { conid: 1002 },
  ]) {
    f.state.trades = [{ ...trade, ...patch }];
    assert.equal((await f.run()).executions, 'UNVERIFIED');
  }
  f.state.trades = [{ ...trade, order_ref: 'unrelated' }];
  assert.equal((await f.run()).executions, 'NO_MATCH');
  f.state.trades = [{ ...trade, order_ref: undefined, order_id: '1234501' }];
  assert.equal((await f.run()).executions, 'LINKED');
});
test('IBKR reconnect: wrong account, incomplete snapshots, duplicate ids and contradictory quantities do not reach the summary as verified orders', async (t) => {
  const f = fixture(t, [{ ...record, receipt: { filledQuantity: '1' } }]);
  for (const patch of [
    {},
    { accountId: 'DU2' },
    { order_ref: 'other' },
    { conid: 111 },
    { totalSize: '2.000000001' },
    { orderId: '1234502' },
    { side: 'SELL' },
    { status: 'vendor' },
    { ticker: 'OTHER' },
    { cashCcy: 'CAD' },
    { filledQuantity: null },
  ]) {
    f.state.orders = [{ ...listed, filledQuantity: 1, remainingQuantity: 1, ...patch }];
    if (!Object.keys(patch).length) f.state.orders = [listed];
    assert.equal((await f.run()).order, 'UNVERIFIED', JSON.stringify(patch));
  }
  f.state.orders = [{ ...listed, status: 'Filled', filledQuantity: 2, remainingQuantity: 0 }];
  assert.equal((await f.run()).order, 'MATCHED');
  f.state.snapshot = false;
  assert.equal((await f.run()).order, 'UNVERIFIED');
  f.state.snapshot = true;
  f.state.orders.push(f.state.orders[0]);
  assert.equal((await f.run()).order, 'UNVERIFIED');
  f.state.bookError = true;
  f.state.tradeError = true;
  const r = await f.run();
  assert.equal(r.order, 'UNVERIFIED');
  assert.equal(r.executions, 'UNVERIFIED');
  assert.doesNotMatch(JSON.stringify(r), /private data/);
});
test('IBKR reconnect: session switching, multiple originals, wrong local identity and unsafe history are refused without selecting an account', async (t) => {
  for (const patch of [{ live: true }, { switch: 1 }, { switch: 2 }, { switch: 3 }]) {
    const f = fixture(t);
    Object.assign(f.state, patch);
    await assert.rejects(f.run(), { code: 'IBKR_PAPER_SESSION_REQUIRED' });
    assert.ok(f.calls.filter((c) => c[0] === api.trades).length <= 1);
  }
  for (const rows of [
    [],
    [record, record],
    [{ ...record, fields: { ...fields, accountId: 'DU2' } }],
    [{ ...record, brokerOrderId: '1234/url' }],
  ]) {
    const f = fixture(t, rows);
    await assert.rejects(f.run());
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(t);
  chmodSync(f.folder, 0o755);
  await assert.rejects(f.run(), { code: 'PRIVATE_HISTORY' });
  chmodSync(f.folder, 0o700);
  renameSync(f.path, f.path + '.original');
  symlinkSync(f.path + '.original', f.path);
  await assert.rejects(f.run(), { code: 'PRIVATE_HISTORY' });
  assert.ok(existsSync(f.path + '.original'));
  assert.equal(f.calls.length, 0);
});
test('IBKR reconnect: the one-shot CLI rejects implicit account selection, arbitrary urls and order flags before network access', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    throw Error('forbidden');
  });
  for (const argv of [
    [],
    ['--live'],
    ['--selected-paper', '--port', '5001/extra'],
    ['--selected-paper', '--buy-draft'],
    ['--selected-paper', '--port', '5001', '--allow-price-change'],
  ]) {
    await assert.rejects(recheck(argv), { code: 'OPTIONS' });
  }
  assert.equal(calls, 0);
});

test(
  'IBKR reconnect: simulated CLI verifies the original account and uses only status checks and read-only gateway requests',
  { timeout: 45000 },
  async (t) => {
    const f = fixture(t);
    const home = process.env.HOME;
    process.env.HOME = f.root;
    const hits = [];
    const before = hash(readFileSync(f.path));
    try {
      t.mock.method(globalThis, 'fetch', async (input, init) => {
        const u = new URL(input);
        const path = u.pathname.replace('/v1/api', '');
        hits.push([u.origin, path, init.method ?? 'GET', init.redirect]);
        if (path === '/iserver/auth/status')
          return Response.json({ authenticated: true, connected: true, competing: false });
        if (path === api.accounts)
          return Response.json({ accounts: [selected], selectedAccount: selected, isPaper: true });
        if (path === api.orders)
          return Response.json({
            orders: u.searchParams.get('force') === 'true' ? [] : [listed],
            snapshot: true,
          });
        if (path === api.trades) return Response.json([]);
        throw Error('unsupported');
      });
      const report = await recheck(['--selected-paper', '--port', '59999']);
      assert.equal(report.order, 'MATCHED');
      assert.equal(report.executions, 'NO_MATCH');
      assert.equal(hash(readFileSync(f.path)), before);
      assert.equal(hits.filter((x) => x[1] === api.trades).length, 1);
      assert.deepEqual(
        hits.map((x) => x[1]),
        [
          '/iserver/auth/status',
          api.accounts,
          api.accounts,
          api.orders,
          api.orders,
          api.accounts,
          api.trades,
          api.accounts,
        ],
      );
      assert.ok(
        hits.every(
          ([origin, path, method, redirect]) =>
            origin === 'https://localhost:59999' &&
            redirect === 'error' &&
            method === (path === '/iserver/auth/status' ? 'POST' : 'GET'),
        ),
      );
    } finally {
      if (home === undefined) delete process.env.HOME;
      else process.env.HOME = home;
    }
  },
);

test('IBKR reconnect: a later list cannot reopen a settled order or bypass conflicting local identifiers', async (t) => {
  const prior = {
    ...record,
    receipt: {
      status: 'Cancelled',
      orderId: '1234501',
      remainingQuantity: '0',
      filledQuantity: '0',
      snapshot: true,
    },
  };
  const f = fixture(t, [prior]);
  f.state.orders = [listed];
  assert.equal((await f.run()).order, 'UNVERIFIED');
  f.state.orders = [{ ...listed, status: 'Cancelled', remainingQuantity: 0 }];
  assert.equal((await f.run()).order, 'MATCHED');
  const wrong = fixture(t, [{ ...prior, receipt: { ...prior.receipt, orderId: '101' } }]);
  await assert.rejects(wrong.run(), { code: 'PRIVATE_HISTORY' });
  assert.equal(wrong.calls.length, 0);
});

test('IBKR reconnect: an isolated detail is advisory only and cannot erase, free, or replace a missing original', async (t) => {
  const f = fixture(t);
  const initial = hash(readFileSync(f.path));
  const sample = {
    account: selected,
    order_id: record.brokerOrderId,
    order_ref: record.clientOrderId,
    conid: fields.conid,
    sec_type: 'STK',
    symbol: fields.symbol,
    order_type: 'LMT',
    order_status: 'Inactive',
    tif: 'GTC',
    total_size: '2',
    size: '2',
    cum_fill: '0',
    side: 'B',
    currency: 'USD',
    order_status_description: 'never-printed',
  };
  f.state.detail = sample;
  const report = await f.run();
  assert.equal(report.order, 'MISSING');
  assert.equal(report.status, undefined);
  assert.equal(report.filled, undefined);
  assert.deepEqual(report.detail, {
    kind: 'DETAIL_ONLY',
    status: 'Inactive',
    validityDiffers: true,
  });
  const display = describeReadback(report);
  assert.match(display, /单笔接口单独报告 Inactive/);
  assert.match(display, /有效期与原单不一致/);
  assert.doesNotMatch(display + JSON.stringify(report), /never-printed|1234501|DU1|hidden-ref/);
  for (const patch of [
    { account: 'DU2' },
    { acctcode: 'DU2' },
    { order_id: '999' },
    { order_ref: 'other' },
    { conid: 888 },
    { symbol: 'OTHER' },
    { sec_type: 'OPT' },
    { side: 'S' },
    { total_size: 3 },
    { cum_fill: 2 },
    { order_status: 'Filled' },
    { order_status: 'invented' },
  ]) {
    f.state.detail = { ...sample, ...patch };
    assert.deepEqual((await f.run()).detail, { kind: 'UNVERIFIED' });
  }
  f.state.detail = { ...sample, order_status: 'Filled', cum_fill: '2', size: '0' };
  const final = await f.run();
  assert.equal(final.detail.status, 'Filled');
  assert.equal(final.order, 'MISSING');
  assert.equal(final.status, undefined);
  assert.equal(hash(readFileSync(f.path)), initial);
});
test('IBKR reconnect: the additional read requires a verified missing entry and a stable PAPER account', async (t) => {
  const f = fixture(t);
  f.state.snapshot = false;
  assert.equal((await f.run()).detail, undefined);
  assert.ok(!f.calls.some(([path]) => path === api.detail));
  const g = fixture(t);
  g.state.switch = 3;
  await assert.rejects(g.run(), { code: 'IBKR_PAPER_SESSION_REQUIRED' });
  assert.ok(g.calls.some(([path]) => path === api.detail));
  assert.ok(!g.calls.some(([path]) => path === api.trades));
});
test('IBKR reconnect: reported size and cumulative fill are compared exactly, without posting a trade', async (t) => {
  const f = fixture(t);
  const original = hash(readFileSync(f.path));
  f.state.orders = [
    {
      ...listed,
      timeInForce: 'DAY',
      status: 'Submitted',
      filledQuantity: '0.3',
      remainingQuantity: '1.70',
    },
  ];
  f.state.trades = [
    { ...trade, execution_id: 'fill.a.01.01', size: '0.1', sec_type: 'STK', currency: 'USD' },
    { ...trade, execution_id: 'fill.a.02.01', size: 0.2 },
  ];
  const r = await f.run();
  assert.deepEqual(r.quantityCheck, { state: 'AGREES', count: 2, quantity: '0.3' });
  assert.match(describeReadback(r), /近期 2 笔合计 0.3/);
  assert.doesNotMatch(JSON.stringify(r) + describeReadback(r), /fill\.a|hidden-ref|1234501|DU1/);
  assert.equal(f.calls.filter(([p]) => p === api.trades).length, 1);
  assert.equal(hash(readFileSync(f.path)), original);
});
test('IBKR reconnect: duplicated or possibly corrected execution IDs never inflate the fill', async (t) => {
  const f = fixture(t);
  f.state.orders = [
    { ...listed, timeInForce: 'DAY', status: 'Filled', filledQuantity: 2, remainingQuantity: 0 },
  ];
  const a = { ...trade, execution_id: '0000.0001.01.01', size: '1' };
  for (const next of [
    a,
    { ...a, size: '0.5' },
    { ...a, execution_id: '0000.0001.01.02' },
    { ...a, order_ref: 'other' },
  ]) {
    f.state.trades = [a, next];
    const report = await f.run();
    assert.equal(report.executions, 'UNVERIFIED');
    assert.deepEqual(report.quantityCheck, { state: 'AMBIGUOUS' });
    assert.match(describeReadback(report), /编号重复或疑似更正/);
  }
});
test('IBKR reconnect: missing, contradictory and unverifiable fills remain different observations', async (t) => {
  const f = fixture(t);
  f.state.orders = [
    { ...listed, timeInForce: 'DAY', status: 'Filled', filledQuantity: '2', remainingQuantity: 0 },
  ];
  let r = await f.run();
  assert.equal(r.quantityCheck.state, 'WINDOW_GAP');
  f.state.trades = [{ ...trade, size: 1 }];
  r = await f.run();
  assert.deepEqual(r.quantityCheck, { state: 'DIFFERS', count: 1, quantity: '1' });
  assert.match(describeReadback(r), /数量不一致/);
  assert.equal(r.status, 'Filled');
  f.state.orders = [];
  r = await f.run();
  assert.deepEqual(r.quantityCheck, { state: 'NO_SNAPSHOT', count: 1, quantity: '1' });
  assert.equal(r.order, 'MISSING');
  assert.equal(r.status, undefined);
  f.state.orders = [{ ...listed, timeInForce: 'DAY' }];
  for (const patch of [
    { size: 0 },
    { size: 3 },
    { size: '0.0000009' },
    { size: '-1' },
    { execution_id: '' },
    { execution_id: null },
    { execution_id: ' X' },
    { sec_type: 'OPT' },
    { currency: 'EUR' },
    { conidEx: '2001' },
  ]) {
    f.state.trades = [{ ...trade, ...patch }];
    const unverified = await f.run();
    assert.equal(unverified.executions, 'UNVERIFIED', JSON.stringify(patch));
    assert.equal(unverified.quantityCheck.state, 'UNVERIFIED');
    assert.equal(unverified.quantityCheck.quantity, undefined);
  }
  f.state.trades = [{ ...trade, size: 1 }];
  const mismatch = await f.run();
  assert.equal(mismatch.quantityCheck.state, 'DIFFERS');
  assert.equal(mismatch.filled, '0');
  assert.equal(mismatch.status, 'Inactive');
});

test('the read-only command flags incomplete status, missing time in force and unresolved quantity evidence independently', async (t) => {
  const f = fixture(t);
  for (const status of [
    'Inactive',
    'PendingSubmit',
    'PreSubmitted',
    'Submitted',
    'PendingCancel',
    'PreCancelled',
  ]) {
    f.state.orders = [{ ...listed, timeInForce: 'DAY', status }];
    const report = await f.run();
    assert.equal(report.order, 'MATCHED');
    assert.equal(needsReconciliation(report), true);
    assert.match(describeReadback(report), /未核实终态/);
  }
  const cancelled = { ...listed, timeInForce: 'DAY', status: 'Cancelled', remainingQuantity: 0 };
  f.state.orders = [cancelled];
  assert.equal(needsReconciliation(await f.run()), false);
  for (const timeInForce of [null, undefined, 'CLOSE']) {
    f.state.orders = [{ ...cancelled, timeInForce }];
    const report = await f.run();
    assert.equal(needsReconciliation(report), true);
    assert.match(describeReadback(report), /有效期/);
  }
  f.state.orders = [{ ...cancelled, status: 'Filled', filledQuantity: 2 }];
  assert.equal(needsReconciliation(await f.run()), true);
  f.state.trades = [trade];
  assert.equal(needsReconciliation(await f.run()), false);
  f.state.trades = [{ ...trade, size: 1 }];
  assert.equal(needsReconciliation(await f.run()), true);
  f.state.trades = [trade, trade];
  assert.equal(needsReconciliation(await f.run()), true);
});
test('order readback refuses contradictory client, quantity and execution aliases', async (t) => {
  const f = fixture(t);
  for (const alias of [
    { clientOrderId: 'different' },
    { orderRef: 'different' },
    { quantity: 1 },
    { remaining: '0' },
    { filled: 2 },
  ]) {
    f.state.orders = [{ ...listed, ...alias }];
    assert.equal((await f.run()).order, 'UNVERIFIED');
  }
  f.state.orders = [listed];
  for (const alias of [
    { clientOrderId: 'other' },
    { orderRef: 'other' },
    { executionId: 'other' },
    { quantity: '1' },
  ]) {
    f.state.trades = [{ ...trade, ...alias }];
    const report = await f.run();
    assert.equal(report.quantityCheck.state, 'UNVERIFIED');
    assert.doesNotMatch(describeReadback(report), /other|hidden-ref/);
  }
});
