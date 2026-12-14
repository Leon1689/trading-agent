import test from 'node:test';
import assert from 'node:assert/strict';
import { predictionWindowChange } from '../../domain/src/prediction-price-window.ts';
import { PredictionPriceWindowSchema } from '../../contracts/src/prediction-price-window.ts';
import { PredictionActivitySchema } from '../../contracts/src/prediction-activity.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import { predictionActivity } from '../../infrastructure/src/prediction-activity.ts';
import { enrichPolymarketActivity } from '../../infrastructure/src/prediction-price-history.ts';
import { createPredictionReadAdapter } from '../../infrastructure/src/prediction-read-adapter.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { buildPredictionActivityBoard } from '../../application/src/prediction-activity.ts';
import { rankPredictionActivity } from '../../domain/src/prediction-activity.ts';
const now = Date.parse('2026-12-11T08:44:30Z');
const end = Math.floor(now / 60000) * 60;
const start = end - 86400;
const iso = (seconds) => new Date(seconds * 1000).toISOString();
const condition = '0x' + 'a'.repeat(64);
const sample = () => ({
  source: 'POLYMARKET_DATA_V2_AS_OF',
  tokenId: '11',
  conditionId: condition,
  requestedStartAt: iso(start),
  requestedEndAt: iso(end),
  readAt: new Date(now).toISOString(),
  maxLagSeconds: 300,
  startObservation: { at: iso(start - 12), price: 0.155, resolutionSeconds: 0 },
  endObservation: { at: iso(end - 5), price: 0.125, resolutionSeconds: 0 },
});
const row = (id = '1', token = '11') => ({
  id,
  platform: 'polymarket',
  conditionId: condition,
  title: 'Synthetic outcome test',
  outcomes: [
    { label: 'Alpha', tokenId: token },
    { label: 'Beta', tokenId: String(BigInt(token) + 1n) },
  ],
  activity: predictionActivity('polymarket', id, {
    oneDayPriceChange: 0.9,
    volume24hr: 10,
    liquidityNum: 20,
  }),
});
const page = (at, price) => ({
  data: [{ timestamp: at - 5, price, resolution_seconds: 0 }],
  pagination: { limit: 10000, offset: 0, has_more: false, next_cursor: null },
});
function source(overrides = {}) {
  const calls = [];
  return {
    calls,
    async get(provider, path, params, headers, signal) {
      calls.push({ provider, path, params, headers });
      signal?.throwIfAborted();
      if (overrides.get) return overrides.get(provider, path, params, signal);
      if (provider === 'clob') {
        const token = path.split('/').at(-1);
        return {
          condition_id: condition,
          primary_token_id: token,
          secondary_token_id: String(BigInt(token) + 1n),
          ...overrides.identity,
        };
      }
      return overrides.history
        ? overrides.history(params)
        : page(params.as_of, params.as_of === start ? 0.4 : 0.45);
    },
  };
}
const run = (rows, transport, extra = {}) =>
  enrichPolymarketActivity(rows, transport, { now: () => now, timeoutMs: 1000, ...extra });

test('historical pp use fixed24h boundaries and disclose unequal actual observation times', () => {
  const window = sample();
  assert(PredictionPriceWindowSchema.safeParse(window).success);
  assert.equal(predictionWindowChange(window), -3);
  assert.notEqual(
    Date.parse(window.endObservation.at) - Date.parse(window.startObservation.at),
    86400000,
  );
  assert.equal(
    predictionWindowChange({
      ...window,
      startObservation: { ...window.startObservation, price: 0 },
      endObservation: { ...window.endObservation, price: 0 },
    }),
    0,
  );
});

test('future buckets, stale observations, invalid probabilities and non24h windows fail closed', () => {
  const value = sample();
  for (const patch of [
    { startObservation: { ...value.startObservation, at: iso(start + 1) } },
    { endObservation: { ...value.endObservation, resolutionSeconds: 60 } },
    { endObservation: { ...value.endObservation, at: iso(end - 301) } },
    { startObservation: { ...value.startObservation, price: 1.01 } },
    { requestedStartAt: iso(start + 1) },
    { readAt: iso(end - 1) },
  ]) {
    assert.equal(predictionWindowChange({ ...value, ...patch }), null);
    assert.equal(PredictionPriceWindowSchema.safeParse({ ...value, ...patch }).success, false);
  }
  assert.equal(
    predictionWindowChange({
      ...value,
      endObservation: { at: iso(end - 60), price: 0.125, resolutionSeconds: 60 },
    }),
    -3,
  );
});

