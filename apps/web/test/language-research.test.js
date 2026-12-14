import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { earningsCalendarReport } from '../../../packages/application/src/earnings-calendar.ts';
import { EarningsCalendarQuerySchema } from '../../../packages/contracts/src/earnings-calendar.ts';
import { predictionActivity } from '../../../packages/infrastructure/src/prediction-activity.ts';
import { buildPredictionActivityBoard } from '../../../packages/application/src/prediction-activity.ts';
let vite;
let LanguageProvider;
let Calendar;
let Depth;
let PredictionResearch;
let Activity;
let WatchButton;
let ErrorNotice;
let UiInputError;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ EarningsCalendarView: Calendar } = await vite.ssrLoadModule(
    '/src/features/chat/research/EarningsCalendarView.tsx',
  ));
  ({ PredictionDepth: Depth, PredictionResearch } = await vite.ssrLoadModule(
    '/src/features/chat/research/PredictionResearch.tsx',
  ));
  ({ PredictionActivity: Activity } = await vite.ssrLoadModule(
    '/src/features/chat/research/PredictionActivity.tsx',
  ));
  ({ PredictionWatchButton: WatchButton } = await vite.ssrLoadModule(
    '/src/features/chat/research/PredictionWatchButton.tsx',
  ));
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
});
after(async () => {
  await vite?.close();
});
const render = (language, component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(component, props)));
test('calendar locale preserves source dates and decimal lexemes, formats only receipt time, and distinguishes unknown coverage states', () => {
  const query = EarningsCalendarQuerySchema.parse({
    from: '2026-12-12',
    to: '2026-12-12',
    timeZone: 'America/New_York',
    symbols: ['AAA'],
  });
  const source = {
    source: '原始 {source}',
    asOf: null,
    receivedAt: '2026-12-12T00:30:00Z',
    complete: false,
    data: [
      {
        symbol: 'AAA',
        date: '2026-12-12',
        epsEstimated: '0.5600',
        revenueEstimated: '9007199254740993.123456789',
        time: 'amc原文 {at}',
        lastUpdated: '2026-12-11',
      },
    ],
  };
  const value = earningsCalendarReport(query, source);
  const before = structuredClone(value);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, Calendar, { value });
    for (const raw of [
      '原始 {source}',
      '2026-12-12',
      '0.5600',
      '9007199254740993.123456789',
      'America/New_York',
      'amc原文 {at}',
      'tabindex="0"',
    ])
      assert(html.includes(raw), raw);
    const locale = language === 'zh' ? 'zh-CN' : language;
    const time = new Intl.DateTimeFormat(locale, {
      timeZone: 'America/New_York',
      dateStyle: 'medium',
      timeStyle: 'long',
    }).format(new Date(source.receivedAt));
    assert(html.includes(time));
  }
  assert.deepEqual(value, before);
  const empty = earningsCalendarReport(query, { ...source, data: [] });
  const noMatch = earningsCalendarReport({ ...query, symbols: ['BBB'] }, source);
  assert.match(render('en', Calendar, { value: empty }), /empty array/);
  assert.match(render('en', Calendar, { value: noMatch }), /do not match the symbol or date/);
  assert.match(
    render('en', Calendar, { value: earningsCalendarReport(query, null) }),
    /source is unavailable/,
  );
  assert.match(render('zh-TW', Calendar, { value: empty }), /不能斷言期間沒有事件/);
  assert.match(render('en', Calendar, { value }), /not converted to local midnight/);
});
test('translated prediction ladders retain exact contract prices, source labels and identity checks without API effects', () => {
  const value = {
    source: '原始source {title}',
    mode: 'synthetic',
    receivedAt: '2026-12-12T00:00:00Z',
    data: {
      marketId: '1',
      outcome: '原始Yes {count}',
      outcomeIndex: 0,
      bids: [{ price: '0.400000000000000001', quantity: '999999999999.999999999999999999' }],
      asks: [{ price: '0.400000000000000002', quantity: '1' }],
      bestBid: '0.400000000000000001',
      bestAsk: '0.400000000000000002',
      spread: '0.000000000000000001',
      asOf: null,
      askBasis: 'BINARY_COMPLEMENT_OF_OPPOSITE_BID',
      missing: ['SOURCE_RAW原文'],
    },
  };
  const before = structuredClone(value);
  for (const language of ['en', 'zh-TW']) {
    const html = render(language, Depth, {
      value,
      marketId: '1',
      outcomeIndex: 0,
      outcomeLabel: value.data.outcome,
    });
    for (const raw of [
      '原始source {title}',
      '原始Yes {count}',
      '0.400000000000000001',
      '999999999999.999999999999999999',
      '0.000000000000000001',
      'SOURCE_RAW原文',
    ])
      assert(html.includes(raw), raw);
    const invalid = render(language, Depth, { value, marketId: '1', outcomeIndex: 1 });
    assert(!invalid.includes(value.data.bestBid));
  }
  assert.match(render('en', Depth, { value, marketId: '1' }), /1 − bid price/);
  assert.match(render('en', Depth, { value, marketId: '1' }), /USD\/contract/);
  const data = {
    question: '原始问题 {title}',
    markets: [
      {
        platform: 'kalshi',
        result: {
          source: 'raw',
          mode: 'synthetic',
          data: [
            {
              id: 'ONE',
              platform: 'kalshi',
              title: '原始title {index}',
              outcomes: [{ label: 'Yes', price: '0.5600' }],
              url: 'https://kalshi.com/markets/one',
            },
          ],
        },
      },
    ],
  };
  const client = { get: () => assert.fail('no read'), write: () => assert.fail('no write') };
  const html = render('en', PredictionResearch, { data, client });
  assert.match(html, /原始title \{index\}/);
  assert.match(html, /0.5600/);
  assert.match(html, /https:\/\/kalshi.com\/markets\/one/);
  assert.match(html, /do not place bets or sign wallet transactions/);
  assert.match(
    render('en', WatchButton, {
      client,
      value: { platform: 'kalshi', marketId: 'ONE', title: 'raw' },
    }),
    /does not copy trades, place orders or create monitoring/,
  );
  assert.deepEqual(value, before);
});
test('activity translations preserve pp versus percent and raw identity while only typed local errors are translated', () => {
  const row = {
    id: 'ONE',
    platform: 'kalshi',
    title: '原始title {count}',
    outcomes: [{ label: 'Yes' }, { label: 'No' }],
    activity: predictionActivity('kalshi', 'ONE', {
      market_type: 'binary',
      notional_value_dollars: 1,
      last_price_dollars: '0.45',
      previous_price_dollars: '0.40',
      volume_24h_fp: '0',
      yes_bid_size_fp: '0',
      yes_ask_size_fp: '1',
    }),
  };
  const board = buildPredictionActivityBoard([row], 'kalshi');
  const before = structuredClone(board);
  for (const language of ['en', 'zh-TW']) {
    const html = render(language, Activity, { value: board });
    assert.match(html, /原始title \{count\}/);
    assert.match(html, /\+5 pp/);
    assert.match(html, /\+12\.5%/);
    assert.match(html, /0\.40 → 0\.45/);
    const local = render(language, ErrorNotice, {
      error: new UiInputError('来源页和返回上限必须是整数。'),
    });
    const raw = render(language, ErrorNotice, { error: new Error('来源页和返回上限必须是整数。') });
    assert.notEqual(local, raw);
    assert(raw.includes('来源页和返回上限必须是整数。'));
  }
  assert.match(render('en', Activity, { value: board }), /does not refresh sources or place bets/);
  assert.match(render('zh-TW', Activity, { value: board }), /缺項不會按零補齊/);
  assert.deepEqual(board, before);
});
