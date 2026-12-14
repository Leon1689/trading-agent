import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-option-close-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      scheduler: { enabled: false },
      providers: {
        mode: 'synthetic',
        ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
        fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.store.put(
    'profile',
    'local',
    { displayName: 'Private fixture name', bio: 'Private fixture bio', mode: 'LOCAL_SINGLE_USER' },
    0,
  );
  runtime.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 200,
      nominalCost: 11000,
      openingNetPremium: 500,
      asOf: '2026-12-08',
    },
  });
  runtime.ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'test-cc',
      symbol: 'TEST',
      strategy: 'CC',
      status: 'open',
      contracts: 3,
      openPremium: 300.01,
      buybackCost: 0,
      fees: 3.01,
      date: '2026-12-08',
    },
  });
  const before = runtime.ledger.read();
  const origin = 'http://127.0.0.1:3100';
  const token = 'personal-data-synthetic-fixture-token-32';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, headers = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const bound = await post('/api/human/ledger-bindings', {
    symbol: 'TEST',
    accountId: 'DU1',
    currency: 'USD',
    ledgerRevision: 2,
    expectedBindingRevision: 0,
  });
  assert.equal(bound.status, 200);
  return { runtime, before, raw, post, home };
}

const access = {
  accountId: 'DU1',
  expectedBindingRevision: 1,
  allowedScopes: ['ledger', 'broker'],
};
const input = () => ({
  revision: 2,
  bindingRevision: 1,
  symbol: 'TEST',
  tradeId: 'test-cc',
  source: {
    kind: 'HUMAN_RECONCILED',
    accountId: 'DU1',
    eventId: 'synthetic-buyback-event',
    sourceRef: 'Synthetic completed option buyback',
  },
  asOf: '2026-12-09',
  contracts: 1,
  openingGrossCents: 10000,
  openingFeesCents: 100,
  buybackCents: 4001,
  closingFeesCents: 101,
});
const base = '/api/human/ledger-option-close/';
const save = (p) => ({
  ...access,
  input: { ...p.input, digest: p.digest, humanReviewed: true, actualBuybackConfirmed: true },
});
test('actual partial buyback HTTP requires human transport, separate scopes, confirmed fills and exact account', async (t) => {
  const f = await fixture(t);
  const body = { ...access, input: input() };
  assert.equal((await f.raw(base + 'preview', { method: 'POST' })).status, 401);
  assert.equal(
    (await f.post(base + 'preview', body, { origin: 'http://evil.example' })).status,
    403,
  );
  assert.equal((await f.post(base + 'preview', body, { 'x-trading-csrf': '' })).status, 403);
  assert.equal(
    (await f.post(base + 'preview', { ...body, allowedScopes: ['ledger'] })).status,
    403,
  );
  assert.equal((await f.post(base + 'preview', { ...body, accountId: 'DU2' })).status, 409);
  assert.equal(
    (
      await f.post(base + 'preview', {
        ...body,
        input: { ...body.input, source: { ...body.input.source, accountId: 'DU2' } },
      })
    ).status,
    409,
  );
  assert.equal((await f.post(base + 'preview', { ...body, actor: 'human' })).status, 400);
  const response = await f.post(base + 'preview', body);
  assert.equal(response.status, 200);
  const p = (await response.json()).data;
  assert.equal(p.after.netOptionCashCents, 75598);
  assert.equal(p.cash.netOptionCashCents, -4102);
  assert.deepEqual(f.runtime.ledger.read(), f.before);
  assert.equal(
    (
      await f.post(base + 'save', {
        ...save(p),
        input: { ...save(p).input, actualBuybackConfirmed: false },
      })
    ).status,
    400,
  );
  assert.equal((await f.post(base + 'save', save(p))).status, 200);
  assert.equal(f.runtime.ledger.view().rows[0].netPremium, 755.98);
  assert.equal((await f.post(base + 'save', save(p))).status, 409);
  assert.equal(f.runtime.ledger.read().revision, 3);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(f.runtime.service.store.list('snapshot').length, 0);
  assert.equal(f.runtime.service.store.require('ledgerAccountBinding', 'TEST').ledgerRevision, 2);
});
test('binding ABA cannot reuse a former buyback preview by patching only the outer request revision', async (t) => {
  const f = await fixture(t);
  const p = (await (await f.post(base + 'preview', { ...access, input: input() })).json()).data;
  assert.equal(
    (
      await f.post('/api/human/ledger-bindings/TEST/unbind', {
        ledgerRevision: 2,
        expectedBindingRevision: 1,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await f.post('/api/human/ledger-bindings', {
        symbol: 'TEST',
        accountId: 'DU1',
        currency: 'USD',
        ledgerRevision: 2,
        expectedBindingRevision: 2,
      })
    ).status,
    200,
  );
  assert.equal((await f.post(base + 'save', save(p))).status, 409);
  assert.equal(
    (await f.post(base + 'save', { ...save(p), expectedBindingRevision: 3 })).status,
    409,
  );
  const changed = {
    ...save(p),
    expectedBindingRevision: 3,
    input: { ...save(p).input, bindingRevision: 3 },
  };
  const denied = await f.post(base + 'save', changed);
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).error.code, 'LEDGER_OPTION_CLOSE_CONFLICT');
  assert.deepEqual(f.runtime.ledger.read(), f.before);
  const fresh = (
    await (
      await f.post(base + 'preview', {
        ...access,
        expectedBindingRevision: 3,
        input: { ...input(), bindingRevision: 3 },
      })
    ).json()
  ).data;
  assert.equal(
    (await f.post(base + 'save', { ...save(fresh), expectedBindingRevision: 3 })).status,
    200,
  );
});
test('the binding database stays locked while the ledger commits, and both locks release after failure', async (t) => {
  const f = await fixture(t);
  const { TradingStore } = await import('../../../packages/trading/storage.js');
  const dbPath = f.runtime.service.store.db
    .prepare('PRAGMA database_list')
    .all()
    .find((row) => row.name === 'main').file;
  const other = new TradingStore(dbPath);
  other.db.exec('PRAGMA busy_timeout=1');
  t.after(() => other.close());
  const p = (await (await f.post(base + 'preview', { ...access, input: input() })).json()).data;
  const original = f.runtime.ledger.saveOptionClose.bind(f.runtime.ledger);
  let checked = false;
  f.runtime.ledger.saveOptionClose = () => {
    assert.throws(
      () =>
        other.put(
          'ledgerAccountBinding',
          'TEST',
          {
            ...other.require('ledgerAccountBinding', 'TEST'),
            status: 'UNBOUND',
            accountId: null,
            currency: null,
          },
          1,
        ),
      /locked|busy/i,
    );
    checked = true;
    throw new Error('synthetic interruption');
  };
  assert.equal((await f.post(base + 'save', save(p))).status, 500);
  assert.equal(checked, true);
  assert.deepEqual(f.runtime.ledger.read(), f.before);
  f.runtime.ledger.saveOptionClose = original;
  assert.equal((await f.post(base + 'save', save(p))).status, 200);
});

test('full runtime restart projects reviewed buyback exactly once with ledger and broker scope', async (t) => {
  const f = await fixture(t);
  const p = (await (await f.post(base + 'preview', { ...access, input: input() })).json()).data;
  assert.equal((await f.post(base + 'save', save(p))).status, 200);
  for (let attempt = 0; attempt < 2; attempt++) {
    const reopened = await createStandaloneRuntime({ home: f.home, config: f.runtime.config });
    try {
      assert.equal(reopened.ledger.view().rows[0].netPremium, 755.98);
      const events = reopened.service.businessEvents
        .read({ allowedScopes: ['ledger', 'broker'], limit: 100 })
        .events.filter((event) => event.payload.optionClose);
      assert.equal(events.length, 1);
      assert.equal(events[0].payload.optionClose.source.eventId, 'synthetic-buyback-event');
      assert.equal(events[0].payload.optionClose.netOptionCashCents, -4102);
      assert.deepEqual(events[0].requiredScopes, ['ledger', 'broker']);
      assert.equal(
        reopened.service.businessEvents
          .read({ allowedScopes: ['ledger'], limit: 100 })
          .events.some((event) => event.payload.optionClose),
        false,
      );
    } finally {
      await reopened.close();
    }
  }
});
