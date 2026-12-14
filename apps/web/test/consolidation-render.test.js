import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let input;
let output;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  input = (await vite.ssrLoadModule('/src/features/positions/ConsolidatedHoldings.tsx'))
    .ConsolidatedHoldings;
  output = (await vite.ssrLoadModule('/src/features/positions/PortfolioBriefResult.tsx'))
    .PortfolioBriefResult;
});
after(async () => {
  await vite?.close();
});
test('multi-account selection starts without consent, without a read request and without order controls', () => {
  const html = renderToStaticMarkup(
    createElement(input, {
      client: { write: () => assert.fail('No request before a person acts') },
      hidden: false,
      snapshots: [
        { id: 's1', accountId: 'DU1', asOf: null },
        { id: 's2', accountId: 'DU2', asOf: null },
      ],
    }),
  );
  assert.match(html, /多账户固定快照/);
  assert.equal((html.match(/<select/g) ?? []).length, 2);
  assert.doesNotMatch(html, /checked=""|生成多账户汇总|Human in the loop/);
  const empty = renderToStaticMarkup(
    createElement(input, { client: {}, hidden: false, snapshots: [] }),
  );
  assert.match(empty, /不足两个账户/);
});
test('private multi-account amounts stay out of rendered text and known incompatibility is visible', () => {
  const data = {
    consolidation: { compatible: false, mode: 'MIXED', environment: 'MIXED', commonAsOf: null },
    currencies: [{ currency: 'USD', netAssetValue: null }],
    accounts: [
      {
        accountId: 'DU_PRIVATE',
        mode: 'synthetic',
        environment: 'PAPER',
        source: 'fixture-source',
        asOf: null,
        positions: [
          { symbol: 'TEST', quantity: '197.7', marketValue: '45678.91', currency: 'USD' },
        ],
        cash: [{ currency: 'USD', cash: '98765.43' }],
      },
    ],
  };
  const hidden = renderToStaticMarkup(createElement(output, { data, hidden: true }));
  assert.doesNotMatch(hidden, /DU_PRIVATE|197\.7|45678\.91|98765\.43/);
  assert.match(hidden, /快照不兼容/);
  assert.match(hidden, /不代表券商净清算值/);
  const visible = renderToStaticMarkup(createElement(output, { data, hidden: false }));
  assert.match(visible, /DU_PRIVATE/);
  assert.match(visible, /98765\.43/);
  assert.match(visible, /fixture-source/);
});
