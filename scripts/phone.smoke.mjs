import { phoneHistoryTests } from './phone-history.mjs';
import { shortCode } from '../apps/web/src/shared/phone-code.ts';
import test from 'node:test';
import { startAlertDemo } from './phone-alert-demo.mjs';
import { receiptOrigin } from '../packages/contracts/src/receipt-box.ts';
import { createHash, createECDH, randomBytes } from 'node:crypto';
import { sealSubscription, parseInvite } from '../apps/web/src/mobile/pairing.ts';
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { chromium, webkit } from 'playwright-core';
import { testPhoneOrigin } from './phone-test-tls.mjs';
import { freePort, privateHop, login, origin } from './phone-fixture.mjs';
import { startTradingServer } from '../apps/api/server.js';
import { makeStudy, openBook, userQuestion, button, width, field, fill } from './study-fixture.mjs';

async function browser(t, root) {
  const executablePath =
    process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const b =
    process.env.TRADING_TEST_WEBKIT === '1'
      ? await webkit.launch({ env: { HOME: root, TMPDIR: root, PATH: process.env.PATH } })
      : await chromium.launch({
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

async function startPublic(t, asset = (_name, body) => body) {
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
    res.end(asset(file, readFileSync(join('dist/mobile', file))));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  t.after(() => server.close());
  const target = 'http://127.0.0.1:' + server.address().port + '/trading-agent/';
  return { target, seen, files };
}
phoneHistoryTests({ browser, fresh, startPublic, capture, width });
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
    await button(page, '配对设置').click();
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
async function checkPhoneCost(view, actual, offset, net) {
  // A hypothetical answer can contain the very same price. Read only the ledger's own fields.
  const card = view.getByRole('article', { name: 'AAPL 的每股成本' });
  const amounts = card.locator('.unit-cost');
  await amounts.getByText(actual, { exact: true }).waitFor();
  assert.deepEqual(await amounts.locator('dd').allInnerTexts(), ['200.00', actual, offset, net]);
  await card.getByText('个人账本 · 已授权手机', { exact: true }).waitFor();
  await view.locator('time[datetime]').waitFor();
}

async function recordClosingReceipt(desk, phone, card) {
  await button(desk.getByRole('navigation'), '持仓简报').click();
  await button(desk, '管理持股和期权收支').click();
  const details = desk.locator('#stock-ledger .long-options');
  await details.locator('summary').click();
  await details.getByRole('checkbox').check();
  await field(details, 'longSide').selectOption('SELL_CLOSE');
  await fill(details, {
    longContract: 'private-contract-test',
    longDate: '2025-01-05',
    longContracts: '2',
    longTotal: '400',
    longFees: '3',
    longEvent: 'long-close-test-id',
    longSource: 'private-close-test-ref',
  });
  await button(details, '预览期权收支').click();
  await details.getByText(/397\.00.*143\.00 → 540\.00/).waitFor();
  assert.equal(await field(details, 'longReconfirm').isChecked(), false);
  for (const name of ['longActual', 'longReviewed']) await field(details, name).check();
  await button(details, '确认记录期权收支').click();
  await button(desk, '确认新账本版本的归属').waitFor();

  // Stay in the same phone conversation throughout both automatic refreshes.
  await card.getByText('账本已更新，请重新核对账户归属。', { exact: true }).waitFor();
  assert.equal(await card.locator('.unit-cost, .cash-details').count(), 0);
  await capture(phone, 'phone-review-required');
  await desk.getByRole('checkbox', { name: /我已核对这一版本账本/ }).check();
  await button(desk, '确认新账本版本的归属').click();
  await desk.locator('.stock-cost-panel .unit-cost').getByText('194.60', { exact: true }).waitFor();
  await checkPhoneCost(card, '194.60', '5.40', '540.00');
  await card.getByText(/最近期权记录 2025-01-05/).waitFor();
  await capture(phone, 'phone-inline-updated');
}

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
    const loopback =
      process.env.TRADING_TEST_WEBKIT === '1' || process.env.TRADING_TEST_HTTPS === '1';
    const phone = await b.newPage({
      locale: 'zh-CN',
      serviceWorkers: 'block',
      ignoreHTTPSErrors: loopback,
      viewport: { width: 390, height: 844 },
    });
    const errors = [];
    const address = loopback
      ? await testPhoneOrigin(
          t,
          root,
          port,
          [
            '/phone/state',
            '/phone/request',
            '/phone/ask',
            '/phone/result',
            '/phone/costs',
            '/phone/disconnect',
          ],
          [],
          errors,
        )
      : origin;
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
      if (url.origin !== address) return r.abort();
      if (loopback) return r.continue();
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
    await phone.goto(address + '/');
    await button(phone, '申请连接我的工作台').click();
    const digits = await phone.locator('.digits').textContent();
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机与电脑配对', { exact: true }).click();
    await desk.getByLabel('手机显示的 8 位数字').fill(digits);
    await desk.getByLabel('允许研究对话和公开工具，按模型用量计费').check();
    await desk.getByLabel('可提问次数').fill('3');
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
    // Losing the first result on a mobile network may only retry the read, never the paid request.
    const questions = [];
    const lookups = [];
    phone.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (path === '/phone/ask') questions.push(req.postDataJSON().requestId);
      if (path === '/phone/result') lookups.push(req.postDataJSON().requestId);
    });
    await phone.route('**/phone/result', (route) => route.abort(), { times: 1 });
    await phone.locator('#ask').fill('继续讨论一个假设的成本例子');
    await button(phone, '发送给 DeepSeek').click();
    await button(phone, '查回本轮').waitFor();
    assert.ok(await button(phone, '发送给 DeepSeek').isDisabled());
    await button(phone, '查回本轮').click();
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
    assert.equal(count, 4);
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
      if (amount === '195.55') {
        await checkPhoneCost(costs, amount, '4.45', '445.00');
        await capture(phone, 'phone-cost-opening');
      } else await checkPhoneCost(costs, amount, '1.43', '143.00');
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
    await recordClosingReceipt(desk, phone, checkedCard);
    await button(phone, '持股成本').click();
    await checkPhoneCost(costs, '194.60', '5.40', '540.00');
    await capture(phone, 'phone-cost-updated');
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
    await checkPhoneCost(costs, '194.60', '5.40', '540.00');
    assert.equal(questions.length, 1);
    assert.ok(lookups.length >= 2);
    assert.deepEqual([...new Set(lookups)], questions);
    assert.equal(requests.length, count);

    // Send one real follow-up to the scripted model while the private card is visible.
    // Prior research belongs in its context. Ledger amounts and references stay on the device.
    await button(phone, '对话').click();
    await checkPhoneCost(checkedCard, '194.60', '5.40', '540.00');
    await phone.locator('#ask').fill('上个问题是什么？');
    await button(phone, '发送给 DeepSeek').click();
    await phone.getByText('上一个问题是每股成本，这是合成讨论。', { exact: true }).waitFor();
    await phone.getByText('提问次数已用完', { exact: true }).waitFor();
    await phone.locator('#ask').fill('未发送的问题');
    assert.ok(await button(phone, '发送给 DeepSeek').isDisabled());
    await button(phone, '持股成本').click();
    await checkPhoneCost(costs, '194.60', '5.40', '540.00');
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机与电脑配对', { exact: true }).click();
    await button(desk, '撤销手机连接').click();
    await button(phone, '申请连接我的工作台').waitFor();
    assert.equal(await phone.locator('.stock-cost-card').count(), 0);
    assert.equal(await phone.locator('#ask').count(), 0);
    assert.equal(await phone.locator('.phone-answer').count(), 0);
    assert.equal(await phone.locator('.cost-view, .phone-question').count(), 0);
    assert.equal(questions.length, 2);
    assert.deepEqual([...new Set(lookups)], questions);
    assert.equal(requests.length, count + 1);
    for (const marker of ['private-', 'long-close-test-id', 'PERSONAL-USD', '195.55', '198.57']) {
      assert.ok(!JSON.stringify(requests).includes(marker), marker);
    }
    assert.ok(JSON.stringify(requests.at(-1)).includes(userQuestion));
    assert.deepEqual(operations, ['market.companyBrief', 'broker.accounts', 'broker.accounts']);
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
    let checks = 0;
    let previews = 0;
    let enrollments = 0;
    let failCheck = false;
    let invites = 0;
    await page.context().route('**/*', async (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== local.origin || url.pathname.endsWith('/send')) {
        sent.push('unexpected request');
        return r.abort();
      }
      if (url.pathname === '/api/human/iphone-alerts') {
        checks++;
        if (failCheck) return r.abort();
      }
      if (url.pathname.endsWith('/iphone-alerts/invite')) invites++;
      if (url.pathname.endsWith('/iphone-alerts/preview')) previews++;
      if (url.pathname.endsWith('/iphone-alerts/enroll')) {
        enrollments++;
        // The server has bound this synthetic phone. Lose only its reply to the browser.
        const res = await r.fetch();
        assert.equal(res.status(), 200);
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
    const review = button(page, '核对 iPhone 提醒');
    const example = page.locator('article').filter({ has: title });
    await button(example, '查看投递记录').waitFor();
    assert.equal(await review.count(), 1, 'unread example must always expose the iPhone action');
    await example.getByText('未配对', { exact: true }).waitFor();
    const shot = async (name) => {
      if (process.env.TRADING_TEST_REPORTS !== '1') return;
      const dir = join(tmpdir(), 'phone-reports');
      mkdirSync(dir, { recursive: true });
      await example.screenshot({ path: join(dir, 'iphone-' + name + '.png') });
    };
    await shot('off');
    failCheck = true;
    await review.click();
    await example.getByText('配对状态未知', { exact: true }).waitFor();
    await page.getByText('暂时无法读取配对状态，请重新检查。').waitFor();
    assert.equal(await button(page, '生成提醒配对码').count(), 0);
    assert.equal(invites + previews + enrollments, 0);
    failCheck = false;
    await button(page, '重新检查配对').click();
    await button(page, '生成提醒配对码').waitFor();
    assert.ok(checks >= 3);
    assert.equal(invites + previews + enrollments, 0);
    assert.equal(await button(page, '仅发送这一次').count(), 0);
    assert.equal(await button(page, '绑定这部 iPhone').count(), 0);
    await capture(page, 'alert-demo');
    await button(page, '生成提醒配对码').click();
    const code = await copyPair(page, '电脑配对码', '复制配对数据');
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
    await example.getByText('等待回执', { exact: true }).waitFor();
    await pastePair(page, '手机回执码', sealed);
    await example.getByText('待确认绑定', { exact: true }).waitFor();
    await review.click();
    assert.equal(previews + enrollments, 0);
    assert.equal(await button(page, '绑定这部 iPhone').isDisabled(), true);
    await page.getByLabel('我已核对这是我本人手机的回执').check();
    await button(page, '绑定这部 iPhone').click();
    await button(page, '前往核对提醒').click();
    assert.equal(invites, 1);
    assert.equal(enrollments, 1);
    assert.equal(previews, 0);
    assert.equal(await review.evaluate((b) => document.activeElement === b), true);
    assert.equal(await button(page, '仅发送这一次').count(), 0);
    await page.reload();
    await button(page.getByRole('navigation'), '收件箱').click();
    await example.getByText('已配对', { exact: true }).waitFor();
    await shot('paired');
    assert.equal(await button(page, '仅发送这一次').count(), 0);
    assert.equal(enrollments, 1);
    assert.equal(previews, 0);
    await review.click();
    const confirm = button(page, '仅发送这一次');
    await confirm.waitFor();
    assert.equal(previews, 1);
    assert.equal(await confirm.isDisabled(), true);
    await shot('review');
    await button(page, '关闭核对').click();
    await button(page, '隐藏通知内容').click();
    assert.equal(await review.count(), 0);
    await button(page, '显示通知内容').click();
    await review.waitFor();
    await button(page, '标记已读').click();
    await example.getByText(/^已读 ·/).waitFor();
    assert.equal(await review.count(), 0);
    assert.equal(previews, 1);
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

async function copyPair(page, label, action) {
  await page.evaluate(() => {
    window.fixtureTransfer = null;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value) => {
          window.fixtureTransfer = value;
        },
      },
    });
  });
  const result = page.getByLabel(label, { exact: true });
  await result.waitFor();
  const number = await result.textContent();
  assert.match(number, /^\d{4} \d{4} \d{4}$/);
  await button(page, action).click();
  const copied = await page.evaluate(() => window.fixtureTransfer);
  assert.equal(typeof copied, 'string');
  const packet = copied.startsWith('https://')
    ? new URL(copied).hash.split('.').slice(2).join('.')
    : copied;
  assert.equal(number.replaceAll(' ', ''), await shortCode(packet));
  assert.equal(
    await page.evaluate(
      (value) =>
        document.body.innerText.includes(value) ||
        Array.from(document.querySelectorAll('input,textarea')).some((el) =>
          el.value.includes(value),
        ),
      packet,
    ),
    false,
  );
  return packet;
}
async function pastePair(page, label, packet) {
  const input = page.getByRole('textbox', { name: label, exact: true });
  await input.evaluate((elem, value) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', value);
    elem.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    );
  }, packet);
  const code = /^[5-9]\d{11}$/.test(packet) ? packet : await shortCode(packet);
  await page.waitForFunction(
    ({ label, code }) =>
      Array.from(document.querySelectorAll('input')).some(
        (e) => e.getAttribute('aria-label') === label && e.value === code,
      ),
    { label, code },
  );
  assert.equal(await input.inputValue(), code);
}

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
    const code = await copyPair(page, '电脑配对码', '复制配对数据');
    await button(phone, '手机提醒').click();
    await button(phone, '配对设置').click();
    const input = phone.getByLabel('电脑配对码', { exact: true });
    const subscribe = button(phone, '允许通知并生成回执');
    await input.fill('not-an-invite');
    assert.equal(await subscribe.isDisabled(), true);
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await input.fill(await shortCode(code));
    assert.equal(await subscribe.isDisabled(), true);
    await phone.getByText('请扫码或粘贴配对数据。').waitFor();
    await pastePair(phone, '电脑配对码', code);
    await subscribe.click();
    await phone.getByText(/系统未允许通知/).waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 0);
    await phone.evaluate(() => {
      window.alertFixture.allowed = true;
    });
    await subscribe.click();
    const receipt = phone.getByLabel('扫码核对码', { exact: true });
    const sealed = await readSymbol(phone, phone.getByRole('img', { name: '手机回执二维码' }));
    assert.equal((await receipt.innerText()).replaceAll(' ', ''), await shortCode(sealed));
    await button(phone, '收起二维码').click();
    assert.equal(await button(phone, '复制回执数据').count(), 0);
    assert.equal(await button(phone, '复制 12 位回执码').count(), 0);
    assert.match(sealed, /^ta2\./);
    assert.doesNotMatch(sealed, /web\.push|endpoint|private/);
    assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 1);
    await pastePair(page, '手机回执码', sealed);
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
    await phone.getByText('配对已过期，请重新生成。').waitFor();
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

