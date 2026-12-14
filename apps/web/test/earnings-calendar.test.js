import test, { before, after } from 'node:test';
import {
  calendarBody,
  calendarResponse,
  compareEarningsObservations,
} from '../src/features/chat/earnings-observations.ts';
import { rows, calendar } from '../../../packages/trading/test/earnings-calendar-fixture.js';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { earningsCalendarReport } from '../../../packages/application/src/earnings-calendar.ts';
import { EarningsCalendarQuerySchema } from '../../../packages/contracts/src/earnings-calendar.ts';
let vite;
let View;
let ResearchResult;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ EarningsCalendarView: View } = await vite.ssrLoadModule(
    '/src/features/chat/research/EarningsCalendarView.tsx',
  ));
  ({ ResearchResult } = await vite.ssrLoadModule('/src/features/chat/research/ResearchResult.tsx'));
});
after(async () => {
  await vite?.close();
});
const query = (extra = {}) =>
  EarningsCalendarQuerySchema.parse({
    from: '2026-12-01',
    to: '2026-12-20',
    timeZone: 'Asia/Shanghai',
    ...extra,
  });
const source = (data) => ({
  source: 'explicit-synthetic',
  asOf: null,
  receivedAt: '2026-12-12T00:30:00Z',
  complete: false,
  data,
});
const render = (value) => renderToStaticMarkup(createElement(View, { value }));
test('calendar view preserves full decimal/date cells and separates local display time from the source date', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    symbol: 'AAA',
    date: `2026-12-${String(i + 1).padStart(2, '0')}`,
    epsActual: 0,
    revenueEstimated: '9007199254740993.123456789',
    lastUpdated: '2026-12-11',
  }));
  for (const timeZone of ['Asia/Shanghai', 'America/New_York']) {
    const html = render(earningsCalendarReport(query({ timeZone }), source(rows)));
    assert.match(html, /9007199254740993.123456789/);
    assert.match(html, /2026-12-01/);
    assert.match(html, /role="region" tabindex="0"/);
    assert.match(html, /1–10 \/ 12/);
    assert.match(html, /不转换为当地午夜/);
    assert.match(html, /仅显示返回部分/);
    assert.match(html, /日历下一页/);
    assert.equal((html.match(/scope="row"/g) || []).length, 10);
  }
});
test('calendar unavailable/empty/no-match are distinct and malformed reports cannot claim known absence', () => {
  const unavailable = render(earningsCalendarReport(query(), null));
  const empty = render(earningsCalendarReport(query(), source([])));
  const noMatch = render(
    earningsCalendarReport(
      query({ symbols: ['BBB'] }),
      source([{ symbol: 'AAA', date: '2026-12-12' }]),
    ),
  );
  assert.match(unavailable, /来源不可用/);
  assert.match(empty, /来源返回空数组/);
  assert.match(noMatch, /当前返回记录没有匹配/);
  const invalid = earningsCalendarReport(query(), source([]));
  invalid.status = 'ROWS';
  assert.match(render(invalid), /格式无效/);
  const legacy = renderToStaticMarkup(
    createElement(ResearchResult, {
      data: { calendar: source([{ symbol: 'OLD', date: '2026-12-12', epsActual: 0 }]) },
    }),
  );
  assert.match(legacy, /OLD/);
  assert.match(legacy, /来源没有时区时保持未知/);
});

const observed = (value, extra = {}) =>
  earningsCalendarReport(calendar, { ...source(value), complete: true, ...extra });
