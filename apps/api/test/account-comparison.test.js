import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createTradingApi } from '../src/app.ts';
import { createApiPorts } from '../composition.js';

import {
  comparisonFixture,
  statementFixture,
} from '../../../packages/trading/test/account-comparison-fixture.js';

async function browserSession(runtime) {
  const origin = 'http://127.0.0.1:3100';
  const token = 'explicit-synthetic-comparison-token';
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

import {
  riskFixture,
  riskStatements,
} from '../../../packages/trading/test/account-risk-fixture.js';
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'fixed-comparison-http-'));
  const calls = [];
  let rows = [];
  let allowed = ['DU1', 'DU2'];
  const start = () =>
    createStandaloneRuntime({
      home,
      runner: async () => assert.fail('No model needed'),
      providers: {
        readAccountIds: () => allowed,
        capabilities: () => [],
        request: async (name, args) => {
          calls.push(name);
          assert.equal(name, 'broker.snapshot');
          const value = rows.shift();
          assert.equal(value?.accountId, args.accountId);
          return value;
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
  return {
    calls,
    capture: async (fixture = comparisonFixture()) => {
      const { input, values } = fixture;
      rows = Object.values(values);
      for (const key of Object.keys(values)) {
        const accountId = values[key].accountId;
        const result = await runtime.service.accounts.capture({ accountId });
        const mapping = key.endsWith('current')
          ? input.snapshots
          : input.comparison.previousSnapshots;
        mapping[accountId] = result.id;
      }
      return input;
    },
    session: () => browserSession(runtime),
    revoke: () => {
      allowed = ['DU1'];
    },
    restart: async () => {
      await runtime.close();
      runtime = await start();
      return browserSession(runtime);
    },
    state: () =>
      ['snapshot', 'holdingsReport', 'tradeIntent', 'paperFill'].map((kind) =>
        runtime.service.store.list(kind),
      ),
  };
}
test('Hono comparison uses four captured immutable snapshots, survives restart and rechecks read access', async (t) => {
  const f = await setup(t);
  const input = await f.capture();
  const state = f.state();
  const path = '/api/tasks/prepare_portfolio_brief';
  const allowedScopes = ['portfolio', 'compute', 'broker'];
  const api = await f.session();
  const read = async (current) => current.ok(await current.post(path, { input, allowedScopes }));
  const value = await read(api);
  assert.equal(value.status, 'COMPLETE', JSON.stringify(value.missing));
  assert.equal(value.data.comparison.change.amounts.assets, '31.1');
  assert.equal(value.data.comparison.current.accounts[1].snapshotId, input.snapshots.DU2);
  assert.equal(value.data.comparison.provenance, 'FIXED_SNAPSHOTS_WITH_DECLARED_INPUTS');
  const denied = await api.ok(
    await api.post(path, { input, allowedScopes: ['portfolio', 'broker'] }),
  );
  assert.equal(denied.data, null);
  assert.equal(denied.status, 'BLOCKED');
  const after = await f.restart();
  assert.deepEqual((await read(after)).data, value.data);
  f.revoke();
  const revoked = await read(after);
  assert.notEqual(revoked.status, 'COMPLETE');
  assert.equal(revoked.data?.comparison?.current?.totals ?? null, null);
  assert.doesNotMatch(JSON.stringify(revoked), /Synthetic Broker B|remote-9|BETA/);
  assert.equal(f.calls.length, 4);
  assert.deepEqual(f.state(), state);
});
test('manual statements use only explicitly confirmed unverified inputs with no account or storage effects', async (t) => {
  const f = await setup(t);
  const state = f.state();
  const api = await f.session();
  const path = '/api/positions/statement-comparison';
  const request = statementFixture();
  const report = await api.ok(await api.post(path, request));
  assert.equal(report.complete, true);
  assert.equal(report.provenance, 'HUMAN_STATEMENTS_UNVERIFIED');
  assert.equal(report.current.mode, 'STATEMENT');
  assert.equal(report.current.totals.assets, '381.6');
  assert.equal(report.change.kind, 'DAY');
  assert.equal(report.change.amounts.assets, '31.1');
  assert.equal(report.tradingAuthority, false);
  assert.ok(
    report.current.accounts.every((account) =>
      account.positions.every((row) => row.authority === 'DECLARED'),
    ),
  );
  for (const change of [
    (data) => delete data.completeAtStatedTimes,
    (data) => (data.allowedScopes = ['compute']),
    (data) => (data.allowedScopes = ['portfolio', 'trade']),
    (data) => (data.material.settings.previousSnapshots = { DU1: 'other' }),
    (data) => (data.material.current[0].positions[0].brokerOrderId = 'order'),
    (data) => (data.material.current[0].mode = 'live'),
    (data) => (data.material.current[0].cash[0].cash = 100),
    (data) => (data.material.current[0].source = ' '),
    (data) => (data.material.previous[1].accountId = 'DU3'),
    (data) => (data.material.previous[0].id = data.material.current[0].id),
  ]) {
    const bad = structuredClone(request);
    change(bad);
    assert.equal((await api.post(path, bad)).status, 400, String(change));
  }
  request.material.current[1].custodyAccountId = request.material.current[0].custodyAccountId;
  const duplicate = await api.ok(await api.post(path, request));
  assert.equal(duplicate.current.totals, null);
  assert.ok(duplicate.issues.includes('DUPLICATE_CUSTODY'));
  assert.deepEqual(f.state(), state);
  assert.deepEqual(f.calls, []);
});

test('account risk Hono ties ETF and normalized delta to immutable rows, survives restart and loses proposals on revocation', async (t) => {
  const f = await setup(t);
  const input = await f.capture(riskFixture());
  const before = f.state();
  const request = { input, allowedScopes: ['broker', 'portfolio', 'compute'] };
  const path = '/api/tasks/prepare_portfolio_brief';
  const read = async (api) => api.ok(await api.post(path, request));
  const first = await f.session();
  const current = await read(first);
  assert.equal(current.status, 'COMPLETE', JSON.stringify(current.missing));
  const report = current.data.comparison;
  assert.equal(report.risk.groups[0].adjustment.difference, '-211.2');
  assert.equal(report.risk.groups[0].contributions.at(-1).snapshotId, input.snapshots.DU2);
  assert.equal(report.risk.groups[0].contributions.at(-1).option.basis, 'SNAPSHOT');
  const next = await f.restart();
  assert.deepEqual((await read(next)).data.comparison, report);
  const statements = await next.ok(
    await next.post('/api/positions/statement-comparison', riskStatements()),
  );
  assert.deepEqual(statements.risk.totals, report.risk.totals);
  assert.equal(statements.risk.groups[0].contributions.at(-1).option.basis, 'SCENARIO');
  f.revoke();
  const revoked = await read(next);
  assert.notEqual(revoked.status, 'COMPLETE');
  assert.equal(revoked.data?.comparison?.risk.totals ?? null, null);
  assert.doesNotMatch(
    JSON.stringify(revoked),
    /Synthetic normalized delta|Synthetic Broker B|211\.2/,
  );
  assert.deepEqual(f.state(), before);
  assert.equal(f.calls.length, 4);
});
