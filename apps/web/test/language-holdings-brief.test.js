import {
  dailySnapshot,
  dailyProof,
  observation,
  syntheticNews,
} from '../../../packages/trading/test/daily-attribution-fixture.js';
import { dailyAttribution } from '../../../packages/application/src/daily-attribution.ts';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { summarizeHoldingsContribution } from '../../../packages/domain/src/holdings-contribution.ts';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let holdingsContributionInput;
let consolidationInput;
const components = {};
const languages = ['zh', 'en', 'zh-TW'];
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  ({ holdingsContributionInput } = await vite.ssrLoadModule(
    '/src/features/positions/holdings-contribution-input.ts',
  ));
  ({ consolidationInput } = await vite.ssrLoadModule(
    '/src/features/positions/consolidation-input.ts',
  ));
  for (const name of [
    'ConsolidatedHoldings',
    'HoldingsContribution',
    'HoldingsReport',
    'PortfolioBrief',
    'PortfolioBriefResult',
    'PortfolioConcentration',
  ])
    Object.assign(components, await vite.ssrLoadModule('/src/features/positions/' + name + '.tsx'));
  components.ErrorNotice = (await vite.ssrLoadModule('/src/shared/ui.tsx')).ErrorNotice;
});
after(async () => {
  await vite?.close();
});
const noAction = () => assert.fail('Rendering cannot read, import or trade');
const client = { get: noAction, write: noAction };
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const escaped = (text) => renderToStaticMarkup(h('span', {}, text)).slice(6, -7);
function localizedFailure(work) {
  assert.throws(work, (error) => {
    assert(error instanceof UiInputError);
    for (const language of languages)
      assert(
        render(language, 'ErrorNotice', { error }).includes(
          escaped(translator(language)(error.key, error.values)),
        ),
      );
    return true;
  });
}
function evidence() {
  return {
    schemaVersion: 1,
    accountId: 'DU1',
    snapshotId: 'snap',
    sourceId: 'source-{id}',
    sourceDescription: '来源 {field} <script>',
    sourceObservedAt: '2026-12-12T00:00:00Z',
    periodStartAt: '2026-12-10T16:00:00-05:00',
    periodEndAt: '2026-12-11T16:00:00-05:00',
    timeZone: 'America/New_York',
    basis: 'NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES',
    rows: [
      {
        instrumentId: 'held',
        symbol: 'AAA',
        currency: 'USD',
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: '999999999999999999',
      },
      {
        instrumentId: 'closed',
        symbol: 'OLD',
        currency: 'USD',
        positionStatus: 'CLOSED_DURING_PERIOD',
        netPnlCents: '-23',
      },
      {
        instrumentId: 'unknown',
        symbol: 'EURX',
        currency: 'EUR',
        positionStatus: 'HELD_AT_SNAPSHOT',
        netPnlCents: null,
      },
    ],
    totals: [
      { currency: 'USD', totalNetPnlCents: '150' },
      { currency: 'EUR', totalNetPnlCents: null },
    ],
  };
}
function report() {
  const item = evidence();
  return {
    id: 'derived',
    revision: 1,
    requiredScopes: ['broker', 'portfolio', 'market'],
    accountId: 'DU1',
    snapshotId: 'snap',
    holdings: {
      source: '来源原文 {field}',
      mode: 'synthetic',
      asOf: null,
      receivedAt: '2026-12-12T00:00:00Z',
      currencies: [],
      missing: ['RAW_MISSING'],
    },
    dailyContribution: { reason: '原始缺项 {field}' },
    delivery: {
      trigger: 'SCHEDULED',
      scheduledFor: '2026-12-12T01:30:00Z',
      schedule: { kind: 'DAILY', localTime: '09:30', timeZone: 'Asia/Shanghai' },
    },
    research: { results: [] },
    nextActions: ['服务原始待办 {field} <b>'],
    importedContribution: {
      authority: 'HUMAN_IMPORTED_UNVERIFIED',
      sourceReportId: 'original',
      sourceReportRevision: 1,
      snapshotRevision: 1,
      evidenceSha256: 'a'.repeat(64),
      importedAt: '2026-12-12T00:01:00Z',
      evidence: item,
    },
    contributionSummary: summarizeHoldingsContribution(item, [
      { instrumentId: 'held', currency: 'USD' },
      { instrumentId: 'missing', currency: 'USD' },
      { instrumentId: 'unknown', currency: 'EUR' },
    ]),
    orderSubmitted: false,
  };
}
test('return material parsing preserves exact signed minor units and localizes format and schema rejections', () => {
  const value = evidence();
  assert.deepEqual(holdingsContributionInput(JSON.stringify(value)), value);
  for (const text of ['{', 'null', '[]', '"text"'])
    localizedFailure(() => holdingsContributionInput(text));
  for (const mutate of [
    (x) => {
      x.rows[0].netPnlCents = 123;
    },
    (x) => {
      x.rows[0].netPnlCents = '-0';
    },
    (x) => {
      x.rows[0].netPnlCents = '1.23';
    },
    (x) => {
      x.rows.push(x.rows[0]);
    },
    (x) => {
      x.totals.pop();
    },
    (x) => {
      x.timeZone = 'Invalid/Zone';
    },
    (x) => {
      x.periodEndAt = x.periodStartAt;
    },
    (x) => {
      x.periodStartAt = '2026-01-01T00:00:00Z';
    },
    (x) => {
      x.extra = true;
    },
  ]) {
    const invalid = structuredClone(value);
    mutate(invalid);
    localizedFailure(() => holdingsContributionInput(JSON.stringify(invalid)));
  }
  assert.equal(value.rows[0].netPnlCents, '999999999999999999');
});
test('contribution views keep raw sources, exact positive and negative amounts and unknown residuals separate in all languages', () => {
  const value = report();
  const before = structuredClone(value);
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'HoldingsReportCard', { report: value });
    for (const text of [
      '9999999999999999.99',
      '9999999999999999.76',
      '-9999999999999998.26',
      '-0.23',
      'source-{id}',
      '来源 {field} &lt;script&gt;',
      '服务原始待办 {field} &lt;b&gt;',
      'America/New_York',
      'Asia/Shanghai',
      'missing',
      t('未知'),
      t('材料称期间内已平仓，未独立核实'),
      t('未知金额 {count} 项；材料未包含的快照合约：', { count: 0 }),
      t('未知金额 {count} 项；材料未包含的快照合约：', { count: 1 }),
      t('定时生成'),
    ])
      assert(html.includes(text), text);
    assert.doesNotMatch(html, /<script>|<button|<input/);
  }
  assert.deepEqual(value, before);
  const legacy = { ...value, importedContribution: undefined, contributionSummary: undefined };
  for (const language of languages)
    assert(render(language, 'HoldingsReportCard', { report: legacy }).includes('原始缺项 {field}'));
});
test('fixed snapshot selection rejects ambiguity and translates errors without selecting or capturing replacements', () => {
  const available = [
    { id: 's1', accountId: 'DU1' },
    { id: 's2', accountId: 'DU2' },
  ];
  const selection = { DU1: 's1', DU2: 's2', DU3: '' };
  assert.deepEqual(consolidationInput(selection, available), {
    accountIds: ['DU1', 'DU2'],
    snapshots: { DU1: 's1', DU2: 's2' },
    includeNews: false,
    includeWheel: false,
  });
  for (const value of [{}, { DU1: 's1' }, { DU1: 's2', DU2: 's1' }, { DU1: 's1', DU2: 'missing' }])
    localizedFailure(() => consolidationInput(value, available));
  localizedFailure(() => consolidationInput(selection, [...available, available[0]]));
  const invalid = [
    { id: 's1', accountId: '' },
    { id: 's2', accountId: 'DU2' },
  ];
  localizedFailure(() => consolidationInput({ '': 's1', DU2: 's2' }, invalid));
});
test('holdings entry controls remain ungranted and use translated placeholders without changing JSON machine keys', () => {
  const value = report();
  for (const language of languages) {
    const t = translator(language);
    const input = render(language, 'ConsolidatedHoldings', {
      client,
      hidden: true,
      snapshots: [
        { id: 'private-s1', accountId: 'DU_PRIVATE1', asOf: null },
        { id: 'private-s2', accountId: 'DU_PRIVATE2', asOf: null },
      ],
    });
    assert(input.includes(t('账户 {index}', { index: 1 })));
    assert(input.includes(t('未提供')));
    assert.doesNotMatch(input, />DU_PRIVATE|private-s1<|checked=""|<button/);
    const reader = render(language, 'HoldingsReportReader', {
      client,
      accountId: 'DU1',
      reportId: 'original',
    });
    assert(reader.includes(t('读取最近简报')));
    assert.match(reader, /disabled=""/);
    assert.doesNotMatch(reader, /checked=""|source-\{id\}/);
    const importer = render(language, 'HoldingsContributionImport', {
      client,
      report: value,
      onImported: noAction,
    });
    assert(importer.includes(t('填写来源文件或记录ID')));
    assert(importer.includes('NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES'));
    assert(importer.includes('&quot;netPnlCents&quot;: null'));
    assert.match(importer, /disabled=""/);
    assert.doesNotMatch(importer, /checked=""|999999999999999999/);
    const brief = render(language, 'PortfolioBrief', {
      client,
      accountId: 'DU1',
      snapshot: 's1',
      hidden: false,
      onSnapshotRead: noAction,
    });
    assert(brief.includes(t('分析固定快照')));
    assert.doesNotMatch(brief, /checked=""/);
  }
});
test('private portfolio values remain absent when hidden while source metadata and incompatibility are translated accurately', () => {
  const data = {
    consolidation: { compatible: false, mode: 'MIXED', environment: 'MIXED', commonAsOf: null },
    currencies: [{ currency: 'USD', netAssetValue: null }],
    accounts: [
      {
        accountId: 'DU_PRIVATE',
        mode: 'synthetic',
        environment: 'PAPER',
        source: '原始来源 {field} <b>',
        asOf: null,
        cash: [{ currency: 'USD', cash: '98765.43' }],
        positions: [
          {
            symbol: 'TEST',
            quantity: '197.7',
            marketValue: '45678.91',
            brokerCostBasis: '12345.67',
            costBasisUnit: 'TOTAL_RAW',
            currency: 'USD',
          },
        ],
      },
    ],
  };
  const before = structuredClone(data);
  for (const language of languages) {
    const t = translator(language);
    const hidden = render(language, 'PortfolioBriefResult', { data, hidden: true });
    assert.doesNotMatch(hidden, /DU_PRIVATE|197\.7|45678\.91|98765\.43|12345\.67|TOTAL_RAW/);
    assert(hidden.includes(t('快照不兼容，仅展示分户明细，汇总金额不可用。')));
    const shown = render(language, 'PortfolioBriefResult', { data, hidden: false });
    for (const text of [
      'DU_PRIVATE',
      '98765.43',
      '197.7',
      '45678.91',
      '12345.67',
      'TOTAL_RAW',
      '原始来源 {field} &lt;b&gt;',
    ])
      assert(shown.includes(text), text);
    assert.doesNotMatch(shown, /<b>/);
  }
  assert.deepEqual(data, before);
});
test('concentration sorts precise large values without guessed percentages and translates invalid/hidden states', () => {
  const value = {
    currency: 'USD',
    complete: false,
    grossPositionValue: null,
    concentration: [
      { symbol: 'LOWER', grossValue: '9007199254740993.01', weightOfGrossPositions: null },
      { symbol: 'HIGHER', grossValue: '9007199254740993.02', weightOfGrossPositions: null },
      ...Array.from({ length: 19 }, (_, i) => ({
        symbol: 'T' + i,
        grossValue: String(i + 1),
        weightOfGrossPositions: null,
      })),
    ],
  };
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'PortfolioConcentration', { value, hidden: false });
    assert(html.indexOf('HIGHER') < html.indexOf('LOWER'));
    assert(html.includes('9007199254740993.02'));
    assert(html.includes(t('下一页集中度')));
    assert(html.includes(t('未知')));
    assert.doesNotMatch(html, />T0<|0\.00%/);
    const hidden = render(language, 'PortfolioConcentration', { value, hidden: true });
    assert(hidden.includes(t('持仓集中度已隐藏。')));
    assert.doesNotMatch(hidden, /HIGHER|900719925/);
    const invalid = render(language, 'PortfolioConcentration', {
      value: { ...value, complete: true },
      hidden: false,
    });
    assert(invalid.includes(t('此结果尚无可核对的集中度数据；不会推算缺失权重。')));
    assert.doesNotMatch(invalid, /HIGHER|900719925/);
  }
});

