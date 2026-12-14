import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichPolymarketTradeActivity } from '../../infrastructure/src/polymarket-trade-window.ts';
import { predictionActivity } from '../../infrastructure/src/prediction-activity.ts';
import {
  PolymarketTradeWindowSchema,
  PolymarketTradePageSchema,
} from '../../contracts/src/polymarket-trade-window.ts';
import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import { buildPredictionActivityBoard } from '../../application/src/prediction-activity.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { createProviders } from '../providers.js';
const end = 1797033600;
const start = end - 86400;
const condition = '0x' + 'a'.repeat(64);
const identity = { condition_id: condition, primary_token_id: '123', secondary_token_id: '456' };
const options = { now: () => end * 1000 + 12345, timeoutMs: 30000, maxPages: 5, maxItems: 100 };
const row = (id = '1') => ({
  id,
  platform: 'polymarket',
  conditionId: condition,
  title: 'Synthetic <script>',
  outcomes: [
    { label: 'Yes', tokenId: '123' },
    { label: 'No', tokenId: '456' },
  ],
  activity: predictionActivity('polymarket', id, { volume24hr: 999, liquidityNum: 9 }),
});
const trade = (time, quantity = '0.1', n = 1) => ({
  proxy_wallet: '0x' + 'b'.repeat(40),
  side: 'BUY',
  condition_id: condition,
  token_id: n % 2 ? '123' : '456',
  outcome_index: n % 2 ? 0 : 1,
  size: quantity,
  price: '0.4',
  timestamp: time,
  transaction_hash: '0x' + String(n).padStart(64, '0'),
});
const page = (data, cursor = null, limit = 100) => ({
  data,
  pagination: { limit, offset: 0, has_more: cursor !== null, next_cursor: cursor },
});
async function enrich(data, opts = options) {
  return (
    await enrichPolymarketTradeActivity(
      [row()],
      { get: async (source) => (source === 'clob' ? identity : page(data, null, opts.maxItems)) },
      opts,
    )
  )[0];
}
test('descending market cursor walk proves the fixed interval and preserves exact filtered taker shares', async () => {
  const calls = [];
  const before = row();
  const clone = structuredClone(before);
  const samples = [
    trade(end + 1, '200', 1),
    trade(end, '0.1', 2),
    trade(start + 1, '0.2', 3),
    trade(start, '300', 4),
  ];
  const [value] = await enrichPolymarketTradeActivity(
    [before],
    {
      get: async (...args) => {
        calls.push(args);
        if (args[0] === 'clob') return identity;
        return args[2].cursor
          ? page(samples.slice(2), 'older-untouched', 2)
          : page(samples.slice(0, 2), 'next+cursor', 2);
      },
    },
    { ...options, maxItems: 2 },
  );
  assert.deepEqual(before, clone);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1].slice(0, 4), [
    'polymarket_history',
    '/v2/trades',
    {
      condition,
      limit: 2,
      taker_only: true,
      filter_type: 'TOKENS',
      filter_amount: '0.01',
    },
    {},
  ]);
  assert.deepEqual(calls[2][2], { ...calls[1][2], cursor: 'next+cursor' });
  const volume = value.activity.volume;
  assert.equal(volume.value, null);
  assert.equal(volume.unit, 'SHARES');
  assert.equal(volume.window.quantity, '0.3');
  assert.equal(volume.window.tradeCount, 2);
  assert.equal(volume.window.coverage, 'REACHED_START');
  assert.equal(volume.window.finalHasMore, true);
  assert.equal(volume.window.observations.length, 4);
  assert.equal(volume.window.minimumQuantity, '0.01');
  assert.equal(JSON.stringify(volume.window).includes('proxy_wallet'), false);
  assert.deepEqual(buildPredictionActivityBoard([value], 'polymarket').volumeOrder, ['1']);
});
test('empty feeds stay unknown; an observed older trade proves zero, and exhausted nonempty coverage can be positive', async () => {
  const empty = await enrich([]);
  assert.equal(empty.activity.volume.value, null);
  assert.equal(empty.activity.volume.window, undefined);
  const old = await enrich([trade(start - 1)]);
  assert.equal(old.activity.volume.window.quantity, '0');
  const sparse = await enrich([trade(end - 1)]);
  assert.equal(sparse.activity.volume.window.quantity, '0.1');
  assert.equal(sparse.activity.volume.window.coverage, 'SOURCE_PAGINATION_EXHAUSTED');
  assert.equal(sparse.activity.change.percentagePoints, null);
});
test('partial, repeated, unordered, subminimum and mismatched source data never produce a partial total', async () => {
  const valid = trade(end);
  const variants = [
    page([valid], 'more'),
    page([valid, valid]),
    page([trade(start), valid]),
    page([{ ...valid, condition_id: '0x' + 'c'.repeat(64) }]),
    page([{ ...valid, token_id: '999' }]),
    page([{ ...valid, outcome_index: 1 }]),
    page([{ ...valid, outcome_index: 999 }]),
    page([{ ...valid, timestamp: end + 13 }]),
    page([{ ...valid, size: '0.001' }]),
    page([{ ...valid, size: 0.1 }]),
    page([{ ...valid, size: '1e999' }]),
    page([valid], null, 999),
    { ...page([valid]), pagination: { ...page([]).pagination, has_more: true } },
    page([], 'more'),
  ];
  for (const data of variants) {
    const [value] = await enrichPolymarketTradeActivity(
      [row()],
      { get: async (source) => (source === 'clob' ? identity : data) },
      { ...options, maxPages: 1 },
    );
    assert.equal(value.activity.volume.window, undefined);
    assert.equal(value.activity.volume.value, null);
  }
  let count = 0;
  const [repeat] = await enrichPolymarketTradeActivity(
    [row()],
    {
      get: async (source) =>
        source === 'clob' ? identity : page([trade(end - count, '1', ++count)], 'repeat'),
    },
    options,
  );
  assert.equal(repeat.activity.volume.window, undefined);
  assert.equal(count, 2);
});
test('persisted totals, coverage, ordering, units and shared price identities are independently validated', async () => {
  const value = await enrich([
    trade(end, '1000000000000', 1),
    trade(start + 1, '0.0100000000000000000000000001', 2),
    trade(start, '1', 3),
  ]);
  assert.equal(value.activity.volume.window.quantity, '1000000000000.0100000000000000000000000001');
  const clone = structuredClone(value);
  clone.id = '2';
  clone.activity.marketId = '2';
  clone.activity.volume.window.marketId = '2';
  clone.activity.volume.window.observations[1].quantity = '0.01';
  clone.activity.volume.window.quantity = '1000000000000.01';
  assert.deepEqual(buildPredictionActivityBoard([clone, value], 'polymarket').volumeOrder, [
    '1',
    '2',
  ]);
  for (const mutate of [
    (w) => (w.quantity = '9'),
    (w) => w.tradeCount++,
    (w) => w.observations.reverse(),
    (w) => (w.observations[0].tokenId = '999'),
    (w) => (w.tokenIds[1] = w.tokenIds[0]),
    (w) => (w.observations[0].quantity = 'x'),
    (w) => (w.requestedStartAt = 'invalid'),
    (w) => {
      w.coverage = 'SOURCE_PAGINATION_EXHAUSTED';
      w.finalHasMore = true;
    },
    (w) => {
      w.observations = w.observations.slice(0, 2);
    },
  ]) {
    const forged = structuredClone(value.activity.volume.window);
    mutate(forged);
    assert.equal(PolymarketTradeWindowSchema.safeParse(forged).success, false);
  }
  const forged = structuredClone(value.activity);
  forged.volume.unit = 'CONTRACTS';
  assert.equal(PredictionActivitySchema.safeParse(forged).success, false);
  const changed = structuredClone(value.activity);
  changed.change = {
    ...changed.change,
    basis: 'DERIVED_OUTCOME_AS_OF_HISTORY',
    estimated: true,
    percentagePoints: 5,
    outcomeIndex: 0,
    outcomeLabel: 'Yes',
    window: {
      source: 'POLYMARKET_DATA_V2_AS_OF',
      tokenId: '123',
      conditionId: condition,
      requestedStartAt: new Date(start * 1000).toISOString(),
      requestedEndAt: new Date(end * 1000).toISOString(),
      readAt: new Date(options.now()).toISOString(),
      maxLagSeconds: 300,
      startObservation: {
        at: new Date(start * 1000).toISOString(),
        price: 0.4,
        resolutionSeconds: 0,
      },
      endObservation: { at: new Date(end * 1000).toISOString(), price: 0.45, resolutionSeconds: 0 },
    },
  };
  assert(PredictionActivitySchema.safeParse(changed).success);
  changed.change.window.tokenId = '456';
  assert.equal(PredictionActivitySchema.safeParse(changed).success, false);
});
test('caller cancellation rejects late responses; internal deadline and identity/sample limits keep other rows honest', async () => {
  const controller = new AbortController();
  let resolve;
  const pending = enrichPolymarketTradeActivity(
    [row()],
    { get: () => new Promise((done) => (resolve = done)) },
    { ...options, signal: controller.signal },
  );
  controller.abort();
  resolve(identity);
  await assert.rejects(pending, { name: 'AbortError' });
  const [late] = await enrichPolymarketTradeActivity(
    [row()],
    {
      get: async () => {
        await new Promise((done) => setTimeout(done, 10));
        return identity;
      },
    },
    { ...options, timeoutMs: 1 },
  );
  assert(late.activity.missing.includes('trade_window_deadline_reached'));
  const duplicate = await enrichPolymarketTradeActivity(
    [row(), row('2')],
    {
      get: () => {
        throw new Error('must not fetch duplicate condition');
      },
    },
    options,
  );
  assert(
    duplicate.every((item) => item.activity.missing.includes('trade_window_identity_unavailable')),
  );
  let calls = 0;
  const rows = Array.from({ length: 11 }, (_, i) => ({
    ...row(String(i + 1)),
    conditionId: '0x' + String(i + 1).padStart(64, '0'),
  }));
  const limited = await enrichPolymarketTradeActivity(
    rows,
    {
      get: async () => {
        calls++;
        throw new Error('source unavailable');
      },
    },
    options,
  );
  assert.equal(calls, 10);
  assert(limited[10].activity.missing.includes('trade_window_sample_limit'));
});
test('read transport retains source numeric lexemes and expands bounded scientific notation without floating rounding', async () => {
  const sample = page([trade(end, '0.0100000000000000000000000001')]);
  const body = JSON.stringify(sample)
    .replace('"0.0100000000000000000000000001"', '0.0100000000000000000000000001')
    .replace('"0.4"', '4e-1');
  const calls = [];
  const transport = new ReadOnlyTransport(
    { timeoutMs: 1000, maxBytes: 10000, minIntervalMs: 0 },
    {
      fetchImpl: async (url, init) => {
        calls.push({ url, init });
        return new Response(body);
      },
    },
  );
  const result = PolymarketTradePageSchema.parse(
    await transport.get('polymarket_history', '/v2/trades', { condition }, {}),
  );
  assert.equal(result.data[0].size, '0.0100000000000000000000000001');
  assert.equal(result.data[0].price, '0.4');
  assert.equal(calls[0].url.origin, 'https://data-api.polymarket.com');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(new Headers(calls[0].init.headers).has('authorization'), false);
  await assert.rejects(() => transport.get('polymarket_history', '/v2/orders', {}, {}));
});
test('normal market research obtains matching price and trade windows through fixed public GETs and preserves Gamma raw statistics', async () => {
  const calls = [];
  const providers = createProviders(
    {
      mode: 'live',
      predict: { enabled: true },
      limits: { timeoutMs: 30000, maxItems: 100, maxPages: 5, minIntervalMs: 0 },
    },
    {
      env: {},
      fetchImpl: async (url, init) => {
        calls.push({
          url: String(url),
          method: init.method,
          auth: new Headers(init.headers).has('authorization'),
        });
        if (url.hostname === 'gamma-api.polymarket.com')
          return Response.json([
            {
              id: '1',
              conditionId: condition,
              question: 'Synthetic only',
              outcomes: '["Yes","No"]',
              clobTokenIds: '["123","456"]',
              outcomePrices: '["0.4","0.6"]',
              volume24hr: 999,
            },
          ]);
        if (url.hostname === 'clob.polymarket.com') return Response.json(identity);
        if (url.pathname === '/v2/prices-history')
          return Response.json({
            data: [
              {
                timestamp: Number(url.searchParams.get('as_of')),
                price:
                  calls.filter((call) => call.url.includes('prices-history')).length === 1
                    ? 0.4
                    : 0.45,
                resolution_seconds: 0,
              },
            ],
            pagination: { limit: 1, offset: 0, has_more: false, next_cursor: null },
          });
        const boundary = Math.floor(Date.now() / 60000) * 60;
        return Response.json(
          page([
            { ...trade(boundary - 1), size: 0.1, price: 0.4 },
            { ...trade(boundary - 86400, '1', 2), size: 1, price: 0.4 },
          ]),
        );
      },
    },
  );
  const response = await providers.request('predict.markets', { platform: 'polymarket', limit: 1 });
  const result = response.data[0];
  assert.equal(result.raw.volume24hr, 999);
  assert.equal(result.activity.volume.window.quantity, '0.1');
  assert.equal(result.activity.change.percentagePoints, 5);
  assert.equal(
    result.activity.change.window.requestedEndAt,
    result.activity.volume.window.requestedEndAt,
  );
  assert.equal(calls.length, 6);
  assert(calls.every((call) => call.method === 'GET' && !call.auth));
});