test('token history supplies pp without relabeling Gamma units, timestamps or raw changes', async () => {
  const transport = source();
  const original = row();
  const before = structuredClone(original);
  const [value] = await run([original], transport);
  assert.deepEqual(original, before);
  assert.equal(value.activity.change.percentagePoints, 5);
  assert.equal(value.activity.change.outcomeLabel, 'Alpha');
  assert.equal(value.activity.change.rawSourceValue, 0.9);
  assert.equal(value.activity.volume.unit, 'SOURCE_UNIT_UNSPECIFIED');
  assert.equal(value.activity.windowEnd, null);
  assert.equal(value.activity.change.window.requestedEndAt, iso(end));
  assert.equal(transport.calls.length, 3);
  assert(transport.calls.every((x) => Object.keys(x.headers).length === 0));
  const altered = structuredClone(value.activity);
  altered.change.percentagePoints = 99;
  assert.equal(PredictionActivitySchema.safeParse(altered).success, false);
  assert(PredictionActivitySchema.safeParse(original.activity).success);
});

test('condition, ordered token mapping and duplicate identities reject before price requests', async () => {
  for (const identity of [
    { condition_id: '0x' + 'b'.repeat(64) },
    { primary_token_id: '22', secondary_token_id: '11' },
  ]) {
    const transport = source({ identity });
    const [value] = await run([row()], transport);
    assert.equal(value.activity.change.percentagePoints, null);
    assert.equal(transport.calls.length, 1);
  }
  const transport = source();
  const values = await run([row(), row('2')], transport);
  assert(values.every((x) => x.activity.change.percentagePoints === null));
  assert.equal(transport.calls.length, 0);
  await run(
    [
      {
        ...row(),
        outcomes: [
          { label: 'Alpha', tokenId: '../bad' },
          { label: 'Beta', tokenId: '22' },
        ],
      },
    ],
    transport,
  );
  assert.equal(transport.calls.length, 0);
});

test('empty, paginated, oversized, stale or ambiguous as-of data never creates a comparable change', async () => {
  const variants = [
    () => ({ data: [], pagination: page(start, 0).pagination }),
    (at) => ({
      ...page(at, 0.4),
      pagination: { ...page(at, 0).pagination, has_more: true, next_cursor: 'opaque' },
    }),
    (at) => ({ ...page(at, 0.4), data: [...page(at, 0.4).data, ...page(at, 0.4).data] }),
    (at) => page(at - 400, 0.4),
    (at) => ({
      ...page(at, 0.4),
      data: [{ timestamp: at - 1, price: 0.4, resolution_seconds: 300 }],
    }),
    (at) => ({ ...page(at, 0.4), data: [{ timestamp: at, price: '0.4', resolution_seconds: 0 }] }),
  ];
  for (const variant of variants) {
    const transport = source({ history: (params) => variant(params.as_of) });
    const [value] = await run([row()], transport);
    assert.equal(value.activity.change.percentagePoints, null);
    assert(transport.calls.length <= 3);
  }
});

test('enrichment bounds sampling, total deadline and cancellation without retries', async () => {
  const rows = Array.from({ length: 11 }, (_, i) => row(String(i + 1), String(100 + i * 2)));
  const transport = source();
  const result = await run(rows, transport);
  assert.equal(transport.calls.length, 30);
  assert(result[10].activity.missing.includes('price_history_sample_limit'));
  const controller = new AbortController();
  controller.abort();
  const unused = source();
  await assert.rejects(run([row()], unused, { signal: controller.signal }));
  assert.equal(unused.calls.length, 0);
  const abort = new AbortController();
  const interrupted = source({
    get: () => {
      abort.abort();
      return { condition_id: condition, primary_token_id: '11', secondary_token_id: '22' };
    },
  });
  await assert.rejects(run([row()], interrupted, { signal: abort.signal }));
  assert.equal(interrupted.calls.length, 1);
  const slow = source({
    get: async (_provider, _path, _params, signal) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      signal.throwIfAborted();
    },
  });
  const unavailable = await run(rows, slow, { timeoutMs: 1 });
  assert.equal(slow.calls.length, 1);
  assert(unavailable.every((x) => x.activity.change.percentagePoints === null));
});

