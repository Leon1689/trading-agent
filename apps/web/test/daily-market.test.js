import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { dailyInput, sessionAt } from '../src/features/chat/daily-input.ts';
import {
  query,
  board,
  overview,
  ctx,
  sources,
} from '../../../packages/trading/test/daily-market-fixture.js';
let server;
let LanguageProvider;
let DailyReportView;
let stocks;
let rates;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ DailyReportView } = await server.ssrLoadModule('/src/features/chat/research/DailyReport.tsx'));
  const s = sources();
  stocks = (await s.run(query(board()), ctx)).data.daily;
  rates = (await s.run(query(overview()), ctx)).data.daily;
});
after(async () => {
  await server?.close();
});
const render = (value, language = 'zh') =>
  renderToStaticMarkup(
    createElement(LanguageProvider, { language }, createElement(DailyReportView, { value })),
  );
test('daily filters retain large integer strings and bind the selected ranking, page and snapshot', () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({
    search: ' 1102 ',
    minAmount: '9007199254740993',
    size: '10',
    order: 'GAIN',
    industry: '01',
    minShares: ' ',
  }))
    form.set(k, v);
  const key = '2'.repeat(64);
  assert.deepEqual(
    dailyInput(form, true, 2, key).data,
    board({
      order: 'GAIN',
      page: 2,
      size: 10,
      minAmount: '9007199254740993',
      search: '1102',
      industry: '01',
      snapshot: key,
    }),
  );
  assert(!dailyInput(form, true, 2).success);
  form.set('minAmount', '1.10');
  assert(!dailyInput(form, true, 1).success);
  assert(!dailyInput(form, false, 1).success);
  form.set('index', 'on');
  form.set('rates', 'on');
  form.set('curveYear', '2024');
  assert.deepEqual(dailyInput(form, false, 1).data, overview());
});
test('session boundaries use Taipei clock and never claim an open exchange or verified live feed', () => {
  const phase = (hm) => sessionAt('2024-05-08T' + hm + 'Z').phase;
  assert.equal(phase('00:59:59'), 'OUTSIDE');
  assert.equal(phase('01:00:00'), 'POSSIBLE');
  assert.equal(phase('05:30:00'), 'POSSIBLE');
  assert.equal(phase('05:30:01'), 'OUTSIDE');
  assert.deepEqual(sessionAt('2024-05-10T16:10:00Z'), {
    stamp: '2024-05-11 00:10:00',
    phase: 'WEEKEND',
  });
});
test('ranked rows include provenance, units, exact quantities, method and licence in each locale', () => {
  for (const locale of ['en', 'zh', 'zh-TW']) {
    const view = render(stocks, locale);
    for (const literal of [
      '#1',
      'TWSE',
      'TWD',
      '-11.5000%',
      '9,007,199,254,740,993',
      '2024-05-08',
      '2024-05-09',
      'https://data.gov.tw/license',
      'data.gov.tw/dataset/18419',
      'data.gov.tw/dataset/11549',
      'Asia/Taipei',
      '臺灣證券交易所',
    ])
      assert(view.includes(literal), literal);
    assert(!view.includes('undefined'));
  }
  const bad = structuredClone(stocks);
  bad.stocks.rows[0].rank = 4;
  assert.match(render(bad), /停止展示/);
  assert.doesNotMatch(render(bad), /1103/);
  assert.match(
    render({
      ...stocks,
      query: board({ snapshot: stocks.stocks.snapshot, page: 2 }),
      stocks: null,
    }),
    /未取得同一批/,
  );
});
test('market overview includes labelled hours and independent calendar ages for exchange and Treasury in three languages', () => {
  const report = structuredClone(rates);
  report.index.receivedAt = report.rates.receivedAt = '2024-05-10T16:10:00Z';
  for (const locale of ['zh', 'en', 'zh-TW']) {
    const text = render(report, locale);
    for (const token of [
      'TAIEX',
      '19000.10',
      '4.6%',
      'Asia/Taipei',
      'America/New_York',
      '09:00–13:30',
      'data.gov.tw/dataset/11672',
      'home.treasury.gov',
    ])
      assert(text.includes(token), token);
  }
  assert.match(render(report, 'en'), /Taiwan weighted index · TAIEX/);
  const cn = render(report);
  assert.match(cn, /周末/);
  assert.match(cn, /相隔 3 个日历日/);
  assert.match(cn, /相隔 2 个日历日/);
  assert.match(render({ ...report, rates: null }), /未核实所选年度/);
  assert.match(render({ ...report, index: null }), /未核实交易所/);
});