test(
  'the public iPhone entry stays separate from private pairing, alerts and account data',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const demo = await startAlertDemo();
    t.after(() => demo.close());
    const local = new URL(demo.url);
    const b = await browser(t, root);
    const page = await b.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 860 } });
    page.setDefaultTimeout(6500);
    const unexpected = [];
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await page.context().route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (
        u.origin !== local.origin ||
        /\/iphone-alerts\/(invite|enroll|disconnect)$|\/send$/.test(u.pathname)
      ) {
        unexpected.push('Unexpected entry effect');
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(local.href).catch(() => {
      throw Error('Isolated workbench did not open');
    });
    await button(page.getByRole('navigation'), '收件箱').click();
    const section = page.getByText('手机提醒 · iPhone', { exact: true });
    await section.click();
    const toggle = button(page, '在 iPhone 上打开');
    await toggle.waitFor();
    const symbol = page.getByRole('img', { name: '公开手机版二维码' });
    assert.equal(await symbol.count(), 0);
    await toggle.focus();
    await toggle.press('Enter');
    await symbol.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.getByText(/添加到主屏幕/).waitFor();
    const address = 'https://leon1689.github.io/trading-agent/';
    const link = page.getByRole('link', { name: address, exact: true });
    assert.equal(await link.getAttribute('href'), address);
    assert.match(await link.getAttribute('rel'), /noreferrer/);
    assert.equal(await page.getByLabel('电脑配对码', { exact: true }).count(), 0);
    assert.equal(await button(page, '仅发送这一次').count(), 0);
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 850 });
      const box = await symbol.boundingBox();
      assert.ok(
        box &&
          box.width === box.height &&
          box.width >= 140 &&
          box.x >= 0 &&
          box.x + box.width <= width,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        true,
      );
      if (process.env.TRADING_TEST_REPORTS === '1') {
        const dir = join(tmpdir(), 'phone-reports');
        mkdirSync(dir, { recursive: true });
        await symbol.screenshot({ path: join(dir, 'qr-' + width + '.png') });
        await page
          .locator('.phone-install')
          .screenshot({ path: join(dir, 'entry-' + width + '.png') });
      }
    }
    await toggle.click();
    assert.equal(await symbol.count(), 0);
    await toggle.click();
    await symbol.waitFor();
    await section.click();
    await toggle.waitFor({ state: 'detached' });
    await section.click();
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await symbol.count(), 0);
    await button(page, '生成提醒配对码').waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
  },
);

