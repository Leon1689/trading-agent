import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { brokerConnections } from '../../../packages/application/src/broker-connections.ts';
let vite;
let View;
let Discovery;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ BrokerConnections: View, BrokerConnectionDiscovery: Discovery } = await vite.ssrLoadModule(
    '/src/app/BrokerConnections.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
test('broker catalog makes missing adapters and verification explicit, without a connect or order action', () => {
  const items = brokerConnections({ mode: 'live', ibkr: false, moomoo: true });
  const html = renderToStaticMarkup(createElement(View, { items }));
  for (const text of [
    'IBKR',
    'MOOMOO',
    'ROCKFLOW',
    'WEBULL',
    '已配置 · 连接未验证',
    'BLOCKED · 未连接',
    '没有独立只读授权',
    '日本账户',
    '账户环境未验证',
  ])
    assert(html.includes(text), text);
  assert.equal((html.match(/<article/g) || []).length, 4);
  assert.doesNotMatch(html, /<form|<button|<input/);
  assert.match(html, /rel="noreferrer"/);
});
test('broker discovery is initially collapsed and sends no provider, permission or model request on rendering', () => {
  const html = renderToStaticMarkup(
    createElement(Discovery, {
      client: { get: () => assert.fail('No read'), write: () => assert.fail('No write') },
    }),
  );
  assert.match(html, /aria-expanded="false"/);
  assert.match(html, /查看多券商接入与支持范围/);
  assert.doesNotMatch(html, /<article/);
});

test('RockFlow reports deployed read capabilities but no connected, regional, privilege or live claim', () => {
  for (const mode of ['synthetic', 'live']) {
    const items = brokerConnections({ mode, ibkr: false, moomoo: false, rockflow: true });
    const row = items.find((x) => x.id === 'ROCKFLOW');
    assert.equal(row.implementation, 'READ_ADAPTER');
    assert.equal(row.state, mode === 'live' ? 'CONFIGURED_UNVERIFIED' : 'BLOCKED');
    assert.deepEqual(row.capabilities, ['ACCOUNTS', 'POSITIONS', 'CASH']);
    for (const field of ['connectionVerified', 'environmentVerified', 'liveWritesAllowed'])
      assert.equal(row[field], false);
    const html = renderToStaticMarkup(createElement(View, { items }));
    for (const word of [
      '仅接受单一模拟账户',
      '没有独立只读授权',
      '字段映射',
      '没有真实连接验收记录',
      'PAPER 标识',
    ])
      assert(html.includes(word), word);
    assert.doesNotMatch(html, /<form|<button|<input/);
  }
  assert.equal(
    brokerConnections({ mode: 'live', ibkr: false, moomoo: false }).find((r) => r.id === 'ROCKFLOW')
      .state,
    'BLOCKED',
  );
});
test('Webull catalog describes a configured adapter without claiming region, environment or write verification', () => {
  const items = brokerConnections({ mode: 'live', ibkr: false, moomoo: false, webull: true });
  const row = items.find((item) => item.id === 'WEBULL');
  assert.equal(row.implementation, 'READ_ADAPTER');
  assert.equal(row.state, 'CONFIGURED_UNVERIFIED');
  assert.equal(row.connectionVerified, false);
  assert.equal(row.environmentVerified, false);
  assert.equal(row.liveWritesAllowed, false);
  const html = renderToStaticMarkup(createElement(View, { items }));
  for (const text of ['密钥仅本地签名', '逐仓市值', '2FA令牌', '真实连接待验收'])
    assert(html.includes(text), text);
  assert.doesNotMatch(html, /<form|<button|<input/);
});
