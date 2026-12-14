import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { optionResearchInput } from '../src/features/chat/option-research-input.ts';
import { study, ctx, sources } from '../../../packages/trading/test/us-option-fixture.js';
let server;
let Language;
let Metrics;
let Page;
let output;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider: Language } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ OptionMetricsView: Metrics } = await server.ssrLoadModule(
    '/src/features/chat/research/OptionMetricsView.tsx',
  ));
  ({ OptionCandidateView: Page } = await server.ssrLoadModule(
    '/src/features/chat/research/OptionCandidateView.tsx',
  ));
  output = (await sources().run(study('TEST', true), ctx)).data;
});
after(async () => server?.close());
const render = (language, component, value) =>
  renderToStaticMarkup(h(Language, { language }, h(component, { value })));
test('US option equity criteria stay opt-in and are ignored with market-only source queries', () => {
  const f = new FormData();
  const data = study();
  for (const [k, v] of Object.entries({ ...data.options, ...data.optionScreening }))
    f.set(k, String(v));
  assert(!optionResearchInput(f, true).rules.requireReportedEquity);
  f.set('requireReportedEquity', 'on');
  assert(optionResearchInput(f, true).rules.requireReportedEquity);
  assert.equal(optionResearchInput(f, false).rules, undefined);
});
test('US option views report both pagination states and preserve exact IV, Greek, OI and convey subscription uncertainty in three languages', () => {
  const original = JSON.stringify(output);
  for (const [language, word, metric] of [
    ['zh', '报告乘数', '缩放口径'],
    ['zh-TW', '報告乘數', '縮放口徑'],
    ['en', 'Reported multiplier', 'sensitivity to time'],
  ]) {
    const view = render(language, Metrics, output.optionChain);
    const ranked = render(language, Page, output.optionScreening);
    for (const key of [
      word,
      metric,
      '0.32123456789123456789',
      '0.499999999999999999',
      '-0.15000',
      '900719925474099301',
      'aa222222-2222-4000-8000-000000000002',
      '100.00%',
      '456789Z',
      'Alpaca · OptionContract',
    ])
      assert(view.includes(key), key);
    assert.match(ranked, /aa222222-2222-4000-8000-000000000001/);
    assert.match(ranked, /2\/2/);
    assert.match(ranked, /1\/1/);
    assert.doesNotMatch(view + ranked, /<form|<button|NaN|undefined|sample-a-private/);
    if (language === 'en') assert.doesNotMatch(view + ranked, /[\u3400-\u9fff]/);
  }
  assert.equal(JSON.stringify(output), original);
});
test('US option views exclude mismatched identities and duplicate malformed records instead of showing a surviving price', () => {
  const first = structuredClone(output.optionChain);
  first.data[0].contract = 'WRONG';
  assert.doesNotMatch(render('en', Metrics, first), /900719925474099301/);
  const second = structuredClone(output.optionChain);
  second.data.push({ contract: second.data[0].contract });
  assert.doesNotMatch(render('en', Metrics, second), /900719925474099301/);
  const bad = structuredClone(output.optionScreening);
  bad.ranked[0].supplierMetrics.reporting.terms.approvedForExecution = true;
  assert.doesNotMatch(render('en', Page, bad), /900719925474099301/);
});

test('later ranked contracts expose their own native metrics, page and timing in all three languages', async () => {
  const { optionScreening: screen } = (await sources().run(study(), ctx)).data;
  const later = screen.ranked.find((r) => r.sourcePage === 2);
  later.supplierMetrics.impliedVolatility = '0.12345000067890123456';
  later.supplierMetrics.greeks.delta = null;
  for (const [language, page, unknown] of [
    ['zh', '第 2 页', '未知'],
    ['zh-TW', '第 2 頁', '未知'],
    ['en', 'Page 2', 'Unknown'],
  ]) {
    const view = render(language, Page, screen);
    assert(view.includes(later.contract + ' · ' + page), page);
    const card = view.slice(view.indexOf(later.contract + ' · ' + page));
    assert.match(card, /0\.12345000067890123456/);
    assert(card.includes(later.supplierMetrics.quoteAsOf));
    assert(card.includes(later.supplierMetrics.reporting.quoteNativeTime));
    assert(card.includes('<td>delta</td><td>' + unknown + '</td>'), unknown);
    assert(card.includes('<td>rho</td><td>0</td>'));
    assert.doesNotMatch(card, /<button|<form|NaN|undefined/);
    if (language === 'en') {
      assert(card.includes('Native supplier units unverified'));
      assert(card.includes('calculation time: unknown'));
      assert.doesNotMatch(card, /[\u3400-\u9fff]/);
    }
  }
});
