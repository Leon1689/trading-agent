import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { polymarketDepth } from '../../../packages/infrastructure/src/prediction-depth.ts';
test('three-language liquidity shows all returned levels independently of pagination, original values and unknown historical coverage', async () => {
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { PredictionDepth } = await vite.ssrLoadModule(
      '/src/features/chat/research/PredictionResearch.tsx',
    );
    const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
    const book = {
      marketId: '1',
      outcome: 'Source {field} <script>',
      outcomeIndex: 0,
      ...polymarketDepth(
        {
          asset_id: '123',
          market: 'condition',
          bids: Array.from({ length: 12 }, (_, i) => ({
            price: '0.' + String(10 + i),
            size: '1.25',
          })),
          asks: [{ price: '0.5', size: '2' }],
          min_order_size: '1.25',
          tick_size: '0.0001',
        },
        '123',
        'condition',
      ),
    };
    assert.equal(book.liquidity.bids.quantity, '15');
    assert.equal(book.liquidity.bids.notional, '2.325');
    const render = (language, data) =>
      renderToStaticMarkup(
        h(
          LanguageProvider,
          { language },
          h(PredictionDepth, {
            value: {
              data,
              source: 'PUBLIC_FIXTURE',
              receivedAt: '2026-12-12T00:00:00Z',
              mode: 'live',
            },
            marketId: '1',
          }),
        ),
      );
    for (const language of ['zh', 'en', 'zh-TW']) {
      const html = render(language, book);
      for (const value of [
        '15',
        '2.325',
        '0.0001',
        '1.25',
        'Source {field} &lt;script&gt;',
        'PUBLIC_FIXTURE',
        '2026-12-12T00:00:00Z',
        'tabindex="0"',
        translator(language)('本次返回的挂单汇总'),
      ])
        assert(html.includes(value), value);
      assert(!html.includes('<script>'));
      assert(html.includes('1–10 / 12'));
      assert(!html.includes('1e-'));
      const old = { ...book };
      delete old.liquidity;
      delete old.requestedDepth;
      delete old.tickSize;
      delete old.minOrderSize;
      assert(
        render(language, old).includes(
          translator(language)('这份历史盘口未记录流动性汇总；不自动补算或重新查询。'),
        ),
      );
      const invalid = {
        ...book,
        liquidity: { ...book.liquidity, bids: { quantity: '0', notional: '0' } },
      };
      assert(!render(language, invalid).includes('PUBLIC_FIXTURE'));
    }
  } finally {
    await vite.close();
  }
});
