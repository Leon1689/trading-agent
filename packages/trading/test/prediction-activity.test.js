import test from 'node:test';
import assert from 'node:assert/strict';
import { createProviders } from '../providers.js';
import { createTaskRuntime } from '../task-composition.js';
import { predictionActivity } from '../../infrastructure/src/prediction-activity.ts';
import { buildPredictionActivityBoard } from '../../application/src/prediction-activity.ts';
import { rankPredictionActivity } from '../../domain/src/prediction-activity.ts';
import { PredictionActivityBoardSchema } from '../../contracts/src/prediction-activity.ts';
const raw = (extra = {}) => ({
  market_type: 'binary',
  ticker: 'SYNTHETIC',
  notional_value_dollars: '1.0000',
  last_price_dollars: '0.4500',
  previous_price_dollars: '0.4000',
  volume_24h_fp: '100.50',
  yes_sub_title: 'Synthetic YES',
  yes_bid_size_fp: '12.50',
  yes_ask_size_fp: '20.25',
  updated_time: '2026-12-06T01:00:00Z',
  ...extra,
});
const activity = (id, extra) => predictionActivity('kalshi', id, raw(extra));
const row = (id, extra) => ({
  id,
  platform: 'kalshi',
  title: id,
  outcomes: [{ label: 'Synthetic YES' }, { label: 'No' }],
  activity: activity(id, extra),
});

test('24h contract volume and derived YES pp retain decimal quantities, zero values and unknown window endpoints', () => {
  const value = activity('A');
  assert.equal(value.volume.value, 100.5);
  assert.equal(value.volume.unit, 'CONTRACTS');
  assert.equal(value.change.percentagePoints, 5);
  assert.equal(value.change.estimated, true);
  assert.equal(value.change.outcomeIndex, 0);
  assert.equal(value.liquidity.yesBidContracts, 12.5);
  assert.equal(value.liquidity.reportedValue, null);
  assert.equal(value.durationHours, 24);
  assert.equal(value.windowStart, null);
  assert.equal(value.windowEnd, null);
  assert.equal(
    activity('A', { last_price_dollars: '0', previous_price_dollars: '0', volume_24h_fp: '0' })
      .change.percentagePoints,
    0,
  );
  for (const change of [
    { market_type: 'scalar' },
    { notional_value_dollars: undefined },
    { previous_price_dollars: undefined },
    { notional_value_dollars: '100' },
  ])
    assert.equal(activity('A', change).change.percentagePoints, null);
});

test('unverified Polymarket outcome/unit is retained raw and never promoted to a pp or USD metric', () => {
  const value = predictionActivity('polymarket', '1', {
    oneDayPriceChange: 0.15,
    volume24hr: 200,
    liquidityNum: 800,
  });
  assert.equal(value.volume.value, 200);
  assert.equal(value.volume.unit, 'SOURCE_UNIT_UNSPECIFIED');
  assert.equal(value.change.rawSourceValue, 0.15);
  assert.equal(value.change.percentagePoints, null);
  assert.equal(value.change.outcomeIndex, null);
  assert.equal(value.liquidity.reportedValue, 800);
  assert.equal(value.liquidity.unit, 'SOURCE_UNIT_UNSPECIFIED');
});

test('negative, nonfinite and malformed statistics reject instead of creating an apparent ranking', () => {
  for (const input of [
    { volume_24h_fp: '-1' },
    { previous_price_dollars: '1.1' },
    { yes_bid_size_fp: {} },
    { volume_24h_fp: Infinity },
    { volume_24h_fp: '1e999' },
  ])
    assert.throws(() => activity('A', input), { code: 'UPSTREAM_SCHEMA' });
  assert.throws(() => predictionActivity('polymarket', '1', { liquidityNum: '-5' }), {
    code: 'UPSTREAM_SCHEMA',
  });
});

test('page ranks use absolute pp with signed output, preserve ties and exclude missing/duplicate/foreign identities', () => {
  const values = [
    row('C', { volume_24h_fp: '1', last_price_dollars: '0.2' }),
    row('B', { volume_24h_fp: '200' }),
    row('A', { volume_24h_fp: '200', last_price_dollars: '0.4' }),
    row('M', { volume_24h_fp: undefined, previous_price_dollars: undefined }),
  ];
  const before = structuredClone(values);
  const board = buildPredictionActivityBoard(values, 'kalshi');
  assert.deepEqual(board.volumeOrder, ['A', 'B', 'C']);
  assert.deepEqual(board.moversOrder, ['C', 'B', 'A']);
  assert.equal(board.rows[0].activity.change.percentagePoints, -20);
  assert.equal(board.inputCount, 4);
  assert.equal(board.invalidCount, 0);
  assert.deepEqual(values, before);
  const bad = buildPredictionActivityBoard(
    [
      values[0],
      values[0],
      { ...values[1], id: 'different' },
      { ...values[2], platform: 'polymarket' },
    ],
    'kalshi',
  );
  assert.equal(bad.invalidCount, 4);
  assert.deepEqual(bad.volumeOrder, []);
  assert.equal(
    rankPredictionActivity([values[0], { ...values[1], platform: 'polymarket' }], 'volume').reason,
    'INCOMPARABLE_UNITS_OR_PLATFORMS',
  );
  assert.equal(
    PredictionActivityBoardSchema.safeParse({ ...board, volumeOrder: ['unknown'] }).success,
    false,
  );
});

test('read-only provider and task propagate board metadata while refusing to treat market updates as quote timestamps', async () => {
  const calls = [];
  const provider = createProviders(
    { predict: { enabled: true }, limits: { minIntervalMs: 0, maxItems: 50 } },
    {
      fetchImpl: async (url, options) => {
        calls.push({ host: url.host, method: options.method });
        if (url.pathname.endsWith('/trades')) {
          const end = Number(url.searchParams.get('max_ts'));
          return Response.json({
            cursor: '',
            trades: [
              {
                trade_id: 'start',
                ticker: 'SYNTHETIC',
                count_fp: '1',
                yes_price_dollars: '0.4',
                created_time: new Date((end - 86400) * 1000).toISOString(),
              },
              {
                trade_id: 'end',
                ticker: 'SYNTHETIC',
                count_fp: '100.5',
                yes_price_dollars: '0.45',
                created_time: new Date(end * 1000).toISOString(),
              },
            ],
          });
        }
        return Response.json({ markets: [raw()] });
      },
    },
  );
  const value = await provider.request('predict.markets', { platform: 'kalshi' });
  assert.equal(value.data[0].asOf, null);
  assert.equal(value.asOf, null);
  assert.equal(value.data[0].metadataUpdatedAt, '2026-12-06T01:00:00.000Z');
  assert(value.missing.includes('quote_timestamp_not_verified'));
  const runtime = createTaskRuntime({ providers: provider });
  const result = await runtime.tasks.research_prediction(
    { question: 'Synthetic activity only', platforms: ['kalshi'], eventIds: [], limit: 10 },
    { allowedScopes: ['predict'] },
  );
  assert.equal(result.submitted, false);
  assert.equal(result.data.markets[0].result.activityBoard.moversOrder[0], 'SYNTHETIC');
  assert(calls.every((call) => call.method === 'GET' && call.host === 'external-api.kalshi.com'));
  const beforeDenied = calls.length;
  const denied = await runtime.tasks.research_prediction(
    { question: 'deny', platforms: ['kalshi'], eventIds: [], limit: 10 },
    { allowedScopes: [] },
  );
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
  assert.equal(calls.length, beforeDenied);
});
