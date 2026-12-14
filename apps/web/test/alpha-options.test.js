import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { sources } from '../../../packages/trading/test/alpha-fixture.js';
import { alphaInput } from '../src/features/chat/daily-options-input.ts';
let server;
let Lang;
let Report;
let Explorer;
let data;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider: Lang } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ AlphaReport: Report } = await server.ssrLoadModule(
    '/src/features/chat/research/AlphaReport.tsx',
  ));
  ({ AlphaOptions: Explorer } = await server.ssrLoadModule('/src/features/chat/AlphaOptions.tsx'));
  data = (await sources().get()).data;
});
after(async () => {
  await server?.close();
});
const render = (value, language = 'zh') =>
  renderToStaticMarkup(createElement(Lang, { language }, createElement(Report, { value })));
test('historical option form retains exact values and rejects partial integers, duplicate fields and stale paging', () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({
    symbol: 'ibm',
    side: 'BOTH',
    sort: 'EXPIRY',
    size: '5',
    minVolume: '9007199254740993',
    minOI: '0',
    maxDte: '7300',
    maxSpread: '0.03000000',
  }))
    form.set(k, v);
  const result = alphaInput(form, 1);
  assert.equal(result.data.symbol, 'IBM');
  assert.equal(result.data.maxSpread, '0.03000000');
  assert.equal(result.data.minVolume, '9007199254740993');
  assert.equal(result.data.minOI, '0');
  assert.equal(result.data.maxDte, 7300);
  assert(!alphaInput(form, 2).success);
  assert(alphaInput(form, 2, 'a'.repeat(64)).success);
  for (const v of ['2.5', '-1', '01', '9999']) {
    form.set('maxDte', v);
    assert(!alphaInput(form, 1).success);
  }
  form.set('maxDte', '4');
  form.append('symbol', 'IBM');
  assert(!alphaInput(form, 1).success);
});
test('historical option report discloses demo provenance and raw metrics in three languages without execution buttons', () => {
  for (const [language, phrase] of [
    ['zh', '公开演示'],
    ['en', 'Public demo'],
    ['zh-TW', '公開示範'],
  ]) {
    const html = render(data, language);
    for (const word of [
      phrase,
      '2024-05-08',
      'IBM240517C00100000',
      '0.50800',
      '0.12001',
      '-0.00000',
      '9007199254740993',
      'Alpha Vantage',
      'Gamma',
      'Theta',
      'Vega',
      'Rho',
      'IV',
      'Delta',
    ])
      assert(html.includes(word), word);
    assert.doesNotMatch(html, /do-not-export|<button|<form|50\.8%|\{matched\}/);
  }
  const invalid = render({ ...data, multiplier: 100 });
  assert.match(invalid, /role="alert"/);
  assert(!invalid.includes('IBM240517C'));
});
test('historical option explorer is collapsed without making any request even with market and compute enabled', () => {
  const html = renderToStaticMarkup(
    createElement(Explorer, {
      allowed: true,
      compute: true,
      client: { write: () => assert.fail('No reads') },
    }),
  );
  assert.match(html, /aria-expanded="false"/);
  assert(!html.includes('<form'));
});