test('earnings refresh maps calendar changes by stable event, including shifted dates, missing rows, duplicate IDs and degraded timestamps', () => {
  const previous = observed(rows());
  const actual = observed(rows(2));
  const delta = compareEarningsObservations(previous, actual);
  assert.equal(delta.state, 'COMPARABLE');
  assert.equal(delta.changes.length, 1);
  assert.equal(delta.changes[0].kind, 'CHANGED');
  assert.equal(delta.changes[0].before[0].date, '2026-11-05');
  assert.equal(delta.changes[0].after[0].date, '2026-11-06');
  assert.deepEqual(compareEarningsObservations(previous, observed(rows().reverse())).changes, []);
  assert.equal(
    compareEarningsObservations(previous, observed([rows()[0], rows()[0]])).changes[0].kind,
    'AMBIGUOUS',
  );
  assert.equal(compareEarningsObservations(actual, previous).changes[0].kind, 'AMBIGUOUS');
  const shifted = rows(2);
  delete shifted[0].eventId;
  assert.deepEqual(
    compareEarningsObservations(previous, observed(shifted)).changes.map((i) => i.kind),
    ['NOT_SEEN', 'ADDED'],
  );
  assert.equal(compareEarningsObservations(previous, observed([])).changes[0].kind, 'NOT_SEEN');
  assert.equal(
    compareEarningsObservations(previous, observed([], { source: 'different' })).state,
    'DIFFERENT',
  );
  assert.equal(
    compareEarningsObservations(previous, observed([], { receivedAt: '2026-01-01T00:00:00Z' }))
      .state,
    'REGRESSION',
  );
  assert.equal(
    compareEarningsObservations(previous, earningsCalendarReport(calendar, null)).state,
    'UNAVAILABLE',
  );
});
test('earnings response checks bind selected file, scopes, query, delivery status and page without borrowing an earlier result', () => {
  const r = observed(rows());
  const task = {
    task: 'research_market',
    status: 'PARTIAL',
    effects: [],
    submitted: false,
    data: { calendarView: r },
  };
  assert.deepEqual(calendarBody({ calendar }).allowedScopes, ['market']);
  assert.deepEqual(calendarBody({ calendar, fileId: 'f' }).allowedScopes, ['market', 'files']);
  assert.deepEqual(calendarBody({ calendar, fileId: 'f' }).input.fileIds, ['f']);
  assert.equal(calendarResponse(task, { calendar }), r);
  for (const q of [
    { ...calendar, timeZone: 'UTC' },
    { ...calendar, symbols: ['BBB'] },
    { ...calendar, page: 3 },
    { ...calendar, limit: 2 },
  ])
    assert.throws(() => calendarResponse(task, { calendar: q }));
  assert.throws(() => calendarResponse(task, { calendar, fileId: 'f' }));
  for (const patch of [
    { status: 'BLOCKED' },
    { task: 'reconcile_account' },
    { submitted: true },
    { effects: ['SAVED_REPORT'] },
  ])
    assert.throws(() => calendarResponse({ ...task, ...patch }, { calendar }));
});
test('earnings views translate coverage and changed values while preserving exact dates, provider labels and unknown issue strings', async () => {
  const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const { EarningsChanges } = await vite.ssrLoadModule(
    '/src/features/chat/research/EarningsChanges.tsx',
  );
  const prev = observed(rows(), { missing: ['foreign-source-original'] });
  const changed = compareEarningsObservations(prev, observed(rows(2)));
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const html = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        { language },
        createElement(View, { value: prev }),
        createElement(EarningsChanges, { value: changed }),
      ),
    );
    for (const text of [
      t('与上次读取比较'),
      t('内容有变更'),
      t('来源时区已匹配'),
      t('金额和每股口径未经独立核实。'),
      t('来源预计'),
      t('来源确认'),
      'foreign-source-original',
      '2026-11-05',
      '2026-11-06',
      '2026-11-05T21:30:00.000Z',
      '1.2080',
      '1.3070',
      'USD',
    ])
      assert(html.includes(text), text);
  }
});
test('earnings calendar keeps v1 history readable without a fabricated release clock or issuer verification', () => {
  const v = observed(rows());
  delete v.window;
  for (const row of v.items) delete row.timing;
  const s = render(v);
  assert(!s.includes('来源时区已匹配'));
  assert(!s.includes('声明记录总数'));
  assert(s.includes('1.2080'));
});
