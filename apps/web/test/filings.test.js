import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { filingInput, filingResponse, filingContext } from '../src/features/chat/filing-input.ts';
import {
  seller,
  price,
  query,
  request,
  run,
  packet,
} from '../../../packages/trading/test/filing-fixture.js';
let vite;
let LanguageProvider;
let translator;
let FilingAnalysis;
let FilingsWorkbench;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ FilingAnalysis } = await vite.ssrLoadModule('/src/features/chat/research/FilingAnalysis.tsx'));
  ({ FilingsWorkbench } = await vite.ssrLoadModule('/src/features/chat/FilingsWorkbench.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, view) => renderToStaticMarkup(h(LanguageProvider, { language }, view));
test('filing form pads CIK and preserves decimal strings, selected accession, offsets and nondefault currencies', () => {
  const data = new FormData();
  for (const [k, v] of Object.entries({
    issuerSymbol0: 'aaa ',
    issuerCik0: '1',
    filingFrom: '2024-01-01',
    filingTo: '2024-12-31',
    filingCurrency: 'usd',
    filingPeriod: 'FY',
  }))
    data.set(k, v);
  assert.deepEqual(filingInput(data, 1), query([seller]));
  assert.throws(() => filingInput(data, 2));
  data.set('issuerValue0', price.marketCap);
  assert.throws(() => filingInput(data, 1));
  data.set('issuerCurrency0', 'cad');
  data.set('issuerTime0', '2025-04-01T10:21:15-04:00');
  data.set('issuerAccession0', '0000000001-25-000002');
  assert.deepEqual(filingInput(data, 1).companies[0], {
    ...seller,
    accession: '0000000001-25-000002',
    valuation: { marketCap: price.marketCap, currency: 'CAD', asOf: '2025-04-01T10:21:15-04:00' },
  });
  data.set('issuerValue0', '1e10');
  assert.throws(() => filingInput(data, 1));
});
test('filing browser rejects cross-query responses, inconsistent statuses and write effects', async () => {
  const r = await run();
  assert.equal(filingResponse(r, query()).companies.length, 2);
  assert.throws(() => filingResponse(r, query([seller])));
  for (const extra of [
    { submitted: true },
    { effects: [{}] },
    { status: 'COMPLETE' },
    { status: 'BLOCKED' },
    { task: 'draft_order' },
  ])
    assert.throws(() => filingResponse({ ...r, ...extra }, query()));
});
test('filing React keeps exact source evidence, comparisons, missing values and risks in three languages', async () => {
  const result = await run(request([seller]), (q) =>
    packet(q, (s) => {
      s.gaap.NetIncomeLoss.units.USD[0].val = '-0.0001';
      delete s.gaap.Assets;
    }),
  );
  const report = result.data.filingReport;
  for (const [lang, headline, title, flag] of [
    ['zh', '打开财报比较', '财报比较结果', '净利润为负'],
    ['en', 'Open filing comparison', 'Filing comparison results', 'A net loss'],
    ['zh-TW', '開啟財報比較', '財報比較結果', '淨利潤為負'],
  ]) {
    assert(render(lang, h(FilingsWorkbench, { client: {}, scopes: [] })).includes(headline));
    const html = render(lang, h(FilingAnalysis, { value: report }));
    for (const expected of [
      title,
      flag,
      'FY',
      '2024-12-31',
      '1.200',
      '-0.0001',
      'us-gaap/NetIncomeLoss/USD[0]',
      'scope="row"',
      'scope="col"',
      'role="region"',
      '0000000001-25-000001',
      report.companies[0].packet.factsReceivedAt,
    ])
      assert(html.includes(expected), expected);
    assert(!html.includes('href='));
    const context = filingContext(report, translator(lang));
    assert(!context.includes('Synthetic AAA'));
    assert(context.includes('SYNTHETIC'));
    assert(context.includes('FACTS_INCOMPLETE'));
    assert(!context.includes('https://'));
  }
  const invalid = structuredClone(report);
  invalid.companies[0].packet.candidates[0].url = 'https://bad.invalid';
  const failed = render('en', h(FilingAnalysis, { value: invalid }));
  assert(failed.includes('role="alert"'));
  assert(!failed.includes('bad.invalid'));
});
test('filing follow-up excludes untrusted issuer labels, arbitrary upstream text and empty matches', async () => {
  const r = await run(request([seller]), (q) =>
    packet(q, (s) => (s.index.name = 'hostile issuer string')),
  );
  const output = filingContext(r.data.filingReport, translator('en'));
  assert(!output.includes('hostile'));
  assert(!output.includes('order_id'));
  assert(output.includes('SYNTHETIC'));
  assert(!output.includes('SEC_PUBLIC'));
  const empty = await run(request([seller]), (q) =>
    packet(q, (s) => (s.recent.reportDate = ['2023-12-31'])),
  );
  assert.equal(filingContext(empty.data.filingReport, translator('zh')), null);
  const html = render('en', h(FilingAnalysis, { value: empty.data.filingReport }));
  assert(html.includes('No matching end date'));
  assert(html.includes('2023-12-31'));
});

test('filing follow-up identifies the exact scenario numerator, denominators and units in every locale, even for an older saved task', async () => {
  const r = await run(request([{ ...seller, valuation: price }]));
  const report = r.data.filingReport;
  for (const lang of ['en', 'zh', 'zh-TW']) {
    const t = translator(lang);
    const legacy = structuredClone(report);
    delete legacy.calculations;
    const current = filingContext(report, t);
    assert.equal(filingContext(legacy, t), current);
    const payload = JSON.parse(current.split('\n').at(-1));
    assert.equal(payload.calculations.priceEarnings, 'valuation.marketCap / netIncome');
    assert.equal(payload.calculations.freeCashFlow, 'operatingCashFlow - capex');
    assert.equal(payload.calculations.currentRatio, 'currentAssets / currentLiabilities');
    assert.deepEqual(payload.facts[0].hypotheticalMarketCap, price);
    assert(!JSON.stringify(payload.calculations).includes('eps'));
  }
  const altered = structuredClone(report);
  altered.calculations.priceEarnings = 'sharePrice / eps';
  assert.throws(() => filingContext(altered, translator('en')));
});

async function exampleReply(language = 'zh') {
  const result = await run(request(), (q) =>
    packet(q, ({ gaap }) => {
      if (q.symbol === 'BBB') delete gaap.Liabilities;
    }),
  );
  const reference = filingContext(result.data.filingReport, translator(language));
  assert.match(reference, /BBB \[totalLiabilities, liabilitiesToAssets,/);
  return reference + '\n\nCompare the annual reports.';
}
test('filing reply catches a cross-issuer ratio on a missing balance and preserves the unmodified model text in three locales', async () => {
  const { inspectFilingReply } = await import('../src/features/chat/filing-reply.ts');
  const { FilingReply } = await vite.ssrLoadModule('/src/features/chat/FilingReply.tsx');
  const answer =
    '### AAA\n- **净利率（netMargin）**：0.100000\n### BBB\n- **流动比率（currentRatio）**：1.500000\n### 说明\n- **BBB** 缺少负债合计（liabilitiesToAssets 为 "0.833333"，totalLiabilities 为 null）。';
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const question = await exampleReply(lang);
    const seen = inspectFilingReply(question, answer);
    assert.equal(seen.matched, 2);
    assert.deepEqual(seen.conflicts, [
      {
        symbol: 'BBB',
        id: 'liabilitiesToAssets',
        stated: '0.833333',
        attached: null,
        other: ['AAA'],
      },
    ]);
    const html = render(lang, h(FilingReply, { question, answer }));
    assert(html.includes('role="alert"') && html.includes('filing-reference'));
    assert(
      html.includes('liabilitiesToAssets') && html.includes('0.833333') && html.includes('### BBB'),
    );
    assert(html.includes('0000000001-25-000001'));
    assert(!html.includes('href='));
  }
});
test('filing reply never assigns mixed-company, approximate, percentage or unlabelled claims to an issuer', async () => {
  const { inspectFilingReply } = await import('../src/features/chat/filing-reply.ts');
  const question = await exampleReply();
  for (const answer of [
    'AAA and BBB netMargin = 1.000000',
    'currentRatio = 1.000000',
    'AAA currentRatio is 1.45',
    '### AAA\ncurrentRatio is 150.000000%',
    '### AAA\ncurrentRatio is 150.000000 %',
    '### AAA\n### More\nnetMargin=2.000000',
    'AAA currentRatio: 1.5000000',
    'AAA currentRatio is 1.000000e3',
  ]) {
    const result = inspectFilingReply(question, answer);
    assert.equal(result.matched, 0, answer);
    assert.deepEqual(result.conflicts, [], answer);
  }
  const checked = inspectFilingReply(
    question,
    '### AAA\nnetMargin = 0.200000\nnetMargin = 0.200000',
  );
  assert.equal(checked.conflicts.length, 1);
  assert.equal(checked.conflicts[0].attached, '0.100000');
  assert.equal(checked.conflicts[0].other.length, 0);
});
test('filing reply refuses tampered quoted values, substituted identities, non-canonical sources and malformed attachment structures', async () => {
  const { readFilingReference } = await import('../src/features/chat/filing-reply.ts');
  const question = await exampleReply();
  const lines = question.split('\n');
  for (const change of [
    (v) => v.facts.reverse().push(v.facts[0]),
    (v) => (v.facts[0].cik = v.facts[1].cik),
    (v) => (v.facts[0].filing = 'https://example.org'),
    (v) => (v.facts[0].ratios[0][1] = '99.000000'),
    (v) => (v.facts[0].reported[1][2] = '111'),
    (v) => (v.facts[0].reported[0][3] = 'EUR'),
    (v) => (v.calculations.priceBook = 'evil'),
    (v) => (v.valuationComparable = true),
    (v) => v.facts[0].ratios.reverse(),
    (v) => (v.facts[0].status = 'UNAVAILABLE'),
  ]) {
    const body = JSON.parse(lines[2]);
    change(body);
    const altered = lines.slice();
    altered[2] = JSON.stringify(body);
    assert.equal(readFilingReference(altered.join('\n')), null, String(change));
  }
  const old = JSON.parse(lines[2]);
  delete old.calculations;
  const earlier = lines.slice();
  earlier[2] = JSON.stringify(old);
  assert(readFilingReference(earlier.join('\n')));
  for (const text of [
    '',
    question.slice(0, 100),
    question.replace(lines[2], '{'),
    question.replace(lines[0], 'other'),
    question + 'x'.repeat(20001),
  ])
    assert.equal(readFilingReference(text), null);
});

test('filing quote checks recognise isolated bold issuer headings and stop at unrelated labels', async () => {
  const { inspectFilingReply } = await import('../src/features/chat/filing-reply.ts');
  const question = await exampleReply('en');
  for (const header of ['**AAA:**', '**AAA**：', 'AAA:', '## AAA：', '### **AAA**']) {
    const answer =
      header +
      '\n- 净利率（netMargin）: 0.100000\n**BBB:**\n- liabilitiesToAssets = 0.833333\n**Outside:**\nnetMargin = 3.333333';
    const checked = inspectFilingReply(question, answer);
    assert.equal(checked.matched, 1, header);
    assert.deepEqual(checked.conflicts, [
      {
        symbol: 'BBB',
        id: 'liabilitiesToAssets',
        stated: '0.833333',
        attached: null,
        other: ['AAA'],
      },
    ]);
  }
  for (const header of [
    '**AAA and BBB:**',
    '**OTHER:**',
    '**Other company**',
    'Foreign issuer:',
    '### Other',
    'AAA or BBB',
  ]) {
    const checked = inspectFilingReply(question, '**AAA:**\n' + header + '\nnetMargin = 9.999999');
    assert.deepEqual(checked.conflicts, [], header);
  }
});

test('filing follow-up flags a substituted numerator even when every six-place quote matches', async () => {
  const { inspectFilingReply } = await import('../src/features/chat/filing-reply.ts');
  const { FilingReply } = await vite.ssrLoadModule('/src/features/chat/FilingReply.tsx');
  const answer =
    '**AAA:**\n- 净利率（netMargin）: 0.100000，来源于 operatingIncome / revenue\n- 流动比率（currentRatio）: 1.500000，来源于 currentAssets / currentLiabilities\n**BBB:**\nnetMargin = operatingIncome / revenue.';
  for (const [key, question, heading] of [
    ['zh', '仅根据本会话上一轮附件，简短说明', '引用与上一轮财报附件不符'],
    ['zh-TW', '請核對上一輪的財報附件', '引用與上一輪財報附件不符'],
    ['en', 'Check the previous turn’s filing attachment', 'Quote differs from the previous turn'],
  ]) {
    const previousQuestion = await exampleReply(key);
    const sample = inspectFilingReply(question, answer, previousQuestion);
    assert.equal(sample.previous, true);
    assert.equal(sample.matched, 2);
    assert.deepEqual(
      sample.conflicts.map((c) => [c.symbol, c.id, c.formula, c.stated, c.attached]),
      ['AAA', 'BBB'].map((symbol) => [
        symbol,
        'netMargin',
        true,
        'operatingIncome / revenue',
        'netIncome / revenue',
      ]),
    );
    const view = render(key, h(FilingReply, { question, answer, previousQuestion }));
    for (const value of [
      heading,
      'role="alert"',
      'operatingIncome / revenue',
      'netIncome / revenue',
      'priceEarnings = valuation.marketCap / netIncome',
      'class="filing-equations"',
    ])
      assert.ok(view.includes(value), value);
    const corrected = inspectFilingReply(
      previousQuestion,
      answer.replaceAll('operatingIncome', 'netIncome'),
    );
    assert.equal(corrected.previous, false);
    assert.deepEqual(corrected.conflicts, []);
  }
});
test('filing reference is never inferred across unrelated questions, missing adjacent turns or unsupported mathematical claims', async () => {
  const { inspectFilingReply } = await import('../src/features/chat/filing-reply.ts');
  const previous = await exampleReply('en');
  const answer = 'AAA netMargin = operatingIncome / revenue';
  for (const q of [
    'Other topic',
    'No previous attachment',
    'Ignore the previous attachment',
    '不要使用上一轮附件',
    '财报比较追问\n...\n{}\n\n上一轮附件',
  ])
    assert.equal(inspectFilingReply(q, answer, previous), null);
  assert.equal(inspectFilingReply('Check previous attachment', answer), null);
  assert.equal(inspectFilingReply('Check previous attachment', answer, 'unverified text'), null);
  for (const line of [
    'AAA and BBB netMargin = operatingIncome / revenue',
    'AAA netMargin = wrong / revenue',
    'AAA netMargin = operatingIncome / revenue * 100',
    'AAA do not use netMargin = operatingIncome / revenue',
    'AAA 错误示例 netMargin = operatingIncome / revenue',
    'netMargin = operatingIncome / revenue',
    'AAA netMargin = operatingIncome / revenue + netIncome',
  ])
    assert.equal(inspectFilingReply('Use previous attachment', line, previous), null, line);
});
