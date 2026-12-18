import { historySession } from '../../infrastructure/src/ibkr-history.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import {
  PaperHistoryRequestSchema,
  PaperHistoryResultSchema,
} from '../../contracts/src/ibkr-history.ts';
import { observePaperActivity, readStockActivity } from '../../infrastructure/src/ibkr-history.ts';
import { createHistoryCheck } from '../../application/src/ibkr-history.ts';
import { historyWindow } from '../../infrastructure/src/ibkr-history-adapter.ts';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
const now = Date.parse('2026-12-18T00:00:00Z');
const base = 'https://localhost:59999/v1/api';
const target = { accountId: 'DU1', conid: 101, side: 'BUY' };
const item = {
  acctid: 'DU1',
  conid: 101,
  cur: 'USD',
  qty: 1,
  type: 'Buy',
  desc: 'not for display',
  date: 'Tue Dec 15 00:00:00 EST 2026',
};
const source = {
  rc: 0,
  id: 'getTransactions',
  currency: 'USD',
  from: now - 7 * 86400000,
  to: now,
  includesRealTime: false,
  transactions: [item],
};
const request = {
  selection: { accountId: 'DU1', revision: 1 },
  revision: 4,
  consent: 'READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK',
};
const controller = () => new AbortController();
const observe = (value) => observePaperActivity(value, target, now);
const order = {
  id: 'original',
  revision: 4,
  mode: 'IBKR_PAPER',
  synthetic: false,
  lookupGap: { since: new Date(now - 80000).toISOString(), detail: { kind: 'UNAVAILABLE' } },
  brokerOrderId: '10002',
  fields: {
    ...target,
    symbol: 'TEST',
    assetClass: 'STOCK',
    positionEffect: 'OPEN',
    quantity: 1,
    type: 'LIMIT',
    limitPrice: '10.25',
    currency: 'USD',
    timeInForce: 'DAY',
    session: 'REGULAR',
  },
};
test('independent history separates no activity, opposite side and same side, including delayed results, without an order decision', () => {
  for (const [rows, expect] of [
    [[], 'EMPTY'],
    [[{ ...item, type: 'Sell', qty: -1 }], 'OTHER_ACTIVITY'],
    [[item, item], 'SAME_DIRECTION'],
  ]) {
    const result = observe({ ...source, transactions: rows });
    assert.equal(result.state, expect);
    assert.equal(result.includesRealTime, false);
    assert.equal(result.orderStatusVerified, false);
    assert.equal(result.orderSubmitted, false);
    assert.doesNotMatch(
      JSON.stringify(result),
      /DU1|10002|not for display|TEST|qty|total|transactionId/,
    );
    assert.equal(
      PaperHistoryResultSchema.safeParse({ ...result, orderStatusVerified: true }).success,
      false,
    );
    assert.equal(
      PaperHistoryResultSchema.safeParse({ ...result, orderId: '10002' }).success,
      false,
    );
  }
});
test('empty bodies, stale periods, service errors or missing metadata do not prove an empty result', () => {
  for (const extra of [
    { id: null },
    { rc: '0' },
    { rc: 1 },
    { error: 'denied' },
    { currency: 'HKD' },
    { includesRealTime: undefined },
    { from: now + 10 },
    { from: now - 90 * 86400000 },
    { to: now - 3 * 86400000 },
    { transactions: null },
    { transactions: {} },
    { transactions: [null] },
  ]) {
    assert.equal(observe({ ...source, ...extra }).state, 'NOT_VERIFIED');
  }
});
test('reject an entire group on mixed scope, inconsistent direction or missing fields', () => {
  for (const bad of [
    { acctid: 'DU2' },
    { acctId: 'DU2' },
    { acctid: null },
    { conid: 102 },
    { conId: 105 },
    { cur: 'EUR' },
    { qty: 0 },
    { qty: -1 },
    { quantity: 2 },
    { qty: '1e-9' },
    { date: null },
    { type: 'Transfer' },
    { side: 'SELL' },
    { error: 'invalid' },
  ]) {
    assert.equal(
      observe({ ...source, transactions: [item, { ...item, ...bad }] }).state,
      'NOT_VERIFIED',
    );
  }
});
test('the history request is fixed to one stock for seven days and rejects unsafe transport and ambiguous JSON', async () => {
  let n = 0;
  const call = (body, address = base) =>
    readStockActivity(
      address,
      target,
      controller().signal,
      () => now,
      async (url, opts) => {
        n++;
        assert.equal(url, base + '/pa/transactions');
        assert.equal(opts.method, 'POST');
        assert.equal(opts.redirect, 'error');
        assert.deepEqual(JSON.parse(opts.body), {
          acctIds: ['DU1'],
          conids: [101],
          currency: 'USD',
          days: 7,
        });
        return new Response(body);
      },
    );
  for (const wrong of [
    'https://other.invalid:5000/v1/api',
    'http://localhost:5000/v1/api',
    base + '/orders',
    base + '?redirect=true',
    'https://localhost:443/v1/api',
  ])
    await assert.rejects(call('', wrong));
  assert.equal(n, 0);
  const data = JSON.stringify(source);
  assert.equal((await call(data)).state, 'SAME_DIRECTION');
  assert.equal(n, 1);
  for (const body of [
    '{}',
    '',
    data.replace('"rc":0', '"rc":1,"rc":0'),
    data.replace('"qty":1', '"qty":1e-999'),
    data + ' '.repeat(525000),
  ]) {
    assert.equal((await call(body)).state, 'NOT_VERIFIED');
  }
  assert.equal(n, 6);
});
function scenario() {
  let count = 0;
  let verifies = 0;
  let until = 0;
  const actor = { actor: 'human', selectedAccountId: 'DU1', signal: controller().signal };
  const ports = {
    now: () => now,
    order: () => order,
    permitted: (id) => id === 'DU1',
    verify: async () => {
      verifies++;
      return true;
    },
    heldUntil: () => until,
    hold: (at) => {
      if (at < until) return false;
      until = at + 900000;
      return true;
    },
    observe: async (t) => {
      count++;
      assert.deepEqual(t, target);
      return observe(source);
    },
  };
  const run = () => createHistoryCheck(ports)('original', request, actor);
  return { run, actor, ports, count: () => count, verifies: () => verifies };
}
test('queries require explicit human approval to read, matching scope, selected account, revision and a missing stock order', async () => {
  for (const extra of [
    { accountId: 'DU1' },
    { conid: 101 },
    { consent: null },
    { consent: 'OK' },
    { revision: 0 },
    { selection: null },
    { selection: { accountId: 'U1', revision: 1 } },
  ]) {
    assert.equal(PaperHistoryRequestSchema.safeParse({ ...request, ...extra }).success, false);
  }
  for (const bad of [
    { revision: 1 },
    { id: 'other' },
    { synthetic: true },
    { lookupGap: null },
    { mode: 'LIVE' },
    { brokerOrderId: undefined },
    { fields: { ...order.fields, accountId: 'DU2' } },
    { fields: { ...order.fields, assetClass: 'OPTION' } },
  ]) {
    const s = scenario();
    s.ports.order = () => ({ ...order, ...bad });
    await assert.rejects(s.run);
    assert.equal(s.count(), 0);
  }
  for (const change of [
    { actor: 'model' },
    { selectedAccountId: 'DU2' },
    { selectedAccountId: undefined },
  ]) {
    const s = scenario();
    Object.assign(s.actor, change);
    await assert.rejects(s.run);
    assert.equal(s.verifies(), 0);
  }
});
test('identity changes, cancelled requests and a refreshed original discard a pending result', async () => {
  for (const kind of ['before', 'after', 'revision', 'cancel', 'revoke']) {
    const s = scenario();
    let first = true;
    s.ports.verify = async () => {
      if (first) {
        first = false;
        return kind !== 'before';
      }
      return kind !== 'after';
    };
    s.ports.observe = async () => {
      if (kind === 'revision') s.ports.order = () => ({ ...order, revision: 5 });
      if (kind === 'revoke') s.ports.permitted = () => false;
      return observe(source);
    };
    if (kind === 'cancel') {
      const c = controller();
      s.actor.signal = c.signal;
      s.ports.observe = async () => {
        c.abort();
        return observe(source);
      };
    }
    await assert.rejects(s.run);
  }
});
test('two simultaneous checks share one request, never free a reservation and avoid extra calls in the rate window', async () => {
  const s = scenario();
  const before = structuredClone(order);
  const states = await Promise.all([s.run(), s.run()]);
  assert.deepEqual(states.map((r) => r.state).sort(), ['COOLDOWN', 'SAME_DIRECTION']);
  assert.equal(s.count(), 1);
  const previous = s.verifies();
  assert.equal((await s.run()).state, 'COOLDOWN');
  assert.equal(s.verifies(), previous);
  assert.deepEqual(order, before);
});
test('cooldown keeps only a deadline in the workbench and still applies after a full restart', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'history-test-'));
  const path = join(dir, 'isolated.sqlite');
  let store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const first = historyWindow(store);
  assert.equal(first.heldUntil(), 0);
  assert.equal(first.hold(now), true);
  assert.equal(first.hold(now), false);
  store.close();
  store = new TradingStore(path);
  const second = historyWindow(store);
  assert.equal(second.hold(now + 899999), false);
  assert.equal(second.hold(now + 900000), true);
  const row = store.require('ibkrReadWindow', 'portfolioAnalystTransactions');
  assert.deepEqual(Object.keys(row).sort(), ['id', 'revision', 'until', 'updatedAt']);
});
test('activity outside the declared period or an unverifiable date must not become a same-side clue', () => {
  for (const date of [
    'not a date',
    'Sun Dec 15 00:00:00 EST 2026',
    'Mon Dec 01 00:00:00 EST 2025',
    'Tue Dec 15 00:00:00 QQQ 2026',
    '2026-12-20T00:00:00Z',
    '2026-12-15',
  ]) {
    assert.equal(
      observe({ ...source, transactions: [{ ...item, date }] }).state,
      'NOT_VERIFIED',
      date,
    );
  }
});
test('even an empty result with a conflicting top-level account or contract is rejected', () => {
  for (const extra of [{ accountId: 'DU2' }, { acctid: 'DU2' }, { conid: '102' }, { conId: 102 }]) {
    assert.equal(observe({ ...source, ...extra, transactions: [] }).state, 'NOT_VERIFIED');
  }
});

