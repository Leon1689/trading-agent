import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { enrichKalshiActivity } from '../../../packages/infrastructure/src/kalshi-activity-window.ts';
import { predictionActivity } from '../../../packages/infrastructure/src/prediction-activity.ts';
import { buildPredictionActivityBoard } from '../../../packages/application/src/prediction-activity.ts';
test('three-language activity displays exact totals and explicit window evidence while rejecting forged persisted summaries', async () => {
  const end = 1797033600;
  const raw = {
    ticker: 'SYNTHETIC',
    market_type: 'binary',
    notional_value_dollars: '1.0',
    volume_24h_fp: '999',
  };
  const [row] = await enrichKalshiActivity(
    [
      {
        id: 'SYNTHETIC',
        platform: 'kalshi',
        title: 'Source <script>',
        raw,
        outcomes: [{ label: 'Yes · 原文' }, { label: 'No' }],
        activity: predictionActivity('kalshi', 'SYNTHETIC', raw),
      },
    ],
    {
      get: async () => ({
        trades: [
          {
            trade_id: 'a',
            ticker: 'SYNTHETIC',
            count_fp: '1000000000000',
            yes_price_dollars: '0.4',
            created_time: new Date(end * 1000).toISOString(),
          },
          {
            trade_id: 'b',
            ticker: 'SYNTHETIC',
            count_fp: '0.0000000000000000000000000001',
            yes_price_dollars: '0.4',
            created_time: new Date(end * 1000).toISOString(),
          },
        ],
        cursor: '',
      }),
    },
    { now: () => end * 1000, timeoutMs: 10000, maxItems: 100, maxPages: 5 },
  );
  const board = buildPredictionActivityBoard([row], 'kalshi');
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
      assert(html.includes('1000000000000.0000000000000000000000000001'));
      assert(html.includes('Source &lt;script&gt;'));
      assert(html.includes(row.activity.volume.window.requestedStartAt));
      assert(html.includes(row.activity.volume.window.requestedEndAt));
      assert(html.includes(translator(language)('合约份数')));
      assert(
        html.includes(
          translator(language)('区间为（开始，结束]；{count}笔成交，{pages}页已取完。', {
            count: 2,
            pages: 1,
          }),
        ),
      );
      const forged = structuredClone(board);
      forged.rows[0].activity.volume.window.quantity = '888';
      assert(!render(language, forged).includes('888'));
      const legacy = buildPredictionActivityBoard(
        [{ ...row, activity: predictionActivity('kalshi', row.id, raw) }],
        'kalshi',
      );
      assert(
        !render(language, legacy).includes(
          translator(language)(
            '成交量按每行固定24小时窗口汇总，仅在公开成交分页取完后显示。开始时刻不计入，结束时刻计入；来源可能延迟收录成交。',
          ),
        ),
      );
      assert(
        render(language, legacy).includes(translator(language)('来源滚动24小时；精确边界未知')),
      );
    }
  } finally {
    await vite.close();
  }
});
