import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let BrokerReadSettings;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ BrokerReadSettings } = await vite.ssrLoadModule('/src/app/BrokerReadSettings.tsx'));
});
after(async () => {
  await vite?.close();
});
test('broker read settings require a separate grant before reads or a human operation form', () => {
  const client = {
    get: () => assert.fail('Unexpected read'),
    write: () => assert.fail('Unexpected write'),
  };
  const html = renderToStaticMarkup(createElement(BrokerReadSettings, { client }));
  assert.match(html, /券商只读连接/);
  assert.match(html, /断开覆盖IBKR、RockFlow、moomoo和Webull读取/);
  assert.match(html, /<button type="button" disabled="">刷新只读连接状态<\/button>/);
  assert.doesNotMatch(html, /checked=""|人工确认只读连接操作|配置白名单：/);
});
