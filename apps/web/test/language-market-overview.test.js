import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import {
  opportunityCards,
  opportunityInput,
  opportunityPrompt,
} from '../src/features/chat/opportunity-cards.ts';
let UiInputError;
import { createProviders } from '../../../packages/trading/providers.js';
import {
  overviewRequest,
  overviewResponse,
} from '../../../packages/trading/test/market-overview-fixture.js';
let vite;
let LanguageProvider;
let translator;
let observationLabel;
let report;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  for (const [name, path] of Object.entries({
    MarketOverview: 'features/chat/MarketOverview',
    MarketOpportunities: 'features/chat/MarketOpportunities',
    OpportunityCardView: 'features/chat/MarketOpportunities',
    MarketOverviewView: 'features/chat/research/MarketOverviewView',
    SecurityCard: 'features/chat/research/SecurityCard',
    ErrorNotice: 'shared/ui',
  }))
    components[name] = (await vite.ssrLoadModule('/src/' + path + '.tsx'))[name];
  ({ observationLabel } = await vite.ssrLoadModule(
    '/src/features/chat/research/MarketOverviewView.tsx',
  ));
  report = await createProviders(
    { fmp: { apiKeyEnv: 'S200_FIXTURE_KEY' }, limits: { minIntervalMs: 0 } },
    {
      env: { S200_FIXTURE_KEY: 'synthetic' },
      fetchImpl: async (url) => Response.json(overviewResponse(url)),
    },
  ).request('market.overview', overviewRequest);
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const noAction = () => assert.fail('Rendering must not request, send or trade');
test('overview locales distinguish declared delay, observation age, missing timestamps, zero and clock disagreement', () => {
  const timing = {
    receivedAt: '2026-12-08T12:00:00Z',
    asOf: '2026-12-08T11:45:00Z',
    feedDelaySeconds: 900,
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const label = observationLabel(timing, t);
    assert.equal((label.match(/900/g) || []).length, 2);
    assert(observationLabel({ ...timing, feedDelaySeconds: 0 }, t).includes('0'));
    const unknown = observationLabel({ ...timing, asOf: null, feedDelaySeconds: null }, t);
    const future = observationLabel({ ...timing, asOf: '2026-12-08T12:01:00Z' }, t);
    assert(!future.includes('-60'));
    assert.notEqual(unknown, label);
    if (language === 'en') {
      assert(label.includes('Source-declared delay: 900 seconds'));
      assert(label.includes('not the subscription delay'));
      assert(unknown.includes('not guaranteed'));
      assert(future.includes('check the clocks'));
      assert(observationLabel({ receivedAt: 'bad' }, t).includes('could not be validated'));
    }
  }
});
test('overview raw rates, exact strings, timezone and unknown codes survive all locales; pagination stays ten rows and malformed data fails closed', () => {
  const value = structuredClone(report);
  value.data.requested.treasury = { from: '2026-12-01', to: '2026-12-11' };
  value.data.treasury = Array.from({ length: 11 }, (_, i) => ({
    ...structuredClone(report.data.treasury[0]),
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    rates: {
      ...report.data.treasury[0].rates,
      year2: '0',
      year10: '4.200000000000000001',
      year30: null,
    },
  }));
  value.data.status = 'PARTIAL';
  value.data.issues = [{ component: 'untranslated {title} <b>', code: 'SOURCE_NEW_CODE' }];
  value.data.indices[0].value = '6000.250000000000000001';
  const original = structuredClone(value);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'MarketOverviewView', { value });
    for (const raw of [
      '6000.250000000000000001',
      '4.200000000000000001',
      'America/New_York',
      'SOURCE_NEW_CODE',
      'untranslated {title} &lt;b&gt;',
    ])
      assert(html.includes(raw), raw);
    assert.equal((html.match(/<details/g) || []).length, 10);
    assert(!html.includes('4.200000000000000001%'));
    assert(!html.includes('<b>'));
    if (language === 'en') assert(html.includes('units not independently verified'));
    const bad = render(language, 'MarketOverviewView', {
      value: { data: { ...value.data, indices: [{ symbol: 'PRIVATE' }] } },
    });
    assert(!bad.includes('PRIVATE'));
    assert(bad.includes('role="alert"'));
  }
  assert.deepEqual(value, original);
});
test('market controls stay collapsed without automatic requests; only trusted local overview errors translate', () => {
  const key = '请选择交易所和1至4个不同指数；利率起止日期须有效、先后有序，且最多包含90个日期。';
  for (const language of ['zh', 'en', 'zh-TW']) {
    for (const name of ['MarketOverview', 'MarketOpportunities']) {
      const html = render(language, name, {
        client: { get: noAction, write: noAction },
        scopes: [],
        disabled: false,
        onResearch: noAction,
      });
      assert(html.includes('aria-expanded="false"'));
      assert(!html.includes('<form'));
      if (language === 'en') assert(!/[\u3400-\u9fff]/.test(html));
    }
    const local = render(language, 'ErrorNotice', { error: new UiInputError(key) });
    const remote = render(language, 'ErrorNotice', { error: new Error(key) });
    assert(remote.includes(key));
    if (language === 'en') assert(local.includes('1–4 distinct indices'));
  }
});
const news = () => ({
  task: 'research_market',
  taskId: 's200-source',
  generatedAt: '2026-12-08T12:00:00Z',
  data: {
    securities: [
      {
        news: {
          source: '源 {publisher}',
          mode: 'SYNTHETIC',
          receivedAt: '2026-12-08T12:00:00Z',
          missing: ['原始缺项'],
          data: [
            {
              symbol: 'TEST',
              title: '原文 {title} <script>',
              publisher: '发布者 {url}',
              url: 'https://source.invalid/news',
              publishedAt: '2026-12-08T11:45:00Z',
            },
          ],
        },
      },
    ],
  },
});
test('opportunity locale prompts preserve source literals and clock facts; query parameters and research-only permissions stay identical', () => {
  const [card] = opportunityCards(news(), 'news');
  const original = structuredClone(card);
  assert.equal(card.publicationAgeMinutes, 15);
  assert.equal(opportunityPrompt(card, translator('zh')), opportunityPrompt(card));
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const prompt = opportunityPrompt(card, t);
    const html = render(language, 'OpportunityCardView', {
      card,
      disabled: true,
      onResearch: noAction,
      onStrategy: noAction,
    });
    for (const raw of [
      card.title,
      card.reference.provider,
      card.publisher,
      card.reference.publishedAt,
      card.reference.url,
    ])
      assert(prompt.includes(raw));
    assert(html.includes('原文 {title} &lt;script&gt;'));
    assert(html.includes('原始缺项'));
    assert(!html.includes('<script>'));
    assert.equal((html.match(/disabled=""/g) || []).length, 2);
    if (language === 'en') {
      assert(prompt.includes('do not grant authorization'));
      assert(html.includes('15 minutes'));
      assert(html.includes('not the source feed delay'));
    }
    for (const kind of ['news', 'active', 'gainers', 'losers']) {
      const { question, ...input } = opportunityInput(kind, t);
      const { question: oldQuestion, ...old } = opportunityInput(kind);
      assert.deepEqual(input, old);
      assert(question.length > 0);
      assert(oldQuestion.length > 0);
    }
  }
  assert.deepEqual(card, original);
  const invalid = news();
  invalid.data.securities[0].news.data[0].url = 'javascript:alert(1)';
  invalid.data.securities[0].news.data[0].publishedAt = '2026-12-08 11:45:00';
  const [unsafe] = opportunityCards(invalid, 'news');
  assert.equal(unsafe.reference.url, null);
  assert.equal(unsafe.publicationAgeMinutes, null);
  const html = render('en', 'OpportunityCardView', {
    card: unsafe,
    disabled: false,
    onResearch: noAction,
    onStrategy: noAction,
  });
  assert(!html.includes('href='));
  assert(html.includes('no explicit timezone'));
});
test('security views translate labels without blending currencies, rewriting raw strings or filling unknown prices', () => {
  const env = (data) => ({
    data,
    source: '原始来源 {basis} <b>',
    asOf: '2026-12-08T12:00:00+08:00',
  });
  const item = {
    symbol: 'TEST',
    profile: env({ companyName: '公司 {symbol}' }),
    quote: env({ price: '1.000000000000000001', currency: 'USD', volume: '0' }),
    history: {
      ...env([
        { date: '2026-12-01', adjustedClose: 1, volume: 0 },
        { date: '2026-12-02', adjustedClose: null, volume: 1 },
      ]),
      priceBasis: '原始复权 {basis}',
    },
    statements: {
      income: env([
        { date: '2025-12-31', period: 'FY', reportedCurrency: 'USD', revenue: 100, eps: 1 },
        { date: '2025-12-31', period: 'FY', reportedCurrency: 'EUR', revenue: 200, eps: 2 },
        { date: '2025-12-31', period: 'Q4', revenue: 20, eps: 0 },
      ]),
    },
    analysts: env([{ symbol: 'TEST', analystRatingsStrongBuy: '0', targetHigh: '10.00000001' }]),
    news: env([]),
  };
  const original = structuredClone(item);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'SecurityCard', { item });
    for (const raw of [
      '公司 {symbol}',
      '原始来源 {basis} &lt;b&gt;',
      '原始复权 {basis}',
      '2026-12-08T12:00:00+08:00',
      '1.000000000000000001',
      '10.00000001',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('<b>'));
    assert(!html.includes('NaN'));
    assert(!html.includes('Human in the loop'));
    if (language === 'en') {
      for (const label of [
        'USD/share',
        'EUR/share',
        'Price charts',
        'Financial charts',
        'News and analysts',
        'Source disclosure time',
        'not provided',
      ])
        assert(html.toLowerCase().includes(label.toLowerCase()), label);
    }
  }
  assert.deepEqual(item, original);
});
