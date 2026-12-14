import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { wheelFixture } from '../../../packages/trading/test/wheel-brief-fixture.js';

test('persisted exact cash reaches Hono Wheel briefs only for the human-bound account and revision', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'wheel-cost-api-'));
  const config = {
    scheduler: { enabled: false },
    providers: {
      mode: 'synthetic',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1', 'DU2'] },
      fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
    },
  };
  let runtime = await createStandaloneRuntime({ home, config });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const change = (action, data) =>
    runtime.ledger.change({ action, data, revision: runtime.ledger.read().revision });
  change('savePosition', {
    symbol: 'TEST',
    shares: 200,
    nominalCost: '11000',
    openingNetPremium: '500',
    asOf: '2026-12-09',
  });
  change('saveTrade', {
    id: 'option-filled',
    symbol: 'TEST',
    strategy: 'CC',
    status: 'closed',
    contracts: 2,
    openPremium: '123.45',
    buybackCost: '20.10',
    fees: '1.35',
    date: '2026-12-09',
  });
  for (const accountId of ['DU1', 'DU2']) {
    const { snapshot } = wheelFixture();
    snapshot.accountId = accountId;
    snapshot.data.accountId = accountId;
    runtime.service.store.put('snapshot', `cost-${accountId}`, snapshot, 0);
  }
  const login = async () => {
    const origin = 'http://127.0.0.1:3100';
    const app = createTradingApi({
      ports: createApiPorts(runtime),
      security: { origin, launchToken: 'synthetic-wheel-cost-token-with-32-characters' },
    });
    const raw = (path, init = {}) =>
      app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
    const auth = await raw('/auth?token=synthetic-wheel-cost-token-with-32-characters');
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
    return async (path, body, status = 200) => {
      const response = await raw(path, {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
        body: JSON.stringify(body),
      });
      const value = await response.json();
      assert.equal(response.status, status, JSON.stringify(value));
      return value.data;
    };
  };
  let post = await login();
  const report = async (accountId) =>
    post('/api/tasks/prepare_portfolio_brief', {
      input: {
        accountIds: [accountId],
        snapshots: { [accountId]: `cost-${accountId}` },
        includeNews: false,
        includeWheel: true,
      },
      allowedScopes: ['broker', 'portfolio', 'ledger'],
    });
  const unbound = await report('DU1');
  assert.equal(unbound.data.wheel.length, 1, JSON.stringify(unbound));
  assert.equal(unbound.data.wheel[0].holdings[0].actualCostPerShare, null);
  await post('/api/human/ledger-bindings', {
    symbol: 'TEST',
    ledgerRevision: 2,
    expectedBindingRevision: 0,
    accountId: 'DU1',
    currency: 'USD',
  });
  let h = (await report('DU1')).data.wheel[0].holdings[0];
  assert.equal(h.nominalCost, '11000');
  assert.equal(h.netPremium, '602');
  assert.equal(h.actualCostPerShare, '51.99');
  assert.equal(h.brokerCostBasis, '55');
  assert.equal((await report('DU2')).data.wheel[0].holdings[0].nominalCost, null);
  await runtime.close();
  runtime = await createStandaloneRuntime({ home, config });
  post = await login();
  assert.equal((await report('DU1')).data.wheel[0].holdings[0].actualCostPerShare, '51.99');
  const input = {
    symbol: 'TEST',
    revision: 2,
    reason: 'actual fee corrected',
    sourceRef: 'synthetic fee receipt',
    correction: {
      kind: 'OPTION_CASH_FLOW',
      tradeId: 'option-filled',
      grossCents: 12345,
      buybackCents: 2010,
      feesCents: 235,
      date: '2026-12-09',
      note: '',
    },
  };
  const preview = await post('/api/human/ledger-corrections/preview', {
    input,
    allowedScopes: ['ledger'],
  });
  await post('/api/human/ledger-corrections/save', {
    input: { ...input, digest: preview.digest, humanReviewed: true },
    allowedScopes: ['ledger'],
  });
  assert.equal(runtime.ledger.view().rows[0].netPremium, 601);
  assert.equal((await report('DU1')).data.wheel[0].holdings[0].nominalCost, null);
  await post('/api/human/ledger-bindings', {
    symbol: 'TEST',
    ledgerRevision: 3,
    expectedBindingRevision: 1,
    accountId: 'DU1',
    currency: 'USD',
  });
  h = (await report('DU1')).data.wheel[0].holdings[0];
  assert.equal(h.netPremium, '601');
  assert.equal(h.actualCostPerShare, '51.995');
  assert.equal(h.brokerCostBasis, '55');
  assert.equal(runtime.service.store.list('tradeIntent').length, 0);
});
