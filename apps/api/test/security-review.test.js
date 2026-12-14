import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { request, read, instant } from '../../../packages/trading/test/security-review-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse(instant);
const endpoint = '/api/tasks/research_market';
const body = (symbol, allowedScopes = ['market', 'compute']) => ({
  input: request(symbol),
  allowedScopes,
});
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'security-review-'));
  const clock = at;
  const calls = [];
  const runtime = await createStandaloneRuntime({
    home,
    now: () => clock,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model'),
  });
  runtime.service.providers.request = async (name, input) => {
    calls.push({ name, input });
    return read(name, input);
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
      launchToken: 'synthetic-security-detail-test-token-only',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-security-detail-test-token-only');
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
test('security detail Hono authenticates reads, rejects mismatched scopes and validates fields before provider activity', async (t) => {
  const { send, raw, calls, data } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body('AAA'), { 'x-trading-csrf': 'wrong' })).status, 403);
  for (const scopes of [[], ['compute'], ['market'], ['trade', 'files']]) {
    const r = await data(await send(body('AAA', scopes)));
    assert.equal(r.status, 'BLOCKED');
    assert.equal(r.data, null);
    assert.equal(r.submitted, false);
  }
  for (const extra of [
    { symbols: ['BBB', 'AAA'] },
    { fileIds: ['test'] },
    { history: undefined },
    { options: {} },
  ]) {
    const res = await send({ ...body('AAA'), input: { ...request(), ...extra } });
    if (res.ok) assert.equal((await data(res)).status, 'BLOCKED');
    else assert.equal(res.status, 400);
  }
  assert.equal(calls.length, 0);
});
test('security detail Hono keeps source metadata, period, precise numeric text, separate symbols and empty inputs across the real task composition', async (t) => {
  const { send, data, calls, store } = await fixture(t);
  for (const symbol of ['AAA', 'BBB', 'EMPTY']) {
    const b = body(symbol);
    if (symbol === 'BBB') b.input.financialStatements.period = 'quarter';
    const result = TaskResultSchema.parse(await data(await send(b)));
    const r = result.data.securityReview;
    assert.equal(r.symbol, symbol);
    assert.equal(r.sources.length, 8);
    assert.equal(r.executionAllowed, false);
    assert.deepEqual(result.effects, []);
    assert.equal(result.submitted, false);
    if (symbol === 'EMPTY') {
      assert.equal(result.status, 'PARTIAL');
      assert.equal(r.prices, null);
      assert.equal(r.periods.length, 0);
      assert.equal(r.news.length, 0);
      assert(r.sources.every((s) => s.issues.includes('EMPTY')));
      continue;
    }
    assert.equal(r.prices.lastClose, symbol === 'AAA' ? 139 : 89);
    assert.equal(r.periods[0].period, symbol === 'AAA' ? 'FY' : 'Q4');
    assert.equal(r.periods[0].values.find((m) => m.id === 'priceToEarningsRatio').value, '15.8700');
    assert.equal(r.periods[0].evidence[0].source, 'SYNTHETIC_F08');
    assert.equal(r.sources[2].receivedAt, instant);
    assert.equal(r.news[0].rowIndex, 0);
    assert.deepEqual(
      calls.slice(-8).map((q) => q.input.symbol),
      Array(8).fill(symbol),
    );
  }
  assert.equal(calls.length, 24);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(store.list('approval').length, 0);
  assert.equal(store.paperOrders().length, 0);
  assert.equal(store.list('paperFill').length, 0);
});
