import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  featureLinks,
  destinations,
  conversationTargets,
  findFeatures,
  workspaceNames,
} from '../src/app/feature-directory.ts';

const inventory = JSON.parse(
  readFileSync(new URL('../../../docs/bobby-coverage.json', import.meta.url), 'utf8'),
).features;
const languages = ['zh', 'zh-TW', 'en'];
const client = new Proxy({}, { get: () => assert.fail('rendering must not touch a service') });
const noop = () => assert.fail('no automatic action');
let vite;
const modules = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    // Keep one SSR module graph for all language contexts and error constructors in this suite.
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: 'silent',
  });
  for (const path of [
    'shared/i18n',
    'shared/ui',
    'app/FeatureFinder',
    'app/UnifiedSearch',
    'app/App',
    'features/chat/ChatFeature',
    'features/positions/PositionsFeature',
    'features/inbox/InboxFeature',
  ]) {
    Object.assign(modules, await vite.ssrLoadModule('/src/' + path + '.tsx'));
  }
  Object.assign(modules, await vite.ssrLoadModule('/src/shared/api.ts'));
});
after(async () => {
  await vite?.close();
});
function render(language, element) {
  return renderToStaticMarkup(h(modules.LanguageProvider, { language }, element));
}
test('the finder preserves the seventy original IDs and the three primary areas while allowing cross-workspace shortcuts', () => {
  assert.equal(featureLinks.length, 70);
  assert.deepEqual(
    featureLinks.map(({ id, area }) => [id, workspaceNames[area]]),
    inventory.map((f) => [f.id, f.primaryEntry]),
  );
  assert.deepEqual(new Set(featureLinks.map((f) => f.target)), new Set(Object.keys(destinations)));
  for (const { id, target } of featureLinks) {
    const source = inventory.find((f) => f.id === id);
    assert.ok(source.trace.ui.length && source.trace.interfaces.length);
    assert.ok(
      ['chat', 'inbox', 'positions', 'settings', 'search'].includes(destinations[target].view),
    );
  }
});
test('names, reading hints and scopes resolve in all languages without requiring a private account or API', () => {
  for (const locale of languages) {
    const t = modules.translator(locale);
    assert.equal(new Set(featureLinks.map((r) => t(r.name))).size, 70);
    for (const item of featureLinks) {
      const label = t(item.name);
      const help = t(item.hint ?? destinations[item.target].hint);
      assert.ok(label.trim() && help.trim());
      assert.ok(findFeatures(label, 'all', t).some((x) => x.id === item.id));
      assert.deepEqual(findFeatures('  ' + item.id.toLowerCase() + '  ', 'all', t), [item]);
      if (locale === 'en') assert.doesNotMatch(label + help, /[\u4e00-\u9fff]/);
    }
    for (const [area, count] of [
      ['all', 70],
      ['chat', 56],
      ['positions', 11],
      ['inbox', 3],
    ])
      assert.equal(findFeatures('', area, t).length, count);
  }
});
test('search combines terms, supports compatibility-width input and treats syntax as text', () => {
  const t = modules.translator('en');
  assert.deepEqual(
    findFeatures('ＣＳＰ   shortfall', 'all', t).map((x) => x.id),
    ['F17'],
  );
  assert.deepEqual(findFeatures('OCO', 'inbox', t), []);
  assert.deepEqual(findFeatures('ＡＡＰＬ__no__match', 'all', t), []);
  assert.deepEqual(findFeatures('<script>', 'all', t), []);
  assert.deepEqual(
    findFeatures('F32', 'chat', t).map((x) => x.id),
    ['F32'],
  );
  assert.deepEqual(findFeatures('F32', 'inbox', t), []);
});
test('each localized option has an accessible name, description, primary destination and no submission behavior', () => {
  for (const locale of languages) {
    const html = render(locale, h(modules.FeatureFinder, { onClose: noop, onChoose: noop }));
    assert.match(html, /<dialog[^>]+aria-labelledby="feature-finder-title"/);
    assert.match(html, /type="search"[^>]+aria-controls="feature-results"/);
    assert.match(html, /role="status"/);
    assert.equal(html.match(/data-capability=/g).length, 70);
    const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), (m) => m[1]);
    assert.equal(ids.length, new Set(ids).size);
    for (const item of featureLinks) {
      assert.ok(html.includes('aria-labelledby="name-' + item.id + ' area-' + item.id + '"'));
      assert.ok(html.includes('aria-describedby="hint-' + item.id + '"'));
      for (const prefix of ['name-', 'area-', 'hint-']) assert.ok(ids.includes(prefix + item.id));
    }
    assert.doesNotMatch(html, /type="submit"|<form|<a |href=|data-account|role="tab"/);
  }
});
test('the actual empty workspaces expose safe destinations for every shortcut that does not require an existing chat', () => {
  const htmlByView = {
    chat: render('zh', h(modules.ChatFeature, { client, accountId: '', onOrder: noop })),
    positions: render(
      'zh',
      h(modules.PositionsFeature, { client, accountId: '', onAccount: noop }),
    ),
    inbox: render(
      'zh',
      h(modules.InboxFeature, {
        client,
        delivery: { state: { status: 'IDLE' }, stop: noop, start: noop },
      }),
    ),
    search: render('zh', h(modules.UnifiedSearch, { client, onClose: noop, onOpen: noop })),
    settings: render(
      'zh',
      h(modules.Settings, {
        client,
        current: { revision: 1, language: 'zh', timezone: 'UTC' },
        onClose: noop,
        onUpdate: noop,
      }),
    ),
  };
  for (const item of featureLinks) {
    const html = htmlByView[destinations[item.target].view];
    const target = conversationTargets.has(item.target) ? 'conversations' : item.target;
    assert.equal(
      html.split('data-feature-target="' + target + '"').length,
      2,
      item.id + ': ' + target,
    );
  }
  assert.equal(conversationTargets.size, 6);
  assert.match(htmlByView.positions, /role="status">正在读取账户列表/);
  assert.match(htmlByView.inbox, /role="status">正在读取收件箱/);
  assert.doesNotMatch(htmlByView.inbox, /当前范围没有草案或订单/);
  assert.doesNotMatch(htmlByView.chat, /data-feature-target="rename"/);
});
test('session expiry, obsolete data, interruption and unknown writes are distinct localized states and keep diagnostics', () => {
  for (const locale of languages) {
    const t = modules.translator(locale);
    const show = (code) =>
      render(
        locale,
        h(modules.ErrorNotice, {
          error: new modules.RequestFailure(code, 'raw-source', 'trace-007'),
        }),
      );
    for (const [code, key] of [
      ['AUTH_REQUIRED', '会话已失效，请从启动链接重新连接。未完成的写入请先核对结果。'],
      ['PI_UNCONFIGURED', '模型尚未配置。可以先使用下方确定性研究与计算任务。'],
      ['VERSION_CONFLICT', '内容已更新或过期，请先刷新并核对最新版本。'],
      ['PREVIEW_EXPIRED', '内容已更新或过期，请先刷新并核对最新版本。'],
      ['REPORT_STALE', '内容已更新或过期，请先刷新并核对最新版本。'],
    ]) {
      const value = show(code);
      assert.ok(
        value.includes(t(key)) &&
          value.includes(code) &&
          value.includes('trace-007') &&
          value.includes('raw-source'),
      );
      assert.match(value, /role="alert"/);
    }
    assert.doesNotMatch(show('RETRY_LATER'), /内容已更新|content has changed/);
    const read = render(
      locale,
      h(modules.ErrorNotice, { error: new modules.ConnectionFailure('READ_INTERRUPTED') }),
    );
    const write = render(
      locale,
      h(modules.ErrorNotice, { error: new modules.ConnectionFailure('WRITE_INTERRUPTED') }),
    );
    assert.notEqual(read, write);
    assert.ok(write.includes('WRITE_INTERRUPTED'));
  }
});
