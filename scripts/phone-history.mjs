import assert from 'node:assert/strict';
import test from 'node:test';
import { button } from './study-fixture.mjs';

const generic = '有一条新提醒，请打开电脑上的收件箱查看。';

// Only the loopback fixture gets this preamble. Keep the shipped worker, its
// IndexedDB transactions and the receiving page real. No OS or push permissions.
function syntheticDevice() {
  const opened = [];
  const shown = [];
  let closed = 0;
  const clients = self.clients;
  const getWindows = clients.matchAll.bind(clients);
  let focusMode = 'normal';
  Object.defineProperty(self.registration, 'showNotification', {
    value: async (title, options) => {
      shown.push({ title, ...options });
    },
  });
  Object.defineProperty(clients, 'openWindow', {
    value: async (url) => {
      opened.push(url);
      if (focusMode === 'failed') throw Error('No foreground window');
      return { url };
    },
  });
  Object.defineProperty(clients, 'matchAll', {
    value: async (options) => {
      const windows = await getWindows(options);
      if (focusMode === 'cold' || focusMode === 'untrusted') return [];
      if (focusMode === 'normal') return windows;
      return windows.map((w) => ({
        url: w.url,
        focus: async () => {
          if (focusMode === 'failed' || focusMode === 'rejected') throw Error('Focus denied');
          return w;
        },
        postMessage: (m) => w.postMessage(m),
      }));
    },
  });
  self.addEventListener('message', (event) => {
    const { kind, mode, index } = event.data;
    if (!event.ports[0]) return;
    event.waitUntil(
      (async () => {
        const promises = [];
        const action = new Event(kind);
        Object.defineProperty(action, 'waitUntil', { value: (p) => promises.push(p) });
        if (kind === 'notificationclick') {
          focusMode = mode;
          Object.defineProperty(action, 'notification', {
            value: {
              data:
                mode === 'untrusted'
                  ? { url: 'https://outside.invalid/', id: 'elsewhere' }
                  : shown[index]?.data,
              close() {
                closed++;
              },
            },
          });
        } else {
          Object.defineProperty(action, 'data', {
            get() {
              throw Error('No remote payload may be used');
            },
          });
        }
        const clock = Date.now;
        if (mode === 'past') Date.now = () => index;
        self.dispatchEvent(action);
        Date.now = clock;
        const outcomes = await Promise.allSettled(promises);
        focusMode = 'normal';
        event.ports[0].postMessage({
          shown,
          opened,
          closed,
          ok: outcomes.length > 0 && outcomes.every((o) => o.status === 'fulfilled'),
        });
      })(),
    );
  });
}
function simulate(page, kind = 'push', mode = 'normal', index = 0) {
  return page.evaluate(
    async ({ kind, mode, index }) => {
      const reg = await navigator.serviceWorker.ready;
      const pair = new MessageChannel();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('Worker action failed to complete')), 8000);
        pair.port1.onmessage = (e) => {
          clearTimeout(timer);
          resolve(e.data);
          pair.port1.close();
        };
        reg.active.postMessage({ kind, mode, index }, [pair.port2]);
      });
    },
    { kind, mode, index },
  );
}
export function phoneHistoryTests({ browser, fresh, startPublic, capture, width }) {
  async function setup(t, options = {}) {
    const { target, seen } = await startPublic(t, (name, body) =>
      name === 'mobile-worker.js' ? '(' + syntheticDevice.toString() + ')();\n' + body : body,
    );
    const b = await browser(t, fresh(t));
    const context = await b.newContext({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' });
    const p = await context.newPage();
    p.setDefaultTimeout(6500);
    const errors = [];
    p.on('pageerror', (err) => errors.push(err.name));
    context.on('request', (req) => {
      if (!req.url().startsWith(target) || req.method() !== 'GET') errors.push('external request');
    });
    if (options.storage === false)
      await p.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', {
          get() {
            throw Error('Storage denied');
          },
        });
      });
    await p.addInitScript(() => {
      window.historyTestPermission = 0;
      Object.defineProperty(window, 'Notification', {
        value: {
          requestPermission: () => {
            window.historyTestPermission++;
            throw Error('Unexpected permission request');
          },
        },
      });
    });
    await p.goto(target);
    await p.waitForFunction(() => navigator.serviceWorker?.controller != null);
    const center = p.getByRole('dialog', { name: '通知中心' });
    const items = center.getByRole('listitem');
    const verify = () => {
      assert.deepEqual(errors, []);
      assert.equal(
        seen.every(([method]) => method === 'GET'),
        true,
      );
    };
    return { p, target, center, items, verify };
  }
  test(
    'phone notification history opens from the bell without entering pairing or requesting permissions',
    { timeout: 30000 },
    async (t) => {
      const { p, center, verify } = await setup(t);
      await button(p, '手机提醒').click();
      assert.equal(await center.count(), 1, 'the bell must open notification history first');
      await p.getByText('暂无通知', { exact: true }).waitFor();
      assert.equal(await p.getByLabel('电脑配对码').count(), 0);
      assert.equal(await p.evaluate(() => window.historyTestPermission), 0);
      await capture(p, 'history-empty');
      await button(p, '配对设置').click();
      await p.getByText(/iOS 16.4/).waitFor();
      await button(p, '返回通知中心').click();
      await center.waitFor();
      await width(p);
      verify();
    },
  );
  test(
    'phone notification history routes a tap to an existing window or a scoped cold start',
    { timeout: 35000 },
    async (t) => {
      const { p, center, target, items, verify } = await setup(t);
      await p.locator('#ask').fill('保留当前输入');
      const event = await simulate(p);
      assert.equal(event.ok, true);
      assert.equal(event.shown.length, 1);
      const alert = event.shown[0];
      assert.equal(alert.body, generic);
      assert.equal(alert.title, 'trading agent');
      assert.ok(
        alert.navigate?.startsWith(target + '#alerts/'),
        'tap needs an app-local history destination',
      );
      assert.match(alert.navigate.slice(target.length), /^#alerts\/[a-f0-9-]{36}$/);
      const focus = await simulate(p, 'notificationclick', 'warm');
      assert.equal(focus.ok, true);
      assert.deepEqual(focus.opened, []);
      assert.equal(focus.closed, 1);
      await center.waitFor();
      await items.getByText(generic).waitFor();
      assert.equal(await items.count(), 1);
      assert.equal(await p.locator('#ask').inputValue(), '保留当前输入');
      await button(p, '关闭').click();
      const cold = await simulate(p, 'notificationclick', 'cold');
      assert.equal(cold.opened.at(-1), alert.navigate);
      const denied = await simulate(p, 'notificationclick', 'rejected');
      assert.equal(denied.opened.at(-1), alert.navigate);
      assert.equal(denied.opened.length, 2);
      const failed = await simulate(p, 'notificationclick', 'failed');
      assert.equal(
        failed.closed,
        denied.closed,
        'do not close the notification if navigation failed',
      );
      const unknown = await simulate(p, 'notificationclick', 'untrusted');
      assert.equal(unknown.opened.at(-1), target + '#alerts');
      await p.goto(alert.navigate);
      await center.waitFor();
      assert.equal(p.url(), target);
      await items.getByText(generic).waitFor();
      await button(p, '关闭').click();
      await p.reload();
      await button(p, '手机提醒').waitFor();
      assert.equal(await center.count(), 0);
      const context = p.context();
      await context.setOffline(true);
      await p.close();
      const coldPage = await context.newPage();
      coldPage.setDefaultTimeout(7000);
      await coldPage.goto(alert.navigate);
      const coldCenter = coldPage.getByRole('dialog', { name: '通知中心' });
      await coldCenter.getByText(generic).waitFor();
      assert.equal(coldPage.url(), target);
      assert.equal(await coldCenter.locator('[aria-current=true]').count(), 1);
      await coldPage.close();
      verify();
    },
  );
  test(
    'phone notification history reads locally, survives offline relaunch and never clears a concurrent push',
    { timeout: 40000 },
    async (t) => {
      const { p, items, center, verify } = await setup(t);
      const now = Date.now();
      const old = new Date(now);
      old.setDate(old.getDate() - 1);
      const first = await simulate(p, 'push', 'past', old.getTime());
      await simulate(p, 'push', 'past', now - 900000);
      await simulate(p);
      assert.equal(first.ok, true);
      const bell = button(p, '手机提醒');
      await bell.getByText('3', { exact: true }).waitFor();
      await capture(p, 'history-home');
      await bell.click();
      await items.nth(2).waitFor();
      assert.equal(await items.count(), 3);
      await center.getByText('昨天', { exact: true }).waitFor();
      assert.equal(await center.getByText(generic).count(), 3);
      const times = await center
        .locator('time')
        .evaluateAll((elements) => elements.map((n) => Date.parse(n.dateTime)));
      assert.equal(times[2], old.getTime());
      assert.equal(times[1], now - 900000);
      assert.ok(times[0] >= now);
      await button(items.nth(1), '标记已读').click();
      await items.nth(1).getByText('已读', { exact: true }).waitFor();
      await capture(p, 'history');
      await button(p, '未读').click();
      assert.equal(await items.count(), 2);
      await capture(p, 'history-unread');
      await button(p, '关闭').click();
      await bell.getByText('2', { exact: true }).waitFor();
      await p.context().setOffline(true);
      await p.reload();
      await bell.getByText('2', { exact: true }).waitFor();
      await bell.click();
      await items.nth(2).waitFor();
      assert.equal(await button(p, '标记已读').count(), 2);
      await button(p, '全部已读').click();
      await button(p, '全部已读').waitFor({ state: 'hidden' });
      await button(p, '未读').click();
      await center.getByText('暂无未读通知').waitFor();
      await button(p, '全部').click();
      assert.equal(await items.count(), 3);
      await button(p, '清空记录').click();
      await button(p, '取消').click();
      assert.equal(await items.count(), 3);
      await button(p, '清空记录').click();
      await simulate(p);
      await items.nth(3).waitFor();
      await button(p, '确认清空').click();
      await items.nth(1).waitFor({ state: 'hidden' });
      assert.equal(await items.count(), 1);
      assert.equal(await button(p, '标记已读').count(), 1);
      await p.reload();
      await bell.click();
      await items.first().waitFor();
      assert.equal(await items.count(), 1);
      assert.deepEqual(
        await p.evaluate(() => [
          localStorage.length,
          sessionStorage.length,
          window.historyTestPermission,
        ]),
        [0, 0, 0],
      );
      await width(p);
      verify();
    },
  );
  test(
    'phone notification history distinguishes inaccessible storage from an empty inbox and keeps pairing available',
    { timeout: 25000 },
    async (t) => {
      const { p, verify } = await setup(t, { storage: false });
      await button(p, '手机提醒').click();
      await p.getByText('本机记录暂不可用', { exact: true }).waitFor();
      assert.equal(await p.getByText('暂无通知', { exact: true }).count(), 0);
      await button(p, '重新读取').click();
      await button(p, '配对设置').click();
      await p.getByText(/iOS 16.4/).waitFor();
      verify();
    },
  );
  test(
    'phone notification history stays in its sheet in three languages and ignores bad links',
    { timeout: 35000 },
    async (t) => {
      const { p, target, verify } = await setup(t);
      await p.goto(target + '#alerts/not-a-local-id');
      await p.locator('#ask').waitFor();
      assert.equal(await p.getByRole('dialog').count(), 0);
      await simulate(p);
      for (const [lang, label, close, heading, filter] of [
        ['en', 'Phone alerts', 'Close', 'Notification center', 'Unread'],
        ['zh-TW', '手機提醒', '關閉', '通知中心', '未讀'],
        ['zh', '手机提醒', '关闭', '通知中心', '未读'],
      ]) {
        await p.locator('.brand button').first().click();
        await p.getByRole('combobox').selectOption(lang);
        await button(p, close).click();
        await button(p, label).click();
        const center = p.getByRole('dialog', { name: heading });
        await button(p, filter).click();
        await center.getByRole('listitem').waitFor();
        for (const size of [
          { width: 320, height: 640 },
          { width: 740, height: 320 },
          { width: 430, height: 932 },
        ]) {
          await p.setViewportSize(size);
          await width(p);
          assert.ok(
            await center.evaluate(
              (n) =>
                n.scrollWidth <= n.clientWidth + 1 &&
                n.getBoundingClientRect().right <= window.innerWidth + 1,
            ),
          );
          assert.equal(
            await center.evaluate((n) =>
              Array.from(n.querySelectorAll('button')).every(
                (b) =>
                  b.getBoundingClientRect().width >= 44 && b.getBoundingClientRect().height >= 44,
              ),
            ),
            true,
          );
          if (size.width === 320) await capture(p, 'history-compact-' + lang);
        }
        await button(p, close).click();
      }
      verify();
    },
  );
}
