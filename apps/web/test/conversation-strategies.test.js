import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Cards;
let Panel;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const module = await vite.ssrLoadModule('/src/features/chat/ConversationStrategies.tsx');
  Cards = module.ConversationStrategyCards;
  Panel = module.ConversationStrategies;
});
after(async () => {
  await vite?.close();
});
const row = {
  strategyId: 'strategy-one',
  versionId: 'strategy-one:v2',
  version: 2,
  name: 'Wheel research',
  parameterStatus: 'READY',
  archivedAt: null,
  linkedVersionIds: ['strategy-one:v1'],
  monitors: [],
};
test('conversation cards distinguish saved state, historical links and exact monitor version', () => {
  const saved = renderToStaticMarkup(createElement(Cards, { items: [row], onOpen() {} }));
  assert.match(saved, /已保存，未创建监控/);
  assert.match(saved, /查看本会话版本 strategy-one:v1/);
  assert.doesNotMatch(saved, /Human in the loop|确认下单|提交订单/);
  const running = renderToStaticMarkup(
    createElement(Cards, {
      items: [
        {
          ...row,
          parameterStatus: 'NEEDS_INPUT',
          archivedAt: '2026-12-07T00:00:00Z',
          monitors: [
            { id: 'm1', versionId: 'strategy-one:v1', status: 'PAUSED', mode: 'PAPER_DRAFT_ONLY' },
          ],
        },
      ],
      onOpen() {},
    }),
  );
  assert.match(running, /参数待补齐/);
  assert.match(running, /已归档/);
  assert.match(running, /已暂停/);
  assert.match(running, /PAPER 仅生成草稿/);
  assert.match(running, /精确版本 strategy-one:v1/);
});
test('conversation list requires explicit portfolio scope and explains unlinked legacy and unsaved previews', () => {
  const value = renderToStaticMarkup(
    createElement(Panel, { client: {}, chatId: 'chat-a', scopes: [], refreshKey: '', onOpen() {} }),
  );
  assert.match(value, /请单独允许/);
  assert.match(value, /旧记录不猜测关联/);
  assert.match(value, /未保存预览/);
  assert.doesNotMatch(value, /Wheel research|刷新策略状态/);
});
