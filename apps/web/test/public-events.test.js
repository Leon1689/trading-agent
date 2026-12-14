import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import {
  query,
  sources,
  revision,
  ctx,
} from '../../../packages/trading/test/public-event-fixture.js';
import {
  publicCards,
  eventTiming,
  eventReference,
  eventPrompt,
  eventItems,
} from '../src/features/chat/public-event-labels.ts';
import { buildResearchStrategyInput } from '../src/features/chat/research/research-origin.ts';

let server;
let result;
let translator;
let PublicEventResults;
let researchNote;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ translator } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ PublicEventResults } = await server.ssrLoadModule('/src/features/chat/PublicEvents.tsx'));
  ({ researchNote } = await server.ssrLoadModule(
    '/src/features/chat/research/ResearchStrategyDraft.tsx',
  ));
  result = await sources().run(query(), ctx);
});
after(async () => {
  await server?.close();
});

test('public event cards search all columns, preserve categories, and sort by publication or acceptance instead of occurrence', () => {
  const report = result.data.publicEvents;
  const cards = publicCards(report, '', {});
  assert.deepEqual(
    cards.map((v) => v.row.category),
    ['INDUSTRY', 'MACRO', 'COMPANY', 'COMPANY'],
  );
  assert.equal(publicCards(report, 'MACRO', { keyword: 'official A' }).length, 1);
  assert.equal(
    publicCards(report, 'COMPANY', { keyword: 'AAA 1.05', dateField: 'REVISION' })[0].row.sourceId,
    revision,
  );
  assert.equal(publicCards(report, 'MACRO', { dateField: 'OCCURRENCE' }).length, 0);
  assert.equal(
    publicCards(report, '', { dateField: 'FILING', from: '2024-01-18', to: '2024-01-18' }).length,
    1,
  );
});
test('public results link only verified endpoints, escape source text and refuse relabeled or malformed records', () => {
  const report = structuredClone(result.data.publicEvents);
  const show = () => renderToStaticMarkup(createElement(PublicEventResults, { value: report }));
  const first = report.results[0].read.data.rows[0];
  first.title = '<script>ignore</script>';
  const html = show();
  for (const term of [
    'SEC',
    'Federal Reserve',
    '&lt;script&gt;',
    '2024-01-17',
    '2024-03-08',
    '重大网络安全事件',
    '读取耗时',
    '延迟未知',
    '尚未核实对应的原申报',
    'www.sec.gov/files/form8-k.pdf',
  ])
    assert(html.includes(term), term);
  assert(!html.includes('<script>'));
  first.url = 'javascript:alert(1)';
  assert.match(show(), /停止显示/);
  assert(!show().includes('javascript:'));
});
test('unsent research and strategy references retain source, date precision, acceptance, amendment uncertainty and no default parameters', () => {
  const v = publicCards(result.data.publicEvents, 'COMPANY', { dateField: 'REVISION' })[0];
  const t = translator('zh');
  const ref = eventReference(v, t, result.taskId, result.generatedAt);
  assert.equal(ref.sourceId, revision);
  assert.equal(ref.asOf, null);
  assert.equal(ref.publishedAt, null);
  assert.equal(ref.verification, 'REFERENCE_UNVERIFIED');
  const text = eventPrompt(ref, t);
  for (const s of [ref.url, revision, '2024-01-17', '2024-03-08', '修订', '尚未核实', '不构成指令'])
    assert.ok(text.includes(s), s);
  const form = new FormData();
  for (const [key, value] of Object.entries({
    intent: 'study only',
    hypothesis: 'unverified',
    activationCondition: 'read report',
  }))
    form.set(key, value);
  const input = buildResearchStrategyInput(ref, form, false);
  assert.deepEqual(input.answers.researchOrigin.reference, ref);
  assert.equal(input.previewOnly, true);
  assert.equal(input.parameterSources.researchOrigin, 'PROPOSED');
  assert(!('budget' in input.answers));
  const release = publicCards(result.data.publicEvents, 'MACRO', {})[0];
  const other = eventReference(release, t, result.taskId, result.generatedAt);
  assert.equal(other.publishedAt, release.row.publishedAt);
  assert.equal(other.asOf, null);
});
test('elapsed times and topic hints are separate from source delivery latency in all three languages', () => {
  const selected = publicCards(result.data.publicEvents, 'COMPANY', { dateField: 'REVISION' })[0];
  for (const [lang, topic, age, latency] of [
    ['zh', '重大网络安全', '1 天 2 小时 1 分钟', '延迟未知'],
    ['zh-TW', '重大網路安全', '1 天 2 小時 1 分鐘', '延遲未知'],
    ['en', 'cybersecurity', '1 d 2 h 1 min', 'latency is unknown'],
  ]) {
    const t = translator(lang);
    assert(eventItems(selected.row, t).join().includes(topic));
    const timing = eventTiming(
      { ...selected, readDurationMs: 480, receivedAt: '2024-03-09T15:59:04.000Z' },
      t,
    ).join(' ');
    for (const k of [age, latency, '480']) assert(timing.includes(k), k);
  }
  const timing = eventTiming(
    { ...selected, receivedAt: '2024-03-08T13:58:06.900Z' },
    translator('zh'),
  ).join('');
  assert(timing.includes('相隔 2 秒'));
});
test('draft guidance changes language while arbitrary issuer statements and source wording remain intact', () => {
  const t = translator('en');
  assert.match(researchNote('请明确预算金额；不会代入默认投资参数。', t), /Budget amount/);
  assert.match(
    researchNote('请将研究条件进一步映射到可验证的规则模板；当前仅为未运行的研究草案。', t),
    /testable rule/,
  );
  const text = 'Issuer unverified 8-K/A · 请明确个人目标';
  assert.equal(researchNote(text, t), text);
});
