import test from 'node:test';
import { startAlertDemo } from './phone-alert-demo.mjs';
import { createECDH, randomBytes } from 'node:crypto';
import { sealSubscription, parseInvite } from '../apps/web/src/mobile/pairing.ts';
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
import { freePort, privateHop, login, origin } from './phone-fixture.mjs';
import { startTradingServer } from '../apps/api/server.js';
import { makeStudy, openBook, userQuestion, button, width } from './study-fixture.mjs';

async function browser(t, root) {
  const executablePath =
    process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const b = await chromium.launch({
    executablePath,
    channel: executablePath ? undefined : 'chrome',
    env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
  });
  t.after(() => b.close());
  return b;
}
function fresh(t) {
  const root = mkdtempSync(join(tmpdir(), 'phone-ui-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
async function capture(page, file) {
  if (process.env.TRADING_TEST_REPORTS !== '1') return;
  const dir = join(tmpdir(), 'phone-reports');
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ fullPage: true, path: join(dir, file + '.png') });
}

async function startPublic(t) {
  const seen = [];
  const files = {
    'index.html': 'text/html',
    'mobile.js': 'application/javascript',
    'mobile.css': 'text/css',
    'manifest.webmanifest': 'application/manifest+json',
    'mobile-worker.js': 'application/javascript',
    'icon-192.png': 'image/png',
    'icon-512.png': 'image/png',
  };
  const server = createServer((req, res) => {
    const part = req.url.split('?')[0].split('/trading-agent/')[1];
    const file = part === '' ? 'index.html' : part;
    seen.push([req.method, file]);
    if (req.method !== 'GET' || !Object.hasOwn(files, file)) {
      res.writeHead(404);
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': files[file] });
    res.end(readFileSync(join('dist/mobile', file)));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const target = 'http://127.0.0.1:' + server.address().port + '/trading-agent/';
  return { target, seen, files };
}
async function simulatedVoice(page) {
  await page.addInitScript(() => {
    let rec;
    let starts = 0;
    const observations = [];
    window.SpeechRecognition = class {
      start() {
        starts++;
        rec = this;
        observations.push({ language: this.lang, continuous: this.continuous });
        this.onstart();
      }
      stop() {
        this.onend?.();
      }
      abort() {}
    };
    window.simulatedSpeech = {
      starts: () => starts,
      observations,
      interim(text) {
        rec.onresult?.({ results: [{ isFinal: false, 0: { transcript: text } }] });
      },
      final(text) {
        const end = rec.onend;
        const result = rec.onresult;
        result?.({ results: [{ isFinal: true, 0: { transcript: text } }] });
        result?.({ results: [{ isFinal: true, 0: { transcript: text } }] });
        end?.();
        end?.();
      },
      stopWithFinalOnly(text) {
        rec.stop = () => {
          rec.onresult?.({ results: [{ isFinal: true, 0: { transcript: text } }] });
        };
      },
      late() {
        const result = rec.onresult;
        const end = rec.onend;
        window.dispatchEvent(new Event('pagehide'));
        result?.({ results: [{ isFinal: true, 0: { transcript: 'too late' } }] });
        end?.();
      },
      deny() {
        rec.onerror({ error: 'not-allowed' });
      },
    };
  });
}

async function checkDictation(page) {
  const input = page.locator('#ask');
  const mic = button(page, '开始语音输入');
  assert.equal(await page.evaluate(() => window.simulatedSpeech.starts()), 0);
  assert.equal(await page.locator('main textarea').count(), 1);
  assert.equal(await page.locator('main input[type=checkbox]').count(), 0);
  assert.doesNotMatch(
    await page.locator('body').innerText(),
    /研究草稿|核对文字|核对后|加入草稿|在浏览器中|电脑 Hub|主屏幕打开|设备环境/,
  );
  const [a, b, box] = await Promise.all([
    input.boundingBox(),
    mic.boundingBox(),
    page.locator('.question-bar').boundingBox(),
  ]);
  assert.ok(b.width >= 44 && b.height >= 44);
  assert.ok(a.x >= box.x && a.x + a.width <= box.x + box.width && a.y >= box.y);
  assert.ok(b.x >= box.x + box.width / 2 && b.x + b.width <= box.x + box.width);
  assert.ok(b.y >= a.y + a.height && b.y - a.y - a.height <= 14);
  assert.ok(
    b.y + b.height <= box.y + box.height && box.y + box.height <= page.viewportSize().height,
  );
  assert.equal(await mic.getAttribute('aria-controls'), 'ask');
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'light',
  );
  assert.equal(
    await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor),
    'rgb(255, 255, 255)',
  );
  for (const prompt of await page.locator('.prompts button').all())
    assert.ok((await prompt.boundingBox()).height >= 44);
  // Only the visual viewport shrinks on some keyboards. Simulate that separately
  // from a small device or a pinch gesture, on both sides of the pairing boundary.
  const before = await input.evaluate((field) => {
    field.focus();
    const vv = window.visualViewport;
    const resize = (height, scale) => {
      for (const [key, value] of Object.entries({ height, scale }))
        Object.defineProperty(vv, key, { value, configurable: true });
      vv.dispatchEvent(new Event('resize'));
      return document.querySelector('.question-bar').getBoundingClientRect().bottom;
    };
    try {
      const keyboard = resize(448, 1);
      const zoomed = resize(448, 1.5);
      return { keyboard, zoomed };
    } finally {
      delete vv.height;
      delete vv.scale;
      vv.dispatchEvent(new Event('resize'));
    }
  });
  assert.ok(before.keyboard <= 448 && before.keyboard > 350);
  assert.ok(before.zoomed > 448);
  await input.fill('原有文字');
  await mic.click();
  await button(page, '停止语音输入').waitFor();
  await page.evaluate(() => window.simulatedSpeech.interim('临时词'));
  await page.locator('.voice-fragment').getByText('临时词').waitFor();
  assert.equal(await page.locator('.voice-wave:visible').count(), 1);
  assert.equal(await page.locator('.round-send:visible').count(), 0);
  await capture(page, 'voice-in-progress');
  assert.equal(await input.inputValue(), '原有文字');
  await input.fill('苹果公司');
  await page.evaluate(() => window.simulatedSpeech.final('语音测试一二三'));
  await mic.waitFor();
  assert.equal(await input.inputValue(), '苹果公司\n语音测试一二三');
  await mic.click();
  await page.evaluate(() => window.simulatedSpeech.final('第二句'));
  await mic.waitFor();
  assert.equal(await input.inputValue(), '苹果公司\n语音测试一二三\n第二句');
  assert.equal(await input.isEditable(), true);
  assert.equal(await page.evaluate(() => window.simulatedSpeech.starts()), 2);
  const modes = await page.evaluate(() => window.simulatedSpeech.observations);
  assert.ok(modes.every((v) => v.language === 'zh-CN' && v.continuous === false));
  await width(page);
}
test(
  'published companion works in a repository subpath, uses a static worker and does not open any private API',
  { timeout: 90000 },
  async (t) => {
    const root = fresh(t);
    const { seen, target, files } = await startPublic(t);
    const b = await browser(t, root);
    const page = await b.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(13000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await simulatedVoice(page);
    await page.goto(target);
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.locator('#ask').waitFor();
    await capture(page, 'mobile-public');
    await button(page, '示例对话').click();
    await page.getByText('对话示例 · 非实时').waitFor();
    await page.getByText('198.57', { exact: true }).waitFor();
    await capture(page, 'mobile-sample');
    await page.getByText('查看示例计算').click();
    await page.locator('.sample-follow').click();
    await page.getByText('445.00 − 302.00 = 143.00 USD', { exact: true }).waitFor();
    await button(page, '退出示例').click();
    assert.equal(await page.locator('.example').count(), 0);
    assert.equal(await page.locator('#ask').inputValue(), '');
    await width(page);
    await checkDictation(page);
    await capture(page, 'mobile-voice');
    const input = page.locator('#ask');
    const original = await input.inputValue();
    await button(page, '开始语音输入').click();
    await page.evaluate(() => window.simulatedSpeech.stopWithFinalOnly('结束后补齐'));
    await button(page, '停止语音输入').click();
    await button(page, '开始语音输入').waitFor();
    const prior = await input.inputValue();
    assert.equal(prior, original + '\n结束后补齐');
    await button(page, '开始语音输入').click();
    await page.evaluate(() => window.simulatedSpeech.interim('不计入提问'));
    await button(page, '取消本次听写').click();
    assert.equal(await input.inputValue(), prior);
    assert.equal(await page.locator('.voice-fragment').count(), 0);
    await button(page, '开始语音输入').click();
    await page.evaluate(() => window.simulatedSpeech.deny());
    await page.getByRole('alert').filter({ hasText: /许可/ }).waitFor();
    assert.equal(await input.inputValue(), prior);
    await button(page, '开始语音输入').click();
    await page.evaluate(() => window.simulatedSpeech.late());
    assert.equal(await input.inputValue(), prior);
    await input.fill('');
    await button(page, '查财报').click();
    assert.match(await input.inputValue(), /苹果/);
    await button(page, '更多选项').click();
    await page.getByText('朗读这条消息', { exact: true }).click();
    assert.equal(await button(page, '开始朗读').isDisabled(), true);
    await button(page, '清空输入').click();
    await button(page, '关闭').click();
    assert.equal(await input.inputValue(), '');
    await button(page, '手机提醒').click();
    await page
      .getByRole('dialog')
      .getByText(/iOS 16.4/)
      .waitFor();
    await button(page, '关闭').click();
    await page.setViewportSize({ width: 320, height: 720 });
    await width(page);
    await capture(page, 'mobile-compact');
    await button(page, '更多选项').click();
    await page.getByRole('combobox', { name: 'Language' }).selectOption('en');
    await button(page, 'Close').click();
    await button(page, 'Financials').waitFor();
    await width(page);
    await page.context().setOffline(true);
    await page.reload();
    await page.locator('#ask').waitFor();
    assert.equal(await page.locator('#ask').inputValue(), '');
    await page.addInitScript(() => {
      window.SpeechRecognition = undefined;
      window.webkitSpeechRecognition = undefined;
    });
    await page.reload();
    await button(page, '开始语音输入').click();
    await page.getByText('请用键盘听写。').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'ask');
    assert.ok(
      seen.every(
        ([method, file]) => method === 'GET' && (file === undefined || Object.hasOwn(files, file)),
      ),
    );
    assert.ok(!seen.some(([, file]) => String(file).includes('phone/')));
    assert.deepEqual(errors, []);
  },
);
test(
  'paired phone at 390 px converses through Pi, receives filing sources and refreshed ledger; desktop can immediately revoke',
  { timeout: 150000 },
  async (t) => {
    const root = fresh(t);
    const b = await browser(t, root);
    const requests = [];
    const operations = [];
    const runtime = await makeStudy(root, requests, operations);
    const port = await freePort();
    const server = await startTradingServer({ runtime, port: 0, mobile: { origin, login, port } });
    t.after(() => server.close());
    const local = new URL(server.url);
    const desk = await b.newPage({ locale: 'zh-CN', viewport: { width: 1360, height: 940 } });
    const phone = await b.newPage({
      locale: 'zh-CN',
      serviceWorkers: 'block',
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    for (const p of [desk, phone]) {
      p.setDefaultTimeout(16000);
      p.on('pageerror', (e) => errors.push(e.name));
    }
    await desk
      .context()
      .route('**/*', (r) =>
        new URL(r.request().url()).origin === local.origin ? r.continue() : r.abort(),
      );
    // Synthetic Serve proxy, no DNS or VPN access. Only the isolated loopback listener can receive a request.
    await phone.context().route('**/*', async (r) => {
      const req = r.request();
      const url = new URL(req.url());
      if (url.origin !== origin) return r.abort();
      const headers = await req.allHeaders();
      const allowed = {};
      for (const name of ['cookie', 'x-trading-mobile', 'content-type', 'origin', 'sec-fetch-site'])
        if (headers[name]) allowed[name] = headers[name];
      const result = await privateHop(port, url.pathname, {
        headers: allowed,
        body: req.postDataBuffer(),
        method: req.method(),
      });
      const out = {};
      for (const [name, value] of Object.entries(result.headers)) {
        if (!['transfer-encoding', 'content-length', 'connection', 'keep-alive'].includes(name))
          out[name] = Array.isArray(value) ? value[0] : value;
      }
      return r.fulfill({ status: result.status, headers: out, body: result.body });
    });
    await desk.goto(local.href).catch(() => {
      throw Error('Could not start synthetic desk');
    });
    await desk.locator('#message').waitFor();
    await simulatedVoice(phone);
    await phone.goto(origin + '/');
    await button(phone, '申请连接我的工作台').click();
    const digits = await phone.locator('.digits').textContent();
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机与电脑配对', { exact: true }).click();
    await desk.getByLabel('手机显示的 8 位数字').fill(digits);
    await desk.getByLabel('允许研究对话和公开工具，按模型用量计费').check();
    await desk.getByLabel('允许手机查看当前范围的个人持股成本').check();
    await button(desk, '只连接这部手机').click();
    await desk.getByText('设备已配对', { exact: true }).waitFor();
    await phone.locator('#ask').waitFor();
    await checkDictation(phone);
    assert.equal(requests.length, 0);
    assert.deepEqual(operations, []);
    await phone.locator('#ask').fill(userQuestion);
    await button(phone, '发送给 DeepSeek').click();
    await phone
      .locator('.phone-output')
      .getByText(/年度报告/)
      .waitFor();
    const tool = phone.locator('.phone-answer details.tool-activity');
    await tool.locator('summary').getByText('获取市场资料', { exact: true }).waitFor();
    await tool.locator('summary').getByText('工具已完成', { exact: true }).waitFor();
    assert.equal(await tool.locator('code').isVisible(), false);
    await capture(phone, 'phone-report');
    await tool.locator('summary').click();
    assert.match(await tool.locator('li').innerText(), /工具已完成 · research_market/);
    await phone.getByText('查看依据与缺项').click();
    const sourceRows = await phone.locator('.phone-answer details[open] p').allTextContents();
    assert.ok(sourceRows.some((x) => x.includes('AAPL.filings') && x.includes('SYNTHETIC')));
    await phone.locator('.phone-answer table').getByText('30 USD', { exact: true }).waitFor();
    await width(phone);
    await capture(phone, 'phone-evidence');
    await phone.getByText('查看依据与缺项').click();
    await tool.locator('summary').click();
    await phone.locator('#ask').fill('继续讨论一个假设的成本例子');
    await button(phone, '发送给 DeepSeek').click();
    await phone
      .locator('.phone-output')
      .getByText(/194.60/)
      .waitFor();
    await width(phone);
    // No book yet. A pricing scenario must not manufacture a saved cost.
    await phone
      .locator('.cost-view')
      .getByText(/暂无已核对的记录/)
      .waitFor();
    assert.equal(await phone.locator('.stock-cost-card').count(), 0);
    await capture(phone, 'phone-research');
    // Leave while dictating. A late transcript must not leak back. After a fresh
    // check of the original grant, the typed question and previous replies return.
    const count = requests.length;
    await phone.locator('#ask').fill('保留输入');
    await button(phone, '开始语音输入').click();
    await phone.evaluate(() => window.simulatedSpeech.late());
    await phone.locator('#ask').waitFor({ state: 'detached' });
    assert.equal(await phone.locator('.phone-answer').count(), 0);
    await phone.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await phone.locator('#ask').waitFor();
    assert.equal(await phone.locator('#ask').inputValue(), '保留输入');
    assert.equal(await phone.locator('.phone-answer').count(), 2);
    assert.equal(await phone.evaluate(() => window.simulatedSpeech.starts()), 3);
    assert.equal(requests.length, count);
    assert.ok(await phone.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0));
    assert.deepEqual(operations, ['market.companyBrief']);
    await button(phone, '持股成本').click();
    const costs = phone.locator('.cost-view:visible');
    await openBook(desk, async (amount) => {
      await costs.getByText(amount, { exact: true }).waitFor();
    });
    await costs.getByText('198.57', { exact: true }).waitFor();
    await costs.getByText('累计净期权收入', { exact: true }).first().waitFor();
    await width(phone);
    await capture(phone, 'phone-cost');
    await button(phone, '对话').click();
    await phone
      .locator('.thread-scroll .stock-cost-card')
      .getByText('198.57', { exact: true })
      .waitFor();
    assert.equal(await phone.locator('.phone-answer').count(), 2);
    assert.equal(requests.length, count);
    const checkedCard = phone.locator('.thread-scroll .cost-view');
    await checkedCard.getByText('账本持股成本', { exact: true }).waitFor();
    const money = await checkedCard.getByText('198.57', { exact: true }).boundingBox();
    const dock = await phone.locator('.question-dock').boundingBox();
    assert.ok(money.y >= 0 && money.y + money.height <= dock.y);
    await capture(phone, 'phone-inline-cost');
    await button(phone, '持股成本').click();
    await button(phone, '暂时隐藏金额').click();
    assert.equal(await phone.locator('.cost-view:visible .stock-cost-card').count(), 0);
    await button(phone, '对话').click();
    await button(phone, '显示已授权金额').waitFor();
    assert.equal(await phone.locator('.stock-cost-card').count(), 0);
    await phone.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await phone.locator('#ask').waitFor({ state: 'detached' });
    await phone.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await button(phone, '显示已授权金额').waitFor();
    await button(phone, '持股成本').click();
    assert.equal(await phone.locator('.stock-cost-card').count(), 0);
    await button(phone, '显示已授权金额').click();
    await costs.getByText('198.57', { exact: true }).waitFor();
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机与电脑配对', { exact: true }).click();
    await button(desk, '撤销手机连接').click();
    await button(phone, '申请连接我的工作台').waitFor();
    assert.equal(await phone.locator('.stock-cost-card').count(), 0);
    assert.equal(await phone.locator('#ask').count(), 0);
    assert.equal(await phone.locator('.phone-answer').count(), 0);
    assert.ok(!JSON.stringify(requests).includes('private-ledger-test-ref'));
    assert.ok(!JSON.stringify(requests).includes('198.57'));
    assert.ok(JSON.stringify(requests.at(-1)).includes(userQuestion));
    assert.deepEqual(operations, ['market.companyBrief', 'broker.accounts']);
    assert.deepEqual(errors, []);
  },
);

test(
  'isolated alert rehearsal has one unread example, starts unpaired, and an encrypted fixture stops before confirmation',
  { timeout: 90000 },
  async (t) => {
    const root = fresh(t);
    const desk = await startAlertDemo();
    t.after(() => desk.close());
    const local = new URL(desk.url);
    const b = await browser(t, root);
    const page = await b.newPage({ locale: 'zh-CN', viewport: { width: 1330, height: 860 } });
    page.setDefaultTimeout(16000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.name));
    const sent = [];
    await page.context().route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== local.origin || url.pathname.endsWith('/send')) {
        sent.push('unexpected request');
        return r.abort();
      }
      return r.continue();
    });
    await page.goto(local.href).catch(() => {
      throw Error('Isolated inbox did not open');
    });
    await button(page.getByRole('navigation'), '收件箱').click();
    const title = page.getByText('iPhone 提醒 · 隔离测试', { exact: true });
    await title.waitFor();
    assert.equal(await title.count(), 1);
    await page.getByText(/活动收件箱 · 共 1 条/).waitFor();
    await page.getByText('手机提醒 · iPhone', { exact: true }).click();
    assert.equal(await button(page, '核对 iPhone 提醒').count(), 0);
    await capture(page, 'alert-demo');
    await button(page, '生成提醒配对码').click();
    const code = await page.getByLabel('电脑配对码', { exact: true }).inputValue();
    const fixture = {
      endpoint: 'https://web.push.apple.com/' + randomBytes(18).toString('base64url'),
      keys: {
        p256dh: createECDH('prime256v1').generateKeys().toString('base64url'),
        auth: randomBytes(16).toString('base64url'),
      },
    };
    const sealed = await sealSubscription(code, {
      endpoint: fixture.endpoint,
      options: { applicationServerKey: parseInvite(code).vapid.buffer },
      toJSON: () => fixture,
    });
    await page.getByLabel('从 iPhone 粘贴加密回执').fill(sealed);
    assert.equal(await button(page, '绑定这部 iPhone').isDisabled(), true);
    await page.getByLabel('我已核对这是我本人手机的回执').check();
    await button(page, '绑定这部 iPhone').click();
    await button(page, '核对 iPhone 提醒').click();
    const confirm = button(page, '仅发送这一次');
    await confirm.waitFor();
    assert.equal(await confirm.isDisabled(), true);
    assert.equal(
      await page
        .locator('body')
        .innerText()
        .then((text) => text.includes(fixture.endpoint)),
      false,
    );
    assert.deepEqual(sent, []);
    assert.deepEqual(errors, []);
  },
);

