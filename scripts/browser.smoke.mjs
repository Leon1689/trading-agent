import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { chromium } from 'playwright-core';
import { withServer } from './isolated-server.mjs';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const title = 'Offline review 390';
async function checkWidth(page) {
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'horizontal overflow',
  );
}

async function reviewChat(page) {
  const nav = page.getByRole('navigation');
  await page.getByRole('heading', { name: '今天想研究什么？' }).waitFor();
  assert.equal(await page.locator('.app-header .agent-mark').count(), 1);
  assert.equal(await page.locator('.app-header .environment').isVisible(), true);
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'light',
  );
  assert.equal(await nav.getByRole('button').count(), 3);
  assert.equal(await button(nav, '对话').getAttribute('aria-current'), 'page');
  await button(page, '＋ 新建').click();
  await page.getByText('重命名', { exact: true }).click();
  await page.getByLabel('会话名称', { exact: true }).fill(title);
  await button(page, '保存名称').click();
  await page.getByRole('heading', { name: title }).waitFor();
  const draft = page.locator('#message');
  assert.equal(await page.locator('.question-field textarea').count(), 1);
  assert.equal(await page.locator('.question-field input[type=checkbox]').count(), 0);
  assert.equal(await page.getByText(/核对后加入草稿|待核对的识别文字/).count(), 0);
  await draft.fill('Existing text');
  await button(page, '开始语音输入').click();
  await page
    .locator('.voice-inline')
    .getByRole('alert')
    .filter({ hasText: /未识别到语音/ })
    .waitFor();
  assert.equal(await draft.inputValue(), 'Existing text');
  await button(page, '开始语音输入').click();
  await page.getByText('正在听…', { exact: true }).waitFor();
  assert.equal(await page.locator('.composer button[type=submit]').isDisabled(), true);
  await draft.fill('typed while speaking');
  await button(page, '停止语音输入').click();
  assert.equal(await draft.inputValue(), 'typed while speaking\n语音测试一二三');
  await draft.fill('');
  await button(page, '开始语音输入').click();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await button(page, '开始语音输入').waitFor();
  assert.equal(await draft.inputValue(), '');
  await checkWidth(page);
}

async function reviewAccountAndInbox(page) {
  const nav = page.getByRole('navigation');
  await button(nav, '持仓简报').click();
  await page.getByText('账户连接尚未就绪').waitFor();
  await button(page, '查看多券商接入与支持范围').click();
  const brokers = page.getByRole('region', { name: '多券商接入与支持范围' });
  await brokers.waitFor();
  for (const name of ['IBKR', 'ROCKFLOW', 'MOOMOO', 'WEBULL']) {
    await brokers.getByRole('heading', { name: new RegExp(name + ' · BLOCKED', 'i') }).waitFor();
  }
  await checkWidth(page);
  await button(nav, '收件箱').click();
  await page.getByText(/当前范围没有草案或订单/).waitFor();
  await page.getByText('当前筛选没有通知。').waitFor();
  await checkWidth(page);
}

async function reviewPresentation(page) {
  // Ask Chromium to load the linked manifest using its own credential mode.
  const devtools = await page.context().newCDPSession(page);
  const manifest = await devtools.send('Page.getAppManifest');
  await devtools.detach();
  assert.equal(JSON.parse(manifest.data ?? '{}').name, 'trading agent');
  const open = async () => {
    await button(page, '设置').click();
    await page.getByText('移动端与主屏幕访问', { exact: true }).click();
  };
  await open();
  await button(page, '启用主屏幕访问').click();
  await page.getByText(/已注册主屏幕支持/).waitFor();
  await page.waitForFunction(
    async () => (await navigator.serviceWorker.getRegistration('/'))?.active?.state === 'activated',
  );
  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).waitFor();
  assert.equal(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)), true);
  await page.waitForFunction(async () => Boolean(await caches.match('/')));
  const cacheSafe = await page.evaluate(async () => {
    const keys = await caches.keys();
    if (keys.length !== 1) return false;
    const entries = await (await caches.open(keys[0])).keys();
    return (
      entries.length > 0 &&
      entries.every((entry) => {
        const url = new URL(entry.url);
        return (
          !url.search &&
          url.origin === location.origin &&
          (['/', '/index.html', '/icon.svg', '/manifest.webmanifest'].includes(url.pathname) ||
            url.pathname.startsWith('/assets/'))
        );
      })
    );
  });
  assert.ok(cacheSafe, 'only presentation assets may be cached');
  await page.context().setOffline(true);
  await page.getByText(/浏览器已离线/).waitFor();
  await page.context().setOffline(false);
  await page.getByText(/浏览器已离线/).waitFor({ state: 'hidden' });
  await open();
  await button(page, '关闭并清除本应用静态缓存').click();
  await page.getByText(/已取消本应用的主屏幕注册/).waitFor();
  await button(page, '关闭设置').click();
  await page.reload();
  await page.getByRole('button', { name: new RegExp(title) }).waitFor();
  assert.equal(await page.evaluate(() => navigator.serviceWorker.controller === null), true);
  assert.deepEqual(await page.evaluate(() => caches.keys()), []);
}

test(
  'built app in Chromium: mobile review, unavailable accounts, inbox, static cache and logout',
  { timeout: 120000 },
  async (t) => {
    assert.ok(
      existsSync(new URL('../apps/web/dist/index.html', import.meta.url)),
      'Run npm run build:web first',
    );
    const base = mkdtempSync(join(tmpdir(), 'trading-browser-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const env = { HOME: base, TMPDIR: base, PATH: process.env.PATH };
    await withServer(env, join(base, 'fresh'), async (url) => {
      const executablePath =
        process.env.CHROME_PATH ||
        ['/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
      const browser = await chromium.launch({
        env,
        executablePath,
        channel: executablePath ? undefined : 'chrome',
      });
      try {
        const page = await browser.newPage({
          viewport: { width: 390, height: 844 },
          locale: 'zh-CN',
        });
        page.setDefaultTimeout(12000);
        // The offline fixture exercises voice entry and cancellation without opening a microphone.
        await page.addInitScript(() => {
          let starts = 0;
          window.SpeechRecognition = class {
            start() {
              this.onstart();
              if (++starts === 1) this.onerror({ error: 'no-speech' });
            }
            abort() {}
            stop() {
              this.onresult({
                results: [{ isFinal: true, 0: { transcript: '语音测试一二三' } }],
              });
              this.onend();
            }
          };
        });
        let errors = 0;
        page.on('pageerror', () => {
          errors++;
        });
        await page
          .context()
          .route('**/*', (route) =>
            new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
          );
        // Never include the temporary CLI launch URL in a failure report.
        await page.goto(url.href).catch(() => {
          throw new Error('Unable to open local workbench');
        });
        await reviewChat(page);
        await reviewAccountAndInbox(page);
        await reviewPresentation(page);
        await page.setViewportSize({ width: 1280, height: 800 });
        await checkWidth(page);
        await button(page, '退出').click();
        await page.getByText(/已退出本次浏览器会话/).waitFor();
        assert.equal(await page.getByRole('navigation').count(), 0);
        assert.equal(await page.getByText(title).count(), 0);
        assert.equal(errors, 0);
      } finally {
        await browser.close();
      }
    });
  },
);
