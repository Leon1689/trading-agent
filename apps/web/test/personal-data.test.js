import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let PersonalDataSettings;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ PersonalDataSettings } = await vite.ssrLoadModule('/src/app/PersonalDataSettings.tsx'));
});
after(async () => {
  await vite?.close();
});
test('personal data controls start with no selection, no private request and no clear confirmation', () => {
  const client = {
    get: () => assert.fail('Unexpected read'),
    write: () => assert.fail('Unexpected write'),
  };
  const html = renderToStaticMarkup(
    createElement(PersonalDataSettings, { client, onCleared: async () => {} }),
  );
  assert.match(html, /账本、交易审计、对话、文件、连接配置或备份/);
  assert.doesNotMatch(html, /checked=""|人工确认清除所选字段/);
  assert.match(html, /<button disabled="">预览导出范围<\/button>/);
  assert.match(html, /不会撤回已发送给模型的内容/);
});

test('personal record controls expose the three local categories without an automatic list, grant or confirmation', async () => {
  const { PersonalRecordSettings } = await vite.ssrLoadModule(
    '/src/app/PersonalRecordSettings.tsx',
  );
  const { LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const client = {
    get: () => assert.fail('unexpected read'),
    write: () => assert.fail('unexpected write'),
  };
  for (const [language, label] of [
    ['zh', '管理对话、附件和研究收藏'],
    ['zh-TW', '管理對話、附件和研究收藏'],
    ['en', 'Manage conversations, attachments and watchlist'],
  ]) {
    const html = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        { language },
        createElement(PersonalRecordSettings, { client }),
      ),
    );
    assert.ok(html.includes(label));
    assert.match(html, /value="CHAT".+value="FILE".+value="WATCHLIST"/);
    assert.doesNotMatch(
      html,
      /checked=""|name="reviewed"|name="recordAccess"|<button|value="ORDER"|value="LEDGER"/,
    );
  }
});
