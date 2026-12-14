import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { taifexInput } from '../src/features/chat/taifex-input.ts';
import { query, sources, ctx } from '../../../packages/trading/test/taifex-fixture.js';
let server;
let LanguageProvider;
let TaifexReport;
let stocks;

before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ TaifexReport } = await server.ssrLoadModule('/src/features/chat/research/TaifexReport.tsx'));
  const s = sources();
  stocks = (await s.run(query(), ctx)).data.taifex;
});
after(async () => {
  await server?.close();
});
const render = (value, language = 'zh') =>
  renderToStaticMarkup(
    createElement(LanguageProvider, { language }, createElement(TaifexReport, { value })),
  );
test('TAIFEX filters retain decimal text, exact quantities and snapshot, rejecting invalid number forms', () => {
  const f = new FormData();
  const snapshot = 'f'.repeat(64);
  const values = {
    product: 'CDO',
    side: 'CALL',
    sort: 'VOLUME',
    minDte: '0',
    maxDte: '730',
    minVolume: '9007199254740993',
    minOI: '1',
    size: '20',
    twoSided: 'on',
    series: ' 202405W1 ',
    maxSpread: '0.00000001',
    limit: '22',
  };
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  const p = taifexInput(f, 2, snapshot);
  assert(p.success);
  assert.equal(p.data.minDte, 0);
  assert.equal(p.data.maxDte, 730);
  assert.deepEqual(JSON.parse(JSON.stringify(p.data)), {
    ...values,
    minDte: 0,
    maxDte: 730,
    limit: 22,
    size: 20,
    series: '202405W1',
    twoSided: true,
    page: 2,
    snapshot,
  });
  assert(!taifexInput(f, 2).success);
  for (const [k, value] of Object.entries({
    product: 'CDA',
    side: 'BUY',
    minDte: '-2',
    limit: '1e2',
    maxDte: '01',
    size: '5.0',
    minOI: '-1',
    minVolume: '0x20',
    maxSpread: '0.',
  })) {
    f.set(k, value);
    assert(!taifexInput(f, 1).success, k);
    f.set(k, values[k]);
  }
});
test('TAIFEX views preserve contract identifiers, original precision, source links and unavailable metrics in three languages', () => {
  const frozen = JSON.stringify(stocks);
  for (const [lang, phrase] of [
    ['zh', '台币'],
    ['zh-TW', '臺幣'],
    ['en', 'TWD 50 per index point'],
  ]) {
    const doc = render(stocks, lang);
    assert(doc.includes(phrase));
    assert.match(doc, /TAIFEX:TXO:202405:100:CALL/);
    for (const v of [
      '2024-05-08',
      '2024-05-15',
      '0.0000',
      '9007199254740993',
      'https://data.gov.tw/dataset/11320',
      'https://data.gov.tw/dataset/11321',
      'https://data.gov.tw/license',
      stocks.specs,
      'Theta',
      'Gamma',
      'Vega',
      stocks.deltaReceivedAt,
      stocks.snapshot,
    ])
      assert(doc.includes(v), v);
    assert.doesNotMatch(doc, /never-copy|undefined|NaN|Infinity|<button|<form/);
  }
  assert.equal(JSON.stringify(stocks), frozen);
});
test('TAIFEX display refuses altered product, source or contract and preserves a real empty result', async () => {
  for (const bad of [
    { ...stocks, multiplier: 2000 },
    { ...stocks, specs: 'https://example.invalid' },
    { ...stocks, deltaAsOf: stocks.quoteReceivedAt },
    { ...stocks, rows: stocks.rows.slice(1) },
  ]) {
    const doc = render(bad, 'en');
    assert.match(doc, /role="alert"/);
    assert.doesNotMatch(doc, /TAIFEX:|example.invalid/);
  }
  const empty = (await sources().run(query({ minVolume: '1000' }), ctx)).data.taifex;
  const doc = render(empty, 'en');
  assert.match(doc, /No matching contracts/);
  assert.doesNotMatch(doc, /TAIFEX:/);
});
