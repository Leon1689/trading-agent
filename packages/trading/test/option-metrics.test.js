import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createProviders } from '../providers.js';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';

test('production option adapter feeds explicit candidate screening while retaining source-page limits and raw units', async () => {
  const current = new Date().toISOString();
  const { instance, calls } = provider({
    raw: { ...snapshot, latestQuote: { bp: 2, ap: 2.05, t: current } },
  });
  const tasks = createTradingTasks({
    now: () => Date.now(),
    createId: () => 'screen-adapter-test',
    market: { options: createTaskProviderPorts(instance).market.options },
  });
  const result = await tasks.research_market(
    {
      question: 'Source screening only',
      options: params,
      optionScreening: {
        maxPages: 1,
        maxResults: 5,
        maxQuoteAgeSeconds: 120,
        maxRelativeSpread: '0.1',
        minOpenInterest: '0',
        openInterestOnOrAfter: '2026-12-01',
      },
    },
    { allowedScopes: ['market', 'compute'] },
  );
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.data.optionScreening.ranked[0].contract, contract);
  assert.equal(result.data.optionScreening.stopReason, 'PAGE_LIMIT');
  assert.equal(result.data.optionScreening.ranked[0].supplierMetrics.openInterest.value, '0');
  assert.equal(result.data.optionScreening.ranked[0].supplierMetrics.feed, 'indicative');
  assert.equal(
    result.data.optionChain.data[0].supplierMetrics.ivUnit,
    'PROVIDER_NATIVE_UNVERIFIED',
  );
  assert.equal(result.submitted, false);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => call.method === 'GET'));
});
import {
  OptionResearchQuerySchema,
  SupplierOptionMetricsSchema,
} from '../../contracts/src/option-metrics.ts';

const contract = 'TEST261218C00100000';
const limits = { minIntervalMs: 0, timeoutMs: 1000, maxBytes: 100000, maxItems: 20 };
const params = { symbol: 'TEST', from: '2026-12-01', to: '2026-12-31', right: 'CALL', limit: 20 };
const snapshot = {
  latestQuote: { bp: 2, ap: 2.5, t: '2026-12-06T12:00:00Z' },
  latestTrade: { p: 2.1, t: '2026-12-05T12:00:00Z' },
  impliedVolatility: '0.25',
  greeks: { delta: 0.5, gamma: 0, theta: '-0.1', vega: 0.2 },
};
const metadata = {
  symbol: contract,
  underlying_symbol: 'TEST',
  expiration_date: '2026-12-18',
  type: 'call',
  strike_price: '100.00',
  open_interest: '0',
  open_interest_date: '2026-12-04',
  size: '10',
  multiplier: '100',
  apiKey: 'never-return-this',
};
function provider({
  rows = [metadata],
  cursor = null,
  raw = snapshot,
  metaStatus = 200,
  configured = true,
} = {}) {
  const calls = [];
  const instance = createProviders(
    {
      limits,
      alpaca: {
        keyEnv: 'K',
        secretEnv: 'S',
        feed: 'indicative',
        ...(configured ? { contractMetadata: { keyEnv: 'MK', secretEnv: 'MS' } } : {}),
      },
    },
    {
      env: { K: 'snapshot-key', S: 'snapshot-secret', MK: 'metadata-key', MS: 'metadata-secret' },
      fetchImpl: async (url, init) => {
        calls.push({
          url: new URL(url),
          method: init.method,
          key: init.headers['APCA-API-KEY-ID'],
        });
        if (url.hostname === 'data.alpaca.markets')
          return Response.json({
            snapshots: { [contract]: raw },
            next_page_token: 'next-source-page',
          });
        assert.equal(
          url.href.startsWith('https://paper-api.alpaca.markets/v2/options/contracts?'),
          true,
        );
        assert.equal(url.searchParams.get('underlying_symbols'), 'TEST');
        assert.equal(url.searchParams.get('expiration_date_gte'), params.from);
        assert.equal(url.searchParams.get('expiration_date_lte'), params.to);
        assert.equal(url.searchParams.get('type'), 'call');
        return Response.json(
          { option_contracts: rows, next_page_token: cursor },
          { status: metaStatus },
        );
      },
    },
  );
  return { instance, calls };
}

