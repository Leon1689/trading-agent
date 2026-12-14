import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { compareFinancialSources } from '../../../packages/application/src/financial-comparison.ts';
let vite;
let FinancialComparison;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    // Keep one SSR module graph for all language contexts and error constructors in this suite.
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: 'silent',
  });
  ({ FinancialComparison } = await vite.ssrLoadModule(
    '/src/features/chat/research/FinancialComparison.tsx',
  ));
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
});
after(async () => {
  await vite?.close();
});
const source = (data) => ({
  source: 'source {value}',
  asOf: null,
  receivedAt: '2026-12-08T00:00:00Z',
  mode: 'synthetic',
  complete: false,
  data,
});
const row = (symbol, extra = {}) => ({
  symbol,
  date: '2025-12-31',
  period: 'FY',
  reportedCurrency: 'USD',
  ...extra,
});
const report = () =>
  compareFinancialSources([
    {
      symbol: 'AAA',
      statements: {
        ratios: source([
          row('AAA', {
            netProfitMargin: '0.2500',
            priceToEarningsRatio: '12.345678901234567890',
            finalLink: 'https://example.com/filing',
          }),
        ]),
      },
    },
    {
      symbol: 'BBB',
      statements: { ratios: source([row('BBB'), row('BBB', { priceToEarningsRatio: '9' })]) },
    },
  ]);
const render = (value, language = 'en') =>
  renderToStaticMarkup(
    createElement(
      LanguageProvider,
      { language },
      createElement(FinancialComparison, { comparison: value, securities: [] }),
    ),
  );

test('comparison locales preserve raw ratios, time, source and explicit conflicts without inventing risk judgements', () => {
  const value = report();
  for (const language of ['en', 'zh-TW']) {
    const html = render(value, language);
    for (const raw of [
      '0.2500',
      '12.345678901234567890',
      '2025-12-31',
      'USD',
      'source {value}',
      'https://example.com/filing',
    ])
      assert(html.includes(raw), raw);
    assert.match(html, /tabindex="0"/);
    assert.match(html, /scope="col"/);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.doesNotMatch(html, /<input|type="submit"/);
  }
  assert.match(render(value), /Multiple versions; review required/);
  assert.match(render(value), /price timestamp used for valuation is unverified/);
  assert.match(render(value, 'zh-TW'), /未乘以100/);
});

test('malformed typed comparisons do not fall back to a plausible legacy financial table', () => {
  const bad = report();
  bad.groups[0].metrics[0].unit = 'FRACTION';
  const html = render(bad);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /12\.345678901234567890|<table/);
});

test('missing identities produce an explicit empty comparison and preserve legacy reports separately', () => {
  const value = compareFinancialSources([
    { symbol: 'AAA', statements: { income: source([{ revenue: 10 }]) } },
    { symbol: 'BBB', statements: {} },
  ]);
  assert.match(render(value), /No records have complete identities/);
  assert.match(render(value), /INVALID_IDENTITY/);
  const legacy = renderToStaticMarkup(
    createElement(FinancialComparison, {
      securities: [
        { symbol: 'AAA', statements: {} },
        { symbol: 'BBB', statements: {} },
      ],
    }),
  );
  assert.match(legacy, /同口径财务对比/);
});

test('legacy history localizes labels and missing/conflicting cells while retaining original periods and exact values', () => {
  const securities = [
    {
      symbol: 'SOURCE <script>',
      statements: {
        income: source([
          row('SOURCE', { revenue: '12345678901234567890.12345678', netIncome: null }),
        ]),
      },
    },
    {
      symbol: 'B {field}',
      statements: { income: source([row('B', { revenue: '1' }), row('B', { revenue: '2' })]) },
    },
    {
      symbol: 'C',
      statements: { income: source([row('C', { revenue: '900', reportedCurrency: 'EUR' })]) },
    },
  ];
  const before = structuredClone(securities);
  const localized = (language, value = securities) =>
    renderToStaticMarkup(
      createElement(
        LanguageProvider,
        { language },
        createElement(FinancialComparison, { securities: value }),
      ),
    );
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = localized(language);
    assert(html.includes('12345678901234567890.12345678'));
    assert(html.includes('SOURCE &lt;script&gt;') && html.includes('B {field}'));
    assert(html.includes('2025-12-31 · FY · USD') && html.includes('2025-12-31 · FY · EUR'));
    assert.match(html, /role="region"/);
    assert.match(html, /tabindex="0"/);
    assert.match(html, /scope="col"/);
    assert.match(html, /scope="row"/);
    assert(!html.includes('>900<') && !html.includes('>1<') && !html.includes('>2<'));
  }
  assert.match(localized('en'), /Multiple versions; review required/);
  assert.match(localized('en'), /No matching data/);
  assert.doesNotMatch(
    localized('en'),
    /同口径财务对比|报告期与币种|存在多版本，待核对|没有同口径数据|未提供/,
  );
  assert.match(localized('zh-TW'), /同口徑財務對比/);
  assert.match(
    localized('en', [{ symbol: 'A' }, { symbol: 'B' }]),
    /A numeric comparison requires a complete reporting period and currency/,
  );
  assert.deepEqual(securities, before);
});
