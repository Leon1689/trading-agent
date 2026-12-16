import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../apps/trading-agent/runtime.js';
import { startTradingServer } from '../apps/api/server.js';
import { createPiSessionRunner } from '../packages/trading/pi-session-runtime.js';
import { createProviders } from '../packages/trading/providers.js';
import { deepSeekProfile } from './deepseek-workbench.mjs';
import { readLatestFiling } from '../packages/infrastructure/src/sec-latest.ts';
import { filingSample, period } from '../packages/trading/test/filing-fixture.js';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page, name) => page.locator('[name="' + name + '"]');
const fill = async (page, values) => {
  for (const [k, v] of Object.entries(values)) await field(page, k).fill(v);
};
const width = async (page) =>
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    'no horizontal overflow',
  );
const call = (id, name, args) => ({ type: 'toolCall', id, name, arguments: args });
const costScenario = {
  currency: 'USD',
  shares: '100',
  nominalCost: '20000',
  optionCash: {
    openingNet: '0',
    shortSales: '500',
    shortBuybacks: '50',
    longBuys: '300',
    longSales: '400',
    optionFees: '10',
  },
};
const userQuestion = '基于合成样本，帮我查苹果公司的年报。';
const script = () => [
  [
    call('sec-query', 'research_market', {
      question: userQuestion,
      companyBrief: { symbol: 'AAPL', view: 'ANNUAL' },
    }),
  ],
  '**年度报告 · 合成数据**\n\n| 指标 | 金额 |\n|---|---:|\n| 净利润 | 20 USD |\n| 经营现金流 | 30 USD |\n\n数据仅用于界面测试。',
  [call('stock-query', 'assess_position', { symbol: 'AAPL', costScenario })],
  '试算后个人成本为每股 **194.60 美元**。没有访问真实账户。',
  '上一个问题是每股成本，这是合成讨论。',
  [call('actual-display', 'assess_position', { symbol: 'AAPL', showStockCost: true })],
  '请查看苹果的本机成本卡。我收不到个人账本金额。',
  [call('empty-display', 'assess_position', { symbol: 'MSFT', showStockCost: true })],
  '请查看微软的本机成本卡。如果尚未记录，可以先核对期初数据。',
  '这两家公司使用相互独立的个人账本记录。',
];
function transport(requests) {
  const list = script();
  return (model, context) => {
    requests.push(structuredClone(context));
    const next = list.shift();
    assert.ok(next);
    const stream = createAssistantMessageEventStream();
    const answer = {
      role: 'assistant',
      model: model.id,
      provider: model.provider,
      api: model.api,
      timestamp: Date.now(),
      content: typeof next === 'string' ? [{ type: 'text', text: next }] : next,
      stopReason: typeof next === 'string' ? 'stop' : 'toolUse',
      usage: {
        input: 1,
        output: 1,
        totalTokens: 2,
        cacheRead: 0,
        cacheWrite: 0,
        cost: { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 },
      },
    };
    queueMicrotask(() => {
      stream.push({ type: 'start', partial: { ...answer, content: [] } });
      stream.push({ type: 'done', reason: answer.stopReason, message: answer });
      stream.end(answer);
    });
    return stream;
  };
}
async function openBook(page) {
  await button(page.getByRole('navigation'), '持仓简报').click();
  await button(page, '管理持股和期权收支').click();
  await page.locator('.stock-basis summary').click();
  await fill(page, {
    basisTicker: 'AAPL',
    basisShares: '100',
    basisTotal: '20000',
    basisNet: '445',
    basisDate: '2025-01-02',
    basisThrough: '2025-01-01',
    basisSource: 'private-ledger-test-ref',
  });
  await button(page, '预览个人成本').click();
  await page.locator('.stock-basis .stock-cost-card').getByText('195.55').waitFor();
  for (const n of ['basisReviewed', 'basisCovered']) await field(page, n).check();
  await button(page, '保存到个人账本').click();
  await field(page, 'accountId')
    .filter({ visible: true })
    .and(page.locator('#stock-ledger select'))
    .selectOption('PERSONAL-USD');
  await page.getByRole('checkbox', { name: /我已核对这一版本账本/ }).check();
  await button(page, '人工确认账本归属').click();
  await page.locator('.stock-cost-panel').getByText('195.55').waitFor();
  const details = page.locator('.long-options');
  await details.locator('summary').click();
  await details.getByRole('checkbox').check();
  await field(details, 'longSide').selectOption('BUY_OPEN');
  await fill(details, {
    longContract: 'private-contract-test',
    longDate: '2025-01-03',
    longContracts: '2',
    longTotal: '300',
    longFees: '2',
    longEvent: 'long-test-id',
    longSource: 'private-long-test-ref',
  });
  await button(details, '预览期权收支').click();
  await details.getByText(/-302\.00/).waitFor();
  for (const n of ['longActual', 'longReviewed']) await field(details, n).check();
  await button(details, '确认记录期权收支').click();
  await button(page, '确认新账本版本的归属').waitFor();
  await page.getByRole('checkbox', { name: /我已核对这一版本账本/ }).check();
  await button(page, '确认新账本版本的归属').click();
  await page.locator('.stock-cost-panel').getByText('198.57').waitFor();
  await button(page, '隐藏金额').click();
  assert.equal(await page.locator('.stock-cost-card').count(), 0);
  await button(page, '显示金额').click();
  await page.locator('.stock-cost-panel').getByText('198.57').waitFor();
  await width(page);
  await button(page.getByRole('navigation'), '对话').click();
}
async function talk(page, requests) {
  const chat = page.locator('#message');
  await chat.fill(userQuestion);
  await chat.dispatchEvent('keydown', { isComposing: true, key: 'Enter', code: 'Enter' });
  assert.equal(requests.length, 0);
  await chat.press('Shift+Enter');
  assert.equal((await chat.inputValue()).trim(), userQuestion);
  await chat.fill(userQuestion);
  await chat.press('Enter');
  await page.locator('.message-assistant table').getByText('20 USD').waitFor();
  await page.locator('.stock-cost-card').getByText('198.57').waitFor();
  await page.getByText('已查阅合成财报', { exact: true }).waitFor();
  assert.equal(requests.length, 2);
  assert.ok(
    requests[1].messages.some((m) => m.role === 'toolResult' && m.toolName === 'research_market'),
  );
  await width(page);
  await chat.fill(
    '那它假设有100股，股票成本20000美元，期初0，卖权利金500，买回50，多头买300卖400，所有期权费用10，成本多少？',
  );
  await chat.press('Enter');
  await page.getByText('假设试算 · 未读账户', { exact: true }).waitFor();
  await page.locator('.stock-cost-card').getByText('194.60').waitFor();
  assert.equal(requests.length, 4);
  assert.ok(
    requests[3].messages.some((m) => m.role === 'toolResult' && m.toolName === 'assess_position'),
  );
  await chat.fill('上个问题是什么？');
  await chat.press('Enter');
  await page.getByText('上一个问题是每股成本，这是合成讨论。', { exact: true }).waitFor();
  assert.ok(JSON.stringify(requests[4]).includes(userQuestion));
  assert.ok(!JSON.stringify(requests).includes('private-'));
  assert.ok(!JSON.stringify(requests).includes('198.57'));
  await chat.fill('那我的苹果实际成本呢？');
  await chat.press('Enter');
  await page.getByText('请查看苹果的本机成本卡。我收不到个人账本金额。', { exact: true }).waitFor();
  const card = page.locator('.stock-cost-card');
  await card.getByText('198.57').waitFor();
  await button(page, '核对 AAPL 的持股和期权收支').click();
  const popup = page.getByRole('dialog', { name: '核对 AAPL 的持股和期权收支' });
  const section = popup.locator('.long-options');
  await section.locator('summary').click();
  await section.getByRole('checkbox').check();
  await field(section, 'longSide').selectOption('SELL_CLOSE');
  await fill(section, {
    longContract: 'private-contract-test',
    longDate: '2025-03-01',
    longContracts: '2',
    longTotal: '440',
    longFees: '3',
    longEvent: 'long-sale-id',
    longSource: 'private-sale-evidence',
  });
  await button(section, '预览期权收支').click();
  await section.getByText(/437\.00/).waitFor();
  assert.equal(await field(section, 'longReconfirm').isChecked(), false);
  for (const n of ['longActual', 'longReviewed', 'longReconfirm']) await field(section, n).check();
  await button(section, '确认记录期权收支').click();
  await popup.getByText('回单已记录并确认归属，个人成本已更新。', { exact: true }).waitFor();
  await button(popup, '返回个股').click();
  await card.getByText('194.20').waitFor();
  assert.equal(requests.length, 7);
  await page.setViewportSize({ width: 390, height: 844 });
  await width(page);
  await chat.fill('微软呢？');
  await chat.press('Enter');
  await page.getByText('尚无 MSFT 可显示的个人成本。', { exact: true }).waitFor();
  assert.equal(await card.count(), 0);
  await button(page, '核对 MSFT 的持股和期权收支').click();
  const second = page.getByRole('dialog', { name: '核对 MSFT 的持股和期权收支' });
  const symbol = field(second, 'basisTicker');
  await symbol.waitFor();
  assert.equal(await symbol.inputValue(), 'MSFT');
  assert.equal(await symbol.isEditable(), false);
  assert.equal(await second.getByText(/AAPL/).count(), 0);
  await width(page);
  await page.keyboard.press('Escape');
  await second.waitFor({ state: 'hidden' });
  await chat.fill('两只股票的账本怎么区分？');
  await chat.press('Enter');
  await page.getByText('这两家公司使用相互独立的个人账本记录。', { exact: true }).waitFor();
  assert.equal(requests.length, 10);
  for (const secret of [
    'private-',
    'PERSONAL-USD',
    '198.57',
    '194.2',
    'long-sale-id',
    'long-test-id',
  ]) {
    assert.ok(!JSON.stringify(requests).includes(secret), secret);
  }
  await width(page);
}
test(
  'isolated Chrome and real Pi session with scripted model and synthetic SEC data, local costs stay off the model',
  { timeout: 120000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'conversation-check-'));
    const requests = [];
    const operations = [];
    const config = deepSeekProfile();
    const runner = createPiSessionRunner(config.pi, {
      sessionDir: join(root, 'sessions'),
      cwd: root,
      env: { DEEPSEEK_API_KEY: 'local-dummy-test-key' },
      streamSimple: transport(requests),
    });
    const { index, facts } = filingSample({ ...period, symbol: 'AAPL', cik: '0000320193' });
    const runtime = await createStandaloneRuntime({
      config,
      runner,
      home: join(root, 'desk'),
      personalJournal: true,
      providers: {
        ...createProviders(config.providers, {
          env: {},
          fetchImpl: async () => {
            throw Error('No external access');
          },
        }),
        async request(op, input) {
          operations.push(op);
          if (op !== 'market.companyBrief')
            throw Object.assign(Error('unconfigured'), { code: 'UNCONFIGURED' });
          const row = await readLatestFiling(
            { get: async (_src, path) => (path.includes('submissions') ? index : facts) },
            input,
          );
          return { ...row, mode: 'synthetic', source: 'synthetic-sec' };
        },
      },
    });
    const server = await startTradingServer({ runtime, port: 0 });
    const url = new URL(server.url);
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
    });
    t.after(async () => {
      await browser.close();
      await server.close();
      rmSync(root, { recursive: true, force: true });
    });
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1300, height: 860 } });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.name));
    await page
      .context()
      .route('**/*', (route) =>
        new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
      );
    await page.goto(url.href).catch(() => {
      throw Error('Local startup failed');
    });
    await page.locator('#message').waitFor();
    await page.getByText('DeepSeek Flash', { exact: true }).first().waitFor();
    await width(page);
    await openBook(page);
    await talk(page, requests);
    for (const req of requests) {
      assert.ok(!JSON.stringify(req).includes(root), 'Private workspace path in model request');
      assert.ok(
        !JSON.stringify(req).includes(process.cwd()),
        'Local installation path in model request',
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await width(page);
    assert.deepEqual(errors, []);
    assert.equal(operations.filter((op) => op === 'market.companyBrief').length, 1);
    assert.ok(!operations.some((op) => /order|execution/i.test(op)));
  },
);