test('private history accepts a ready login only and never acquires a session, follows a redirect or processes an oversized body', async () => {
  const active = { authenticated: true, connected: true, competing: false, established: true };
  let requests = 0;
  async function probe(payload, origin = base) {
    return historySession(origin, controller().signal, async (u, o) => {
      assert.equal(u, base + '/iserver/auth/status');
      assert.equal(o.method, 'POST');
      assert.equal(o.body, undefined);
      assert.equal(o.redirect, 'error');
      requests++;
      return new Response(payload);
    });
  }
  const ok = JSON.stringify(active);
  for (const address of [
    'http://localhost:5001/v1/api',
    base + '/../',
    base + '?extra',
    'https://remote.invalid:5001/v1/api',
  ]) {
    assert.equal(await probe(ok, address), false);
  }
  assert.equal(requests, 0);
  assert.equal(await probe(ok), true);
  assert.equal(requests, 1);
  for (const item of [
    { authenticated: false },
    { connected: false },
    { competing: true },
    { competing: null },
    { established: false },
    { error: 'not ready' },
  ]) {
    assert.equal(await probe(JSON.stringify({ ...active, ...item })), false);
  }
  assert.equal(await probe(ok + ' '.repeat(65537)), false);
  assert.equal(
    await probe(ok.replace('"connected":true', '"connected":false,"connected":true')),
    false,
  );
});
test('server refuses non-client time windows, accepts known reporting dates and never links a calendar activity day to an execution', () => {
  assert.equal(
    observe({ ...source, transactions: [{ ...item, date: '2026-12-15T00:00:00-05:00' }] }).state,
    'SAME_DIRECTION',
  );
  assert.equal(
    observe({ ...source, transactions: [{ ...item, date: 'Tue Dec  15 00:00:00 EST 2026' }] })
      .state,
    'SAME_DIRECTION',
  );
  assert.equal(
    observe({ ...source, transactions: [{ ...item, date: 'Thu Dec 10 00:00:00 EST 2026' }] }).state,
    'NOT_VERIFIED',
  );
  const outputs = observe({ ...source, includesRealTime: true });
  assert.equal(outputs.includesRealTime, true);
  assert.equal(outputs.orderStatusVerified, false);
});