test(
  'two typed 12-digit codes pair an alert over the private listener without granting research or sending',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const port = await freePort();
    const server = await startTradingServer({
      home: join(root, 'desk'),
      config: {
        pi: { enabled: false },
        providers: {},
        scheduler: { enabled: false },
        execution: { mode: 'READ_ONLY' },
      },
      port: 0,
      mobile: { origin, login, port },
    });
    t.after(() => server.close());
    const b = await browser(t, root);
    const desk = await b.newPage({ locale: 'zh-CN', viewport: { width: 1360, height: 890 } });
    const loopback =
      process.env.TRADING_TEST_WEBKIT === '1' || process.env.TRADING_TEST_HTTPS === '1';
    const phone = await b.newPage({
      ignoreHTTPSErrors: loopback,
      serviceWorkers: 'block',
      locale: 'zh-CN',
      viewport: { width: 390, height: 844 },
    });
    const unexpected = [];
    const sent = [];
    const errors = [];
    for (const page of [desk, phone]) {
      page.setDefaultTimeout(8500);
      page.on('pageerror', (e) => errors.push(e.name));
    }
    const base = new URL(server.url).origin;
    await desk.context().route('**/*', (r) => {
      const req = r.request();
      const u = new URL(req.url());
      if (u.origin !== base || u.pathname.endsWith('/send')) {
        unexpected.push('external or send');
        return r.abort();
      }
      if (u.pathname.endsWith('/iphone-alerts/enroll')) {
        const { code, consent, reply } = req.postDataJSON();
        sent.push(/^[5-9]\d{11}$/.test(code) && !reply && consent === 'MY_PERSONAL_IPHONE');
      }
      return r.continue();
    });
    const allowed = ['/phone/state', '/phone/alerts/invite', '/phone/alerts/receipt'];
    const posts = [];
    const address = loopback
      ? await testPhoneOrigin(t, root, port, allowed, posts, unexpected)
      : origin;
    await phone.context().route('**/*', async (r) => {
      const req = r.request();
      const url = new URL(req.url());
      if (url.origin !== address || (req.method() === 'POST' && !allowed.includes(url.pathname))) {
        unexpected.push('unexpected phone call');
        return r.abort();
      }
      if (loopback) return r.continue();
      if (req.method() === 'POST') posts.push(url.pathname);
      const headers = await req.allHeaders();
      const keep = {};
      for (const key of ['cookie', 'origin', 'sec-fetch-site', 'x-trading-mobile', 'content-type'])
        if (headers[key]) keep[key] = headers[key];
      const result = await privateHop(port, url.pathname, {
        headers: keep,
        body: req.postDataBuffer(),
        method: req.method(),
      });
      const out = {};
      for (const [k, v] of Object.entries(result.headers))
        if (!['transfer-encoding', 'content-length', 'connection', 'keep-alive'].includes(k))
          out[k] = Array.isArray(v) ? v[0] : v;
      await r.fulfill({ status: result.status, headers: out, body: result.body });
    });
    await simulatedPush(phone);
    await phone.addInitScript(() => {
      const fake = Object.create(ServiceWorkerRegistration.prototype);
      Object.defineProperties(fake, {
        scope: { value: location.origin + '/' },
        active: { value: { scriptURL: location.origin + '/mobile-worker.js' } },
      });
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: Object.assign(new EventTarget(), {
          register: async () => fake,
          ready: Promise.resolve(fake),
        }),
      });
    });
    for (const page of [desk, phone])
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async (value) => {
              window.codeFixture = value;
            },
          },
          configurable: true,
        });
      });
    await fakeCamera(desk);
    await desk.goto(server.url).catch(() => {
      throw Error('Synthetic desk unavailable');
    });
    await phone.goto(address + '/');
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机提醒 · iPhone', { exact: true }).click();
    await button(desk, '生成提醒配对码').click();
    const fromDesk = desk.getByLabel('电脑配对码', { exact: true });
    await fromDesk.waitFor();
    const digits = await fromDesk.innerText();
    const matrix = desk.getByRole('img', { name: '电脑配对二维码' });
    const link = new URL(await readSymbol(desk, matrix));
    assert.equal(link.origin, origin);
    assert.equal(link.pathname, '/');
    assert.equal(link.search, '');
    assert.match(link.hash, /^#pair=[0-4]\d{11}\.\d{13}$/);
    assert.equal(link.hash.slice(6, 18), digits.replaceAll(' ', ''));
    await button(desk, '改用公开版二维码').click();
    const offline = new URL(await readSymbol(desk, matrix));
    assert.equal(offline.origin, 'https://leon1689.github.io');
    assert.equal(offline.hash.slice(1, 13), digits.replaceAll(' ', ''));
    assert.equal(offline.href.includes('ts.net'), false);
    await button(desk, '改用私人版二维码').click();
    assert.equal(await readSymbol(desk, matrix), link.href);
    await phone.goto(address + '/' + link.hash);
    const initial = phone.getByRole('textbox', { name: '电脑配对码' });
    await initial.waitFor();
    assert.equal(await initial.inputValue(), digits.replaceAll(' ', ''));
    assert.equal(phone.url(), address + '/');
    assert.equal(
      posts.some((p) => p.startsWith('/phone/alerts/')),
      false,
    );
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await button(phone, '关闭').click();
    await button(desk, '复制短码').click();
    assert.equal(await desk.evaluate(() => window.codeFixture), digits.replaceAll(' ', ''));
    assert.match(digits, /^[0-4]\d{3} \d{4} \d{4}$/);
    await button(phone, '手机提醒').click();
    await phone.getByRole('dialog', { name: '通知中心' }).waitFor();
    await phone.getByText('暂无通知', { exact: true }).waitFor();
    assert.equal(
      posts.some((p) => p.startsWith('/phone/alerts/')),
      false,
    );
    await button(phone, '配对设置').click();
    const input = phone.getByRole('textbox', { name: '电脑配对码' });
    const check = button(phone, '核对电脑码');
    await input.fill('9847 6352 8912');
    assert.equal(await check.isDisabled(), true);
    await input.fill(digits);
    await check.click();
    await button(phone, '允许通知并生成回执').waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await phone.evaluate(() => {
      const fixture = window.alertFixture;
      fixture.allowed = true;
      fixture.subscription = {
        options: { applicationServerKey: new ArrayBuffer(65) },
        unsubscribe: async () => {
          fixture.remove++;
          fixture.subscription = null;
          return true;
        },
      };
    });
    await button(phone, '允许通知并生成回执').click();
    await phone.getByText('手机保留了另一组配对，请先解除旧配对。').waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.remove), 0);
    await button(phone, '解除手机配对').click();
    await phone.getByText('已取消本机订阅。').waitFor();
    assert.equal(await phone.evaluate(() => window.alertFixture.remove), 1);
    await button(phone, '允许通知并生成回执').click();
    const fromPhone = phone.getByLabel('手机回执码', { exact: true });
    await fromPhone.waitFor();
    const received = await fromPhone.innerText();
    await button(phone, '收起二维码').click();
    await button(phone, '复制 12 位回执码').click();
    assert.equal(await phone.evaluate(() => window.codeFixture), received.replaceAll(' ', ''));
    await button(phone, '显示二维码').click();
    assert.match(received, /^[5-9]\d{3} \d{4} \d{4}$/);
    assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 1);
    assert.deepEqual(
      posts.filter((p) => p !== '/phone/state'),
      allowed.slice(1),
    );
    assert.equal(await phone.getByRole('textbox', { name: '加密回执' }).count(), 0);
    const field = desk.getByRole('textbox', { name: '手机回执码' });
    const approve = desk.getByLabel('我已核对这是我本人手机的回执');
    const replySymbol = phone.getByRole('img', { name: '手机回执二维码' });
    assert.equal(await readSymbol(phone, replySymbol), received.replaceAll(' ', ''));
    await feedSymbol(desk, replySymbol);
    await button(desk, '扫码').click();
    await desk.getByText('回执码已匹配，请确认是你的手机。').waitFor();
    assert.equal(await field.inputValue(), received.replaceAll(' ', ''));
    assert.equal(await approve.isChecked(), false);
    await approve.check();
    await field.fill(digits);
    assert.equal(await approve.isChecked(), false);
    assert.equal(await approve.isDisabled(), true);
    await field.fill(received.replaceAll(' ', ''));
    const enroll = button(desk, '绑定这部 iPhone');
    assert.equal(await enroll.isDisabled(), true);
    assert.deepEqual(sent, []);
    if (process.env.TRADING_TEST_REPORTS === '1') {
      const dir = join(tmpdir(), 'phone-reports');
      mkdirSync(dir, { recursive: true });
      await phone.getByRole('dialog').screenshot({ path: join(dir, 'mobile-receipt.png') });
      await desk
        .locator('details.mobile-access[open]')
        .first()
        .screenshot({ path: join(dir, 'desk-code.png') });
    }
    await approve.check();
    await enroll.click();
    await desk.getByText('手机提醒已配对，请在未读通知下逐条核对。').waitFor();
    assert.deepEqual(sent, [true]);
    await button(phone, '关闭').click();
    await button(phone, '申请连接我的工作台').waitFor();
    await button(desk, '解除提醒配对').click();
    await button(desk, '生成提醒配对码').waitFor();
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
  },
);

