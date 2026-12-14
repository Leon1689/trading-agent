import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

test('budget configuration is a strict authenticated UI capability with optimistic versions and no new model tools', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'budget-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      execution: {
        mode: 'IBKR_PAPER',
        ibkr: {
          baseUrl: 'http://127.0.0.1:59999/v1/api',
          environment: 'PAPER',
          accountIds: ['DU1'],
        },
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
  const route = '/api/execution-budgets';
  const input = {
    accountId: 'DU1',
    currency: 'USD',
    status: 'ACTIVE',
    cashLimitMinor: '100000',
    feeReserveMinor: '100',
    shareLimits: [{ symbol: 'TEST', shares: '100' }],
    maxOrdersPerWindow: 2,
    windowMs: 60000,
    revision: 0,
    acknowledgedAllocationBasis: true,
  };
  const write = async (value, expected = 200) => {
    const result = await raw(route, {
      method: 'PUT',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(value),
    });
    const body = await result.json();
    assert.equal(result.status, expected, JSON.stringify(body));
    return body.data ?? body.error;
  };
  assert.equal((await raw(route)).status, 401);
  assert.equal(
    (
      await raw(route, {
        method: 'PUT',
        headers: { cookie, origin, 'content-type': 'application/json' },
        body: JSON.stringify(input),
      })
    ).status,
    403,
  );
  const initial = (await (await raw(route, { headers: { cookie } })).json()).data;
  assert.deepEqual(initial, [{ accountId: 'DU1', policy: null }]);
  const saved = await write(input);
  assert.equal(saved.revision, 1);
  await write(input, 409);
  await write({ ...input, revision: 1, actor: 'human' }, 400);
  await write({ ...input, revision: 1, acknowledgedAllocationBasis: false }, 400);
  await write({ ...input, revision: 1, cashLimitMinor: '-1' }, 400);
  await write({ ...input, accountId: 'DU2' }, 409);
  await write({ ...input, revision: 1, status: 'PAUSED' });
  assert.equal(runtime.service.store.require('executionBudget', 'DU1').status, 'PAUSED');
  assert.equal(runtime.service.modelTools(['trade']).length, 10);
  assert(
    !runtime.service.modelTools(['trade']).some((tool) => /budget|confirm|submit/.test(tool.name)),
  );
  assert.deepEqual(runtime.service.store.list('tradeIntent'), []);
});
