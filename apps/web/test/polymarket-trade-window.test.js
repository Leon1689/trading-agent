import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { predictionActivity } from '../../../packages/infrastructure/src/prediction-activity.ts';
import { buildPredictionActivityBoard } from '../../../packages/application/src/prediction-activity.ts';
test('filtered share statistics expose the full window and source restrictions in all three languages without relabeling legacy results', async () => {
  const activity = predictionActivity('polymarket', '1', { volume24hr: 999 });
  activity.volume = {
    value: null,
    unit: 'SHARES',
    sourceField: 'v2/trades.size',
    window: {
      source: 'POLYMARKET_DATA_V2_TRADES',
      marketId: '1',
      conditionId: '0x' + 'a'.repeat(64),
      tokenIds: ['123', '456'],
      requestedStartAt: '2026-12-11T00:00:00.000Z',
      requestedEndAt: '2026-12-12T00:00:00.000Z',
      readAt: '2026-12-12T00:00:10.000Z',
      interval: '(start,end]',
      takerOnly: true,
      minimumQuantity: '0.01',
      coverage: 'REACHED_START',
      finalHasMore: true,
      quantity: '1000000000000.0100000000000000000000000001',
      tradeCount: 2,
      pages: 1,
      pageSize: 100,
      pageLimit: 5,
      observations: [
        {
          id: 'a'.repeat(64),
          tokenId: '123',
          at: '2026-12-12T00:00:00.000Z',
          quantity: '1000000000000',
          price: '0.4',
        },
        {
          id: 'b'.repeat(64),
          tokenId: '456',
          at: '2026-12-11T00:00:01.000Z',
          quantity: '0.0100000000000000000000000001',
          price: '0.6',
        },
        {
          id: 'c'.repeat(64),
          tokenId: '123',
          at: '2026-12-11T00:00:00.000Z',
          quantity: '99',
          price: '0.4',
        },
      ],
    },
  };
  const row = {
    id: '1',
    platform: 'polymarket',
    title: 'Source <script>',
    outcomes: [{ label: 'Yes {count}' }, { label: 'No' }],
    activity,
  };
  const board = buildPredictionActivityBoard([row], 'polymarket');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { PredictionActivity } = await vite.ssrLoadModule(
      '/src/features/chat/research/PredictionActivity.tsx',
    );
    const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
    const render = (language, value) =>
      renderToStaticMarkup(h(LanguageProvider, { language }, h(PredictionActivity, { value })));
    for (const language of ['zh', 'en', 'zh-TW']) {
      const html = render(language, board);
      assert(html.includes(activity.volume.window.quantity));
      assert(html.includes('Source &lt;script&gt;'));
      assert(html.includes('Yes {count}'));
      assert(html.includes(activity.volume.window.requestedStartAt));
      assert(html.includes(activity.volume.window.requestedEndAt));
      assert(html.includes(translator(language)('份数 · taker成交≥0.01份')));
      assert(html.includes(translator(language)('已读至窗口开始或更早；更旧成交未继续读取。')));
      const bad = structuredClone(board);
      bad.rows[0].activity.volume.window.minimumQuantity = '0';
      assert(!render(language, bad).includes(activity.volume.window.quantity));
      const legacy = buildPredictionActivityBoard(
        [{ ...row, activity: predictionActivity('polymarket', '1', { volume24hr: 999 }) }],
        'polymarket',
      );
      assert(!render(language, legacy).includes(translator(language)('份数 · taker成交≥0.01份')));
      assert(
        render(language, legacy).includes(translator(language)('来源滚动24小时；精确边界未知')),
      );
    }
  } finally {
    await vite.close();
  }
});
