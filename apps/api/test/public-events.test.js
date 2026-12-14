import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  query,
  sources,
  revision,
  company,
} from '../../../packages/trading/test/public-event-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse('2098-01-02T00:00:00Z');
const endpoint = '/api/tasks/research_market';
const body = (input = query(), allowedScopes = ['market']) => ({ input, allowedScopes });
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'public-index-'));
  const clock = at;
  const calls = [];
  const { provider } = sources();
  const runtime = await createStandaloneRuntime({
    home,
    now: () => clock,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model'),
  });
  runtime.service.providers.request = async (name, input) => {
    calls.push({ name, input });
    return provider.request(name, input);
  };
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No legacy dispatcher');
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: {
      origin,
      launchToken: 'synthetic-events-only-test-token',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-events-only-test-token');
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const session = await raw('/api/session', { headers: { cookie } });
  const csrf = (await session.json()).data.csrfToken;
  const write = (path, input, extra = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...extra,
      },
      body: JSON.stringify(input),
    });
  const data = async (response) => {
    assert(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return {
    send: async (payload, headers) => write(endpoint, payload, headers),
    raw,
    calls,
    data,
    store: runtime.service.store,
  };
}

test('public index Hono boundary rejects missing credentials, wrong permissions and mixed tasks before any source call', async (t) => {
  const { send, raw, calls, data } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body(), { 'x-trading-csrf': 'bad' })).status, 403);
  for (const s of [[], ['portfolio', 'trade'], ['compute']]) {
    const b = await data(await send(body(query(), s)));
    assert.equal(b.status, 'BLOCKED');
    assert(!b.submitted);
    assert(!b.data);
  }
  const input = query();
  for (const extra of [
    { fileIds: ['local'] },
    { symbols: ['TEST'] },
    { publicEvents: { ...input.publicEvents, host: 'other' } },
    { publicEvents: { categories: ['COMPANY'] } },
    { screen: { category: 'active' } },
  ]) {
    const reply = await send(body({ ...input, ...extra }));
    if (reply.ok) assert.equal((await data(reply)).status, 'BLOCKED');
    else assert.equal(reply.status, 400);
  }
  assert.deepEqual(calls, []);
});
test('event Hono task returns authoritative dates from separate operations, keeps search local and never submits', async (t) => {
  const { send, calls, data, store } = await fixture(t);
  const input = query(['COMPANY', 'MACRO'], { keyword: 'AAA', dateField: 'REVISION' });
  const b = TaskResultSchema.parse(await data(await send(body(input))));
  assert.equal(b.status, 'PARTIAL');
  assert.deepEqual(calls, [
    { name: 'market.disclosures', input: company },
    { name: 'market.policy', input: { category: 'MACRO' } },
  ]);
  const report = b.data.publicEvents;
  assert.deepEqual(report.query, input.publicEvents);
  const x = report.results[0].read.data;
  assert.equal(x.rows.length, 1);
  assert.equal(x.rows[0].sourceId, revision);
  assert.equal(x.excluded, 1);
  assert.equal(report.results[1].read.data.rows.length, 0);
  assert.equal(report.results[1].read.data.excluded, 1);
  assert(!b.submitted);
  assert.deepEqual(b.effects, []);
  for (const key of ['tradeIntent', 'approval', 'strategyMonitor', 'paperFill'])
    assert.deepEqual(store.list(key), []);
});