test('daily source card explains gains, signed trades, withdrawals and provenance in all languages without presenting other news as a cause', () => {
  const day = dailyAttribution(dailySnapshot(), observation);
  const news = syntheticNews('ALPHA');
  news.data.push(
    { ...news.data[0], symbol: 'UNRELATED', title: 'Wrong instrument' },
    { ...news.data[0], title: 'Wrong day', publishedDate: '2026-03-04T08:10:00Z' },
    { title: 'No date' },
  );
  const research = { results: [{ symbol: 'ALPHA', sections: { news } }] };
  const original = structuredClone(day);
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'HoldingsReportCard', {
      report: {
        id: 'daily',
        revision: 1,
        accountId: 'DU1',
        snapshotId: day.snapshotId,
        dailyContribution: day,
        research,
      },
    });
    const section = html.slice(
      html.indexOf('class="daily-attribution"'),
      html.indexOf(
        escaped(t('以下为该快照报告的资产值，不是日收益或券商净清算值；不同币种不直接相加。')),
      ),
    );
    for (const text of [
      'USD',
      'EUR',
      '+10.45',
      '-2.00',
      '+11.50',
      '-1.10',
      '+24.00',
      '-21.00',
      '0.50',
      '2026-03-07T21:00:00Z',
      'America/New_York',
      'SYNTH quotes',
      'Synthetic ALPHA event',
      t('外部净流入（不计入收益）'),
      t('期间已平仓'),
      t('核对本期成交和费用'),
      t('合成样本，供测试核对'),
    ])
      assert.ok(section.includes(escaped(text)), text);
    assert.doesNotMatch(section, /Wrong day|Wrong instrument|No date|<button|<form/);
    assert.ok(section.includes(escaped(t('尚无可匹配的同期事件，需另行核查')) + ' · OLD / BETA'));
    const withheld = render(language, 'HoldingsReportCard', {
      report: { dailyContribution: { status: 'UNAVAILABLE', issue: 'PERIOD' } },
    });
    assert.ok(
      withheld.includes(escaped(t('日收益暂不可核对。请复核起止日期、时区、估值和成交时间。'))),
    );
    assert.doesNotMatch(withheld, /daily-attribution|0\.00/);
  }
  assert.deepEqual(day, original);
});
test('optional daily import keeps proof and raw values, rejects duplicate keys and never claims a manual source is broker confirmed', () => {
  const proof = dailyProof();
  const text = JSON.stringify(proof);
  assert.deepEqual(holdingsContributionInput(text), proof);
  localizedFailure(() =>
    holdingsContributionInput(text.replace('"feesCents":"50"', '"feesCents":"0","feesCents":"50"')),
  );
  const s = dailySnapshot();
  const item = {
    ...report(),
    importedDailyContribution: dailyAttribution(s, observation, proof),
    dailyContribution: dailyAttribution(s, observation),
  };
  item.importedContribution.evidence = proof;
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'HoldingsReportCard', { report: item });
    assert.ok(html.includes(escaped(t('本人导入，来源未经独立核实'))));
    assert.doesNotMatch(html, /SYNTHETIC_FIXTURE|BROKER_REPORTED/);
    assert.ok(html.includes('manual-v1'));
    const input = render(language, 'HoldingsContributionImport', {
      report: { ...item, importedContribution: undefined },
      client,
      onImported: noAction,
    });
    assert.match(input, /FULL_ACCOUNT_CALENDAR_DAY/);
    assert.match(input, /dailyDetails/);
  }
});
