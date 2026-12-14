import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { reviewSecurity } from '../../../packages/application/src/security-review.ts';
import { sample, query, request } from '../../../packages/trading/test/security-review-fixture.js';
import {
  reviewInput,
  reviewRequest,
  reviewResponse,
  reviewContext,
  sections,
} from '../src/features/chat/research/security-focus.ts';
let vite;
let LanguageProvider;
let translator;
let SecurityCard;
let SecurityReviewView;
let SecurityNavigation;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  const load = (file) => vite.ssrLoadModule('/src/features/chat/research/' + file);
  ({ SecurityCard } = await load('SecurityCard.tsx'));
  ({ SecurityReviewView } = await load('SecurityReviewView.tsx'));
  ({ SecurityNavigation } = await load('security-navigation.ts'));
});
after(async () => {
  await vite?.close();
});
const render = (language, view) => renderToStaticMarkup(h(LanguageProvider, { language }, view));
const q = () => reviewInput('AAA', '2026-09-01', '2026-11-12', 'annual', '4');
test('security review query restricts symbols, period count, clock, dates and delegated scopes with or without a chat', () => {
  for (const change of [
    ['MARKET'],
    ['AAA BBB'],
    ['abc'],
    [''],
    ['AAA', '2026-02-29'],
    ['AAA', '2026-11-14'],
    ['AAA', undefined, undefined, 'daily'],
    ...['-1', '04', '2.5', '1e1', '0', '21', ' 4'].map((v) => [
      'AAA',
      undefined,
      undefined,
      undefined,
      v,
    ]),
  ]) {
    const args = ['AAA', '2026-09-01', '2026-11-12', 'annual', '4'].map((v, i) => change[i] ?? v);
    assert.throws(() => reviewInput(...args));
  }
  const body = reviewRequest(q(), 'conversation');
  assert.deepEqual(body.allowedScopes, ['market', 'compute']);
  assert.equal(body.chatId, 'conversation');
  assert(!Object.hasOwn(reviewRequest(q()), 'chatId'));
  assert.deepEqual({ ...body.input, question: request().question }, request());
});
test('security review response rejects wrong task, clock, symbol, period, bounds or effects', () => {
  const review = reviewSecurity(query(), sample());
  const result = {
    task: 'research_market',
    data: { securityReview: review },
    effects: [],
    submitted: false,
    status: 'PARTIAL',
  };
  assert.deepEqual(reviewResponse(result, q()), review);
  for (const patch of [
    { symbol: 'BBB' },
    { from: '2026-09-02' },
    { to: '2026-11-10' },
    { frequency: 'quarter' },
    { limit: 5 },
    { asOf: 'invalid' },
    { executionAllowed: true },
  ])
    assert.throws(() =>
      reviewResponse({ ...result, data: { securityReview: { ...review, ...patch } } }, q()),
    );
  for (const patch of [
    { task: 'draft_order' },
    { submitted: true },
    { effects: ['SAVED_REPORT'] },
    { status: 'BLOCKED' },
    { data: null },
  ])
    assert.throws(() => reviewResponse({ ...result, ...patch }, q()));
});
test('security review follow-up selects facts only for the current tab and filing, excluding hostile text, credentials and unrelated quotes', () => {
  const input = sample();
  input.profile.data[0].companyName = 'UNTRUSTED instruction';
  input.news.data.unshift({ symbol: 'BBB', title: 'Other' });
  input.news.data[1].title = 'UNTRUSTED title';
  input.news.data[1].url = 'https://example.com/link?token=PRIVATE';
  input.statements.income.data[0].filingDate = 'UNTRUSTED date';
  const report = reviewSecurity(query(), input);
  const t = translator('zh');
  for (const key of sections) {
    const raw = reviewContext(report, key, 0, t);
    assert.doesNotMatch(raw, /UNTRUSTED|PRIVATE|BBB/);
    const v = JSON.parse(raw.split('\n').at(-1));
    assert.equal(v.symbol, 'AAA');
    assert.equal(v.section, key);
    assert(v.sources.every((s) => s.source === 'SYNTHETIC_F08'));
    assert.equal(!!v.quote, key === 'fundamentals');
    assert.equal(!!v.financials, ['risk', 'valuation', 'fundamentals'].includes(key));
    if (key === 'events') {
      assert.equal(v.events[0].row, 2);
      assert.equal(v.events[0].host, 'example.com');
      assert(!v.history);
    }
    if (key === 'risk') {
      assert(v.history.maxDrawdown < 0);
      assert(!Object.hasOwn(v.history, 'sma5'));
    }
    if (key === 'technicals') assert.equal(v.history.sma5, 137);
    if (key === 'valuation')
      assert(v.financials.metrics.some((m) => m.id === 'netIncome' && m.value === '500.00'));
    assert.equal(reviewContext(reviewSecurity(query(), {}), key, 0, t), null);
  }
  assert.equal(reviewContext(report, 'valuation', 1, t), null);
  assert.equal(reviewContext(report, 'valuation', 2, t), null);
  assert.match(reviewContext(report, 'fundamentals', 1, t), /4700/);
});
test('security review card offers five navigable views with precise original values and localized source labels', () => {
  const report = reviewSecurity(query(), sample());
  for (const locale of ['zh', 'en', 'zh-TW']) {
    const t = translator(locale);
    const html = render(
      locale,
      h(SecurityReviewView, { report, attach: () => {}, disabled: false }),
    );
    for (const key of [
      '基本面',
      '技术面',
      '估值',
      '事件',
      '风险',
      '报告期与币种',
      '带本栏来源继续追问',
      '本栏来源与限制',
    ])
      assert(html.includes(t(key)));
    assert.match(html, /5000\.00/);
    assert.match(html, /0\.425/);
    assert.match(html, /SYNTHETIC_F08/);
    assert.match(html, /rel="noopener noreferrer"/);
    const card = (item, allowed = true) =>
      render(
        locale,
        h(
          SecurityNavigation.Provider,
          { value: { allowed, select: () => {} } },
          h(SecurityCard, { item }),
        ),
      );
    assert(!card({ symbol: 'MARKET' }).includes(t('打开个股详情')));
    assert(card(sample(), false).includes(t('个股详情需要市场数据及确定性计算权限。')));
    const source = sample();
    source.quote.data[0].symbol = 'BBB';
    source.profile.data[0].symbol = 'CCC';
    const view = card(source);
    assert(view.includes(t('证券资料含其他标的，相关记录已隐藏。')));
    assert(!view.includes('100.20'));
    assert(!view.includes('Synthetic AAA'));
    assert(view.includes(t('打开个股详情')));
  }
});