test(
  'PAPER option panel binds the active account, rejects frozen quotes and clears on grant removal without model or order access',
  { timeout: 90000 },
  async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'conversation-paper-'));
    const account = 'DU1';
    const year = String(new Date().getUTCFullYear() + 1);
    const month = 'JAN' + year.slice(-2);
    const held = [];
    const config = {
      providers: {
        ibkr: { baseUrl: 'https://localhost:5001/v1/api', paperOnly: true, accountIds: [account] },
        limits: { minIntervalMs: 0 },
      },
      scheduler: { enabled: false },
    };
    const adapter = createProviders(config.providers, {
      env: {},
      fetchImpl: async (url, init) => {
        const u = new URL(url);
        assert.equal(init.method, 'GET');
        assert.equal(u.origin, 'https://localhost:5001');
        const path = u.pathname.split('/iserver/')[1];
        held.push(path);
        if (path === 'accounts')
          return Response.json({ accounts: [account], selectedAccount: account, isPaper: true });
        if (path === 'secdef/search')
          return Response.json([
            {
              symbol: 'AAPL',
              description: 'NASDAQ',
              conid: 10,
              sections: [{ secType: 'STK' }, { secType: 'OPT', months: month + ';' }],
            },
          ]);
        if (path === 'secdef/strikes') return Response.json({ call: [200, 205], put: [200] });
        if (path === 'secdef/info')
          return Response.json([
            {
              symbol: 'AAPL',
              maturityDate: year + '0115',
              right: 'C',
              secType: 'OPT',
              strike: 200,
              conid: 17,
              currency: 'USD',
              multiplier: '100',
            },
          ]);
        if (path === 'marketdata/snapshot')
          return Response.json([
            {
              conid: 17,
              _updated: Date.now(),
              84: '2.1',
              86: '2.5',
              6509: 'ZBd',
              7308: '0.5',
              7309: '0.005',
              7310: '-0.01',
              7311: '0.1',
              7633: '30.12%',
              7638: '11.3K',
              7762: '1234',
            },
          ]);
        throw new Error('out of allowlist');
      },
    });
    const runtime = await createStandaloneRuntime({
      config,
      home: join(root, 'desk'),
      providers: {
        ...adapter,
        request: async (op) => {
          if (op !== 'broker.accounts')
            throw Object.assign(Error('unavailable'), { code: 'UNCONFIGURED' });
          return {
            source: 'synthetic',
            mode: 'synthetic',
            receivedAt: new Date().toISOString(),
            asOf: null,
            data: [{ accountId: account, currency: 'USD' }],
            missing: [],
          };
        },
      },
    });
    const server = await startTradingServer({ runtime, port: 0 });
    const url = new URL(server.url);
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: root, TMPDIR: root, PATH: process.env.PATH },
    });
    t.after(async () => {
      await browser.close();
      await server.close();
      rmSync(root, { recursive: true, force: true });
    });
    const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1300, height: 860 } });
    page.setDefaultTimeout(9000);
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.name));
    await page
      .context()
      .route('**/*', (route) =>
        new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort(),
      );
    await page.goto(url.href).catch(() => {
      throw Error('Local startup failed');
    });
    await page.locator('#message').waitFor();

    const nav = page.getByRole('navigation');
    await button(nav, '持仓简报').click();
    const select = page.locator('select[data-feature-target="account"]');
    await select.locator('option').nth(1).waitFor({ state: 'attached' });
    await select.selectOption(account);
    await page.locator('.account-context strong').filter({ hasText: account }).waitFor();
    await button(nav, '对话').click();
    const tools = page.locator('details.research-tools');
    if ((await tools.getAttribute('open')) === null)
      await tools.locator(':scope > summary').click();
    const summary = page.locator('summary').filter({ hasText: 'IBKR 期权链与流动性筛选' });
    await summary.click();
    await page.getByText(/请先在持仓简报选定 PAPER 账户/).waitFor();
    assert.equal(await field(page, 'optionTicker').count(), 0);
    await page.locator('summary').filter({ hasText: '本轮权限 · 已选择' }).click();
    const broker = page
      .locator('.scope-grid')
      .getByRole('checkbox', { name: '券商只读', exact: true });
    await broker.check();
    assert.ok(await broker.isChecked());
    if ((await summary.locator('..').getAttribute('open')) === null) await summary.click();
    await fill(page, {
      optionTicker: 'AAPL',
      'option-month': month,
      'option-strike': '200',
      'option-limit': '1',
      'option-minOpenInterest': '2',
    });
    await field(page, 'option-right').selectOption('CALL');
    await button(page, '仅从 IBKR 查询，不发送模型').click();
    const table = page.locator('.ibkr-options');
    await table.getByText('11.3K', { exact: true }).waitFor({ timeout: 16000 });
    await table.getByText('30.12', { exact: true }).waitFor();
    await table.getByText(/冻结 ZBd/).waitFor();
    await table.getByText(/数据不足，无法确认/).waitFor();
    await table.getByText('查看 IBKR 字段、单位和时点', { exact: true }).click();
    await table.getByText(/Theta 的时间单位未核实/).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await width(page);
    assert.deepEqual(held, [
      'accounts',
      'secdef/search',
      'secdef/strikes',
      'secdef/info',
      'marketdata/snapshot',
      'marketdata/snapshot',
      'accounts',
    ]);
    await broker.uncheck();
    assert.ok(!(await broker.isChecked()));
    await table.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  },
);
