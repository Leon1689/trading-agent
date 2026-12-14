import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  predictionDepth,
  predictionSourceUrl,
} from '../src/features/chat/research/prediction-view.ts';
const depth = () => ({
  marketId: '1',
  outcome: 'Yes',
  outcomeIndex: 0,
  bids: [
    { price: '0.4', quantity: '10' },
    { price: '0.3', quantity: '20' },
  ],
  asks: [{ price: '0.6', quantity: '30' }],
  bestBid: '0.4',
  bestAsk: '0.6',
  spread: '0.2',
  asOf: null,
  askBasis: 'EXPLICIT_SELL_BOOK',
  missing: [],
});
test('persisted prediction depth rejects wrong identity, malformed, crossed or unordered levels rather than rendering plausible prices', () => {
  assert.equal(predictionDepth(depth(), '1').status, 'available');
  assert.equal(predictionDepth(null, '1').status, 'missing');
  assert.equal(predictionDepth(depth(), '2').status, 'invalid');
  for (const change of [
    (x) => {
      x.spread = '0.1';
    },
    (x) => {
      x.bids[0].price = 'Infinity';
    },
    (x) => {
      x.bids[0].quantity = ' ';
    },
    (x) => {
      x.bids.reverse();
    },
    (x) => {
      x.bestBid = '0.5';
    },
    (x) => {
      x.asks[0].price = x.bestAsk = '0.2';
    },
    (x) => {
      x.asOf = 'not a date';
    },
  ]) {
    const value = depth();
    change(value);
    assert.equal(predictionDepth(value, '1').status, 'invalid');
  }
  const empty = depth();
  empty.asks = [];
  empty.bestAsk = null;
  empty.spread = null;
  assert.equal(predictionDepth(empty, '1').status, 'available');
});
test('prediction source links stay on the selected HTTPS platform without URL credentials or tracking secrets', () => {
  assert.equal(
    predictionSourceUrl('https://polymarket.com/event/test', 'polymarket'),
    'https://polymarket.com/event/test',
  );
  for (const url of [
    'javascript:alert(1)',
    'http://polymarket.com/event/test',
    'https://polymarket.com.evil.test/',
    'https://user:secret@polymarket.com/',
    'https://polymarket.com/?token=secret',
    'https://kalshi.com/event/test',
  ])
    assert.equal(predictionSourceUrl(url, 'polymarket'), null, url);
  assert.equal(
    predictionSourceUrl('https://kalshi.com/markets/test', 'kalshi'),
    'https://kalshi.com/markets/test',
  );
});

test('persisted exact levels do not collapse to the same float and spread mismatches have no epsilon exemption', () => {
  const value = {
    ...depth(),
    bids: [{ price: '0.400000000000000001', quantity: '999999999999.999999999999999999' }],
    asks: [{ price: '0.400000000000000002', quantity: '1' }],
    bestBid: '0.400000000000000001',
    bestAsk: '0.400000000000000002',
    spread: '0.000000000000000001',
  };
  assert.equal(predictionDepth(value, '1').status, 'available');
  assert.equal(predictionDepth({ ...value, spread: '0' }, '1').status, 'invalid');
  assert.equal(
    predictionDepth({ ...value, bids: [...value.bids, { price: '0.4', quantity: '1' }] }, '1')
      .status,
    'available',
  );
  assert.equal(predictionDepth({ ...depth(), spread: '0.2000000000001' }, '1').status, 'invalid');
});

test('depth view displays exact numeric strings with units and a keyboard-scrollable source ladder', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { PredictionDepth } = await vite.ssrLoadModule(
      '/src/features/chat/research/PredictionResearch.tsx',
    );
    const value = {
      ...depth(),
      bids: [{ price: '0.400000000000000001', quantity: '999999999999.999999999999999999' }],
      asks: [{ price: '0.400000000000000002', quantity: '1' }],
      bestBid: '0.400000000000000001',
      bestAsk: '0.400000000000000002',
      spread: '0.000000000000000001',
    };
    const html = renderToStaticMarkup(
      createElement(PredictionDepth, {
        value: { data: value, mode: 'synthetic', source: 'precision-fixture' },
        marketId: '1',
      }),
    );
    for (const x of [
      '0.400000000000000001',
      '0.000000000000000001',
      '999999999999.999999999999999999',
      'USD/份',
      '不是客观概率',
      'tabindex="0"',
    ])
      assert(html.includes(x), x);
  } finally {
    await vite.close();
  }
});
