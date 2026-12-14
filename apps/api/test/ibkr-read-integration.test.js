import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startTradingServer } from '../server.js';

const control = '/api/human/broker-read/';
const scope = { allowedScopes: ['broker'] };
const review = (revision) => ({ ...scope, revision, humanReviewed: true });
const select = '/api/session/account-selection';
const account = { revision: 0, accountId: 'DU1' };
const activity = '/api/positions/activity';
const read = { accountId: 'DU1', selectionRevision: 1, allowedScopes: ['broker', 'portfolio'] };
const replies = {
  '/portfolio/accounts': [
    { id: 'DU1', currency: 'USD' },
    { id: 'DUX', currency: 'USD' },
  ],
  '/portfolio/DU1/summary': {
    accountcode: { value: 'DU1' },
    availablefunds: { amount: '103.00', currency: 'USD', timestamp: 1772914200000 },
  },
  '/portfolio/DU1/ledger': {
    USD: { cashbalance: '803.12', settledcash: '456.00', timestamp: 1772914200, acctcode: 'DU1' },
  },
  '/portfolio/DU1/positions/0': [
    {
      acctId: 'DU1',
      conid: 810,
      ticker: 'SYNTH-A',
      currency: 'USD',
      position: '1.25',
      mktValue: '103.00',
      mktPrice: '82.4',
      assetClass: 'STK',
      private_note: 'private position',
    },
  ],
  '/iserver/accounts': {
    accounts: ['DU1', 'DUX'],
    selectedAccount: 'DU1',
    isPaper: true,
    sessionId: 'private session',
  },
  '/iserver/account/orders?accountId=DU1': { snapshot: true, orders: [] },
  '/iserver/account/trades': [],
};

