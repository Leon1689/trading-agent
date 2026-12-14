import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { opportunityCards } from '../src/features/chat/opportunity-cards.ts';
let vite;
let components;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  components = await vite.ssrLoadModule('/src/features/chat/MarketOpportunities.tsx');
});
after(async () => {
  await vite?.close();
});
test('market cards start collapsed and do not read public sources or private data without action', () => {
  const html = renderToStaticMarkup(
    createElement(components.MarketOpportunities, {
      client: { write: () => assert.fail('No automatic request') },
      scopes: ['market'],
      disabled: false,
      onResearch: () => assert.fail('No automatic prompt'),
    }),
  );
  assert.match(html, /查看市场事件与机会卡/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /读取最新可用线索|Human in the loop/);
});
test('card rendering escapes source text and exposes symbols, raw time, uncertainty and research-only actions', () => {
  const [card] = opportunityCards(
    {
      task: 'research_market',
      taskId: 'render-task',
      generatedAt: '2026-12-08T09:00:00Z',
      data: {
        securities: [
          {
            news: {
              source: 'fixture-provider',
              asOf: null,
              receivedAt: '2026-12-08T09:00:00Z',
              mode: 'SYNTHETIC',
              data: [
                {
                  symbol: 'TEST',
                  title: '<script>trade</script>',
                  publishedAtRaw: '2026-12-08 08:00:00',
                },
              ],
            },
          },
        ],
      },
    },
    'news',
  );
  const html = renderToStaticMarkup(
    createElement(components.OpportunityCardView, {
      card,
      disabled: true,
      onResearch: () => {},
      onStrategy: () => {},
    }),
  );
  for (const text of [
    'TEST',
    'fixture-provider',
    '2026-12-08 08:00:00',
    '数据源延迟：未确认',
    'SYNTHETIC',
    '从此线索制定策略',
  ])
    assert.ok(html.includes(text));
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|Human in the loop|href=/);
  assert.equal((html.match(/disabled=""/g) ?? []).length, 2);
});