async function fakeCamera(page) {
  await page.addInitScript(() => {
    const camera = { starts: 0, ended: 0, hadAudio: false, late: false, image: null, deny: false };
    window.testScanner = camera;
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async (opts) => {
          camera.starts++;
          if (opts.audio !== false) camera.hadAudio = true;
          if (camera.deny) throw Error('denied');
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          canvas.width = 720;
          canvas.height = 720;
          const stream = canvas.captureStream(12);
          const [track] = stream.getVideoTracks();
          const tick = setInterval(() => {
            ctx.fillStyle = 'white';
            ctx.fillRect(0, 0, 720, 720);
            if (camera.image) ctx.drawImage(camera.image, 20, 20, 680, 680);
          }, 50);
          const end = track.stop.bind(track);
          track.stop = () => {
            camera.ended++;
            clearInterval(tick);
            end();
          };
          if (camera.late)
            await new Promise((resolve) => {
              camera.release = resolve;
            });
          return stream;
        },
      },
    });
  });
}
async function readSymbol(desk, qr) {
  const { default: decode } = await import('qr/decode.js');
  const shot = await qr.screenshot();
  const raster = await desk.evaluate(async (data) => {
    const bitmap = await createImageBitmap(
      new Blob([Uint8Array.from(data)], { type: 'image/png' }),
    );
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return {
      width: c.width,
      height: c.height,
      data: Array.from(ctx.getImageData(0, 0, c.width, c.height).data),
    };
  }, Array.from(shot));
  return decode({ ...raster, data: Uint8ClampedArray.from(raster.data) });
}
async function feedSymbol(page, svg) {
  const bytes = await svg.screenshot();
  await page.evaluate(async (data) => {
    window.testScanner.image = await createImageBitmap(
      new Blob([Uint8Array.from(data)], { type: 'image/png' }),
    );
  }, Array.from(bytes));
}
test(
  'public encrypted QR exchange decodes both rendered symbols, keeps all data local and stops every camera track',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const demo = await startAlertDemo();
    t.after(() => demo.close());
    const b = await browser(t, root);
    const { target, seen } = await startPublic(t);
    const errors = [];
    const [desk, phone] = await Promise.all(
      [1280, 320].map((width) =>
        b.newPage({ locale: 'zh-CN', viewport: { width, height: 840 }, deviceScaleFactor: 2 }),
      ),
    );
    for (const [p, url] of [
      [desk, demo.url],
      [phone, target],
    ]) {
      p.setDefaultTimeout(10000);
      p.on('pageerror', (e) => errors.push(e.name));
      await fakeCamera(p);
      if (p === phone) await simulatedPush(p);
      await p.context().route('**/*', (r) => {
        const u = new URL(r.request().url());
        if (
          u.origin !== new URL(url).origin ||
          u.pathname.endsWith('/send') ||
          u.pathname.endsWith('/enroll')
        ) {
          errors.push('forbidden transfer');
          return r.abort();
        }
        return r.continue();
      });
      await p.goto(url).catch(() => {
        throw Error('Cannot open local test');
      });
    }
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机提醒 · iPhone', { exact: true }).click();
    await button(desk, '生成提醒配对码').click();
    await button(desk, '收起二维码').click();
    assert.equal(await desk.getByRole('img', { name: '电脑配对二维码' }).count(), 0);
    await button(desk, '显示二维码').click();
    await button(phone, '手机提醒').click();
    await button(phone, '配对设置').click();
    await button(phone, '扫码').waitFor();
    assert.equal(await phone.evaluate(() => window.testScanner.starts), 0);
    await phone.evaluate(() => {
      window.testScanner.deny = true;
    });
    await button(phone, '扫码').click();
    await phone.getByText('未能扫码。请重试或粘贴。').waitFor();
    await phone.evaluate(() => {
      window.testScanner.deny = false;
      window.testScanner.late = true;
    });
    await button(phone, '扫码').click();
    await phone.waitForFunction(() => !!window.testScanner.release);
    await button(phone, '停止扫码').click();
    await phone.evaluate(() => {
      window.testScanner.release();
      window.testScanner.late = false;
    });
    await phone.waitForFunction(() => window.testScanner.ended === 1);
    await feedSymbol(phone, desk.getByRole('img', { name: '电脑配对二维码' }));
    await button(phone, '扫码').click();
    await phone.getByText('请核对两边显示的数字。').waitFor();
    const input = phone.getByRole('textbox', { name: '电脑配对码' });
    assert.equal(
      await input.inputValue(),
      (await desk.getByLabel('电脑配对码').innerText()).replaceAll(' ', ''),
    );
    assert.equal(await phone.evaluate(() => window.testScanner.ended), 2);
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await phone.evaluate(() => {
      window.alertFixture.allowed = true;
    });
    await button(phone, '允许通知并生成回执').click();
    await button(phone, '收起二维码').waitFor();
    await feedSymbol(desk, phone.getByRole('img', { name: '手机回执二维码' }));
    await width(phone);
    await button(desk, '扫码').click();
    await desk.getByText('请核对两边显示的数字。').waitFor();
    assert.equal(
      await desk.getByRole('textbox', { name: '手机回执码' }).inputValue(),
      (await phone.getByLabel('扫码核对码').innerText()).replaceAll(' ', ''),
    );
    assert.equal(await button(desk, '绑定这部 iPhone').isDisabled(), true);
    assert.equal(await desk.evaluate(() => window.testScanner.ended), 1);
    await desk.evaluate(() => {
      window.testScanner.image = null;
    });
    await button(desk, '扫码').click();
    await desk.waitForFunction(() => document.querySelector('video')?.srcObject);
    assert.equal(await desk.getByLabel('我已核对这是我本人手机的回执').isDisabled(), true);
    await desk.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await desk.waitForFunction(() => window.testScanner.ended === 2);
    for (const p of [desk, phone])
      assert.equal(await p.evaluate(() => window.testScanner.hadAudio), false);
    assert.ok(seen.every(([method, file]) => method === 'GET' && !file.includes('api')));
    assert.deepEqual(errors, []);
  },
);

