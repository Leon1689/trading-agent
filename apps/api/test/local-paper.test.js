import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTradingApi } from '../src/app.ts';
import { PaperExecution } from '../../../packages/trading/paper.js';
import { TradingStore } from '../../../packages/trading/storage.js';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';
const origin = 'http://127.0.0.1:3100';
const launchToken = 'synthetic-local-paper-test-launch-token-only';
async function fixture(t, mode = 'LOCAL_PAPER') {
  const home = mkdtempSync(join(tmpdir(), 'paper-http-'));
  const store = new TradingStore(join(home, 'test.sqlite'));
  let now = Date.parse('2026-11-21T15:00:00Z');
  const paper = new PaperExecution(
    store,
    { execution: { mode }, limits: { orderPreviewTtlMs: 300000 } },
    () => now,
  );
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const unused = () => {
    throw new Error('Unrelated broker/model capability called');
  };
  const ports = {
    bootstrap: unused,
    chats: {},
    positions: {},
    inbox: {},
    settings: {},
    orders: {},
    humanOrders: {},
    tasks: Object.fromEntries(TRADING_TASK_NAMES.map((name) => [name, unused])),
    localPaper: {
      status: () => ({ mode, enabled: mode === 'LOCAL_PAPER', synthetic: true }),
      accounts: () => paper.accounts(),
      createAccount: (input) => paper.createAccount(input),
      orders: (id) => paper.orders(id),
      preview: (input) => paper.preview(input),
      confirm: (input) => paper.confirm(input),
      cancel: (input) => paper.cancel(input),
      fill: (input) => paper.fill(input),
    },
  };
  const app = createTradingApi({ ports, security: { origin, launchToken, now: () => now } });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const login = async () => {
    const auth = await raw(`/auth?token=${launchToken}`);
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    const session = await raw('/api/session', { headers: { cookie } });
    const csrf = (await session.json()).data.csrfToken;
    return {
      get: (path) => raw(path, { headers: { cookie } }),
      write: (path, input) =>
        raw(path, {
          method: 'POST',
          headers: { cookie, origin, 'x-trading-csrf': csrf, 'content-type': 'application/json' },
          body: JSON.stringify(input),
        }),
    };
  };
  const client = await login();
  const value = async (response) => {
    assert.equal(response.ok, true, await response.clone().text());
    return (await response.json()).data;
  };
  return {
    store,
    paper,
    client,
    login,
    raw,
    value,
    advance: (ms) => {
      now += ms;
    },
  };
}
const stock = (accountId) => ({
  accountId,
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 100,
  type: 'LIMIT',
  limitPrice: '10.00',
  currency: 'USD',
  timeInForce: 'GTC',
  session: 'REGULAR',
  estimatedFees: '1.00',
});

test('human local journey reserves cash, records partial fills and rejects reuse without a second execution', async (t) => {
  const f = await fixture(t);
  const account = await f.value(
    await f.client.write('/api/local-paper/accounts', {
      name: 'Sandbox',
      currency: 'USD',
      initialCash: '1001.00',
    }),
  );
  const draft = await f.value(
    await f.client.write('/api/human/local-paper/preview', stock(account.id)),
  );
  assert.equal(draft.confirmationToken, undefined);
  assert.equal(f.store.require('order', draft.id).status, 'DRAFT');
  const before = await f.client.write(`/api/human/local-paper/${draft.id}/confirm`, {
    confirmationToken: 'invented',
    actor: 'human',
  });
  assert.equal(before.status, 400);
  const route = `/api/human/local-paper/${draft.id}/confirm`;
  const [first, repeat] = await Promise.all([
    f.client.write(route, { challengeId: draft.challengeId }),
    f.client.write(route, { challengeId: draft.challengeId }),
  ]);
  assert.deepEqual([first.status, repeat.status].sort(), [200, 403]);
  const open = f.store.require('order', draft.id);
  const fillInput = {
    revision: open.revision,
    quantity: 40,
    price: '10.00',
    fee: '0.40',
    eventId: 'partial-1',
  };
  const fill = await f.value(
    await f.client.write(`/api/human/local-paper/${draft.id}/fills`, fillInput),
  );
  assert.equal(fill.source, 'USER_SIMULATION_INPUT');
  assert.deepEqual(
    await f.value(await f.client.write(`/api/human/local-paper/${draft.id}/fills`, fillInput)),
    fill,
  );
  const accounts = await f.value(await f.client.get('/api/local-paper/accounts'));
  assert.equal(accounts[0].cash, '600.60');
  assert.equal(accounts[0].positions.AAPL.quantity, 40);
  const orders = await f.value(
    await f.client.get(`/api/local-paper/accounts/${account.id}/orders`),
  );
  assert.equal(orders[0].tokenHash, undefined);
  assert.equal(orders[0].status, 'PARTIALLY_FILLED');
  await f.value(
    await f.client.write(`/api/human/local-paper/${draft.id}/cancel`, {
      revision: orders[0].revision,
    }),
  );
  assert.equal(f.store.require('order', draft.id).status, 'CANCELLED');
  assert.equal(f.store.list('paperFill').length, 1);
});

test('simulation challenges require their own browser session and expire independently of previews', async (t) => {
  const f = await fixture(t);
  const account = await f.value(
    await f.client.write('/api/local-paper/accounts', {
      name: 'Sandbox',
      currency: 'USD',
      initialCash: '2000',
    }),
  );
  const draft = await f.value(
    await f.client.write('/api/human/local-paper/preview', stock(account.id)),
  );
  const second = await f.login();
  assert.equal(
    (
      await second.write(`/api/human/local-paper/${draft.id}/confirm`, {
        challengeId: draft.challengeId,
      })
    ).status,
    403,
  );
  f.advance(120001);
  assert.equal(
    (
      await f.client.write(`/api/human/local-paper/${draft.id}/confirm`, {
        challengeId: draft.challengeId,
      })
    ).status,
    403,
  );
  assert.equal(f.store.require('order', draft.id).status, 'DRAFT');
});

test('simulation routes reject unauthenticated requests and cannot upgrade READ_ONLY execution', async (t) => {
  const f = await fixture(t, 'READ_ONLY');
  assert.equal((await f.raw('/api/local-paper/accounts')).status, 401);
  assert.equal(
    (
      await f.client.write('/api/local-paper/accounts', {
        name: 'Forbidden',
        currency: 'USD',
        initialCash: '2000',
      })
    ).status,
    403,
  );
  assert.equal(f.store.list('paperAccount').length, 0);
  assert.equal(
    (
      await f.client.write('/api/local-paper/accounts', {
        name: 'Forged',
        currency: 'USD',
        initialCash: '2000',
        mode: 'LOCAL_PAPER',
      })
    ).status,
    400,
  );
});
