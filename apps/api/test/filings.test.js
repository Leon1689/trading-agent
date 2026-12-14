import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  request,
  packet,
  price,
  seller,
  second,
} from '../../../packages/trading/test/filing-fixture.js';
import { TaskResultSchema } from '../../../packages/contracts/src/trading-tasks.ts';
const at = Date.parse('2098-01-02T00:00:00Z');
const endpoint = '/api/tasks/research_market';
const body = (symbol, allowedScopes = ['market', 'compute']) => ({
  input: request(symbol),
  allowedScopes,
});
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'filing-comparison-'));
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
    assert.equal(name, 'market.filings');
    return packet(input);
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
      launchToken: 'synthetic-filings-only-test-token',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-filings-only-test-token');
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

test('public filing Hono route checks auth, CSRF, both scopes, strict fields and exclusivity before any data access', async (t) => {
  const { send, raw, calls, data } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await send(body(), { 'x-trading-csrf': 'bad' })).status, 403);
  for (const scopes of [[], ['market'], ['compute'], ['portfolio', 'trade']]) {
    const v = await data(await send(body(undefined, scopes)));
    assert.equal(v.status, 'BLOCKED');
    assert.equal(v.submitted, false);
    assert.equal(v.data, null);
  }
  for (const extra of [
    { symbols: ['AAA'] },
    { fileIds: ['X'] },
    { saveReport: { title: 'test' } },
    { securityReview: true },
    { filingResearch: { ...request().filingResearch, source: 'other' } },
    { filingResearch: { ...request().filingResearch, companies: [seller, seller] } },
    { calculation: { kind: 'events' } },
  ]) {
    const res = await send({ ...body(), input: { ...request(), ...extra } });
    if (res.ok) assert.equal((await data(res)).status, 'BLOCKED');
    else assert.equal(res.status, 400);
  }
  assert.deepEqual(calls, []);
});
test('public filing Hono preserves all issuers and raw source times without exposing valuations upstream or writing orders', async (t) => {
  const { send, calls, data, store } = await fixture(t);
  const companies = [seller, second].map((v) => ({ ...v, valuation: price }));
  const v = TaskResultSchema.parse(await data(await send(body(companies))));
  assert.equal(v.status, 'COMPLETE');
  assert.deepEqual(v.data.filingReport.requested.companies, companies);
  assert.equal(v.data.filingReport.executionAllowed, false);
  assert.deepEqual(v.effects, []);
  assert.equal(v.submitted, false);
  assert.equal(v.sources.length, 2);
  for (const [i, row] of v.data.filingReport.companies.entries()) {
    assert.equal(row.symbol, companies[i].symbol);
    assert.equal(row.mode, 'SYNTHETIC');
    assert.equal(row.packet.facts.length, 14);
    assert(Date.parse(row.packet.factsReceivedAt) >= Date.parse(row.packet.indexReceivedAt));
    assert.equal(row.ratios[6].value, '50.025025');
    assert.equal(row.packet.facts.find((m) => m.id === 'eps').value, '1.200');
    assert.equal(v.sources[i].source, 'SYNTHETIC');
  }
  assert.equal(calls.length, 2);
  assert(calls.every((v) => v.name === 'market.filings' && !('valuation' in v.input)));
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(store.list('approval').length, 0);
});