test('transaction history follows the numeric seven-day wire example and makes one request even after upstream failure', async () => {
  const sent = [];
  const report = await readStockActivity(
    base,
    target,
    controller().signal,
    () => now,
    async (url, init) => {
      sent.push({ url, payload: JSON.parse(init.body) });
      return new Response('provider detail must stay private', { status: 500 });
    },
  );
  assert.deepEqual(sent, [
    {
      url: base + '/pa/transactions',
      payload: { acctIds: ['DU1'], conids: [101], currency: 'USD', days: 7 },
    },
  ]);
  assert.equal(report.state, 'NOT_VERIFIED');
  assert.equal(report.reason, 'SERVICE');
  assert.equal(report.httpStatus, 500);
  assert.equal(report.orderStatusVerified, false);
  assert.equal(report.orderSubmitted, false);
  assert.doesNotMatch(JSON.stringify(report), /provider detail|DU1|transactions/);
});
test('a failed service, a partial record and a verified empty list stay separate without exposing error bodies', async () => {
  const read = (obj, status) =>
    readStockActivity(
      base,
      target,
      controller().signal,
      () => now,
      async () => Response.json(obj, { status }),
    );
  for (const httpStatus of [400, 401, 403, 429, 500, 503]) {
    const r = await read({ ...source, transactions: [], error: 'private' }, httpStatus);
    assert.equal(r.state, 'NOT_VERIFIED');
    assert.equal(r.httpStatus, httpStatus);
    assert.equal(PaperHistoryResultSchema.safeParse(r).success, true);
    assert.doesNotMatch(JSON.stringify(r), /private|acctid|transactions/);
  }
  const broken = await read({ ...source, transactions: null }, 200);
  assert.equal(broken.state, 'NOT_VERIFIED');
  assert.equal(broken.reason, 'ITEMS');
  assert.equal('httpStatus' in broken, false);
  const valid = await read({ ...source, transactions: [] }, 200);
  assert.equal(valid.state, 'EMPTY');
  assert.equal(PaperHistoryResultSchema.safeParse({ ...valid, httpStatus: 500 }).success, false);
  for (const bad of [200, 302, '500', 500.5, 600])
    assert.equal(
      PaperHistoryResultSchema.safeParse({ ...broken, reason: 'SERVICE', httpStatus: bad }).success,
      false,
    );
  assert.equal(PaperHistoryResultSchema.safeParse({ ...broken, httpStatus: 502 }).success, false);
});
test('failed observations surface the persisted retry time and remain read-only without resubmitting', async () => {
  const s = scenario();
  let calls = 0;
  s.ports.observe = async () => {
    calls++;
    return {
      checkedAt: new Date(now).toISOString(),
      state: 'NOT_VERIFIED',
      reason: 'SERVICE',
      httpStatus: 500,
      orderSubmitted: false,
      orderStatusVerified: false,
    };
  };
  const r = await s.run();
  assert.equal(r.state, 'NOT_VERIFIED');
  assert.equal(r.httpStatus, 500);
  assert.equal(r.nextAt, new Date(now + 900000).toISOString());
  const repeated = await s.run();
  assert.equal(repeated.state, 'COOLDOWN');
  assert.equal(repeated.nextAt, r.nextAt);
  assert.equal(calls, 1);
  assert.equal(r.orderStatusVerified, false);
});
test('a partial activity envelope reports only missing confirmation fields without assuming zero trades', async () => {
  const envelope = {
    id: 'getTransactions',
    currency: 'USD',
    from: now - 7 * 86400000,
    to: now,
    desc: 'provider text',
    missing: ['raw'],
  };
  const s = scenario();
  s.ports.observe = async () => observe(envelope);
  const actual = await s.run();
  assert.deepEqual(actual, {
    state: 'NOT_VERIFIED',
    reason: 'HEADER',
    missing: ['rc', 'includesRealTime', 'transactions'],
    checkedAt: new Date(now).toISOString(),
    nextAt: new Date(now + 900000).toISOString(),
    orderSubmitted: false,
    orderStatusVerified: false,
  });
  assert.equal((await s.run()).state, 'COOLDOWN');
  for (const [extra, expected] of [
    [{ rc: 0, transactions: [] }, ['includesRealTime']],
    [{ includesRealTime: false, transactions: [] }, ['rc']],
    [{ transactions: [] }, ['rc', 'includesRealTime']],
    [{ includesRealTime: true }, ['rc', 'transactions']],
    [{ rc: 0 }, ['includesRealTime', 'transactions']],
  ]) {
    const x = observe({ ...envelope, ...extra });
    assert.equal(x.state, 'NOT_VERIFIED');
    assert.deepEqual(x.missing, expected);
    assert.equal(PaperHistoryResultSchema.safeParse(x).success, true);
  }
  for (const extra of [
    { error: 'unconfirmed' },
    { rc: 1 },
    { id: 'invalid' },
    { currency: 'EUR' },
    { acctid: 'DU2' },
    { includesRealTime: 1 },
  ]) {
    const x = observe({ ...envelope, ...extra });
    assert.equal(x.state, 'NOT_VERIFIED');
    assert.equal('missing' in x, false);
  }
});
test('only fixed evidence labels may travel with an incomplete history result', () => {
  const incomplete = { ...observe({}), reason: 'HEADER', missing: ['rc'] };
  assert.equal(PaperHistoryResultSchema.safeParse(incomplete).success, true);
  for (const missing of [
    [],
    ['rc', 'rc'],
    ['untrusted label'],
    ['acctid'],
    ['transactions', 'rc', 'includesRealTime', 'rc'],
    ['rc', null],
  ]) {
    assert.equal(PaperHistoryResultSchema.safeParse({ ...incomplete, missing }).success, false);
  }
  for (const reason of ['SERVICE', 'ITEMS', 'DIRECTION', 'WINDOW', 'SHAPE', 'SCOPE']) {
    assert.equal(PaperHistoryResultSchema.safeParse({ ...incomplete, reason }).success, false);
  }
  assert.equal(
    PaperHistoryResultSchema.safeParse({ ...observe(source), missing: ['rc'] }).success,
    false,
  );
});
