import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { screenOptionCandidates } from '../../../packages/application/src/option-candidate-screen.ts';
let vite;
let View;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  View = (await vite.ssrLoadModule('/src/features/chat/research/OptionCandidateView.tsx'))
    .OptionCandidateView;
});
after(async () => {
  await vite?.close();
});
test('screen result shows bounded coverage, source times, exact OI, approximate spread and safe exclusions', async () => {
  const row = {
    contract: 'TEST261218C00100000',
    underlying: 'TEST',
    expiration: '2026-12-18',
    right: 'CALL',
    strike: '100',
    bid: '1',
    ask: '1.01',
    asOf: '2026-12-11T15:00:00Z',
    supplierMetrics: {
      source: 'alpaca',
      feed: 'indicative',
      quoteAsOf: '2026-12-11T15:00:00Z',
      receivedAt: '2026-12-11T15:00:01Z',
      openInterest: {
        value: '900719925474099301',
        dataDate: '2026-12-10',
        receivedAt: '2026-12-11T15:00:01Z',
        unit: 'CONTRACTS',
        source: 'alpaca_contract_metadata',
        reason: null,
      },
    },
  };
  const { screening } = await screenOptionCandidates(
    { symbol: 'TEST', from: '2026-12-01', to: '2026-12-31', right: 'CALL', limit: 10 },
    {
      maxPages: 1,
      maxResults: 1,
      maxQuoteAgeSeconds: 120,
      maxRelativeSpread: '0.1',
      minOpenInterest: '0',
      openInterestOnOrAfter: '2026-12-10',
    },
    { allowedScopes: ['market', 'compute'] },
    {
      now: () => Date.parse('2026-12-11T15:00:30Z'),
      read: async () => ({
        source: 'alpaca',
        mode: 'delayed',
        asOf: row.asOf,
        data: [row, { contract: '<script>bad</script>' }],
        nextCursor: 'more',
        complete: false,
      }),
    },
  );
  const html = renderToStaticMarkup(createElement(View, { value: screening }));
  for (const value of [
    '900719925474099301',
    '2026-12-11T15:00:00Z',
    '达到本次页数上限',
    '不代表全市场完整期权链',
    '待核对',
    '相对价差 ≈',
    '不参与敞口或收益推断',
  ])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<button/);
  assert.match(renderToStaticMarkup(createElement(View, { value: {} })), /结果格式不完整/);
});
