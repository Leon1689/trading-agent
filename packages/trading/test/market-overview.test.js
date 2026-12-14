import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProviders } from '../providers.js';
import {
  MarketOverviewInputSchema,
  MarketOverviewSchema,
} from '../../contracts/src/market-overview.ts';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { resolveConfig } from '../config.js';
import { overviewRequest, overviewResponse } from './market-overview-fixture.js';
const config = {
  fmp: { apiKeyEnv: 'OVERVIEW_TEST_KEY' },
  limits: { minIntervalMs: 0, timeoutMs: 1000 },
};
const provider = (fetchImpl) =>
  createProviders(config, { env: { OVERVIEW_TEST_KEY: 'synthetic-not-a-real-key' }, fetchImpl });
test('overview input bounds identities and at most 90 dates before any network request', async () => {
  for (const request of [
    { ...overviewRequest, exchange: 'NYSE/../orders' },
    { ...overviewRequest, indices: ['AAPL'] },
    { ...overviewRequest, indices: ['^GSPC', '^GSPC'] },
    { ...overviewRequest, indices: [] },
    { ...overviewRequest, treasury: { from: '2026-01-01', to: '2026-04-01' } },
    { ...overviewRequest, treasury: { from: '2026-02-30', to: '2026-03-01' } },
    { ...overviewRequest, baseUrl: 'https://example.invalid' },
  ]) {
    assert.equal(MarketOverviewInputSchema.safeParse(request).success, false);
    await assert.rejects(
      provider(() => assert.fail('Invalid input must not fetch')).request(
        'market.overview',
        request,
      ),
    );
  }
  assert.ok(
    MarketOverviewInputSchema.safeParse({
      ...overviewRequest,
      treasury: { from: '2026-01-01', to: '2026-03-31' },
    }).success,
  );
});
test('fixed read-only FMP paths preserve source date, null units/delays and separate receipt time without leaking credentials', async () => {
  const calls = [];
  const p = provider(async (url, options) => {
    calls.push({ url: String(url), method: options.method });
    assert.equal(options.headers.apikey, 'synthetic-not-a-real-key');
    return Response.json(overviewResponse(url));
  });
  const result = await p.request('market.overview', overviewRequest);
  const data = MarketOverviewSchema.parse(result.data);
  assert.equal(data.status, 'AVAILABLE');
  assert.equal(calls.length, 4);
  assert.ok(
    calls.every(
      (c) =>
        new URL(c.url).origin === 'https://financialmodelingprep.com' &&
        c.method === 'GET' &&
        !c.url.includes('key'),
    ),
  );
  assert.equal(data.hours.timing.asOf, null);
  assert.equal(data.hours.isMarketOpen, false);
  assert.equal(data.indices[0].value, '6000.25');
  assert.equal(data.indices[0].change, '0');
  assert.equal(data.indices[0].timing.feedDelaySeconds, null);
  assert.equal(data.treasury[0].date, '2026-12-04');
  assert.equal(data.treasury[0].rates.year10, '4.2');
  assert.equal(data.treasury[0].rates.month1, null);
  assert.equal(data.treasury[0].timing.asOf, null);
  assert.equal(data.treasury[0].unit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(result.mode, 'delay_unverified');
  assert.doesNotMatch(JSON.stringify(result), /synthetic-not-a-real-key/);
});
test('bad identity, duplicates, malformed numbers and dates isolate failures without reporting sample data', async () => {
  for (const bad of [
    [{ symbol: '^DJI', price: 10 }],
    [{ symbol: '^GSPC', price: 'NaN' }],
    [
      { symbol: '^GSPC', price: 10 },
      { symbol: '^GSPC', price: 11 },
    ],
  ]) {
    const p = provider(async (url) =>
      Response.json(new URL(url).pathname.endsWith('/quote') ? bad : overviewResponse(url)),
    );
    const r = (await p.request('market.overview', overviewRequest)).data;
    assert.equal(r.status, 'PARTIAL');
    assert.equal(r.indices.length, 0);
    assert.equal(r.issues.length, 2);
    assert.ok(r.treasury.length);
  }
  for (const bad of [
    [{ date: '2026-12-05' }],
    [{ date: '2026-12-04' }, { date: '2026-12-04' }],
    [{ date: '2026-12-04', year10: true }],
  ]) {
    const p = provider(async (url) =>
      Response.json(
        new URL(url).pathname.endsWith('/treasury-rates') ? bad : overviewResponse(url),
      ),
    );
    const r = (await p.request('market.overview', overviewRequest)).data;
    assert.equal(r.status, 'PARTIAL');
    assert.equal(r.treasury.length, 0);
    assert.equal(r.indices.length, 2);
  }
  const p = provider(async () =>
    Response.json({ error: 'synthetic-not-a-real-key' }, { status: 503 }),
  );
  const r = await p.request('market.overview', overviewRequest);
  assert.equal(r.data.status, 'UNAVAILABLE');
  assert.equal(r.complete, false);
  assert.doesNotMatch(JSON.stringify(r), /synthetic-not-a-real-key/);
});
test('market status keeps unknown values and rejects another exchange or invalid timezone', async () => {
  for (const bad of [
    { exchange: 'NYSE' },
    { exchange: 'NASDAQ', timezone: 'invalid-zone' },
    { exchange: 'NASDAQ', isMarketOpen: 'false' },
  ]) {
    const p = provider(async (url) =>
      Response.json(
        new URL(url).pathname.endsWith('/exchange-market-hours') ? [bad] : overviewResponse(url),
      ),
    );
    const r = (await p.request('market.overview', overviewRequest)).data;
    assert.equal(r.hours, null);
    assert.equal(r.status, 'PARTIAL');
  }
  const p = provider(async (url) =>
    Response.json(
      new URL(url).pathname.endsWith('/exchange-market-hours')
        ? [{ exchange: 'NASDAQ' }]
        : overviewResponse(url),
    ),
  );
  const r = (await p.request('market.overview', overviewRequest)).data;
  assert.equal(r.hours.isMarketOpen, null);
  assert.equal(r.hours.timezone, null);
});
test('abort stops the composed read sequence and unconfigured sources never fetch', async () => {
  const controller = new AbortController();
  let calls = 0;
  const p = provider(async (url) => {
    calls++;
    controller.abort();
    return Response.json(overviewResponse(url));
  });
  await assert.rejects(
    p.request('market.overview', overviewRequest, { signal: controller.signal }),
  );
  assert.equal(calls, 1);
  await assert.rejects(
    createProviders({}, { fetchImpl: () => assert.fail('Unconfigured') }).request(
      'market.overview',
      overviewRequest,
    ),
    { code: 'UNCONFIGURED' },
  );
});
test('research task composes overview under market scope without extra tools, broad research or execution, and rejects a mismatched fixture', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'overview-task-'));
  const store = new TradingStore(join(home, 'workbench.sqlite'));
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  let calls = 0;
  const p = provider(async (url) => {
    calls++;
    return Response.json(overviewResponse(url));
  });
  const runtime = createTaskRuntime({ store, providers: p, limits: resolveConfig().limits });
  const input = { question: 'Read requested overview', overview: overviewRequest };
  const denied = await runtime.tasks.research_market(input, { allowedScopes: [] });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(calls, 0);
  const result = await runtime.tasks.research_market(input, { allowedScopes: ['market'] });
  assert.equal(result.submitted, false);
  assert.equal(result.status, 'PARTIAL');
  assert.equal(calls, 4);
  assert.equal(result.data.securities.length, 0);
  assert.equal(result.data.overview.data.hours.exchange, 'NASDAQ');
  assert.equal(Object.keys(runtime.tasks).length, 10);
  assert.deepEqual(store.list('tradeIntent'), []);
  const wrong = structuredClone(result.data.overview.data);
  wrong.requested.exchange = 'NYSE';
  wrong.hours.exchange = 'NYSE';
  const bad = createTaskRuntime({
    store,
    providers: createProviders({ mode: 'synthetic', fixtures: { 'market.overview': wrong } }),
    limits: resolveConfig().limits,
  });
  const rejected = await bad.tasks.research_market(input, { allowedScopes: ['market'] });
  assert.equal(rejected.data.overview, null);
  assert.ok(rejected.missing.some((x) => x.reason === 'SOURCE_QUERY_MISMATCH'));
});