test('GET adapter uses fixed public hosts and paths with validated outcome history', async () => {
  const calls = [];
  const transport = new ReadOnlyTransport(
    { timeoutMs: 1000, maxBytes: 100000, minIntervalMs: 0 },
    {
      fetchImpl: async (url, init) => {
        calls.push({ host: url.host, path: url.pathname, method: init.method });
        if (url.host === 'gamma-api.polymarket.com')
          return Response.json([
            {
              id: '1',
              conditionId: condition,
              question: 'Synthetic',
              outcomes: '["Alpha","Beta"]',
              outcomePrices: '["0.45","0.55"]',
              clobTokenIds: '["11","22"]',
              active: true,
              volume24hr: 10,
            },
          ]);
        if (url.host === 'clob.polymarket.com')
          return Response.json({
            condition_id: condition,
            primary_token_id: '11',
            secondary_token_id: '22',
          });
        if (url.pathname === '/v2/trades')
          return Response.json({
            data: [],
            pagination: { limit: 100, offset: 0, has_more: false, next_cursor: null },
          });
        const at = Number(url.searchParams.get('as_of'));
        return Response.json(page(at, at === start ? 0.4 : 0.45));
      },
    },
  );
  const adapter = createPredictionReadAdapter(
    ProviderSettingsSchema.parse({ predict: { enabled: true } }),
    transport,
    { now: () => now },
  );
  const result = await adapter.predict('predict.markets', { platform: 'polymarket', limit: 1 });
  assert.equal(result.data[0].activity.change.percentagePoints, 5);
  assert.equal(result.data[0].asOf, null);
  assert.equal(result.data[0].activity.volume.value, null);
  assert.equal(result.data[0].activity.volume.window, undefined);
  assert(result.data[0].activity.missing.includes('trade_window_source_incomplete_or_invalid'));
  assert.equal(calls.length, 6);
  assert(calls.every((x) => x.method === 'GET'));
  assert.deepEqual(
    calls.map((x) => x.host),
    [
      'gamma-api.polymarket.com',
      'clob.polymarket.com',
      'data-api.polymarket.com',
      'data-api.polymarket.com',
      'clob.polymarket.com',
      'data-api.polymarket.com',
    ],
  );
  await assert.rejects(transport.get('polymarket_history', '/v2/positions'), {
    code: 'INVALID_INPUT',
  });
  assert.equal(calls.length, 6);
});

test('different requested windows cannot form one comparable pp ranking', async () => {
  const [one] = await run([row()], source());
  const [two] = await run([row('2', '33')], source(), { now: () => now + 60000 });
  assert.equal(rankPredictionActivity([one, two], 'movers').reason, 'INCOMPARABLE_WINDOWS');
  const board = buildPredictionActivityBoard([one, two], 'polymarket');
  assert.deepEqual(board.moversOrder, []);
  assert.deepEqual(board.volumeOrder, ['1', '2']);
});

test('stored board history cannot relabel a checked primary outcome or reveal upstream error messages', async () => {
  const [value] = await run([row()], source());
  const wrong = structuredClone(value);
  wrong.outcomes[0].label = 'Different outcome';
  assert.throws(() => buildPredictionActivityBoard([wrong], 'polymarket'));
  const [failed] = await run(
    [row()],
    source({
      get: () => {
        throw new Error('synthetic-private-provider-secret');
      },
    }),
  );
  assert.equal(failed.activity.change.percentagePoints, null);
  assert.doesNotMatch(JSON.stringify(failed), /synthetic-private-provider-secret/);
});

