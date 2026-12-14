import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { STRATEGY_TEMPLATES } from '../../../packages/contracts/src/strategy-rules.ts';
import {
  revisionAnswers,
  revisionSources,
} from '../../../packages/trading/test/strategy-revision-fixture.js';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let revisionValues;
let revisionDifferences;
let buildRevisionInput;
let buildRuleStrategyInput;
let encodeUpload;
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
  ({ revisionValues, revisionDifferences, buildRevisionInput } = await vite.ssrLoadModule(
    '/src/features/chat/strategy-revision.ts',
  ));
  ({ buildRuleStrategyInput } = await vite.ssrLoadModule(
    '/src/features/chat/rule-strategy-input.ts',
  ));
  ({ encodeUpload } = await vite.ssrLoadModule('/src/shared/download.ts'));
  for (const [name, file] of Object.entries({
    RuleForm: 'features/chat/StrategyTemplates',
    StrategyTemplates: 'features/chat/StrategyTemplates',
    ConversationStrategyCards: 'features/chat/ConversationStrategies',
    ConversationStrategies: 'features/chat/ConversationStrategies',
    StrategyRevision: 'features/chat/StrategyRevision',
    ResearchLibrary: 'features/chat/ResearchLibrary',
    StrategyRecordImport: 'features/chat/StrategyRecordImport',
    ErrorNotice: 'shared/ui',
  }))
    components[name] = (await vite.ssrLoadModule('/src/' + file + '.tsx'))[name];
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const noAction = () => assert.fail('Rendering cannot request, save, run or trade');
const client = { get: noAction, write: noAction };
function version() {
  return {
    id: 'raw-version:v2',
    strategyId: 'raw-version',
    version: 2,
    fields: structuredClone(revisionAnswers),
    parameterSources: revisionSources,
    requiredScopes: ['portfolio'],
    status: 'READY',
    running: false,
    isLatest: true,
    archivedAt: null,
  };
}
function form(values) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, String(v));
  return f;
}
function assertLocalized(error) {
  assert(error instanceof UiInputError);
  for (const language of ['zh', 'en', 'zh-TW'])
    assert(
      render(language, 'ErrorNotice', { error }).includes(
        translator(language)(error.key, error.values),
      ),
    );
}
test('all 13 rule templates keep identical submitted controls across locales without accepting proposals or adding funding defaults', () => {
  const before = structuredClone(STRATEGY_TEMPLATES);
  for (const template of STRATEGY_TEMPLATES) {
    let expected;
    for (const language of ['zh', 'en', 'zh-TW']) {
      const html = render(language, 'RuleForm', {
        template,
        client,
        scopes: ['portfolio'],
        onResult: noAction,
      });
      const controls = [...html.matchAll(/<(?:input|select)\b[^>]*>/g)].map(([tag]) =>
        tag.replace(/ placeholder="[^"]*"/g, ''),
      );
      expected ??= controls;
      assert.deepEqual(controls, expected);
      assert.match(html, /name="budget"[^>]*value=""/);
      assert.match(html, /name="currency"[^>]*value=""/);
      assert.match(html, /name="accepted"/);
      assert(!html.includes('checked=""'));
      assert(!html.includes('Human in the loop'));
      if (language === 'en') {
        assert(html.includes('saving does not run the strategy'));
        assert(html.includes('not accepted'));
      }
    }
  }
  assert.deepEqual(STRATEGY_TEMPLATES, before);
});
test('rule revision preserves original zero, NONE, explicit schedule and raw symbol values across languages', () => {
  const v = version();
  v.fields.rulePlan.schedule.frequency = 'WEEKLY';
  v.fields.rulePlan.schedule.weekday = 5;
  v.fields.rulePlan.symbol = 'TEST';
  const initialValues = revisionValues(v);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'RuleForm', {
      template: STRATEGY_TEMPLATES.find((x) => x.id === 'BREAKOUT_HIGH'),
      client,
      scopes: ['portfolio'],
      onResult: noAction,
      initialValues,
      canSave: false,
    });
    for (const [name, value] of [
      ['symbol', 'TEST'],
      ['earningsExclusionSessions', '0'],
      ['stopLossFraction', 'NONE'],
    ])
      assert(new RegExp('name="' + name + '"[^>]*value="' + value + '"').test(html));
    assert(html.includes('value="WEEKLY" selected=""'));
    assert(html.includes('value="5" selected=""'));
    assert(html.includes('value="save" disabled=""'));
    assert(!html.includes('checked=""'));
  }
  const input = buildRevisionInput(
    v,
    form({
      ...initialValues,
      intent: '中文修订 {field}',
      accepted: 'on',
      lookbackSessions: 12,
      budget: 12000,
    }),
  );
  assert.equal(input.strategyId, v.id);
  assert.equal(input.expectedVersion, 2);
  assert.equal(input.previewOnly, true);
  assert.equal(input.answers.rulePlan.risk.stopLossFraction, null);
  assert.equal(input.answers.rulePlan.schedule.weekday, 5);
  assert.equal(input.answers.budget, 12000);
});
test('conversation cards localize monitor states without rewriting names, linked versions or turning monitoring into trade permission', () => {
  const items = [
    {
      strategyId: 's1',
      versionId: 's1:v2',
      version: 2,
      name: '中文名称 {count} <b>',
      parameterStatus: 'NEEDS_INPUT',
      archivedAt: '2026-12-08T00:00:00Z',
      linkedVersionIds: ['s1:v1'],
      monitors: ['RUNNING', 'WAITING_DATA', 'PAUSED', 'ERROR', 'ENDED'].map((status, i) => ({
        id: 'm' + i,
        versionId: 's1:v1',
        status,
        mode: i % 2 ? 'LOCAL_MONITOR' : 'PAPER_DRAFT_ONLY',
      })),
    },
  ];
  const copy = structuredClone(items);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'ConversationStrategyCards', { items, onOpen: noAction });
    assert(html.includes('中文名称 {count} &lt;b&gt;'));
    assert(html.includes('s1:v1'));
    assert(!html.includes('Human in the loop'));
    if (language === 'en')
      for (const text of [
        'Monitoring',
        'Waiting for data',
        'Paused',
        'Stopped with an error',
        'Ended',
        'PAPER drafts only',
        'Parameters need clarification',
      ])
        assert(html.includes(text), text);
    const denied = render(language, 'ConversationStrategies', {
      client,
      chatId: 'c',
      scopes: [],
      refreshKey: '',
      onOpen: noAction,
    });
    assert(!denied.includes('s1:v1'));
    assert(!denied.includes('<button'));
  }
  assert.deepEqual(items, copy);
});
test('version guards and trusted input errors translate while raw field differences and remote errors remain exact', () => {
  const v = version();
  for (const language of ['zh', 'en', 'zh-TW']) {
    for (const value of [
      { ...v, archivedAt: '2026-12-08T00:00:00Z' },
      { ...v, isLatest: false },
      {},
    ]) {
      const html = render(language, 'StrategyRevision', {
        value,
        client,
        scopes: ['portfolio'],
        onSaved: noAction,
      });
      assert(!html.includes('<button'));
      assert(!html.includes('<form'));
    }
    const denied = render(language, 'StrategyRevision', {
      value: v,
      client,
      scopes: [],
      onSaved: noAction,
    });
    assert(denied.includes('portfolio'));
    assert(!denied.includes('<button'));
    const rows = revisionDifferences(
      { unchanged: 0, literal: '未填写' },
      { unchanged: 0, literal: '原始 {count}', zero: 0, none: null },
      translator(language)('未填写'),
    );
    assert.equal(rows.find((x) => x.field === 'literal').before, '"未填写"');
    assert.equal(rows.find((x) => x.field === 'zero').before, translator(language)('未填写'));
    assert.equal(rows.find((x) => x.field === 'zero').after, '0');
    assert.equal(rows.find((x) => x.field === 'none').after, 'null');
    assert(
      render(language, 'ErrorNotice', { error: new Error('外部原文 {field} <b>') }).includes(
        '外部原文 {field} &lt;b&gt;',
      ),
    );
  }
  const values = { ...revisionValues(v), intent: 'Explicit revision', accepted: 'on' };
  for (const patch of [
    { accepted: '' },
    { stopLossFraction: '' },
    { budget: 'Infinity' },
    { horizonMonths: '601' },
    { calendar: 'UNKNOWN' },
  ]) {
    let failure;
    try {
      buildRevisionInput(v, form({ ...values, ...patch }));
    } catch (error) {
      failure = error;
    }
    assertLocalized(failure);
  }
  let missing;
  try {
    buildRuleStrategyInput(new FormData(), 'BREAKOUT_HIGH', false);
  } catch (error) {
    missing = error;
  }
  assertLocalized(missing);
  assert.equal(missing.values.field, 'symbol');
});
test('upload errors translate without changing exact UTF-8 contents, accepting malformed text or weakening PDF size limits', async () => {
  const text = '原文 {field} <script>\n100.01 USD\n';
  const encoded = await encodeUpload(new File([text], '原文.md', { type: 'text/plain' }));
  assert.equal(encoded.content, text);
  assert.equal(encoded.name, '原文.md');
  assert.equal(encoded.mimeType, 'text/markdown');
  for (const file of [
    new File([], 'empty.md'),
    new File([new Uint8Array([0xff])], 'bad.txt'),
    new File(['text'], 'unsupported.exe'),
    new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.pdf'),
  ]) {
    let failure;
    try {
      await encodeUpload(file);
    } catch (error) {
      failure = error;
    }
    assertLocalized(failure);
  }
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'StrategyRecordImport', {
      client,
      scopes: ['portfolio'],
      onImported: noAction,
    });
    assert(!html.includes('待保存策略记录'));
    for (const field of [
      'SIMULATION',
      'ACTUAL',
      'NONE_CONFIRMED',
      'UNCONFIRMED',
      'valueCents',
      'versionId',
    ])
      assert(html.includes(field));
    assert(!html.includes('Human in the loop'));
    if (language === 'en')
      assert(html.includes('Importing does not connect to a broker or create orders'));
  }
});