test(
  'private entry is local and temporary, encodes only the device HTTPS origin and retires on a request',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const port = await freePort();
    const server = await startTradingServer({
      home: join(root, 'desk'),
      config: {
        pi: { enabled: false },
        providers: {},
        scheduler: { enabled: false },
        execution: { mode: 'READ_ONLY' },
      },
      port: 0,
      mobile: { origin, login, port },
    });
    t.after(() => server.close());
    const b = await browser(t, root);
    const desk = await b.newPage({
      locale: 'zh-CN',
      viewport: { width: 1280, height: 860 },
      serviceWorkers: 'block',
    });
    desk.setDefaultTimeout(7000);
    const base = new URL(server.url).origin;
    const errors = [];
    let unreachable = false;
    desk.on('pageerror', (e) => errors.push(e.name));
    await desk.context().route('**/*', (r) => {
      const req = r.request();
      const u = new URL(req.url());
      if (u.origin !== base || (req.method() !== 'GET' && u.pathname.startsWith('/api/human/'))) {
        errors.push('unexpected effect');
        return r.abort();
      }
      if (u.pathname === '/api/human/mobile' && unreachable)
        return r.fulfill({ status: 503, body: '' });
      return r.continue();
    });
    await desk.goto(server.url).catch(() => {
      throw Error('Isolated workbench offline');
    });
    await button(desk.getByRole('navigation'), '收件箱').click();
    const section = desk.getByText('手机与电脑配对', { exact: true });
    await section.click();
    const toggle = button(desk, '扫码打开私人页');
    const qr = desk.getByRole('img', { name: '私人手机页二维码' });
    const address = desk.getByText(origin, { exact: true });
    await toggle.waitFor();
    assert.equal(await qr.count(), 0);
    assert.equal(await address.count(), 0);
    await toggle.focus();
    await toggle.press('Enter');
    await qr.waitFor();
    await address.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    for (const size of [1280, 390, 320]) {
      await desk.setViewportSize({ width: size, height: 870 });
      const box = await qr.boundingBox();
      assert.ok(
        box &&
          box.width >= 140 &&
          box.width === box.height &&
          box.x >= 0 &&
          box.x + box.width <= size,
      );
      await width(desk);
      assert.equal(await readSymbol(desk, qr), origin);
      if (process.env.TRADING_TEST_REPORTS === '1') {
        const dir = join(tmpdir(), 'phone-reports');
        mkdirSync(dir, { recursive: true });
        await desk
          .locator('details.mobile-access[open]')
          .screenshot({ path: join(dir, 'private-' + size + '.png') });
      }
    }
    await desk.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await qr.waitFor({ state: 'detached' });
    assert.equal(await address.count(), 0);
    await desk.evaluate(() => window.dispatchEvent(new Event('pageshow')));
    await toggle.click();
    await qr.waitFor();
    unreachable = true;
    await button(desk, '核对连接状态').click();
    await desk.getByText('暂时无法核对手机连接。').waitFor();
    assert.equal(await address.count(), 0);
    assert.equal(await qr.count(), 0);
    unreachable = false;
    await button(desk, '核对连接状态').click();
    await toggle.waitFor();
    assert.equal(await desk.getByText('暂时无法核对手机连接。').count(), 0);
    assert.equal(await qr.count(), 0);
    await toggle.click();
    await qr.waitFor();
    await section.click();
    await qr.waitFor({ state: 'detached' });
    await section.click();
    await toggle.waitFor();
    assert.equal(await qr.count(), 0);
    await toggle.click();
    await qr.waitFor();
    const invite = await privateHop(port, '/phone/request');
    assert.equal(invite.status, 200);
    await button(desk, '核对连接状态').click();
    await desk.getByLabel('手机显示的 8 位数字').waitFor();
    assert.equal(await qr.count(), 0);
    assert.equal(await address.count(), 0);
    assert.equal(await toggle.count(), 0);
    assert.deepEqual(errors, []);
  },
);

test(
  'system camera opens the pairing sheet and clears the link, with an explicit Safari handoff and no implicit permissions',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const demo = await startAlertDemo();
    t.after(() => demo.close());
    const b = await browser(t, root);
    const { target } = await startPublic(t);
    const unexpected = [];
    const page = async (url, small) => {
      const p = await b.newPage({
        locale: 'zh-CN',
        viewport: { width: small ? 375 : 1280, height: 850 },
        deviceScaleFactor: 2,
      });
      p.setDefaultTimeout(6200);
      p.on('pageerror', () => unexpected.push('pageerror'));
      await p.context().route('**/*', (r) => {
        const u = new URL(r.request().url());
        if (
          u.origin !== new URL(url).origin ||
          (small &&
            (r.request().method() !== 'GET' ||
              (!['', '?pair=1'].includes(u.search) && !/^\?v=[a-f\d]{20}$/.test(u.search)))) ||
          /\/(?:send|enroll|preview|disconnect)$/.test(u.pathname) ||
          /ta[12]\./.test(u.pathname + u.search)
        ) {
          unexpected.push('unexpected request');
          return r.abort();
        }
        return r.continue();
      });
      return p;
    };
    const desk = await page(demo.url, false);
    await desk.goto(demo.url).catch(() => {
      throw Error('No isolated desktop');
    });
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机提醒 · iPhone', { exact: true }).click();
    await button(desk, '生成提醒配对码').click();
    const symbol = desk.getByRole('img', { name: '电脑配对二维码' });
    await desk.getByLabel('电脑配对码', { exact: true }).waitFor();
    await button(desk, '收起二维码').waitFor();
    const value = await readSymbol(desk, symbol);
    assert.ok(
      value.startsWith('https://leon1689.github.io/trading-agent/?pair=1#'),
      'Camera needs an agent HTTPS link',
    );
    const digits = (await desk.getByLabel('电脑配对码', { exact: true }).innerText()).replaceAll(
      ' ',
      '',
    );
    const link = new URL(value);
    assert.equal(link.hash.slice(1, 13), digits);
    assert.equal(link.search, '?pair=1');
    assert.doesNotMatch(value, /ta2\.|push\.apple|localhost|ts\.net|\/api\//);
    const open = target + link.search + link.hash;
    const safari = await page(target, true);
    await safari.addInitScript(() => {
      window.pairClip = null;
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.pairClip = text;
          },
          readText: () => {
            throw Error('Unexpected clipboard read');
          },
        },
      });
    });
    await safari.goto(open);
    const dialog = safari.getByRole('dialog', { name: '手机提醒' });
    await dialog.waitFor();
    assert.equal(safari.url(), target);
    assert.equal(await safari.evaluate(() => window.pairClip), null);
    assert.equal(
      (await dialog.getByLabel('电脑配对码', { exact: true }).innerText()).replaceAll(' ', ''),
      digits,
    );
    await width(safari);
    await capture(safari, 'pair-browser');
    assert.equal(await button(safari, '允许通知并生成回执').count(), 0);
    await button(safari, '复制配对邀请').click();
    const copied = await safari.evaluate(() => window.pairClip);
    assert.ok(copied === value);
    assert.doesNotMatch(await safari.locator('body').innerText(), /ta[12]\.|#pair|github\.io/);
    await safari.reload();
    await button(safari, '手机提醒').waitFor();
    assert.equal(await safari.getByRole('dialog').count(), 0);
    const phone = await page(target, true);
    await simulatedPush(phone);
    await phone.goto(open);
    const field = phone.getByRole('textbox', { name: '电脑配对码' });
    await field.waitFor();
    assert.equal(phone.url(), target);
    assert.equal(await field.inputValue(), digits);
    assert.equal(await button(phone, '允许通知并生成回执').isDisabled(), false);
    assert.doesNotMatch(await phone.locator('body').innerText(), /ta[12]\.|#pair|github\.io/);
    assert.deepEqual(
      await phone.evaluate(() => [window.alertFixture.grants, window.alertFixture.subscribeCalls]),
      [0, 0],
    );
    await capture(phone, 'pair-standalone');
    await button(phone, '关闭').click();
    await button(phone, '手机提醒').click();
    await button(phone, '配对设置').click();
    assert.equal(await field.inputValue(), '');
    await field.evaluate((e, text) => {
      const data = new DataTransfer();
      data.setData('text/plain', text);
      e.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
    }, copied);
    await phone.getByText('请核对两边显示的数字。').waitFor();
    assert.equal(await field.inputValue(), digits);
    assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    await button(phone, '关闭').click();
    const parts = link.hash.slice(1).split('.');
    for (const [fragment, note] of [
      [parts.with(1, String(Date.now() - 200)).join('.'), '配对已过期，请重新生成。'],
      [
        parts
          .with(0, digits.startsWith('0') ? '1' + digits.slice(1) : '0' + digits.slice(1))
          .join('.'),
        '请检查代码和配对方向。',
      ],
      ['ta2.invalid', '请检查代码和配对方向。'],
    ]) {
      await phone.goto(target + '?pair=1#' + fragment);
      await phone.getByText(note).waitFor();
      assert.equal(phone.url(), target);
      await field.waitFor();
      assert.equal(await field.inputValue(), '');
      assert.equal(await button(phone, '允许通知并生成回执').isDisabled(), true);
      assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
    }
    assert.deepEqual(unexpected, []);
  },
);

