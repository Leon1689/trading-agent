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
  board,
  overview,
} from '../../../packages/trading/test/daily-market-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse('2098-01-02T00:00:00Z');
const endpoint = '/api/tasks/research_market';
const body = (input = query(), allowedScopes = ['market']) => ({ input, allowedScopes });
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'daily-board-'));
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
      launchToken: 'synthetic-daily-only-test-token-01',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-daily-only-test-token-01');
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

test('daily market HTTP routes deny missing authentication, forbidden input and cross-purpose claims before reads', async (t) => {
  const { send, raw, calls, data } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body(), { 'x-trading-csrf': 'wrong' })).status, 403);
  for (const scopes of [[], ['trade'], ['compute']]) {
    const v = await data(await send(body(query(), scopes)));
    assert.equal(v.status, 'BLOCKED');
    assert(!v.submitted);
    assert(!v.data);
  }
  for (const extra of [
    { symbols: ['TEST'] },
    { fileIds: ['a'] },
    { daily: board({ page: 2 }) },
    { daily: board({ minAmount: 123 }) },
    { daily: board({ url: 'https://other.invalid' }) },
    { daily: { ...overview(), treasury: { year: 2024, query: 'other' } } },
  ]) {
    const reply = await send(body({ ...query(), ...extra }));
    if (reply.ok) assert.equal((await data(reply)).status, 'BLOCKED');
    else assert.equal(reply.status, 400);
  }
  assert.deepEqual(calls, []);
});
test('daily market API delivers only the filtered page, advances by snapshot and never sends filter data upstream', async (t) => {
  const { send, calls, data, store } = await fixture(t);
  const read = async (v) => TaskResultSchema.parse(await data(await send(body(query(v)))));
  const first = await read(board({ search: 'Entry' }));
  const { snapshot, rows } = first.data.daily.stocks;
  assert.equal(rows.length, 5);
  assert.equal(first.status, 'COMPLETE');
  const next = await read(board({ snapshot, page: 2, search: 'Entry' }));
  assert.equal(next.data.daily.stocks.rows.length, 4);
  assert.equal(next.data.daily.stocks.rows[0].rank, 6);
  const ov = await read(overview());
  assert.equal(ov.data.daily.rates.data.observation.day, '2024-05-08');
  assert.deepEqual(calls, [
    { name: 'market.twseStocks', input: {} },
    { name: 'market.twseStocks', input: { snapshot } },
    { name: 'market.twseIndex', input: {} },
    { name: 'market.parCurve', input: { year: 2024 } },
  ]);
  for (const value of [first, next, ov]) {
    assert(!value.submitted);
    assert.deepEqual(value.effects, []);
    assert.doesNotMatch(JSON.stringify(value), /never-copy/);
  }
  for (const key of ['tradeIntent', 'approval', 'strategyMonitor', 'paperFill'])
    assert.deepEqual(store.list(key), []);
});
