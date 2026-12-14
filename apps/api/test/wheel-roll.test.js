import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTradingApi } from '../src/app.ts';
import { TradingStore } from '../../../packages/trading/storage.js';
import { createWheelRollAdapter } from '../../../packages/infrastructure/src/wheel-roll-adapter.ts';
import { createHttpRequestAudit } from '../../../packages/infrastructure/src/http-request-audit.ts';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';

test('Hono roll grouping requires human session, CSRF and current account while never touching execution', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'api-roll-'));
  const store = new TradingStore(join(directory, 'synthetic.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const fields = {
    accountId: 'DU1',
    symbol: 'SYN',
    assetClass: 'OPTION',
    right: 'CALL',
    quantity: 2,
    multiplier: 100,
    strike: '100',
    expiration: '2027-01-15',
    limitPrice: '1',
    type: 'LIMIT',
    currency: 'USD',
    timeInForce: 'DAY',
    session: 'REGULAR',
  };
  store.put(
    'tradeIntent',
    'old',
    {
      clientOrderId: 'old',
      status: 'READY',
      fields: { ...fields, conid: 1, side: 'BUY', positionEffect: 'CLOSE' },
    },
    0,
  );
  store.put(
    'tradeIntent',
    'new',
    {
      clientOrderId: 'new',
      status: 'READY',
      fields: { ...fields, conid: 2, side: 'SELL', positionEffect: 'OPEN' },
    },
    0,
  );
  const service = createWheelRollAdapter({
    store,
    readLedger: () => ({ revision: 0, rows: [] }),
    now: () => Date.parse('2026-12-11T00:00Z'),
    allowedAccountIds: () => ['DU1', 'DU2'],
    paperEnabled: () => true,
  });
  const original = store.list('tradeIntent');
  let unrelated = 0;
  const deny = () => {
    unrelated++;
    throw new Error('No execution or provider permitted');
  };
  const origin = 'http://127.0.0.1:3100';
  const token = 'synthetic-roll-launch-token-no-real-credentials';
  const app = createTradingApi({
    security: { origin, launchToken: token },
    ports: {
      requestAudit: createHttpRequestAudit(store),
      bootstrap: deny,
      chats: {},
      positions: {
        accounts: () => ({
          accounts: [{ accountId: 'DU1' }, { accountId: 'DU2' }],
          unavailable: null,
        }),
      },
      inbox: {},
      settings: {},
      orders: {},
      humanOrders: {},
      tasks: Object.fromEntries(TRADING_TASK_NAMES.map((name) => [name, deny])),
      wheelRolls: {
        cash: (id, input, c) =>
          service.cash(id, input, { authority: 'HUMAN_UI', signal: c.signal }),
        list: (accountId, c) =>
          service.list(accountId, { authority: 'HUMAN_UI', signal: c.signal }),
        create: (input, c) => service.create(input, { authority: 'HUMAN_UI', signal: c.signal }),
        recheck: (id, input, c) =>
          service.recheck(id, input, { authority: 'HUMAN_UI', signal: c.signal }),
      },
    },
  });
  const host = { host: '127.0.0.1:3100' };
  assert.equal(
    (await app.request(origin + '/api/human/wheel-rolls?accountId=DU1', { headers: host })).status,
    401,
  );
  const login = await app.request(origin + '/auth?token=' + token, { headers: host });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const get = (route) => app.request(origin + route, { headers: { ...host, cookie } });
  const csrf = (await (await get('/api/session')).json()).data.csrfToken;
  const post = (route, body, withCsrf = true) =>
    app.request(origin + route, {
      method: 'POST',
      headers: {
        ...host,
        cookie,
        origin,
        'content-type': 'application/json',
        ...(withCsrf ? { 'x-trading-csrf': csrf } : {}),
      },
      body: JSON.stringify(body),
    });
  const input = {
    accountId: 'DU1',
    closeOrderId: 'old',
    openOrderId: 'new',
    closeRevision: 1,
    openRevision: 1,
    closeEstimatedFeesCents: '100',
    openEstimatedFeesCents: '100',
  };
  assert.equal((await post('/api/human/wheel-rolls', input, false)).status, 403);
  assert.equal((await post('/api/human/wheel-rolls', { ...input, actor: 'human' })).status, 400);
  const created = await post('/api/human/wheel-rolls', input);
  assert.equal(created.status, 201, await created.clone().text());
  const view = (await created.json()).data;
  assert.equal(view.progress, 'UNRESOLVED');
  assert.equal(view.executionAuthorized, false);
  const cashInput = {
    accountId: 'DU1',
    revision: view.record.revision,
    observationHash: view.observationHash,
    snapshotId: 'snap',
    snapshotRevision: 1,
    priceUnit: 'PER_UNDERLYING_UNIT',
    commissionUnit: 'PER_EXECUTION_TOTAL',
    commissionCurrency: 'USD',
    semanticsConfirmed: true,
  };
  store.put(
    'snapshot',
    'snap',
    {
      immutable: true,
      accountId: 'DU1',
      source: 'synthetic-cash',
      mode: 'synthetic',
      inputAuthority: 'SYNTHETIC_FIXTURE',
      asOf: null,
      receivedAt: '2026-12-11T00:00:00Z',
      data: { accountId: 'DU1', executions: [] },
    },
    0,
  );
  const cashPath = '/api/human/wheel-rolls/' + view.record.id + '/execution-cash';
  assert.equal((await post(cashPath, cashInput, false)).status, 403);
  assert.equal((await post(cashPath, { ...cashInput, semanticsConfirmed: false })).status, 400);
  const cash = await post(cashPath, cashInput);
  assert.equal(cash.status, 200, await cash.clone().text());
  const report = (await cash.json()).data;
  assert.equal(report.observedNetCashCents, null);
  assert.ok(report.close.issues.includes('NO_CONFIRMED_EXECUTION_COSTS'));
  const audit = store.events().filter((e) => e.operation === 'wheel.roll.leg.observed');
  assert.equal(audit.length, 2);
  assert.equal(
    (await post('/api/session/account-selection', { revision: 0, accountId: 'DU2' })).status,
    200,
  );
  assert.equal((await get('/api/human/wheel-rolls?accountId=DU1')).status, 403);
  assert.equal((await post(cashPath, cashInput)).status, 403);
  assert.equal(
    (
      await post('/api/human/wheel-rolls/' + view.record.id + '/recheck', {
        accountId: 'DU1',
        revision: 1,
        observationHash: view.observationHash,
      })
    ).status,
    403,
  );
  assert.equal((await post('/api/human/wheel-rolls', { ...input, accountId: 'DU2' })).status, 409);
  assert.deepEqual((await (await get('/api/human/wheel-rolls?accountId=DU2')).json()).data, []);
  assert.equal(unrelated, 0);
  assert.deepEqual(store.list('tradeIntent'), original);
});
