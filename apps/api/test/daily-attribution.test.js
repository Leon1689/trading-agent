import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

import {
  dailyEnvelope,
  dailyProof,
  syntheticNews,
} from '../../../packages/trading/test/daily-attribution-fixture.js';
async function browserSession(runtime) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'isolated-test-token-for-daily-report';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const request = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await request('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await request('/api/session', { headers: { cookie } })).json()).data
    .csrfToken;
  const post = (path, data) =>
    request(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(data),
    });
  const get = (path) => request(path, { headers: { cookie } });
  const ok = async (response) => {
    assert.ok(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return { post, get, ok };
}

async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'daily-attribution-http-'));
  let allowed = ['DU1', 'DU2'];
  const calls = [];
  const start = () =>
    createStandaloneRuntime({
      home,
      runner: async () => assert.fail('no model needed'),
      providers: {
        readAccountIds: () => allowed,
        capabilities: () => [],
        request: async (name, args) => {
          calls.push(name);
          const snapshot = dailyEnvelope();
          const common = {
            source: snapshot.source,
            mode: snapshot.mode,
            asOf: snapshot.asOf,
            receivedAt: snapshot.receivedAt,
            missing: [],
          };
          if (name === 'broker.accounts')
            return {
              ...common,
              data: allowed.map((accountId) => ({ accountId, currency: 'USD' })),
            };
          if (name === 'broker.snapshot') {
            assert.equal(args.accountId, 'DU1');
            return snapshot;
          }
          if (name === 'market.news') return syntheticNews(args.symbol);
          if (name === 'market.quote')
            return {
              ...common,
              data: [
                {
                  symbol: args.symbol,
                  currency: args.symbol === 'BETA' ? 'EUR' : 'USD',
                  price: args.symbol === 'BETA' ? '30' : '11',
                  asOf: common.asOf,
                },
              ],
            };
          throw new Error('Unexpected request ' + name);
        },
      },
      config: {
        scheduler: { enabled: false },
        orderMonitoring: { enabled: false },
        strategyMonitoring: { enabled: false },
        providers: {
          mode: 'synthetic',
          ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1', 'DU2'] },
        },
      },
    });
  let runtime = await start();
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const { post, ok } = await browserSession(runtime);
  const dailySchedule = { kind: 'DAILY', timeZone: 'America/New_York', localTime: '16:00' };
  const created = await ok(
    await post('/api/monitoring/jobs', {
      kind: 'HOLDINGS_BRIEF',
      accountId: 'DU1',
      dailySchedule,
      enabled: true,
    }),
  );
  const job = await ok(await post('/api/monitoring/jobs/' + created.id + '/run', {}));
  assert.equal(job.lastError, null, JSON.stringify(job.lastError));
  const grants = { accountId: 'DU1', allowedScopes: ['broker', 'portfolio', 'market'] };
  const base = '/api/positions/reports/' + job.reportId;
  const original = await ok(await post(base + '/read', grants));
  return {
    original,
    post,
    ok,
    base,
    grants,
    dailySchedule,
    calls,
    store: () => runtime.service.store,
    revoke: () => {
      allowed = ['DU2'];
    },
    restart: async () => {
      await runtime.close();
      runtime = await start();
      return browserSession(runtime);
    },
  };
}
test('authenticated daily report pins complete evidence, sources and calendar delivery across restart without another broker call', async (t) => {
  const f = await setup(t);
  const { original, grants, base } = f;
  assert.equal(
    original.dailyContribution.status,
    'RECONCILED',
    JSON.stringify(original.dailyContribution),
  );
  assert.equal(original.dailyContribution.accountId, 'DU1');
  assert.equal(original.dailyContribution.snapshotId, original.snapshotId);
  assert.equal(original.dailyContribution.sourceKind, 'SYNTHETIC_FIXTURE');
  assert.equal(original.dailyContribution.totals[0].totalNetPnlCents, '1045');
  assert.deepEqual(original.delivery.schedule, f.dailySchedule);
  assert.equal(original.delivery.trigger, 'MANUAL');
  assert.match(JSON.stringify(original.research), /Synthetic ALPHA event/, JSON.stringify(f.calls));
  assert.match(JSON.stringify(original.research), /Synthetic BETA event/);
  assert.deepEqual(original.holdings.researchSymbols, ['ALPHA', 'BETA']);
  assert(original.nextActions.length > 0);
  assert.equal((await f.post(base + '/read', { ...grants, accountId: 'DU2' })).status, 403);
  assert.equal(
    (await f.post(base + '/read', { ...grants, allowedScopes: ['market'] })).status,
    403,
  );
  const again = await f.restart();
  assert.deepEqual(
    (await again.ok(await again.post(base + '/read', grants))).dailyContribution,
    original.dailyContribution,
  );
  assert.equal(f.calls.filter((v) => v === 'broker.snapshot').length, 1);
  assert.deepEqual(f.store().list('tradeIntent'), []);
  f.revoke();
  assert.equal((await again.post(base + '/read', grants)).status, 403);
});
test('human daily detail rejects contradictory flows before write, stays distinct, and readback verifies source revision', async (t) => {
  const f = await setup(t);
  const { base, post, ok, grants, original } = f;
  const input = {
    ...grants,
    allowedScopes: [...grants.allowedScopes, 'files'],
    revision: original.revision,
    evidence: dailyProof(original.snapshotId),
  };
  await ok(await post('/api/session/account-selection', { accountId: 'DU1', revision: 0 }));
  const route = base + '/contributions';
  const bad = structuredClone(input);
  bad.evidence.dailyDetails.cash[0].externalFlowCents = '0';
  const rejected = await post(route, bad);
  assert.equal(rejected.status, 409);
  const error = (await rejected.json()).error;
  assert.equal(error.code, 'CONTRIBUTION_DAILY');
  assert.match(error.message, /No new version/);
  assert.equal((await post(route, { ...input, allowedScopes: grants.allowedScopes })).status, 403);
  assert.equal(f.store().list('holdingsReport').length, 1);
  const saved = await ok(await post(route, input));
  assert.equal(saved.importedDailyContribution.sourceKind, 'HUMAN_IMPORTED_UNVERIFIED');
  assert.equal(saved.importedDailyContribution.rows[0].tradeCashCents, '-2100');
  assert.equal(saved.importedDailyContribution.tradingAuthority, false);
  assert.equal((await ok(await post(route, input))).id, saved.id);
  assert.equal((await ok(await post(base + '/read', grants))).importedDailyContribution, undefined);
  const child = '/api/positions/reports/' + saved.id + '/read';
  const again = await f.restart();
  assert.deepEqual(
    (await again.ok(await again.post(child, grants))).importedDailyContribution,
    saved.importedDailyContribution,
  );
  assert.equal(f.store().list('holdingsReport').length, 2);
  assert.equal(f.store().list('tradeIntent').length, 0);
  const snapshot = f.store().require('snapshot', original.snapshotId);
  f.store().put('snapshot', original.snapshotId, { ...snapshot }, snapshot.revision);
  assert.equal((await again.post(child, grants)).status, 502);
  assert.equal((await again.post(base + '/read', grants)).status, 502);
});
