import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

test('human contribution HTTP binds account/scopes and immutable source with one import despite retry; read grants remain separate', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'contribution-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    providers: {
      readAccountIds: () => ['DU1', 'DU2'],
      capabilities: () => [],
      request: async (name) => {
        assert.equal(name, 'broker.accounts');
        return {
          source: 'synthetic',
          mode: 'synthetic',
          receivedAt: '2025-01-02T22:00:00Z',
          asOf: null,
          data: [
            { accountId: 'DU1', currency: 'USD' },
            { accountId: 'DU2', currency: 'USD' },
          ],
          missing: [],
        };
      },
    },
    config: {
      scheduler: { enabled: false },
      providers: { ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1', 'DU2'] } },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const store = runtime.service.store;
  store.put(
    'snapshot',
    'snap',
    {
      accountId: 'DU1',
      immutable: true,
      source: 'synthetic',
      mode: 'synthetic',
      asOf: '2025-01-02T21:00:00Z',
      data: {
        accountId: 'DU1',
        positions: [{ instrumentId: '1', symbol: 'TEST', currency: 'USD' }],
        cash: [],
      },
    },
    0,
  );
  store.put(
    'holdingsReport',
    'original',
    { accountId: 'DU1', snapshotId: 'snap', requiredScopes: ['broker', 'portfolio', 'market'] },
    0,
  );
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-contribution-local-test-token-not-secret' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=synthetic-contribution-local-test-token-not-secret');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = async (path, value, status = 200) => {
    const result = await raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(value),
    });
    const body = await result.json();
    assert.equal(result.status, status, JSON.stringify(body));
    return body.data ?? body.error;
  };
  const route = '/api/positions/reports/original/contributions';
  const evidence = {
    schemaVersion: 1,
    accountId: 'DU1',
    snapshotId: 'snap',
    sourceId: 'synthetic-import',
    sourceDescription: 'HTTP fixture only',
    sourceObservedAt: '2025-01-02T22:00:00Z',
    periodStartAt: '2025-01-01T21:00:00Z',
    periodEndAt: '2025-01-02T21:00:00Z',
    timeZone: 'UTC',
    basis: 'NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES',
    rows: [
      {
        instrumentId: '1',
        symbol: 'TEST',
        currency: 'USD',
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: '-123',
      },
    ],
    totals: [{ currency: 'USD', totalNetPnlCents: '-123' }],
  };
  const input = {
    accountId: 'DU1',
    revision: 1,
    allowedScopes: ['broker', 'portfolio', 'market', 'files'],
    evidence,
  };
  assert.equal((await raw(route, { method: 'POST' })).status, 401);
  assert.equal(
    (
      await raw(route, {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
    ).status,
    403,
  );
  await post(route, { ...input, actor: 'human' }, 400);
  await post(route, { ...input, accountId: 'DU2' }, 403);
  await post(route, { ...input, allowedScopes: ['broker', 'portfolio', 'market'] }, 403);
  await post('/api/session/account-selection', { revision: 0, accountId: 'DU2' });
  await post(route, input, 403);
  await post('/api/session/account-selection', { revision: 1, accountId: 'DU1' });
  const saved = await post(route, input);
  assert.equal(saved.contributionSummary[0].arithmeticMatched, true);
  assert.equal((await post(route, input)).id, saved.id);
  const grants = { accountId: 'DU1', allowedScopes: ['broker', 'portfolio', 'market'] };
  assert.equal(
    (await post('/api/positions/reports/original/read', grants)).contributionVersions[0].id,
    saved.id,
  );
  await post(
    `/api/positions/reports/${saved.id}/read`,
    { ...grants, allowedScopes: ['files'] },
    403,
  );
  assert.equal(
    (await post(`/api/positions/reports/${saved.id}/read`, grants)).importedContribution.evidence
      .rows[0].netPnlCents,
    '-123',
  );
  assert.equal(store.list('holdingsReport').length, 2);
  assert.deepEqual(store.list('tradeIntent'), []);
});
