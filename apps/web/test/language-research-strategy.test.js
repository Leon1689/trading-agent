import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { allocateResearchBudget } from '../../../packages/domain/src/research-allocation.ts';
let vite;
let LanguageProvider;
let translator;
let buildResearchStrategyInput;
let UiInputError;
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
  ({ buildResearchStrategyInput } = await vite.ssrLoadModule(
    '/src/features/chat/research/research-origin.ts',
  ));
  for (const name of ['ResearchOriginView', 'ResearchAllocationCard', 'ResearchReferenceDraft']) {
    const file = name === 'ResearchReferenceDraft' ? 'ResearchStrategyDraft' : name;
    components[name] = (await vite.ssrLoadModule('/src/features/chat/research/' + file + '.tsx'))[
      name
    ];
  }
  ({ ErrorNotice: components.ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const reference = {
  kind: 'NEWS',
  taskId: 'task-原始',
  taskGeneratedAt: '2026-12-08T12:00:00+08:00',
  title: '原文 {title} <script>',
  provider: '提供方 {provider}',
  sourceId: 'source-0001',
  url: 'https://source.invalid/story',
  publishedAt: '2026-12-08',
  asOf: null,
  receivedAt: null,
  sourceConditions: '原始条件 {budget} <b>',
  verification: 'REFERENCE_UNVERIFIED',
};
const origin = {
  reference,
  hypothesis: '我的假设 {value}',
  activationCondition: '人工核对条件，不授权执行',
};
function form(patch = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({
    intent: '明确研究问题',
    hypothesis: origin.hypothesis,
    activationCondition: origin.activationCondition,
    ...patch,
  }))
    result.set(key, String(value));
  return result;
}
test('research source labels translate while raw identity, unknown times and non-executable conditions stay intact', () => {
  const copy = structuredClone(origin);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'ResearchOriginView', { value: origin });
    for (const raw of [
      '原文 {title} &lt;script&gt;',
      '原始条件 {budget} &lt;b&gt;',
      reference.provider,
      reference.taskId,
      reference.taskGeneratedAt,
      reference.sourceId,
      reference.publishedAt,
      origin.hypothesis,
      origin.activationCondition,
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('<script>'));
    assert(!html.includes('<b>'));
    assert(html.includes('rel="noopener noreferrer"'));
    if (language === 'en') {
      assert(html.includes('Not independently verified'));
      assert(html.includes('do not authorize monitoring or trading'));
      assert(html.includes('Unknown'));
    }
    for (const changed of [
      { ...origin, approved: true },
      { ...origin, reference: { ...reference, url: 'javascript:alert(1)' } },
      { ...origin, hypothesis: ' ' },
    ])
      assert.equal(render(language, 'ResearchOriginView', { value: changed }), '');
  }
  assert.deepEqual(origin, copy);
});
test('budget cards preserve exact allocation cents, attribution and fail closed on inconsistent totals in all locales', () => {
  const value = allocateResearchBudget({
    budget: 100.01,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    maxPositionWeight: 0.6,
    weights: { BBB: 0.5, AAA: 0.5 },
  });
  const copy = structuredClone(value);
  assert.deepEqual(
    value.rows.map((row) => row.amount),
    ['50.00', '50.01'],
  );
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'ResearchAllocationCard', {
      value,
      sources: { budget: 'USER', weights: 'PROPOSED' },
    });
    for (const raw of ['100.01', '50.00', '50.01', 'USD', 'BBB', 'AAA']) assert(html.includes(raw));
    assert(!html.includes('NaN'));
    if (language === 'en') {
      assert(html.includes('Marked as user-provided'));
      assert(html.includes('Proposal awaiting review'));
      assert(html.includes('every trade still requires confirmation'));
    }
    const invalid = render(language, 'ResearchAllocationCard', {
      value: { ...value, total: '100.00' },
      sources: {},
    });
    assert(!invalid.includes('<table>'));
    assert(!invalid.includes('50.01'));
    const missing = render(language, 'ResearchAllocationCard', {
      value: {
        type: 'RESEARCH_ALLOCATION',
        quantum: '0.01',
        orderSubmitted: false,
        status: 'NEEDS_INPUT',
        issues: [{ field: 'budget', message: '原始缺项 {budget} <b>' }],
        rows: [],
      },
      sources: {},
    });
    assert(missing.includes('原始缺项 {budget} &lt;b&gt;'));
    assert(!missing.includes('<table>'));
  }
  assert.deepEqual(value, copy);
});
test('research draft rendering does not call APIs, infer investment defaults or bypass separate permission and preview', () => {
  const client = {
    write: () => assert.fail('Rendering cannot submit'),
    read: () => assert.fail('Rendering cannot query'),
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const allowed = render(language, 'ResearchReferenceDraft', {
      reference,
      client,
      scopes: ['portfolio'],
    });
    const denied = render(language, 'ResearchReferenceDraft', {
      reference,
      client,
      scopes: ['compute'],
    });
    assert(!allowed.includes('<fieldset disabled'));
    assert(denied.includes('<fieldset disabled="">'));
    assert(allowed.includes('value="save" disabled=""'));
    assert(!allowed.includes('Human in the loop'));
    for (const name of [
      'budget',
      'currency',
      'timezone',
      'schedule',
      'maxPositionWeight',
      'weights',
    ])
      assert(!new RegExp('name="' + name + '"[^>]*value="[^"].*?"').test(allowed));
    if (language === 'en') {
      assert(allowed.includes('Preview event strategy'));
      assert(denied.includes('Grant separate private research'));
    }
  }
});
test('trusted research input errors localize without rewriting remote errors or accepting origin text as authority', () => {
  const input = buildResearchStrategyInput(reference, form(), false);
  assert.equal(input.answers.budget, undefined);
  assert.equal(input.answers.timezone, undefined);
  assert.equal(input.answers.rulePlan, undefined);
  assert.equal(input.parameterSources.researchOrigin, 'PROPOSED');
  assert.deepEqual(input.answers.researchOrigin, origin);
  for (const patch of [
    { hypothesis: ' ' },
    { hypothesis: 'x'.repeat(2001) },
    { currency: 'BAD-CURRENCY' },
    { horizonMonths: 601 },
    { maxPositionWeight: 2 },
  ]) {
    let failure;
    try {
      buildResearchStrategyInput(reference, form(patch), false);
    } catch (error) {
      failure = error;
    }
    assert(failure instanceof UiInputError);
    for (const language of ['zh', 'en', 'zh-TW'])
      assert(
        render(language, 'ErrorNotice', { error: failure }).includes(
          translator(language)(failure.message),
        ),
      );
  }
  const raw = new Error('原始外部错误 {budget} <b>');
  for (const language of ['zh', 'en', 'zh-TW'])
    assert(
      render(language, 'ErrorNotice', { error: raw }).includes('原始外部错误 {budget} &lt;b&gt;'),
    );
  const explicit = buildResearchStrategyInput(
    reference,
    form({
      budget: '100.01',
      currency: 'USD',
      weights: 'BBB 0.5, AAA 0.5',
      timezone: 'Asia/Shanghai',
    }),
    true,
  );
  assert.equal(explicit.previewOnly, false);
  assert.equal(explicit.answers.budget, 100.01);
  assert.deepEqual(explicit.answers.weights, { BBB: 0.5, AAA: 0.5 });
  assert.equal(explicit.parameterSources.budget, 'USER');
  assert.equal(explicit.parameterSources.researchOrigin, 'PROPOSED');
});
