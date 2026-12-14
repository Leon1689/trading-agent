import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { query, sources, defaults, op } from '../../../packages/trading/test/alpha-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse('2098-01-02T00:00:00Z');
const endpoint = '/api/tasks/research_market';
const body = (input = query(), allowedScopes = ['market']) => ({ input, allowedScopes });
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'alpha-chain-'));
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
      launchToken: 'synthetic-alpha-only-test-token-01',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-alpha-only-test-token-01');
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

test('Alpha Vantage HTTP task enforces authentication, scope, query purpose and bounded fields before provider access', async (t) => {
  const { send, raw, calls, data } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body(), { 'x-trading-csrf': 'wrong' })).status, 403);
  for (const scopes of [[], ['broker'], ['compute']]) {
    const r = await data(await send(body(query(), scopes)));
    assert.equal(r.status, 'BLOCKED');
    assert(!r.submitted);
  }
  for (const q of [
    query({ size: 0 }),
    query({ page: 2 }),
    query({ accountId: 'DU1' }),
    query({ symbol: 'bad' }),
    query({ apiKeyEnv: 'OTHER' }),
    query({ access: 'DEMO' }),
    query({ strikeFrom: '4', strikeThrough: '2' }),
    query({ maxDte: 3, minDte: 4 }),
    query({ minOI: 0 }),
    query({ maxSpread: '-1' }),
    query({ url: 'https://example.invalid' }),
    { ...query(), symbols: ['ABC'] },
    { ...query(), daily: { kind: 'OVERVIEW', index: true } },
  ]) {
    const reply = await send(body(q));
    if (reply.ok) assert.equal((await data(reply)).status, 'BLOCKED');
    else assert.equal(reply.status, 400);
  }
  assert.deepEqual(calls, []);
});
test('Alpha Vantage HTTP research returns only a bound page, missing data and read-only provenance across paging and refresh', async (t) => {
  const { send, calls, data, store } = await fixture(t);
  const read = async (opts) =>
    TaskResultSchema.parse(await data(await send(body(query(opts), ['market', 'compute']))));
  const denied = await data(await send(body(query({ minOI: '0' }))));
  assert.equal(denied.status, 'BLOCKED');
  assert.deepEqual(calls, []);
  const first = await read({ limit: 7, sort: 'VOLUME' });
  const p = first.data.alphaOptions;
  assert.equal(first.status, 'PARTIAL');
  assert.equal(p.rows.length, 5);
  assert.deepEqual(calls, [{ name: op, input: { ...defaults, limit: 7, sort: 'VOLUME' } }]);
  const next = await read({ limit: 7, page: 2, sort: 'VOLUME', snapshot: p.snapshot });
  assert.deepEqual(
    next.data.alphaOptions.rows.map((r) => r.strike),
    ['106.00', '105.00'],
  );
  const fresh = await read({ side: 'PUT' });
  assert.equal(fresh.data.alphaOptions.multiplier, null);
  const stale = await read({ snapshot: p.snapshot });
  assert.equal(stale.data.alphaOptions, null);
  assert(stale.missing.some((x) => x.reason === 'REFRESH_SNAPSHOT'));
  assert(calls.every((x) => x.name === op));
  for (const v of [first, next, fresh, stale]) {
    assert(!v.submitted);
    assert.deepEqual(v.effects, []);
    assert.doesNotMatch(JSON.stringify(v), /do-not-export|apikey|password/);
  }
  for (const key of ['tradeIntent', 'approval', 'strategyMonitor', 'paperFill'])
    assert.deepEqual(store.list(key), []);
});