// Exercise the actual transport and application on ephemeral loopback ports.
async function fixture(t, beforeReply) {
  const home = mkdtempSync(join(tmpdir(), 'ibkr-read-http-'));
  const calls = [];
  const rejected = [];
  const gateway = createServer(async (request, response) => {
    const path = request.url.replace(/^\/v1\/api\//, '/');
    calls.push(path);
    if (
      !request.url.startsWith('/v1/api/') ||
      request.method !== 'GET' ||
      request.headers.cookie ||
      request.headers.authorization ||
      !Object.hasOwn(replies, path)
    ) {
      rejected.push([request.method, path]);
      response.writeHead(403).end();
      return;
    }
    await beforeReply?.(path);
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify(replies[path]));
  });
  let server;
  t.after(async () => {
    await server?.close();
    gateway.closeAllConnections();
    await new Promise((resolve) => gateway.close(resolve));
    rmSync(home, { recursive: true, force: true });
    assert.deepEqual(rejected, [], 'Unexpected method, endpoint or forwarded credentials');
  });
  await new Promise((resolve, reject) =>
    gateway.once('error', reject).listen(0, '127.0.0.1', resolve),
  );
  const config = {
    execution: { mode: 'READ_ONLY' },
    scheduler: { enabled: false },
    strategyMonitoring: { enabled: false },
    orderMonitoring: { enabled: false },
    providers: {
      mode: 'live',
      ibkr: {
        accountIds: ['DU1'],
        baseUrl: 'http://127.0.0.1:' + gateway.address().port + '/v1/api',
      },
      limits: { minIntervalMs: 0, timeoutMs: 15000 },
    },
  };
  async function start() {
    await server?.close();
    server = await startTradingServer({ home, config, port: 0 });
    const { origin, url, runtime } = server;
    const auth = await fetch(url, { redirect: 'manual' });
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    const get = (path) => fetch(origin + path, { headers: { cookie } });
    const csrf = (await result(await get('/api/session'))).csrfToken;
    const post = (path, body) =>
      fetch(origin + path, {
        method: 'POST',
        headers: { origin, cookie, 'x-trading-csrf': csrf, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    return { get, post, runtime };
  }
  return { start, calls };
}

async function result(response, status = 200) {
  const body = await response.json();
  assert.equal(response.status, status, JSON.stringify(body.error));
  return response.ok ? body.data : body.error;
}

test('IBKR read-only snapshot persists across restart while disconnect blocks further gateway access', async (t) => {
  const { start, calls } = await fixture(t);
  const { post, runtime } = await start();
  const before = runtime.ledger.read();
  await result(await post(control + 'disconnect', review(0)));
  await result(await post(control + 'connect', { ...review(1), allowedScopes: [] }), 403);
  assert.deepEqual(calls, []);
  const connected = await result(await post(control + 'connect', review(1)));
  assert.equal(connected.status, 'ENABLED');
  assert.deepEqual(connected.lastCheck.accountIds, ['DU1']);
  await result(await post(select, account));
  const response = await post(activity, read);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const fresh = await result(response);
  assert.equal(fresh.readKind, 'NEW_SNAPSHOT');
  assert.equal(fresh.executionPolicy, 'READ_ONLY');
  assert.equal(fresh.liveWritesAllowed, false);
  assert.equal(fresh.tradingAuthority, false);
  assert.equal(fresh.environment, 'PAPER');
  assert.equal(fresh.positions[0].symbol, 'SYNTH-A');
  assert.equal(fresh.cash[0].settledCash, '456.00');
  assert.doesNotMatch(JSON.stringify(fresh), /DUX|private position|private session/);
  assert.deepEqual(calls, ['/portfolio/accounts', '/portfolio/accounts', ...Object.keys(replies)]);
  const fixed = { ...read, snapshotId: fresh.snapshotId };
  const count = calls.length;
  assert.deepEqual(await result(await post(activity, fixed)), {
    ...fresh,
    readKind: 'FIXED_SNAPSHOT',
  });
  const snapshots = runtime.service.store.list('snapshot');
  assert.equal(snapshots.length, 1);
  const off = await result(await post(control + 'disconnect', review(2)));
  assert.equal(off.status, 'DISCONNECTED');
  await result(await post(activity, fixed), 403);
  const next = await start();
  const status = await result(await next.post(control + 'status', scope));
  assert.equal(status.status, 'DISCONNECTED');
  assert.equal(status.revision, 3);
  await result(await next.post(control + 'connect', review(2)), 409);
  const accounts = await result(await next.get('/api/accounts'));
  assert.deepEqual(accounts.accounts, []);
  assert.equal(accounts.unavailable.code, 'BROKER_READ_DISCONNECTED');
  await result(await next.post(activity, fixed), 409);
  assert.equal(calls.length, count);
  const { store } = next.runtime.service;
  assert.deepEqual(store.list('snapshot'), snapshots);
  assert.deepEqual(store.list('tradeIntent'), []);
  assert.deepEqual(store.paperOrders(), []);
  assert.deepEqual(next.runtime.ledger.read(), before);
});

test('human disconnect during a gateway read discards the incomplete account snapshot', async (t) => {
  const pending = Promise.withResolvers();
  const release = Promise.withResolvers();
  const { start, calls } = await fixture(t, async (path) => {
    if (path === '/portfolio/DU1/positions/0') {
      pending.resolve();
      await release.promise;
    }
  });
  const { post, runtime } = await start();
  await result(await post(select, account));
  const response = post(activity, read);
  try {
    await Promise.race([
      pending.promise,
      response.then(() => assert.fail('Activity ended before positions read')),
    ]);
    const disconnected = await result(await post(control + 'disconnect', review(0)));
    assert.equal(disconnected.status, 'DISCONNECTED');
  } finally {
    release.resolve();
  }
  const error = await result(await response, 409);
  assert.equal(error.code, 'BROKER_CONNECTION_CHANGED');
  assert.doesNotMatch(JSON.stringify(error), /DU1|SYNTH-A|private position/);
  assert.equal(calls.at(-1), '/portfolio/DU1/positions/0');
  assert.deepEqual(runtime.service.store.list('snapshot'), []);
  assert.deepEqual(runtime.service.store.list('tradeIntent'), []);
});
