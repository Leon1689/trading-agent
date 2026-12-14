import test from 'node:test';
import assert from 'node:assert/strict';
import { enrichKalshiActivity } from '../../infrastructure/src/kalshi-activity-window.ts';
import { predictionActivity } from '../../infrastructure/src/prediction-activity.ts';
import {
  PredictionActivitySchema,
  PredictionActivityBoardSchema,
} from '../../contracts/src/prediction-activity.ts';
import { KalshiTradeWindowSchema } from '../../contracts/src/kalshi-trade-window.ts';
import { buildPredictionActivityBoard } from '../../application/src/prediction-activity.ts';
import { createProviders } from '../providers.js';
const end = 1797033600;
const start = end - 86400;
const iso = (seconds) => new Date(seconds * 1000).toISOString();
const options = { now: () => end * 1000 + 12345, timeoutMs: 30000, maxPages: 5, maxItems: 100 };
const raw = {
  ticker: 'SYNTHETIC',
  market_type: 'binary',
  notional_value_dollars: '1.0000',
  volume_24h_fp: '999',
  last_price_dollars: '0.4',
  previous_price_dollars: '0.2',
  yes_sub_title: 'Source <script>',
  title: 'Synthetic test only',
};
const row = (id = 'SYNTHETIC') => ({
  id,
  platform: 'kalshi',
  outcomes: [{ label: 'Yes · Source <script>' }, { label: 'No' }],
  raw: { ...raw, ticker: id },
  activity: predictionActivity('kalshi', id, raw),
});
const trade = (id, time, quantity = '0.1', price = '0.4', ticker = 'SYNTHETIC') => ({
  trade_id: id,
  ticker,
  count_fp: quantity,
  yes_price_dollars: price,
  created_time: iso(time),
});
const samples = [
  trade('before', start - 1, '200', '0.4'),
  trade('start', start, '300', '0.4'),
  trade('inside', start + 1, '0.1', '0.41'),
  trade('end', end, '0.2', '0.45'),
];
async function enriched(trades = samples, opts = options) {
  return (
    await enrichKalshiActivity([row()], { get: async () => ({ trades, cursor: '' }) }, opts)
  )[0];
}

test('fixed 24h source walk preserves filters, decimal quantity and boundary evidence across pages', async () => {
  const calls = [];
  const before = row();
  const clone = structuredClone(before);
  const [value] = await enrichKalshiActivity(
    [before],
    {
      get: async (...args) => {
        calls.push(args);
        return calls.length === 1
          ? { trades: samples.slice(0, 2), cursor: 'opaque+cursor' }
          : { trades: samples.slice(2), cursor: '' };
      },
    },
    { ...options, maxItems: 2 },
  );
  assert.deepEqual(before, clone);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].slice(0, 4), [
    'kalshi',
    '/markets/trades',
    { ticker: 'SYNTHETIC', min_ts: start - 300, max_ts: end, limit: 2 },
    {},
  ]);
  assert.deepEqual(calls[1][2], { ...calls[0][2], cursor: 'opaque+cursor' });
  const { volume, change } = value.activity;
  assert.equal(volume.value, null);
  assert.equal(volume.window.quantity, '0.3');
  assert.equal(volume.window.tradeCount, 2);
  assert.equal(volume.window.observations.length, 4);
  assert.equal(volume.window.pages, 2);
  assert.equal(volume.window.interval, '(start,end]');
  assert.equal(change.percentagePoints, 5);
  assert.equal(change.outcomeLabel, 'Yes · Source <script>');
  assert.equal(change.window.startObservation.at, iso(start));
  assert.equal(change.window.endObservation.at, iso(end));
  const board = buildPredictionActivityBoard([value], 'kalshi');
  assert.deepEqual(board.volumeOrder, ['SYNTHETIC']);
  assert.deepEqual(board.moversOrder, ['SYNTHETIC']);
  assert(PredictionActivityBoardSchema.safeParse(board).success);
});

test('zero volume is valid only for an exhausted source; sparse or ambiguous endpoint prices stay unknown', async () => {
  const empty = await enriched([]);
  assert.equal(empty.activity.volume.window.quantity, '0');
  assert.equal(empty.activity.change.percentagePoints, null);
  for (const trades of [
    [trade('old', start - 301)],
    [trade('old', end - 301)],
    [trade('a', start, '1', '0.4'), trade('b', end, '1', '0.45'), trade('c', end, '1', '0.46')],
  ]) {
    const value = await enriched(trades);
    assert.equal(value.activity.change.percentagePoints, null);
  }
  const scalar = row();
  scalar.raw.market_type = 'scalar';
  const [value] = await enrichKalshiActivity(
    [scalar],
    { get: async () => ({ trades: samples, cursor: '' }) },
    options,
  );
  assert.equal(value.activity.volume.window.quantity, '0.3');
  assert.equal(value.activity.change.percentagePoints, null);
});

