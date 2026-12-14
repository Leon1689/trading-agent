import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { screenOptionCandidates } from '../../../packages/application/src/option-candidate-screen.ts';
let vite;
let LanguageProvider;
let optionResearchInput;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ optionResearchInput } = await vite.ssrLoadModule(
    '/src/features/chat/option-research-input.ts',
  ));
  for (const [name, path] of Object.entries({
    OptionResearchWorkbench: 'features/chat/OptionResearchWorkbench',
    OptionMetricsView: 'features/chat/research/OptionMetricsView',
    OptionCandidateView: 'features/chat/research/OptionCandidateView',
    CspCashCoverage: 'features/chat/CspCashCoverage',
    ResearchResult: 'features/chat/research/ResearchResult',
    Source: 'features/chat/research/ResearchDataViews',
    News: 'features/chat/research/ResearchDataViews',
    Table: 'features/chat/research/ResearchDataViews',
    ErrorNotice: 'shared/ui',
  }))
    components[name] = (await vite.ssrLoadModule('/src/' + path + '.tsx'))[name];
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const form = (values) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const values = {
  symbol: 'test',
  from: '2026-12-01',
  to: '2026-12-31',
  right: 'CALL',
  limit: '10',
  maxPages: '1',
  maxResults: '10',
  maxQuoteAgeSeconds: '120',
  maxRelativeSpread: '0.100000',
  minOpenInterest: '900719925474099301',
  openInterestOnOrAfter: '2026-12-10',
};
const row = {
  contract: 'TEST261218C00100000',
  underlying: 'TEST',
  expiration: '2026-12-18',
  right: 'CALL',
  strike: '100.0000',
  bid: '1.00000001',
  ask: '1.01000001',
  last: null,
  asOf: '2026-12-11T15:00:00Z',
  supplierMetrics: {
    schemaVersion: 1,
    source: 'alpaca',
    derivation: 'SUPPLIER_REPORTED',
    feed: 'indicative',
    receivedAt: '2026-12-11T15:00:01Z',
    quoteAsOf: '2026-12-11T15:00:00Z',
    tradeAsOf: null,
    greeksAsOf: null,
    ivAsOf: null,
    ivUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    greekUnits: 'PROVIDER_NATIVE_UNVERIFIED',
    impliedVolatility: '0.250000001',
    greeks: {
      delta: '0.500000001',
      gamma: '0',
      theta: '-0.10000001',
      vega: '0.200000001',
      rho: null,
    },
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
test('query inputs retain long integer OI and exact spread while rejecting implicit numeric conversion or invalid ranges before a request', () => {
  const result = optionResearchInput(form(values), true);
  assert.equal(result.input.symbol, 'TEST');
  assert.equal(result.rules.minOpenInterest, values.minOpenInterest);
  assert.equal(result.rules.maxRelativeSpread, '0.100000');
  assert.equal(
    optionResearchInput(form({ ...values, maxPages: 'invalid' }), false).rules,
    undefined,
  );
  for (const change of [
    { limit: '' },
    { limit: '1e1' },
    { limit: '0x10' },
    { limit: '1.00000000000000001' },
    { limit: '101' },
    { from: '2026-12-31', to: '2026-12-01' },
    { maxPages: '6' },
    { maxQuoteAgeSeconds: '86401' },
    { maxRelativeSpread: '0.1000001' },
    { minOpenInterest: '900719925474099301.0' },
    { minOpenInterest: '1e8' },
  ]) {
    let error;
    try {
      optionResearchInput(form({ ...values, ...change }), true);
    } catch (e) {
      error = e;
    }
    assert.equal(error?.name, 'UiInputError');
    const english = render('en', 'ErrorNotice', { error });
    assert(!/[\u3400-\u9fff]/.test(english));
    assert(
      render('en', 'ErrorNotice', { error: new Error(error.message) }).includes(error.message),
    );
  }
});
test('supplier views keep native units, large OI, null Greek timing and source prices in every locale with bounded pages and no calls', () => {
  const data = Array.from({ length: 11 }, (_, i) => ({
    ...structuredClone(row),
    contract: 'RAW' + i,
  }));
  data.push({ ...row, contract: 'DUP' }, { ...row, contract: 'DUP' }, { contract: 'malformed' });
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'OptionMetricsView', {
      value: { source: 'alpaca', mode: 'delayed', complete: false, data },
    });
    for (const raw of [
      '900719925474099301',
      '0.250000001',
      '0.500000001',
      '-0.10000001',
      '1.00000001',
      '2026-12-11T15:00:00Z',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('DUP'));
    assert(!html.includes('RAW10'));
    assert.equal((html.match(/<details /g) ?? []).length, 10);
    assert(html.includes('1 / 2'));
    if (language === 'en') {
      assert(html.includes('Native supplier units unverified'));
      assert(html.includes('calculation time: unknown'));
      assert(!/[\u3400-\u9fff]/.test(html));
    }
    const noAction = () => assert.fail('No implicit option reads');
    const closed = render(language, 'OptionResearchWorkbench', {
      client: { write: noAction },
      scopes: ['market', 'compute'],
    });
    assert(!closed.includes('<form'));
    assert(closed.includes('aria-expanded="false"'));
  }
});
test('candidate coverage and known exclusion reasons translate while unknown source codes and exact source decimals remain unchanged', async () => {
  const { input, rules } = optionResearchInput(form(values), true);
  const { screening } = await screenOptionCandidates(
    input,
    rules,
    { allowedScopes: ['market', 'compute'] },
    {
      now: () => Date.parse('2026-12-11T15:00:30Z'),
      read: async () => ({
        source: 'alpaca',
        mode: 'delayed',
        data: [row, { contract: '<b>RAW</b>' }],
        asOf: row.asOf,
        nextCursor: 'more',
        complete: false,
      }),
    },
  );
  screening.excluded.push({
    contract: 'RAW_UNKNOWN',
    disposition: 'REVIEW',
    reasons: ['RAW_来源代码 {count}'],
  });
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'OptionCandidateView', { value: screening });
    for (const raw of [
      '1.00000001',
      '1.01000001',
      '900719925474099301',
      'RAW_来源代码 {count}',
      '2026-12-11T15:00:00Z',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('<b>RAW</b>'));
    assert(!html.includes('<button'));
    if (language === 'en') {
      assert(html.includes('Reached the page limit'));
      assert(html.includes('exact ratios'));
      assert(!html.includes('permission(s)'));
    }
  }
});
test('cash coverage and general research summaries retain raw amounts, missing-data distinctions and source text without granting execution', () => {
  const cash = {
    currency: 'USD',
    basis: 'AVAILABLE',
    confirmed: true,
    shortfall: '0',
    cash: '10000.000001',
    assignmentDemand: '10000.000002',
    deductedExistingReserves: '100.000001',
    requiredFromProvidedCash: '9900.000001',
    remaining: '99.999999',
    obligations: [
      {
        id: 'RAW_义务 {count}',
        symbol: 'TEST',
        currency: 'USD',
        source: 'EXISTING',
        assignmentDemand: '10000.000002',
        deductedReserve: '100.000001',
      },
    ],
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'CspCashCoverage', { value: cash });
    for (const raw of [
      '10000.000001',
      '10000.000002',
      '100.000001',
      '99.999999',
      'RAW_义务 {count}',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('<button'));
    const missing = render(language, 'CspCashCoverage', {
      value: { currency: 'USD', basis: 'AVAILABLE' },
    });
    if (language === 'en') {
      assert(html.includes('does not mean other risks passed'));
      assert(missing.includes('Cash shortfall unknown'));
      assert(!/[\u3400-\u9fff]/.test(missing));
    }
    const source = render(language, 'Source', {
      value: {
        source: 'RAW_来源 {category}',
        complete: false,
        asOf: '2026-12-11T15:00:00+00:00',
        missing: ['RAW_缺项'],
      },
    });
    assert(source.includes('RAW_来源 {category}'));
    assert(source.includes('2026-12-11T15:00:00+00:00'));
    const news = render(language, 'News', {
      items: [
        { title: 'RAW_标题 <script>', url: 'javascript:alert(1)', category: 'RAW_类别 {category}' },
      ],
    });
    assert(!news.includes('<a '));
    assert(!news.includes('<script>'));
    assert(news.includes('RAW_类别 {category}'));
    const research = render(language, 'ResearchResult', {
      data: {
        question: 'RAW_问题',
        calculation: {
          optionStrategy: {
            underlying: 'TEST',
            netEntryCashFlow: '-1.23000001',
            unboundedProfit: true,
            unboundedLoss: true,
            breakEven: [],
            payoffCurve: [],
            legs: [],
          },
        },
      },
    });
    assert(research.includes('-1.23000001'));
    assert(research.includes('RAW_问题'));
    if (language === 'en') {
      assert(research.includes('Theoretically unbounded'));
      assert(research.includes('not an order'));
      assert(!/[\u3400-\u9fff]/.test(research.replace('RAW_问题', '')));
    }
  }
});