test('prediction task enforces scope before public history GETs and projects the checked window', async () => {
  const { createProviders } = await import('../providers.js');
  const { createTaskRuntime } = await import('../task-composition.js');
  const calls = [];
  let history = 0;
  const provider = createProviders(
    { predict: { enabled: true }, limits: { minIntervalMs: 0 } },
    {
      env: {},
      fetchImpl: async (url, init) => {
        calls.push({ host: url.host, method: init.method });
        if (url.host === 'gamma-api.polymarket.com')
          return Response.json([
            {
              id: '1',
              conditionId: condition,
              question: 'Synthetic scope test',
              outcomes: '["Alpha","Beta"]',
              outcomePrices: '["0.45","0.55"]',
              clobTokenIds: '["11","22"]',
              active: true,
              volume24hr: 10,
            },
          ]);
        if (url.host === 'clob.polymarket.com')
          return Response.json({
            condition_id: condition,
            primary_token_id: '11',
            secondary_token_id: '22',
          });
        if (url.pathname === '/v2/trades')
          return Response.json({
            data: [],
            pagination: { limit: 100, offset: 0, has_more: false, next_cursor: null },
          });
        return Response.json(
          page(Number(url.searchParams.get('as_of')), ++history === 1 ? 0.4 : 0.45),
        );
      },
    },
  );
  const runtime = createTaskRuntime({ providers: provider });
  const input = {
    question: 'Synthetic historical pp',
    platforms: ['polymarket'],
    limit: 1,
    eventIds: [],
  };
  const denied = await runtime.tasks.research_prediction(input, { allowedScopes: [] });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(calls.length, 0);
  const result = await runtime.tasks.research_prediction(input, { allowedScopes: ['predict'] });
  const board = result.data.markets[0].result.activityBoard;
  assert.equal(board.rows[0].activity.change.percentagePoints, 5);
  assert.deepEqual(board.moversOrder, ['1']);
  assert.equal(result.submitted, false);
  assert.equal(calls.length, 6);
  assert(calls.every((x) => x.method === 'GET'));
});

test('missing optional history remains valid JSON through the real provider and task ports', async () => {
  const { createProviders } = await import('../providers.js');
  const { createTaskRuntime } = await import('../task-composition.js');
  for (const failure of ['identity', 'source', 'empty', 'stale']) {
    const provider = createProviders(
      { predict: { enabled: true }, limits: { minIntervalMs: 0 } },
      {
        env: {},
        fetchImpl: async (url) => {
          if (url.host === 'gamma-api.polymarket.com')
            return Response.json(
              [1, 2].map((id) => ({
                id: String(id),
                conditionId: condition,
                question: 'Synthetic unavailable history',
                outcomes: '["Alpha","Beta"]',
                outcomePrices: '["0.45","0.55"]',
                clobTokenIds: JSON.stringify([String(id * 10 + 1), String(id * 10 + 2)]),
                active: true,
              })),
            );
          const token = url.pathname.split('/').at(-1);
          if (url.host === 'clob.polymarket.com') {
            if (failure === 'source' && token === '11') throw Error('Synthetic unavailable source');
            return Response.json({
              condition_id:
                failure === 'identity' && token === '11' ? '0x' + 'b'.repeat(64) : condition,
              primary_token_id: token,
              secondary_token_id: String(BigInt(token) + 1n),
            });
          }
          const at = Number(url.searchParams.get('as_of'));
          if (url.searchParams.get('token_id') === '11') {
            if (failure === 'empty')
              return Response.json({ data: [], pagination: page(at, 0).pagination });
            if (failure === 'stale') return Response.json(page(at - 400, 0.4));
          }
          return Response.json(page(at, 0.45));
        },
      },
    );
    const runtime = createTaskRuntime({ providers: provider });
    const result = await runtime.tasks.research_prediction(
      { question: 'Missing history isolation', platforms: ['polymarket'], limit: 2, eventIds: [] },
      { allowedScopes: ['predict'] },
    );
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.data.markets.length, 1, failure);
    const rows = result.data.markets[0].result.data;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].activity.change.basis, 'UNAVAILABLE');
    assert.equal(Object.hasOwn(rows[0].activity.change, 'window'), false);
    assert.equal(rows[1].activity.change.basis, 'DERIVED_OUTCOME_AS_OF_HISTORY');
    assert.equal(rows[1].activity.change.percentagePoints, 0);
    assert.equal(result.data.orderSubmissionEnabled, false);
    assert.deepEqual(result.effects, []);
  }
  const [withHistory] = await run([row()], source());
  const [failedAgain] = await run(
    [withHistory],
    source({ identity: { condition_id: '0x' + 'b'.repeat(64) } }),
  );
  assert.equal(Object.hasOwn(failedAgain.activity.change, 'window'), false);
  assert(withHistory.activity.change.window);
});
