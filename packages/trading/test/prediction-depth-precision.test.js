import test from 'node:test';
import assert from 'node:assert/strict';
import { kalshiDepth, polymarketDepth } from '../../infrastructure/src/prediction-depth.ts';
import { createProviders } from '../providers.js';
const low = '0.400000000000000001';
const high = '0.400000000000000002';
const quantity = '999999999999.999999999999999999';
const raw = () => ({
  asset_id: '123',
  market: 'condition',
  timestamp: '1796947200000',
  bids: [{ price: low, size: quantity }],
  asks: [{ price: high, size: '1.0000' }],
  min_order_size: '0.00000001',
  tick_size: '0.000000000000000001',
});
test('depth preserves decimal prices, fractional quantities and sub-floating-point spreads exactly', () => {
  const value = raw();
  const before = structuredClone(value);
  const result = polymarketDepth(value, '123', 'condition');
  assert.equal(result.bestBid, low);
  assert.equal(result.bestAsk, high);
  assert.equal(result.spread, '0.000000000000000001');
  assert.equal(result.bids[0].quantity, quantity);
  assert.equal(result.asks[0].quantity, '1');
  assert.deepEqual(value, before);
  const both = kalshiDepth(
    {
      orderbook_fp: {
        yes_dollars: [[low, '10.25']],
        no_dollars: [['0.599999999999999998', '20.5']],
      },
    },
    0,
  );
  assert.equal(both.bestAsk, high);
  assert.equal(both.spread, result.spread);
  assert.equal(both.asks[0].quantity, '20.5');
  const negative = kalshiDepth(
    {
      orderbook_fp: {
        yes_dollars: [[low, '10.25']],
        no_dollars: [['0.599999999999999998', '20.5']],
      },
    },
    1,
  );
  assert.equal(negative.bestAsk, '0.599999999999999999');
});
test('depth rejects coercible strings, unsafe identity, unsupported precision and exact duplicate/crossed levels', () => {
  for (const value of [
    '0x10',
    '1e2',
    ' ',
    ' 1',
    '+1',
    '-0.1',
    'Infinity',
    'NaN',
    '1.00000000000000000000000000001',
    '1000000000000.0000000000000000000000000001',
  ])
    assert.throws(
      () =>
        polymarketDepth({ ...raw(), bids: [{ price: '0.4', size: value }] }, '123', 'condition'),
      { code: 'UPSTREAM_SCHEMA' },
      value,
    );
  for (const value of [
    { ...raw(), asset_id: 9007199254740992 },
    {
      ...raw(),
      bids: [
        { price: '0.4', size: '1' },
        { price: '0.4000', size: '2' },
      ],
    },
    { ...raw(), bids: [{ price: high, size: '1' }], asks: [{ price: low, size: '1' }] },
    { ...raw(), tick_size: '0x1' },
  ])
    assert.throws(() => polymarketDepth(value, '123', 'condition'), { code: 'UPSTREAM_SCHEMA' });
  const sorted = polymarketDepth(
    {
      ...raw(),
      bids: [
        { price: low, size: '1' },
        { price: high, size: '2' },
      ],
      asks: [
        { price: '0.5', size: '0' },
        { price: '0.6', size: '3' },
      ],
    },
    '123',
    'condition',
  );
  assert.deepEqual(
    sorted.bids.map((x) => x.price),
    [high, low],
  );
  assert.equal(sorted.bestAsk, '0.6');
});
test('fixed GET transport retains raw JSON numeric lexemes before JavaScript rounding for both books', async () => {
  const calls = [];
  const provider = createProviders(
    {
      predict: { enabled: true },
      limits: { timeoutMs: 2500, maxBytes: 100000, minIntervalMs: 0, maxItems: 2, maxPages: 1 },
    },
    {
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), method: init.method });
        let body;
        if (url.hostname === 'gamma-api.polymarket.com')
          body = JSON.stringify({
            id: '1',
            conditionId: 'condition',
            outcomes: ['Yes', 'No'],
            outcomePrices: ['0.4', '0.6'],
            clobTokenIds: ['123', '456'],
          });
        else if (url.hostname === 'clob.polymarket.com')
          body =
            '{"asset_id":"123","market":"condition","bids":[{"price":' +
            low +
            ',"size":' +
            quantity +
            '}],"asks":[{"price":' +
            high +
            ',"size":1}]}';
        else if (url.pathname.endsWith('/orderbook'))
          body =
            '{"orderbook_fp":{"yes_dollars":[[' +
            low +
            ',' +
            quantity +
            ']],"no_dollars":[[0.599999999999999998,2]]}}';
        else body = JSON.stringify({ market: { ticker: 'TEST' } });
        return new Response(body, { headers: { 'content-type': 'application/json' } });
      },
    },
  );
  for (const platform of ['polymarket', 'kalshi']) {
    const result = await provider.request('predict.orderbook', {
      platform,
      id: platform === 'polymarket' ? '1' : 'TEST',
      outcomeIndex: 0,
    });
    assert.equal(result.data.bestBid, low);
    assert.equal(result.data.bestAsk, high);
    assert.equal(result.data.spread, '0.000000000000000001');
    assert.equal(result.data.bids[0].quantity, quantity);
  }
  assert.equal(calls.length, 4);
  assert(calls.every((x) => x.method === 'GET'));
});