test(
  'a partial static rollout keeps the previous offline app and a camera link uses only its cached shell offline',
  { timeout: 60000 },
  async (t) => {
    const root = fresh(t);
    const b = await browser(t, root);
    const version = readFileSync('dist/mobile/index.html', 'utf8').match(
      /mobile.js\?v=(\w{20})/,
    )[1];
    const incoming = version.replace(/^./, version[0] === '0' ? '1' : '0');
    let skew = false;
    let mixed = 0;
    const { target } = await startPublic(t, (file, body) => {
      if (!skew) return body;
      if (file === 'mobile-worker.js') return body.toString().replaceAll(version, incoming);
      if (file === 'mobile.js') {
        mixed++;
        return '/* Different release, HTTP 200 */';
      }
      return body;
    });
    const p = await b.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 840 } });
    p.setDefaultTimeout(12000);
    const unexpected = [];
    p.on('pageerror', () => unexpected.push('pageerror'));
    p.on('request', (r) => {
      const u = new URL(r.url());
      if (
        u.origin !== new URL(target).origin ||
        r.method() !== 'GET' ||
        /ta[12]\./.test(u.search + u.pathname)
      )
        unexpected.push('request');
    });
    await p.goto(target);
    await p.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await button(p, '手机提醒').waitFor();
    skew = true;
    const state = await p.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      return new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(Error('No update outcome')), 9500);
        reg.addEventListener(
          'updatefound',
          () => {
            const worker = reg.installing;
            const observe = () => {
              if (['redundant', 'activated'].includes(worker.state)) {
                clearTimeout(deadline);
                resolve(worker.state);
              }
            };
            worker.addEventListener('statechange', observe);
            observe();
          },
          { once: true },
        );
        reg.update().catch(reject);
      });
    });
    assert.ok(mixed > 0);
    assert.equal(state, 'redundant', 'the browser must discard the incomplete release');
    const versions = await p.evaluate(() => caches.keys());
    assert.equal(versions.length, 1);
    assert.ok(versions[0].endsWith(version));
    skew = false;
    await p.context().setOffline(true);
    await p.reload();
    await button(p, '手机提醒').waitFor();
    const point = () => createECDH('prime256v1').generateKeys().toString('base64url');
    const packet = ['ta1', randomBytes(16).toString('base64url'), point(), point()].join('.');
    const digits = await shortCode(packet);
    await p.goto(target + '?pair=1#' + digits + '.' + (Date.now() + 250000) + '.' + packet);
    await button(p, '复制配对邀请').waitFor();
    assert.equal(p.url(), target);
    assert.equal((await p.getByLabel('电脑配对码').innerText()).replaceAll(' ', ''), digits);
    const paths = await p.evaluate(async () =>
      (await (await caches.open((await caches.keys())[0])).keys()).map((r) => r.url),
    );
    assert.equal(paths.length, 6);
    assert.equal(
      paths.some((path) => path.includes('?pair=') || path.includes('ta1.')),
      false,
    );
    assert.deepEqual(unexpected, []);
  },
);

