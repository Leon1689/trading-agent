import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
test('strategy history query is authenticated, strictly bounded and reads archives without reviving execution', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'strategy-history-api-'));
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-history-token-for-local-test' },
  });
  const raw = (path, headers = {}) =>
    app.request(origin + path, { headers: { host: '127.0.0.1:3100', ...headers } });
  assert.equal((await raw('/api/strategies?state=ARCHIVED')).status, 401);
  const cookie = (await raw('/auth?token=synthetic-history-token-for-local-test')).headers
    .get('set-cookie')
    .split(';')[0];
  for (const query of [
    'state=WRONG',
    'state=ALL&extra=1',
    'limit=0',
    'offset=-1',
    'offset=NaN',
    'limit=201',
  ])
    assert.equal((await raw('/api/strategies?' + query, { cookie })).status, 400, query);
  const result = await raw('/api/strategies?state=ARCHIVED&limit=50&offset=0', { cookie });
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).data, []);
  assert.deepEqual(runtime.service.store.list('tradeIntent'), []);
  assert.deepEqual(runtime.service.store.list('strategyMonitor'), []);
});