test('market outcome prices reject non-decimal and just-outside-unit values before rendering metadata', async () => {
  for (const price of [
    '0x1',
    '1.0000000000000000000000000001',
    '-0.0000000000000000000000000001',
    ' ',
  ]) {
    const p = createProviders(
      {
        predict: { enabled: true },
        limits: { timeoutMs: 2000, maxBytes: 10000, minIntervalMs: 0, maxItems: 2, maxPages: 1 },
      },
      {
        fetchImpl: async () =>
          Response.json({ market: { ticker: 'TEST', yes_bid_dollars: price } }),
      },
    );
    await assert.rejects(p.request('predict.detail', { platform: 'kalshi', id: 'TEST' }), {
      code: 'UPSTREAM_SCHEMA',
    });
  }
  const p = createProviders(
    {
      predict: { enabled: true },
      limits: { timeoutMs: 2000, maxBytes: 10000, minIntervalMs: 0, maxItems: 2, maxPages: 1 },
    },
    {
      fetchImpl: async () =>
        Response.json({ market: { ticker: 'TEST', yes_bid_dollars: low, yes_ask_dollars: high } }),
    },
  );
  const result = await p.request('predict.detail', { platform: 'kalshi', id: 'TEST' });
  assert.equal(result.data[0].spread, '0.000000000000000001');
});

test('Kalshi identical source subtitles retain explicit binary direction across detail and both books', async () => {
  const market = { ticker: 'TEST', yes_sub_title: 'Same team', no_sub_title: 'Same team' };
  const provider = createProviders(
    { predict: { enabled: true }, limits: { minIntervalMs: 0 } },
    {
      env: {},
      fetchImpl: async (url) =>
        Response.json(
          url.pathname.endsWith('/orderbook')
            ? { orderbook_fp: { yes_dollars: [['0.23', '10']], no_dollars: [['0.26', '20']] } }
            : { market },
        ),
    },
  );
  const detail = await provider.request('predict.detail', { platform: 'kalshi', id: 'TEST' });
  assert.deepEqual(
    detail.data[0].outcomes.map((x) => x.label),
    ['Yes · Same team', 'No · Same team'],
  );
  assert.equal(detail.data[0].raw.yes_sub_title, 'Same team');
  assert.equal(detail.data[0].raw.no_sub_title, 'Same team');
  for (const outcomeIndex of [0, 1]) {
    const book = await provider.request('predict.orderbook', {
      platform: 'kalshi',
      id: 'TEST',
      outcomeIndex,
    });
    assert.equal(book.data.outcome, detail.data[0].outcomes[outcomeIndex].label);
    assert.equal(book.data.bestBid, outcomeIndex === 0 ? '0.23' : '0.26');
    assert.equal(book.data.bestAsk, outcomeIndex === 0 ? '0.74' : '0.77');
  }
});