const companion = 'https://leon1689.github.io/trading-agent/';
for (const mode of ['typed', 'copy', 'legacy', 'retry', 'offline', 'unavailable', 'expired'])
  test(
    'one public iPhone receipt supports ' + mode + ' with independent desktop consent',
    { timeout: 60000 },
    async (t) => {
      const b = await browser(t, fresh(t));
      const desk = await b.newPage({ locale: 'zh-CN', viewport: { width: 1320, height: 850 } });
      const phone = await b.newPage({
        locale: 'zh-CN',
        viewport: { width: 375, height: 840 },
        serviceWorkers: 'block',
        deviceScaleFactor: 2,
      });
      const { files } = await startPublic(t);
      const errors = [];
      const posted = [];
      const reads = [];
      const bound = [];
      const store = new Map();
      const mobileOrigin = new URL(companion).origin;
      const path = new URL(companion).pathname;
      const typed = ['typed', 'copy', 'legacy', 'retry'].includes(mode);
      const gate = Promise.withResolvers();
      const sending = Promise.withResolvers();
      await fakeCamera(phone);
      await fakeCamera(desk);
      await simulatedPush(phone);
      if (mode === 'expired') await desk.clock.install();
      for (const p of [desk, phone]) {
        p.setDefaultTimeout(9500);
        p.on('pageerror', (e) => errors.push(e.name));
        await p.addInitScript(() => {
          window.clipboardAttempts = 0;
          Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            get() {
              window.clipboardAttempts++;
              throw Error('Clipboard is entirely unavailable');
            },
          });
        });
      }
      await phone.addInitScript(() => {
        const base = new URL('./', location.href).href;
        const fake = Object.create(ServiceWorkerRegistration.prototype);
        Object.defineProperties(fake, {
          scope: { value: base },
          active: { value: { scriptURL: base + 'mobile-worker.js' } },
        });
        Object.defineProperty(navigator, 'serviceWorker', {
          configurable: true,
          value: Object.assign(new EventTarget(), {
            register: async () => fake,
            ready: Promise.resolve(fake),
          }),
        });
      });
      t.mock.method(globalThis, 'fetch', async (url, options) => {
        if (
          url !== receiptOrigin + '/v1/take' ||
          options.method !== 'POST' ||
          options.redirect !== 'error' ||
          options.credentials !== 'omit' ||
          !/^r1\.[a-f0-9]{64}$/.test(options.body)
        ) {
          errors.push('Unexpected desktop egress');
          return new Response(null, { status: 403 });
        }
        reads.push('take');
        const slot = createHash('sha256').update(options.body.slice(3)).digest('hex');
        const item = store.get(slot);
        if (!item) return new Response(null, { status: 404 });
        store.delete(slot);
        return new Response(item, { status: 200, headers: { 'content-type': 'text/plain' } });
      });
      const app = await startAlertDemo();
      t.after(() => app.close());
      const macOrigin = new URL(app.url).origin;
      await desk.context().route('**/*', (r) => {
        const req = r.request();
        const u = new URL(req.url());
        if (u.origin !== macOrigin || u.pathname.endsWith('/send')) {
          errors.push('Unexpected desktop transfer');
          return r.abort();
        }
        if (u.pathname.endsWith('/iphone-alerts/enroll')) {
          const body = req.postDataJSON();
          bound.push(
            body.consent === 'MY_PERSONAL_IPHONE' &&
              (typed ? /^[5-9]\d{11}$/.test(body.code) && !body.reply : !!body.reply && !body.code),
          );
        }
        return r.continue();
      });
      await phone.context().route('**/*', async (r) => {
        const req = r.request();
        const u = new URL(req.url());
        if (u.origin === mobileOrigin && u.pathname.startsWith(path) && req.method() === 'GET') {
          const file = u.pathname.slice(path.length) || 'index.html';
          if (Object.hasOwn(files, file) && !req.url().includes('ta1.'))
            return r.fulfill({
              contentType: files[file],
              body: readFileSync(join('dist/mobile', file)),
            });
        }
        if (req.url() === receiptOrigin + '/v1/drop' && req.method() === 'POST') {
          const packet = req.postData() ?? '';
          const parts = /^r1\.([a-f0-9]{64})\.(\d{13})\.([\w-]{5584})$/.exec(packet);
          if (
            !parts ||
            req.headers()['cookie'] ||
            req.headers()['referer'] ||
            Number(parts[2]) <= Date.now()
          ) {
            errors.push('Unsafe phone transfer');
            return r.abort();
          }
          posted.push(packet);
          if (mode === 'unavailable' || (mode === 'retry' && posted.length === 1)) return r.abort();
          if (mode === 'typed') {
            sending.resolve();
            await gate.promise;
          }
          store.set(parts[1], parts[3]);
          return r.fulfill({
            status: 201,
            headers: { 'Access-Control-Allow-Origin': mobileOrigin, 'Content-Type': 'text/plain' },
            body: 'r1',
          });
        }
        errors.push('Unexpected phone request');
        return r.abort();
      });
      await desk.goto(app.url).catch(() => {
        throw Error('Isolated workbench unavailable');
      });
      await button(desk.getByRole('navigation'), '收件箱').click();
      const section = desk.getByText('手机提醒 · iPhone', { exact: true });
      await section.click();
      await button(desk, '生成提醒配对码').click();
      const address = await readSymbol(desk, desk.getByRole('img', { name: '电脑配对二维码' }));
      assert.ok(address.startsWith(companion + '?pair=1#'));
      const fromBell = mode === 'copy' || mode === 'legacy' || mode === 'typed';
      await phone.goto(fromBell ? companion : address).catch(() => {
        throw Error('Simulated companion unavailable');
      });
      if (fromBell) {
        await button(phone, '手机提醒').click();
        await button(phone, '配对设置').click();
        if (mode === 'legacy') {
          const invitation = address.split('#')[1].split('.').slice(2).join('.');
          await pastePair(phone, '电脑配对码', invitation);
          assert.equal(
            await phone.getByLabel('仅用扫码，不经加密中转').count(),
            1,
            'verified old-format invite must not silently skip transfer',
          );
        } else {
          await feedSymbol(phone, desk.getByRole('img', { name: '电脑配对二维码' }));
          await button(phone, '扫码').click();
          await phone.getByText('请核对两边显示的数字。').waitFor();
        }
      }
      await phone.getByText('仅用扫码，不经加密中转').waitFor();
      assert.equal(posted.length, 0);
      assert.equal(await phone.evaluate(() => window.alertFixture.grants), 0);
      if (mode === 'offline') await phone.getByLabel('仅用扫码，不经加密中转').check();
      await phone.evaluate(() => {
        window.alertFixture.allowed = true;
      });
      await button(phone, '允许通知并生成回执').click();
      if (mode === 'typed') {
        try {
          await phone.getByText('正在准备手输，也可直接扫码。').waitFor();
          await sending.promise;
          assert.equal(
            await phone.getByLabel('手机回执码', { exact: true }).count(),
            0,
            'pending transfer cannot offer manual digits',
          );
          assert.equal(await button(phone, '复制 12 位回执码').count(), 0);
          await phone.getByRole('img', { name: '手机回执二维码' }).waitFor();
        } finally {
          gate.resolve();
        }
      }
      if (mode === 'retry') {
        await phone.getByText('手输暂不可用，请用电脑扫码。').waitFor();
        assert.equal(await button(phone, '复制 12 位回执码').count(), 0);
        const grants = await phone.evaluate(() => window.alertFixture.grants);
        await button(phone, '重试手输').click();
        await phone.getByText('在电脑输入 12 位，或用电脑扫码。').waitFor();
        assert.equal(await phone.evaluate(() => window.alertFixture.grants), grants);
        assert.equal(await phone.evaluate(() => window.alertFixture.subscribeCalls), 1);
      }
      const expected =
        mode === 'offline'
          ? '仅扫码模式，请用电脑扫码。'
          : mode === 'unavailable'
            ? '手输暂不可用，请用电脑扫码。'
            : '在电脑输入 12 位，或用电脑扫码。';
      await phone.getByText(expected).waitFor();
      assert.equal(await button(phone, '复制回执数据').count(), 0);
      const scanOnly = mode === 'offline' || mode === 'unavailable';
      const numbers = await phone
        .getByLabel(scanOnly ? '扫码核对码' : '手机回执码', { exact: true })
        .innerText();
      assert.equal(await button(phone, '复制 12 位回执码').count(), scanOnly ? 0 : 1);
      assert.match(numbers, /^[5-9]\d{3} \d{4} \d{4}$/);
      const digits = numbers.replaceAll(' ', '');
      const symbol = phone.getByRole('img', { name: '手机回执二维码' });
      await symbol.waitFor();
      const raw = await readSymbol(phone, symbol);
      assert.equal(await shortCode(raw), digits);
      assert.equal(posted.length, mode === 'offline' ? 0 : mode === 'retry' ? 2 : 1);
      for (const p of posted) {
        for (const v of [
          digits,
          raw,
          address.split('#')[1],
          'ta1.',
          'ta2.',
          'web.push.apple.com',
          'https://',
        ])
          assert.ok(!p.includes(v));
      }
      const field = desk.getByRole('textbox', { name: '手机回执码' });
      const confirm = desk.getByLabel('我已核对这是我本人手机的回执');
      const bind = button(desk, '绑定这部 iPhone');
      const locked = async () => {
        assert.equal(await confirm.isChecked(), false);
        assert.equal(await confirm.isDisabled(), true);
        assert.equal(await bind.isDisabled(), true);
        assert.deepEqual(bound, []);
      };
      await locked();
      if (mode === 'expired') {
        await desk.clock.fastForward(300001);
        await desk.getByText('配对已过期，请重新生成。').waitFor();
        assert.equal(await field.count(), 0);
        assert.equal(await bind.count(), 0);
        await button(desk, '生成提醒配对码').waitFor();
        assert.equal(await desk.getByRole('img', { name: '电脑配对二维码' }).count(), 0);
      } else {
        if (mode === 'copy') {
          await phone.evaluate(() => {
            window.testCopies = [];
            Object.defineProperty(navigator, 'clipboard', {
              configurable: true,
              value: {
                writeText: async (x) => window.testCopies.push(x),
                readText: () => {
                  window.clipboardAttempts++;
                  throw Error('No reading');
                },
              },
            });
          });
          for (const qr of ['收起二维码', '显示二维码']) {
            await button(phone, '复制 12 位回执码').click();
            await button(phone, qr).click();
            assert.equal(await button(phone, '复制回执数据').count(), 0);
          }
          const copied = await phone.evaluate(() => window.testCopies);
          assert.ok(
            copied.length === 2 &&
              copied.every((value) => value === digits && /^[5-9]\d{11}$/.test(value)),
          );
          await pastePair(desk, '手机回执码', copied.at(-1));
          await desk.getByText('回执码已匹配，请确认是你的手机。').waitFor();
          assert.equal(reads.length, 1);
          assert.equal(await desk.evaluate(() => window.testScanner.starts), 0);
        } else if (mode === 'legacy' || mode === 'retry') {
          await field.pressSequentially(digits);
          await desk.getByText('回执码已匹配，请确认是你的手机。').waitFor();
          assert.equal(reads.length, 1);
          assert.equal(await desk.evaluate(() => window.testScanner.starts), 0);
        } else if (typed) {
          await field.pressSequentially(digits.slice(0, 11));
          await locked();
          assert.equal(reads.length, 0);
          await field.press(digits.endsWith('8') ? '7' : '8');
          await desk.getByText('未匹配。请检查 12 位回执码，或改用扫码。').waitFor();
          const card = desk.locator('article').filter({ hasText: 'iPhone 提醒 · 隔离测试' });
          await card.getByText('回执未匹配', { exact: true }).waitFor();
          await button(card, '核对 iPhone 提醒').click();
          await desk
            .getByText('请用本次邀请生成的手机回执码。旧码和仅扫码模式不能手输。')
            .waitFor();
          assert.equal(await bind.isDisabled(), true);
          assert.equal(await button(desk, '仅发送这一次').count(), 0);
          await locked();
          assert.equal(reads.length, 1);
          await field.focus();
          await field.press('ControlOrMeta+ArrowRight');
          await field.press('Backspace');
          assert.ok((await field.inputValue()) === digits.slice(0, 11));
          await field.press(digits.at(-1));
          assert.ok((await field.inputValue()) === digits);
          await desk.getByText('回执码已匹配，请确认是你的手机。').waitFor();
          assert.equal(await confirm.isChecked(), false);
          await confirm.check();
          await field.focus();
          await field.press('ControlOrMeta+ArrowRight');
          await field.press('Backspace');
          assert.equal((await field.inputValue()).length, 11);
          await locked();
          await field.fill(numbers);
          await desk.getByText('回执码已匹配，请确认是你的手机。').waitFor();
          assert.equal(await desk.evaluate(() => window.testScanner.starts), 0);
          assert.equal(reads.length, 2, 'local recheck must not fetch a consumed envelope');
          if (process.env.TRADING_TEST_REPORTS === '1') {
            const dir = join(tmpdir(), 'phone-reports');
            mkdirSync(dir, { recursive: true });
            await phone.getByRole('dialog').screenshot({ path: join(dir, 'receipt-dual.png') });
            await desk
              .locator('details.mobile-access[open]')
              .first()
              .screenshot({ path: join(dir, 'receipt-matched.png') });
          }
        } else {
          await feedSymbol(desk, symbol);
          await button(desk, '扫码').click();
          await desk.getByText('请核对两边显示的数字。').waitFor();
          assert.equal(await field.inputValue(), digits);
          assert.equal(await desk.evaluate(() => window.testScanner.ended), 1);
          assert.equal(reads.length, 0);
        }
        assert.equal(await confirm.isEnabled(), true);
        assert.equal(await confirm.isChecked(), false);
        assert.equal(await bind.isDisabled(), true);
        assert.deepEqual(bound, []);
        await confirm.check();
        assert.deepEqual(bound, []);
        await bind.click();
        await desk.getByText(/手机提醒已配对/).waitFor();
        assert.deepEqual(bound, [true]);
        assert.equal(await button(desk, '仅发送这一次').count(), 0);
        await desk.reload();
        await button(desk.getByRole('navigation'), '收件箱').click();
        const row = desk.locator('article').filter({ hasText: 'iPhone 提醒 · 隔离测试' });
        await row.getByText('已配对', { exact: true }).waitFor();
        await button(row, '核对 iPhone 提醒').click();
        const once = button(desk, '仅发送这一次');
        await once.waitFor();
        assert.equal(await once.isDisabled(), true);
        assert.deepEqual(bound, [true]);
      }
      for (const p of [desk, phone]) {
        assert.equal(await p.evaluate(() => window.clipboardAttempts), 0);
        assert.doesNotMatch(
          await p.locator('body').innerText(),
          /ta[12]\.|web\.push\.apple\.com|r1\.[a-f0-9]{64}/,
        );
      }
      assert.deepEqual(errors, []);
    },
  );