test('option source separates quote/trade/Greek/OI times, preserves zero and uses two read-only credentials', async () => {
  const { instance, calls } = provider();
  const result = await instance.request('market.options', params);
  const row = result.data[0];
  const m = row.supplierMetrics;
  assert.deepEqual(
    calls.map((c) => [c.url.hostname, c.method, c.key]),
    [
      ['data.alpaca.markets', 'GET', 'snapshot-key'],
      ['paper-api.alpaca.markets', 'GET', 'metadata-key'],
    ],
  );
  assert.equal(m.impliedVolatility, '0.25');
  assert.equal(m.greeks.gamma, '0');
  assert.equal(m.greeks.rho, null);
  assert.equal(m.ivUnit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(m.greeksAsOf, null);
  assert.equal(m.ivAsOf, null);
  assert.equal(m.quoteAsOf, '2026-12-06T12:00:00.000Z');
  assert.equal(m.tradeAsOf, '2026-12-05T12:00:00.000Z');
  assert.equal(m.openInterest.value, '0');
  assert.equal(m.openInterest.dataDate, '2026-12-04');
  assert.equal(m.openInterest.unit, 'CONTRACTS');
  assert.equal(
    SupplierOptionMetricsSchema.safeParse({
      ...m,
      openInterest: { ...m.openInterest, source: 'UNAVAILABLE' },
    }).success,
    false,
  );
  assert.ok(m.openInterest.receivedAt);
  assert.equal(
    row.multiplier,
    null,
    'Metadata size/multiplier is not promoted to verified deliverables',
  );
  assert.equal(result.nextCursor, 'next-source-page');
  assert.equal(result.complete, false);
  assert.ok(!JSON.stringify(result).includes('never-return-this'));
});

test('metadata is optional, missing/forbidden metadata preserves known Greeks without inventing OI', async () => {
  const disabled = provider({ configured: false });
  const a = await disabled.instance.request('market.options', params);
  assert.equal(disabled.calls.length, 1);
  assert.equal(a.data[0].supplierMetrics.openInterest.reason, 'METADATA_NOT_CONFIGURED');
  const denied = provider({ metaStatus: 403 });
  const b = await denied.instance.request('market.options', params);
  assert.equal(b.data[0].supplierMetrics.greeks.delta, '0.5');
  assert.equal(b.data[0].openInterest, null);
  assert.equal(b.data[0].supplierMetrics.openInterest.reason, 'METADATA_ACCESS_DENIED');
  const partial = provider({ rows: [], cursor: 'more-metadata' });
  const c = await partial.instance.request('market.options', params);
  assert.equal(c.data[0].supplierMetrics.openInterest.reason, 'METADATA_PAGE_INCOMPLETE');
});

test('OI never joins a duplicate, wrong underlying, expiration, side, strike or corrupt row', async () => {
  for (const rows of [
    [metadata, metadata],
    [{ ...metadata, underlying_symbol: 'OTHER' }],
    [{ ...metadata, expiration_date: '2026-12-19' }],
    [{ ...metadata, type: 'put' }],
    [{ ...metadata, strike_price: '101' }],
    [{ ...metadata, open_interest: '-1' }],
    [{ ...metadata, open_interest_date: '2026-02-30' }],
  ]) {
    const { instance } = provider({ rows });
    const result = await instance.request('market.options', params);
    assert.equal(result.data[0].openInterest, null);
    assert.equal(result.data[0].supplierMetrics.openInterest.dataDate, null);
    assert.notEqual(result.data[0].supplierMetrics.openInterest.reason, null);
  }
  const { instance } = provider({
    rows: [{ ...metadata, open_interest: '9007199254740993123', open_interest_date: undefined }],
  });
  const result = await instance.request('market.options', params);
  assert.equal(result.data[0].openInterest, '9007199254740993123');
  assert.equal(result.data[0].supplierMetrics.openInterest.dataDate, null);
});

test('invalid native numbers fail instead of allowing hexadecimal, blank, infinity or negative IV', async () => {
  for (const iv of ['0x20', ' ', 'NaN', '1e309', '-0.2']) {
    const { instance } = provider({
      raw: { ...snapshot, impliedVolatility: iv },
      configured: false,
    });
    await assert.rejects(instance.request('market.options', params), { code: 'UPSTREAM_SCHEMA' });
  }
});

test('new metadata transport refuses every other path and deployment does not accept arbitrary host', async () => {
  const transport = new ReadOnlyTransport(
    { timeoutMs: 1000, maxBytes: 100000, minIntervalMs: 0 },
    { fetchImpl: () => assert.fail('must not fetch') },
  );
  for (const path of [
    '/orders',
    '/account',
    '/options/contracts/../orders',
    '/options/contracts?url=evil',
    '/options/contracts/TEST',
  ])
    await assert.rejects(transport.get('alpaca_contracts', path), { code: 'INVALID_INPUT' });
  assert.throws(
    () =>
      createProviders({
        alpaca: {
          keyEnv: 'K',
          secretEnv: 'S',
          feed: 'opra',
          contractMetadata: { keyEnv: 'MK', secretEnv: 'MS', baseUrl: 'https://elsewhere.invalid' },
        },
      }),
    { code: 'INVALID_CONFIG' },
  );
});

test('aborting an optional metadata read cannot revive a successful option result', async () => {
  const controller = new AbortController();
  const instance = createProviders(
    {
      limits,
      alpaca: {
        keyEnv: 'K',
        secretEnv: 'S',
        feed: 'opra',
        contractMetadata: { keyEnv: 'K', secretEnv: 'S' },
      },
    },
    {
      env: { K: 'fixture', S: 'fixture' },
      fetchImpl: async (url) => {
        if (url.hostname === 'data.alpaca.markets')
          return Response.json({ snapshots: { [contract]: snapshot } });
        controller.abort(new DOMException('Cancelled', 'AbortError'));
        return Response.json({ option_contracts: [metadata] });
      },
    },
  );
  await assert.rejects(instance.request('market.options', params, { signal: controller.signal }), {
    name: 'AbortError',
  });
});

test('options-only research uses existing task and market scope without news, account, model or orders', async () => {
  const { instance, calls } = provider();
  const forbidden = () => assert.fail('unrelated capability');
  const tasks = createTradingTasks({
    now: () => Date.parse('2026-12-06T13:00:00Z'),
    createId: () => 'options-only',
    market: {
      options: createTaskProviderPorts(instance).market.options,
      quote: forbidden,
      profile: forbidden,
      financials: forbidden,
      news: forbidden,
    },
    accounts: { snapshot: forbidden },
    orders: { create: forbidden, preview: forbidden },
  });
  assert.equal(Object.keys(tasks).length, 10);
  const input = { question: 'Read source metrics only', options: params };
  const result = await tasks.research_market(input, { allowedScopes: ['market'] });
  assert.equal(result.data.optionChain.data[0].openInterest, '0');
  assert.equal(result.data.optionChain.nextCursor, 'next-source-page');
  assert.deepEqual(result.data.securities, []);
  assert.deepEqual(result.effects, []);
  assert.equal(result.submitted, false);
  const denied = await tasks.research_market(input, { allowedScopes: [] });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(calls.length, 2);
  for (const query of [
    { ...params, from: '2026-12-31', to: '2026-12-01' },
    { ...params, from: '2026-02-30' },
    { ...params, limit: 101 },
    { ...params, url: 'https://elsewhere.invalid' },
  ])
    assert.equal(OptionResearchQuerySchema.safeParse(query).success, false);
});
