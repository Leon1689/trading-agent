import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

test('daily briefing HTTP validates calendar input, identity, private grants and CSRF without trading access', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'daily-report-api-'));
  let allowed = ['DU1', 'DU2'];
  const runtime = await createStandaloneRuntime({
    home,
    providers: {
      readAccountIds: () => allowed,
      request: async () => {
        throw new Error('No external transport in this fixture');
      },
      capabilities: () => [],
    },
    config: {
      providers: {
        ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ['DU1', 'DU2'] },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = () => assert.fail('Legacy dispatcher');
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-local-configuration-token' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=synthetic-local-configuration-token');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = async (path, input, status = 200) => {
    const result = await raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(input),
    });
    const body = await result.json();
    assert.equal(result.status, status, JSON.stringify(body));
    return body.data ?? body.error;
  };
  const job = await post(
    '/api/monitoring/jobs',
    {
      kind: 'HOLDINGS_BRIEF',
      accountId: 'DU1',
      enabled: false,
      dailySchedule: { kind: 'DAILY', timeZone: 'Asia/Shanghai', localTime: '09:30' },
    },
    201,
  );
  assert.equal(job.dailySchedule.timeZone, 'Asia/Shanghai');
  await post(
    '/api/monitoring/jobs',
    {
      kind: 'HOLDINGS_BRIEF',
      accountId: 'DU1',
      enabled: false,
      dailySchedule: { kind: 'DAILY', timeZone: 'No/Zone', localTime: '09:30' },
    },
    400,
  );
  runtime.service.store.put(
    'holdingsReport',
    'test-report',
    {
      accountId: 'DU1',
      snapshotId: 'test-snapshot',
      requiredScopes: ['broker', 'portfolio', 'market'],
      orderSubmitted: false,
    },
    0,
  );
  const route = '/api/positions/reports/test-report/read';
  const grants = { accountId: 'DU1', allowedScopes: ['broker', 'portfolio', 'market'] };
  assert.equal((await raw(route, { method: 'POST' })).status, 401);
  assert.equal(
    (
      await raw(route, {
        method: 'POST',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify(grants),
      })
    ).status,
    403,
  );
  assert.equal((await post(route, grants)).snapshotId, 'test-snapshot');
  await post(route, { ...grants, accountId: 'DU2' }, 403);
  await post(route, { ...grants, allowedScopes: ['portfolio'] }, 403);
  await post(route, { ...grants, actor: 'human' }, 400);
  allowed = [];
  await post(route, grants, 403);
  assert.deepEqual(runtime.service.store.list('tradeIntent'), []);
});
