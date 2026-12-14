import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let server;
let LanguageProvider;
let NotificationItem;
let RemoteChannelStatus;
let RemotePushStatus;
let RemoteNotification;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await server.ssrLoadModule('/src/shared/i18n.tsx'));

  ({ NotificationItem } = await server.ssrLoadModule('/src/features/inbox/NotificationItem.tsx'));
  ({ RemoteChannelStatus, RemotePushStatus, RemoteNotification } = await server.ssrLoadModule(
    '/src/features/inbox/RemoteNotification.tsx',
  ));
});
after(async () => {
  await server?.close();
});
const render = (component, props, language = 'zh') =>
  renderToStaticMarkup(
    createElement(LanguageProvider, { language }, createElement(component, props)),
  );

const client = {
  get: () => assert.fail('No read during render'),
  write: () => assert.fail('No write during render'),
};
const notice = { id: 'private-notice', revision: 1 };
const privateItem = { ...notice, read: false, title: 'private-title', message: 'private-message' };
test('manual channel configuration and its failure states are explicit in three languages', () => {
  for (const [language, terms] of [
    ['zh', ['未配置', '缺失', '已配置', '无法读取', '正在核对']],
    ['en', ['not configured', 'missing', 'configured', 'unavailable', 'Checking']],
    ['zh-TW', ['未設定', '缺少', '已設定', '無法讀取', '正在核對']],
  ]) {
    for (const [i, state] of [
      'OFF',
      'MISSING_CREDENTIALS',
      'CONFIGURED',
      'UNAVAILABLE',
      'CHECKING',
    ].entries()) {
      const html = render(RemoteChannelStatus, { state }, language);
      assert.ok(html.includes(terms[i]), html);
      assert.doesNotMatch(html, /TRADING_AGENT|PUSHOVER_USER|<button/);
    }
  }
});
test('manual notification receipts distinguish queue acceptance, rejection, no recipient, cancellation and unknown', () => {
  for (const [lang, phrases] of [
    ['zh', ['设备是否收到仍未知', '服务拒收', '未核实', '投递前已取消', '结果未知']],
    [
      'en',
      [
        'Device delivery is unknown',
        'service rejected',
        'could not be verified',
        'Cancelled',
        'Delivery is unknown',
      ],
    ],
    ['zh-TW', ['裝置是否收到仍未知', '服務拒收', '未核實', '投遞前已取消', '結果未知']],
  ]) {
    for (const [i, status] of [
      'QUEUED',
      'REJECTED',
      'RECIPIENT_UNVERIFIED',
      'CANCELLED',
      'UNKNOWN',
    ].entries()) {
      const html = render(
        RemotePushStatus,
        {
          review: {
            status: 'RECORDED',
            result: { status, startedAt: '2026-11-12T00:00:00Z', id: notice.id, noticeRevision: 1 },
          },
        },
        lang,
      );
      assert.ok(html.includes(phrases[i]), html);
      assert.match(html, /2026-11-12/);
      assert.doesNotMatch(html, /private-notice|<button/);
    }
  }
});
test('hidden notification removes the remote controls, receipt and original content, read items offer only history', () => {
  for (const [lang, start, view] of [
    ['zh', '核对远端投递', '查看投递记录'],
    ['en', 'Review remote delivery', 'Check delivery record'],
    ['zh-TW', '核對遠端投遞', '查看投遞記錄'],
  ]) {
    const remote = createElement(RemoteNotification, { client, notice, ready: true });
    const hidden = render(NotificationItem, { item: privateItem, hidden: true, remote }, lang);
    assert.doesNotMatch(hidden, /private-title|private-message|remote-notice|Pushover/);
    const open = render(NotificationItem, { item: privateItem, hidden: false, remote }, lang);
    assert.ok(open.includes(start));
    assert.doesNotMatch(open, /checkbox|<blockquote/);
    const receipt = render(RemoteNotification, { client, notice, ready: false }, lang);
    assert.ok(receipt.includes(view));
    assert.ok(!receipt.includes(start));
  }
});