async function simulatedPush(page) {
  await page.addInitScript(() => {
    const define = (obj, key, value) =>
      Object.defineProperty(obj, key, { value, configurable: true });
    define(navigator, 'standalone', true);
    // Do not access the device notification service, clipboard or real PushManager.
    const fixture = {
      grants: 0,
      subscribeCalls: 0,
      subscription: null,
      remove: 0,
      allowed: false,
      delayed: false,
    };
    window.alertFixture = fixture;
    define(window, 'Notification', {
      permission: 'default',
      requestPermission: async () => {
        fixture.grants++;
        return fixture.allowed ? 'granted' : 'denied';
      },
    });
    const encode = (raw) =>
      btoa(String.fromCharCode(...new Uint8Array(raw)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
    const fake = {
      getSubscription: async () => {
        if (fixture.delayed)
          await new Promise((resolve) => {
            fixture.release = resolve;
          });
        return fixture.subscription;
      },
      subscribe: async (opts) => {
        if (!opts.userVisibleOnly || !opts.applicationServerKey) throw Error('no key');
        fixture.subscribeCalls++;
        const key = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, [
          'deriveBits',
        ]);
        const p256dh = encode(await crypto.subtle.exportKey('raw', key.publicKey));
        const auth = encode(crypto.getRandomValues(new Uint8Array(16)));
        const endpoint =
          'https://web.push.apple.com/' + encode(crypto.getRandomValues(new Uint8Array(20)));
        fixture.subscription = {
          endpoint,
          options: { applicationServerKey: opts.applicationServerKey },
          toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
          unsubscribe: async () => {
            fixture.remove++;
            fixture.subscription = null;
            return true;
          },
        };
        return fixture.subscription;
      },
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, 'pushManager', {
      get() {
        return fake;
      },
      configurable: true,
    });
  });
}

test(
  'two isolated browsers pair through Web Crypto, use a mock push provider only once, and ignore late disconnects',
  { timeout: 90000 },
  async (t) => {
    const external = [];
    // Intercept the SDK fetch before composition. No pass-through is available.
    t.mock.method(globalThis, 'fetch', async (target, options) => {
      external.push({
        apple: String(target).startsWith('https://web.push.apple.com/'),
        post: options.method === 'POST',
        encoding: options.headers.get('Content-Encoding'),
        ttl: options.headers.get('TTL'),
      });
      return new Response(null, { status: 201 });
    });
    const desk = await startAlertDemo();
    t.after(() => desk.close());
    const { target, seen } = await startPublic(t);
    const b = await browser(t, fresh(t));
    const both = [];
    for (const [url, w] of [
      [desk.url, 1280],
      [target, 390],
    ]) {
      const p = await b.newPage({ locale: 'zh-CN', viewport: { width: w, height: 844 } });
      p.setDefaultTimeout(9500);
      p.on('pageerror', (e) => external.push(e.name));
      await p
        .context()
        .route('**/*', (r) =>
          new URL(r.request().url()).origin === new URL(url).origin ? r.continue() : r.abort(),
        );
      if (w === 390) {
        await p.clock.install();
        await simulatedPush(p);
      }
      await p.goto(url).catch(() => {
        throw Error('Isolated fixture failed to open');
      });
      both.push(p);
    }
    const [page, phone] = both;
    await button(page.getByRole('navigation'), '收件箱').click();
    await page.getByText('手机提醒 · iPhone', { exact: true }).click();
    await button(page, '生成提醒配对码').click();
    const code = await page.getByLabel('电脑配对码', { exact: true }).inputValue();
    await button(phone, '手机提醒').click();
    const input = phone.getByLabel('电脑配对码', { exact: true });
    const subscribe = button(phone, '允许通知并生成加密回执');
    await input.fill('not-an-invite');
    await subscribe.click();
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await input.fill(code);
    await subscribe.click();
    await phone.getByText(/系统未允许通知/).waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 0);
    await phone.evaluate(() => {
      window.alertFixture.allowed = true;
    });
    await subscribe.click();
    const receipt = phone.getByRole('textbox', { name: '加密回执', exact: true });
    const sealed = await receipt.inputValue();
    assert.match(sealed, /^ta2\./);
    assert.doesNotMatch(sealed, /web\.push|endpoint|private/);
    assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 1);
    await page.getByLabel('从 iPhone 粘贴加密回执').fill(sealed);
    assert.equal(await button(page, '绑定这部 iPhone').isDisabled(), true);
    await page.getByLabel('我已核对这是我本人手机的回执').check();
    await button(page, '绑定这部 iPhone').click();
    await button(page, '核对 iPhone 提醒').click();
    const send = button(page, '仅发送这一次');
    assert.ok(await send.isDisabled());
    assert.deepEqual(external, []);
    await page.getByLabel('我已核对本人接收端，同意发送上方通用提示。').check();
    await send.click();
    await page.getByText('服务已受理，设备是否收到仍未知。').waitFor();
    assert.deepEqual(external, [{ apple: true, post: true, encoding: 'aes128gcm', ttl: '60' }]);
    assert.equal(await send.count(), 0);
    await button(page, '查看投递记录').first().click();
    assert.equal(external.length, 1);
    await phone.clock.fastForward(300001);
    await phone.getByText('请重新复制电脑配对码。').waitFor();
    assert.equal(await receipt.count(), 0, 'no locally expired reply');
    await phone.evaluate(() => {
      window.alertFixture.delayed = true;
    });
    await button(phone, '解除手机配对').click();
    await phone.waitForFunction(() => !!window.alertFixture.release);
    await phone.evaluate(() => {
      const f = window.alertFixture;
      window.dispatchEvent(new Event('pagehide'));
      f.delayed = false;
      f.release();
    });
    await phone.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
    assert.equal(
      await phone.evaluate(() => window.alertFixture.remove),
      0,
      'a stale lookup must not initiate a disconnect',
    );
    await button(phone, '解除手机配对').click();
    await phone.getByText('已取消本机订阅。').waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.remove), 1);
    await button(page, '解除提醒配对').click();
    await button(page, '生成提醒配对码').waitFor();
    assert.ok(seen.every(([method, file]) => method === 'GET' && !file.includes('api')));
    assert.equal(external.length, 1);
  },
);