test(
  'desktop phone shortcut decodes a single live invitation, preserves the draft and never approves',
  { timeout: 50000 },
  async (t) => {
    const demo = await startAlertDemo();
    t.after(() => demo.close());
    const b = await browser(t, fresh(t));
    const desk = await b.newPage({ locale: 'zh-CN', viewport: { width: 1440, height: 940 } });
    desk.setDefaultTimeout(12000);
    let invites = 0;
    const unsafe = [];
    const local = new URL(demo.url);
    await desk.context().route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== local.origin || /\/(send|preview|enroll|disconnect)$/.test(u.pathname)) {
        unsafe.push('unrequested side effect');
        return route.abort();
      }
      if (u.pathname.endsWith('/iphone-alerts/invite')) invites++;
      return route.continue();
    });
    await desk.goto(demo.url).catch(() => {
      throw Error('Isolated workbench did not open');
    });
    const message = desk.locator('#message');
    await message.fill('本机保留');
    const shortcut = button(desk, '扫码绑定手机');
    const invite = desk.getByRole('img', { name: '电脑配对二维码' });
    assert.equal(invites, 0);
    await shortcut.click();
    await invite.waitFor();
    const address = await readSymbol(desk, invite);
    assert.ok(address.startsWith('https://leon1689.github.io/trading-agent/?pair=1#'));
    const box = await invite.boundingBox();
    assert.ok(box && box.width >= 420 && box.x >= 0 && box.y >= 0 && box.y + box.height <= 940);
    assert.equal(invites, 1);
    assert.equal(await button(desk, '绑定这部 iPhone').isDisabled(), true);
    if (process.env.TRADING_TEST_REPORTS === '1') {
      const dir = join(tmpdir(), 'phone-reports');
      mkdirSync(dir, { recursive: true });
      await desk.screenshot({
        path: join(dir, 'desk-phone.png'),
        mask: [invite, desk.locator('.pair-code output')],
        maskColor: '#d6e5ff',
      });
    }
    await button(desk, '打开新版手机页').click();
    const install = desk.getByRole('img', { name: '公开手机版二维码' });
    await install.waitFor();
    assert.equal(await invite.count(), 0);
    assert.equal(await button(desk, '绑定这部 iPhone').count(), 0);
    assert.equal(
      await readSymbol(desk, install),
      'https://leon1689.github.io/trading-agent/?update=244',
    );
    if (process.env.TRADING_TEST_REPORTS === '1') {
      await desk.screenshot({ path: join(tmpdir(), 'phone-reports', 'desk-install.png') });
    }
    await button(desk, '返回配对').click();
    assert.ok((await readSymbol(desk, invite)) === address);
    await desk.keyboard.press('Escape');
    await invite.waitFor({ state: 'hidden' });
    assert.equal(await message.inputValue(), '本机保留');
    await shortcut.click();
    await invite.waitFor();
    assert.ok((await readSymbol(desk, invite)) === address);
    await button(desk, '关闭手机配对').click();
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机提醒 · iPhone', { exact: true }).waitFor();
    await shortcut.click();
    await invite.waitFor();
    assert.ok((await readSymbol(desk, invite)) === address);
    const code = desk.getByLabel('手机回执码', { exact: true });
    await code.fill('1234');
    await desk.setViewportSize({ width: 390, height: 844 });
    await shortcut.click();
    assert.ok(await desk.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.equal((await code.inputValue()).trim(), '1234');
    assert.equal(invites, 1);
    assert.deepEqual(unsafe, []);
  },
);

test(
  'desktop phone shortcut handles a failed check, an existing phone and a lost invitation response without replay',
  { timeout: 50000 },
  async (t) => {
    const demo = await startAlertDemo();
    t.after(() => demo.close());
    const b = await browser(t, fresh(t));
    const desk = await b.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 } });
    desk.setDefaultTimeout(8500);
    const local = new URL(demo.url);
    const actions = [];
    let state = 'unknown';
    await desk.context().route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.origin !== local.origin) {
        actions.push('outside');
        return route.abort();
      }
      if (u.pathname === '/api/human/iphone-alerts') {
        if (state === 'unknown') return route.abort();
        return route.fulfill({
          json: {
            ok: true,
            traceId: 'test-pairing',
            data:
              state === 'paired'
                ? {
                    state: 'PAIRED',
                    invite: null,
                    expiresAt: new Date(Date.now() + 60000).toISOString(),
                  }
                : { state: 'OFF', invite: null, expiresAt: null },
          },
        });
      }
      if (u.pathname.startsWith('/api/human/iphone-alerts/')) {
        actions.push(u.pathname.split('/').at(-1));
        return route.abort();
      }
      return route.continue();
    });
    await desk.goto(demo.url).catch(() => {
      throw Error('Isolated workbench did not open');
    });
    const shortcut = button(desk, '扫码绑定手机');
    await shortcut.click();
    await desk.getByText('暂时无法读取配对状态，请重新检查。').waitFor();
    assert.equal(await button(desk, '生成提醒配对码').count(), 0);
    await button(desk, '关闭手机配对').click();
    state = 'paired';
    await shortcut.click();
    await desk.getByText('手机提醒已配对，请在未读通知下逐条核对。').waitFor();
    assert.equal(await desk.getByRole('img', { name: '电脑配对二维码' }).count(), 0);
    await button(desk, '关闭手机配对').click();
    assert.deepEqual(actions, []);
    state = 'off';
    await button(desk.getByRole('navigation'), '收件箱').click();
    await desk.getByText('手机提醒 · iPhone', { exact: true }).waitFor();
    await shortcut.click();
    await desk.getByText('未生成邀请，请重试。').waitFor();
    await button(desk, '生成提醒配对码').waitFor();
    assert.deepEqual(actions, ['invite']);
  },
);
