import test from 'node:test';
import assert from 'node:assert/strict';
import { kalshiDepth, polymarketDepth } from '../../infrastructure/src/prediction-depth.ts';
import { PredictionBookViewSchema } from '../../contracts/src/prediction-depth.ts';
import { createProviders } from '../providers.js';
const raw = () => ({
  asset_id: '123',
  market: 'condition',
  bids: [
    { price: '0.4', size: '2.5' },
    { price: '0.3', size: '10' },
  ],
  asks: [{ price: '0.5', size: '2' }],
  min_order_size: '1.25',
  tick_size: '0.0001',
});
const view = (book) => ({ marketId: '1', outcome: 'Yes', outcomeIndex: 0, ...book });
test('returned order-book totals sum every level exactly, retain source specifications and do not mutate snapshots', () => {
  const input = raw();
  const before = structuredClone(input);
  const book = polymarketDepth(input, '123', 'condition');
  assert.deepEqual(book.liquidity, {
    bids: { quantity: '12.5', notional: '4' },
    asks: { quantity: '2', notional: '1' },
  });
  assert.equal(book.requestedDepth, null);
  assert.equal(book.minOrderSize, '1.25');
  assert.equal(book.tickSize, '0.0001');
  assert.deepEqual(input, before);
  assert(PredictionBookViewSchema.safeParse(view(book)).success);
});
test('liquidity preserves 56 fractional product digits and totals beyond safe integer without display rounding', () => {
  const small = '0.' + '0'.repeat(27) + '1';
  const one = '1.' + '0'.repeat(27) + '1';
  const book = polymarketDepth(
    { ...raw(), bids: [{ price: small, size: one }], asks: [] },
    '123',
    'condition',
  );
  assert.equal(book.liquidity.bids.notional, '0.' + '0'.repeat(27) + '1' + '0'.repeat(27) + '1');
  assert(PredictionBookViewSchema.safeParse(view(book)).success);
  const large = polymarketDepth(
    {
      ...raw(),
      bids: Array.from({ length: 10000 }, (_, i) => ({
        price: i === 9999 ? '1' : '0.' + String(i + 1).padStart(4, '0'),
        size: '1000000000000',
      })),
      asks: [],
    },
    '123',
    'condition',
  );
  assert.equal(large.liquidity.bids.quantity, '10000000000000000');
  assert.equal(large.liquidity.bids.notional, '5000500000000000');
  assert(PredictionBookViewSchema.safeParse(view(large)).success);
});
test('Kalshi totals use selected outcome complement prices and explicit requested depth without double counting sides', () => {
  const source = {
    orderbook_fp: {
      yes_dollars: [
        ['0.4', '2.5'],
        ['0.3', '10'],
      ],
      no_dollars: [['0.5', '2']],
    },
  };
  const yes = kalshiDepth(source, 0, 2);
  const no = kalshiDepth(source, 1, 2);
  assert.deepEqual(yes.liquidity, {
    bids: { quantity: '12.5', notional: '4' },
    asks: { quantity: '2', notional: '1' },
  });
  assert.deepEqual(no.liquidity, {
    bids: { quantity: '2', notional: '1' },
    asks: { quantity: '12.5', notional: '8.5' },
  });
  assert.equal(no.requestedDepth, 2);
  assert.equal(no.askBasis, 'BINARY_COMPLEMENT_OF_OPPOSITE_BID');
  assert.equal(no.asOf, null);
  assert.throws(() => kalshiDepth(source, 0, 1), { code: 'UPSTREAM_SCHEMA' });
});
test('view boundary rejects forged liquidity, malformed totals and impossible coverage while preserving old books without totals', () => {
  const good = view(polymarketDepth(raw(), '123', 'condition'));
  for (const mutate of [
    (x) => (x.liquidity.bids.quantity = '12.5000000000000000000000000001'),
    (x) =>
      (x.liquidity.asks.notional = '1.00000000000000000000000000000000000000000000000000000001'),
    (x) => (x.liquidity.bids.notional = 'NaN'),
    (x) => (x.liquidity.bids.quantity = '1e2'),
    (x) => (x.requestedDepth = 1),
    (x) => (x.liquidity.bids.unknown = true),
    (x) => (x.minOrderSize = '-1'),
    (x) => (x.tickSize = '2'),
  ]) {
    const bad = structuredClone(good);
    mutate(bad);
    assert.equal(PredictionBookViewSchema.safeParse(bad).success, false);
  }
  const old = structuredClone(good);
  delete old.liquidity;
  delete old.requestedDepth;
  delete old.minOrderSize;
  delete old.tickSize;
  const parsed = PredictionBookViewSchema.parse(old);
  assert.equal(parsed.liquidity, undefined);
  assert.equal(parsed.requestedDepth, undefined);
  const empty = polymarketDepth({ ...raw(), bids: [], asks: [] }, '123', 'condition');
  assert.deepEqual(empty.liquidity, {
    bids: { quantity: '0', notional: '0' },
    asks: { quantity: '0', notional: '0' },
  });
  assert.equal(empty.bestBid, null);
  assert.equal(empty.spread, null);
});
test('public adapter passes the actual bounded depth and totals through a GET-only fixed source envelope', async () => {
  const calls = [];
  const providers = createProviders(
    { mode: 'live', predict: { enabled: true }, limits: { minIntervalMs: 0, maxItems: 5 } },
    {
      env: {},
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), method: init.method });
        assert.equal(init.method, 'GET');
        return new Response(
          JSON.stringify(
            url.pathname.endsWith('/orderbook')
              ? { orderbook_fp: { yes_dollars: [['0.4', '2.5']], no_dollars: [['0.5', '2']] } }
              : {
                  market: {
                    ticker: 'EXAMPLE',
                    title: 'Source {field}',
                    yes_sub_title: 'source',
                    no_sub_title: 'source',
                  },
                },
          ),
          { headers: { 'content-type': 'application/json' } },
        );
      },
    },
  );
  const result = await providers.request('predict.orderbook', {
    platform: 'kalshi',
    id: 'EXAMPLE',
    outcomeIndex: 1,
    depth: 2,
  });
  assert.equal(calls.length, 2);
  assert(calls[1].url.endsWith('/orderbook?depth=2'));
  assert.equal(result.data.requestedDepth, 2);
  assert.equal(result.data.outcome, 'No · source');
  assert.deepEqual(result.data.liquidity.asks, { quantity: '2.5', notional: '1.5' });
  assert.equal(result.complete, false);
  assert.equal(result.quantityUnit, 'CONTRACTS');
});
