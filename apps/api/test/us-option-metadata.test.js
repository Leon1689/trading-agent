import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { request, study, sources, op } from '../../../packages/trading/test/us-option-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.now();
const endpoint = '/api/tasks/research_market';
const body = (input = study('TEST', true), allowedScopes = ['market', 'compute']) => ({
  input,
  allowedScopes,
});
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'test-us-opt-chain-'));
  const calls = [];
  const { provider } = sources();
  const runtime = await createStandaloneRuntime({
    home,
    now: Date.now,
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
      launchToken: 'synthetic-test-us-opt-only-test-token-01',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-test-us-opt-only-test-token-01');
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

test('US option task HTTP request cannot set feed, credentials, orders, terms limit or trade permissions', async (t) => {
  const { send, data, calls, raw } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body(), { 'x-trading-csrf': 'stale' })).status, 403);
  for (const scopes of [[], ['market'], ['compute'], ['broker']])
    assert.equal((await data(await send(body(study(), scopes)))).status, 'BLOCKED');
  for (const opts of [
    { feed: 'opra' },
    { apiKey: 'secret' },
    { accountId: 'DU01' },
    { submit: true },
    { show_deliverables: true },
    { url: 'https://example.invalid' },
    { maxPages: 900 },
  ]) {
    const res = await send(body({ ...study(), options: { ...request(), ...opts } }));
    if (res.ok) assert.equal((await data(res)).status, 'BLOCKED');
    else assert.equal(res.status, 400);
  }
  assert.equal(calls.length, 0);
});
test('US option HTTP screening reads bound pages, separates denied metadata, and cannot create order state', async (t) => {
  const { send, calls, data, store } = await fixture(t);
  const read = async (symbol) =>
    TaskResultSchema.parse(await data(await send(body(study(symbol, true)))));
  const v = await read('TEST');
  assert.equal(v.status, 'PARTIAL');
  assert.equal(v.data.optionScreening.ranked.length, 1);
  assert.deepEqual(
    v.data.optionScreening.contractCoverage.map((c) => c.matched),
    [2, 1],
  );
  assert.equal(v.data.optionChain.data[1].supplierMetrics.reporting.matchPage, 2);
  assert.deepEqual(
    calls.map((x) => x.input.cursor),
    [undefined, 'NEXT-SNAPSHOT'],
  );
  const rejected = await read('DENIED');
  assert(rejected.missing.some((x) => x.reason === 'ACCESS_DENIED'));
  assert.equal(rejected.data.optionChain, null);
  const partial = await read('LATE');
  assert(partial.data.optionScreening.contractCoverage.every((x) => x.status === 'FAILED'));
  assert.equal(partial.data.optionScreening.eligibleCount, 0);
  assert(calls.every((x) => x.name === op));
  assert.equal(calls.length, 5);
  for (const r of [v, rejected, partial]) {
    assert.deepEqual(r.effects, []);
    assert(!r.submitted);
    assert.doesNotMatch(
      JSON.stringify(r),
      /sample-a-private|sample-b-private|NEXT-CONTRACT|must-be-omitted/,
    );
  }
  for (const key of ['tradeIntent', 'approval', 'strategyMonitor', 'paperFill'])
    assert.deepEqual(store.list(key), []);
});