test('incomplete pages, duplicate identities, invalid times or source failures never become zero totals', async () => {
  const failures = [
    { trades: samples, cursor: 'more' },
    { trades: [samples[0], samples[0]], cursor: '' },
    { trades: [trade('x', end + 1)], cursor: '' },
    { trades: [trade('x', start - 301)], cursor: '' },
    { trades: [trade('x', end, '1', '0.5', 'OTHER')], cursor: '' },
    { trades: [trade('x', end, '1e2')], cursor: '' },
    { trades: [trade('x', end, '0')], cursor: '' },
    { trades: [trade('x', end, 10)], cursor: '' },
    { trades: [], cursor: 'more' },
    { trades: [], cursor: '../bad?url' },
    { trades: samples.slice(0, 3), cursor: '' },
  ];
  for (const page of failures) {
    const [value] = await enrichKalshiActivity(
      [row()],
      { get: async () => page },
      { ...options, maxPages: 1, maxItems: 2 },
    );
    assert.equal(value.activity.volume.window, undefined);
    assert.equal(value.activity.volume.value, null);
    assert.equal(value.activity.change.percentagePoints, null);
  }
  let calls = 0;
  const [repeated] = await enrichKalshiActivity(
    [row()],
    { get: async () => ({ trades: [trade(String(++calls), end)], cursor: 'same' }) },
    options,
  );
  assert.equal(calls, 2);
  assert.equal(repeated.activity.volume.window, undefined);
  const [offline] = await enrichKalshiActivity(
    [row()],
    {
      get: async () => {
        throw Error('Offline');
      },
    },
    options,
  );
  assert.equal(offline.activity.volume.value, null);
});

test('same page clock and exact ranking survive 28 decimal places; forged totals/windows/observations reject', async () => {
  const small = await enriched([trade('one', end, '1000000000000.0000000000000000000000000001')]);
  // The per-trade cap rejects an amount even just above 10^12.
  assert.equal(small.activity.volume.window, undefined);
  const value = await enriched([
    trade('one', start, '1'),
    trade('two', end, '0.0000000000000000000000000001'),
    trade('three', end, '1000000000000'),
  ]);
  const window = value.activity.volume.window;
  assert.equal(window.quantity, '1000000000000.0000000000000000000000000001');
  for (const patch of [
    { quantity: '1000000000000' },
    { quantity: 'bad' },
    { tradeCount: 0 },
    { pages: 6 },
    { requestedEndAt: iso(end + 1) },
    { marketId: 'OTHER' },
  ]) {
    assert.equal(
      PredictionActivitySchema.safeParse({
        ...value.activity,
        volume: { ...value.activity.volume, window: { ...window, ...patch } },
      }).success,
      false,
    );
  }
  const malformed = structuredClone(window);
  malformed.observations[0].quantity = 'broken';
  assert.equal(KalshiTradeWindowSchema.safeParse(malformed).success, false);
  const forged = structuredClone(value.activity);
  forged.change.window.endObservation.price = 0.9;
  forged.change.percentagePoints = 50;
  assert.equal(PredictionActivitySchema.safeParse(forged).success, false);
  const second = structuredClone(value);
  second.id = 'SECOND';
  second.activity.marketId = 'SECOND';
  second.activity.volume.window.marketId = 'SECOND';
  second.activity.change.window.marketId = 'SECOND';
  second.activity.volume.window.observations[1].quantity = '0.0000000000000000000000000002';
  second.activity.volume.window.quantity = '1000000000000.0000000000000000000000000002';
  assert.deepEqual(buildPredictionActivityBoard([value, second], 'kalshi').volumeOrder, [
    'SECOND',
    'SYNTHETIC',
  ]);
  const stale = row();
  assert.deepEqual(buildPredictionActivityBoard([second, stale], 'kalshi').volumeOrder, []);
});

test('cancellation, late results, market sample cap and duplicate market IDs enforce bounded reads', async () => {
  const control = new AbortController();
  let calls = 0;
  await assert.rejects(
    enrichKalshiActivity(
      [row()],
      {
        get: async () => {
          calls++;
          control.abort();
          return { trades: [], cursor: '' };
        },
      },
      { ...options, signal: control.signal },
    ),
    { name: 'AbortError' },
  );
  assert.equal(calls, 1);
  calls = 0;
  const duplicate = await enrichKalshiActivity(
    [row(), row()],
    {
      get: async () => {
        calls++;
        throw Error('Unexpected');
      },
    },
    options,
  );
  assert.equal(calls, 0);
  assert(duplicate.every((item) => item.activity.volume.value === null));
  const many = await enrichKalshiActivity(
    Array.from({ length: 12 }, (_, i) => row('TEST-' + i)),
    {
      get: async () => {
        calls++;
        return { trades: [], cursor: '' };
      },
    },
    options,
  );
  assert.equal(calls, 10);
  assert.equal(many.filter((item) => item.activity.volume.window).length, 10);
  const late = await enrichKalshiActivity(
    [row()],
    {
      get: async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        return { trades: [], cursor: '' };
      },
    },
    { ...options, timeoutMs: 1 },
  );
  assert.equal(late[0].activity.volume.window, undefined);
});

test('live adapter issues only fixed public GETs and leaves raw rolling statistics and source identity intact', async () => {
  const requests = [];
  const p = createProviders(
    {
      mode: 'live',
      predict: { enabled: true },
      limits: { minIntervalMs: 0, maxItems: 100, maxPages: 2 },
    },
    {
      env: {},
      now: options.now,
      fetchImpl: async (url, init) => {
        requests.push({
          url: String(url),
          method: init.method,
          authorization: new Headers(init.headers).get('authorization'),
        });
        if (url.pathname.endsWith('/trades')) {
          const requestedEnd = Number(url.searchParams.get('max_ts'));
          return Response.json({
            trades: [
              trade('a', requestedEnd - 86400, '1'),
              trade('b', requestedEnd, '0.3', '0.45'),
            ],
            cursor: '',
          });
        }
        return Response.json({ markets: [raw], cursor: '' });
      },
    },
  );
  const result = await p.request('predict.markets', { platform: 'kalshi', limit: 1 });
  assert.equal(result.data[0].activity.volume.window.quantity, '0.3');
  assert.equal(result.data[0].activity.change.percentagePoints, 5);
  assert.equal(result.data[0].raw.volume_24h_fp, '999');
  assert.equal(result.data[0].asOf, null);
  assert.equal(requests.length, 2);
  assert(
    requests.every(
      (request) =>
        request.method === 'GET' &&
        new URL(request.url).host === 'external-api.kalshi.com' &&
        request.authorization === null,
    ),
  );
});

test('nanosecond boundaries and microsecond source ordering remain exact instead of truncating to milliseconds', async () => {
  const subsecond = (seconds, fraction) => iso(seconds).replace('.000Z', '.' + fraction + 'Z');
  const atStart = trade('start', start, '999', '0.4');
  const justInside = {
    ...trade('inside', start, '0.1', '0.41'),
    created_time: subsecond(start, '000000001'),
  };
  const older = {
    ...trade('older', end - 1, '0.2', '0.43'),
    created_time: subsecond(end - 1, '999100'),
  };
  const newer = {
    ...trade('newer', end - 1, '0.3', '0.45'),
    created_time: subsecond(end - 1, '999900'),
  };
  const result = await enriched([atStart, justInside, newer, older]);
  assert.equal(result.activity.volume.window.quantity, '0.6');
  assert.equal(result.activity.volume.window.tradeCount, 3);
  assert.equal(result.activity.volume.window.observations[1].at, justInside.created_time);
  assert.equal(result.activity.change.window.endObservation.at, newer.created_time);
  assert.equal(result.activity.change.percentagePoints, 5);
  const future = { ...trade('future', end), created_time: subsecond(end, '000000001') };
  const rejected = await enriched([atStart, future]);
  assert.equal(rejected.activity.volume.window, undefined);
  const forged = structuredClone(result.activity);
  forged.change.window.endObservation.at = subsecond(end - 1, '999');
  assert.equal(PredictionActivitySchema.safeParse(forged).success, false);
  const tooPrecise = { ...trade('excessive', end), created_time: subsecond(end, '0000000001') };
  assert.equal((await enriched([tooPrecise])).activity.volume.window, undefined);
});
