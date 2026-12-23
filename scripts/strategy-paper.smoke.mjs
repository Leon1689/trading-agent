import { statementCSV } from '../apps/web/test/ibkr-statement-fixture.js';
import { createOrderStudyAdapter } from '../packages/infrastructure/src/order-study-adapter.ts';
import { study, combo, oco, cross } from '../packages/trading/test/order-study-fixture.js';
import { readIbkrOptions } from '../packages/infrastructure/src/ibkr-option-research.ts';
import { createProviders } from '../packages/trading/providers.js';
// Known synthetic inputs only. Production server and browser, no external model or gateway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../apps/trading-agent/runtime.js';
import { startTradingServer } from '../apps/api/server.js';
import { seedArena, arenaRange } from '../packages/trading/test/arena-fixture.js';
import {
  historyScopes,
  settlementFixture,
} from '../packages/trading/test/strategy-history-fixture.js';
import { createStrategyArenaAdapter } from '../packages/infrastructure/src/strategy-arena-adapters.ts';
import { seedFunding } from '../packages/trading/test/funding-tracking-fixture.js';
import {
  accountProvider,
  budget,
  providerConfig,
  sample,
} from '../packages/trading/test/execution-protection-fixture.js';
import { createExecutionBudgets } from '../packages/infrastructure/src/execution-budget-adapters.ts';
import { button, width } from './study-fixture.mjs';

test(
  'synthetic PAPER snapshot is opt-in, bounded to the selected dates and disappears on changing scope',
  { timeout: 90000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'strategy-check-'));
    let modelCalls = 0;
    const runtime = await createStandaloneRuntime({
      home,
      config: {
        scheduler: { enabled: false },
        providers: {
          mode: 'synthetic',
          ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
          fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
        },
      },
      runner: () => {
        modelCalls++;
        throw Error('No model');
      },
    });
    const server = await startTradingServer({ runtime, port: 0 });
    t.after(async () => {
      await server.close();
      rmSync(home, { recursive: true, force: true });
    });
    const url = new URL(server.url);
    const { store, taskRuntime } = runtime.service;
    const [version] = await seedArena(taskRuntime.tasks, 1);
    const record = settlementFixture(version.versionId, 'SIMULATION');
    record.accountLabel = record.settlement.accountLabel = 'DU1';
    const arena = createStrategyArenaAdapter(store);
    arena.importRecord({ allowedScopes: historyScopes, record }, { authority: 'HUMAN_UI' });
    const receivedAt = '2026-12-03T02:00:00Z';
    const accountId = 'DU1';
    const priorAt = '2026-11-25T02:00:00Z';
    store.put(
      'snapshot',
      'synthetic-prior',
      {
        accountId,
        immutable: true,
        receivedAt: priorAt,
        source: 'ibkr',
        mode: 'live',
        accessMode: 'READ_ONLY',
        environment: 'PAPER',
        data: {
          accountId,
          cash: [],
          positions: [],
          brokerSession: {
            source: 'IBKR_ISERVER_ACCOUNTS',
            accountId,
            listed: true,
            selected: true,
            isPaper: true,
            observedAt: priorAt,
          },
          executions: [
            {
              accountId,
              instrumentId: '2',
              executionId: 'close',
              side: 'B',
              asOf: '2026-11-24T16:00:00Z',
              symbol: 'TEST',
              currency: 'USD',
              quantity: '1',
              price: '0.70',
              commission: '0.15',
              raw: {
                sec_type: 'OPT',
                contract_description_1: 'TEST  261218C00060000',
                multiplier: 100,
                privateData: 'prior-private-field',
              },
            },
          ],
        },
      },
      0,
    );
    store.put(
      'snapshot',
      'synthetic-evidence',
      {
        accountId,
        immutable: true,
        receivedAt,
        source: 'ibkr',
        mode: 'live',
        accessMode: 'READ_ONLY',
        environment: 'PAPER',
        data: {
          accountId,
          cash: [],
          positions: [],
          brokerSession: {
            source: 'IBKR_ISERVER_ACCOUNTS',
            accountId,
            listed: true,
            selected: true,
            isPaper: true,
            observedAt: receivedAt,
          },
          executions: [
            {
              accountId,
              instrumentId: '1',
              executionId: 'sell',
              side: 'S',
              asOf: '2026-12-02T10:01:02Z',
              symbol: 'TEST',
              currency: 'USD',
              quantity: '2',
              price: '60.00',
              commission: '0.05',
              raw: { sec_type: 'STK', privateData: 'fixture-private-field' },
            },
          ],
        },
      },
      0,
    );
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH },
    });
    t.after(async () => {
      await browser.close();
    });
    const page = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 1280, height: 890 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(11000);
    const errors = [];
    const checks = [];
    const closings = [];
    let rawSent = false;
    page.on('pageerror', (e) => errors.push(e.name));
    await page.context().route('**/*', (route) => {
      const request = route.request();
      const target = new URL(request.url());
      if (target.origin !== url.origin) return route.abort();
      if (/PRIVATE|statement-private|Net Asset Value,Header/.test(request.postData() ?? ''))
        rawSent = true;
      if (target.pathname === '/api/strategy-research/detail') {
        const body = request.postDataJSON();
        if (body?.paperCheck) checks.push(body);
        if (body?.paperClose) closings.push(body.paperClose);
      }
      return route.continue();
    });
    await page.goto(url.href).catch(() => {
      throw Error('Local start failed');
    });
    const nav = page.getByRole('navigation');
    await button(nav, '持仓简报').click();
    const accounts = page.locator('select[data-feature-target="account"]');
    await accounts.selectOption({ value: accountId });
    await page.locator('.account-context strong').filter({ hasText: accountId }).waitFor();
    await button(nav, '对话').click();
    const scope = page.locator('details.permissions');
    await scope.locator('summary').first().click();
    const allow = (name) => scope.getByRole('checkbox', { name, exact: true });
    for (const name of ['确定性计算', '私人研究与策略', '券商只读']) await allow(name).check();
    if (!(await page.locator('details.research-tools').evaluate((el) => el.open)))
      await page.locator('details.research-tools > summary').click();
    await button(page, '打开策略研究榜单').click();
    const panel = page.locator('.strategy-arena');
    await panel.getByLabel('策略记录分类', { exact: true }).selectOption('SIMULATION');
    await panel.getByLabel('榜单起日', { exact: true }).fill(arenaRange.from);
    await panel.getByLabel('榜单止日', { exact: true }).fill(arenaRange.to);
    await button(panel, '刷新研究榜单').click();
    await panel
      .getByRole('button', { name: /查看研究详情/ })
      .first()
      .click();
    const compare = panel.locator('.paper-comparison');
    const load = () => button(panel, '核对已保存的 IBKR PAPER 成交').click();
    await compare.waitFor();
    assert.equal(checks.length, 0);
    await load();
    await compare.getByText('已核对一致 1 / 2 笔').waitFor();
    await compare.locator('summary').click();
    await compare
      .getByRole('listitem')
      .filter({ hasText: /close.*快照未见/ })
      .waitFor();
    assert.doesNotMatch(await panel.innerText(), /fixture-private-field/);
    assert.equal(checks.length, 1);
    assert.deepEqual(checks[0].range, arenaRange);
    assert.equal(checks[0].paperCheck.accountId, accountId);
    assert.equal(checks[0].paperCheck.history, undefined);
    const history = () => button(compare, '对照本机历史快照').click();
    await history();
    await compare.getByText('已核对一致 2 / 2 笔').waitFor();
    await compare.getByText('已核对 2 份本机快照。仅在较早快照中匹配 1 笔。').waitFor();
    assert.deepEqual(checks[1].paperCheck.history, {
      snapshotId: 'synthetic-evidence',
      snapshotRevision: 1,
    });
    const closing = panel.locator('.paper-close-review');
    await closing.locator('summary').click();
    const file = (text) => ({
      name: 'statement-private.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(text),
    });
    const chooser = closing.locator('input[type=file]');
    const submit = button(closing, '核对日结单');
    const consent = closing.getByRole('checkbox');
    const early = statementCSV('first', accountId);
    const middle = statementCSV('middle', accountId);
    const last = statementCSV('last', accountId);
    await chooser.setInputFiles(file(statementCSV('last', 'DU9876')));
    assert.equal(await submit.isDisabled(), true);
    await consent.check();
    await submit.click();
    await closing.getByText(/未读取日结单/).waitFor();
    assert.equal(closings.length, 0);
    await chooser.setInputFiles([file(last), file(early), file(middle)]);
    assert.equal(await consent.isChecked(), false);
    await consent.check();
    await submit.click();
    await closing.getByText('一致 3 / 3 个估值日').waitFor();
    await closing.getByText(/按报表净值重算/).waitFor();
    assert.equal(await chooser.inputValue(), '');
    assert.equal(await consent.isChecked(), false);
    assert.equal(closings.length, 1);
    assert.equal(rawSent, false);
    assert.deepEqual(
      closings[0].days.map((d) => d.date),
      ['2026-11-02', '2026-11-16', '2026-12-02'],
    );
    assert.doesNotMatch(JSON.stringify(closings), /PRIVATE|statement-private|Account Information/);
    const conflicting =
      middle +
      'Change in NAV,Header,Field Name,Field Value\nChange in NAV,Data,Deposits & Withdrawals,0.01\n';
    await chooser.setInputFiles([file(early), file(conflicting), file(last)]);
    await consent.check();
    await submit.click();
    await closing.getByText(/报表净出入金与策略现金流不同/).waitFor();
    assert.equal(await closing.getByText(/按报表净值重算/).count(), 0);
    assert.equal(closings[1].days[1].netDepositsCents, 1);
    await chooser.setInputFiles([file(early), file(middle), file(last)]);
    await consent.check();
    await submit.click();
    await closing.getByText('一致 3 / 3 个估值日').waitFor();
    assert.doesNotMatch(await panel.innerText(), /prior-private-field|fixture-private-field/);
    await page.setViewportSize({ width: 390, height: 844 });
    await width(page);
    await button(panel, '近90天（截至记录止日）').click();
    await closing.getByText('一致 3 / 3 个估值日').waitFor({ state: 'detached' });
    await compare.getByText('已核对一致 2 / 2 笔').waitFor({ state: 'detached' });
    await load();
    await compare.getByText('已核对一致 1 / 4 笔').waitFor();
    assert.equal(checks.length, 3);
    await history();
    await compare.getByText('已核对一致 2 / 4 笔').waitFor();
    assert.equal(checks.length, 4);
    await width(page);
    await allow('券商只读').uncheck();
    await compare.waitFor({ state: 'detached' });
    await closing.waitFor({ state: 'detached' });
    assert.equal(await page.getByText(/已核对一致/).count(), 0);
    assert.equal(store.list('snapshot').length, 2);
    assert.equal(store.list('tradeIntent').length, 0);
    assert.equal(modelCalls, 0);
    assert.deepEqual(errors, []);
  },
);

test(
  'changing accounts in another tab hides old data before the server reread, even if the previous write response arrives later',
  { timeout: 55000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'selection-check-'));
    const runtime = await createStandaloneRuntime({
      home,
      config: {
        scheduler: { enabled: false },
        providers: {
          mode: 'synthetic',
          ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
          fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
        },
      },
      runner: async () => {
        throw Error('No model');
      },
    });
    const server = await startTradingServer({ runtime, port: 0 });
    t.after(async () => {
      await server.close();
      rmSync(home, { recursive: true, force: true });
    });
    const url = new URL(server.url);
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH },
    });
    const context = await browser.newContext({
      locale: 'zh-CN',
      viewport: { width: 1280, height: 840 },
      serviceWorkers: 'block',
    });
    t.after(() => browser.close());
    context.setDefaultTimeout(7500);
    await context.route('**/*', (r) =>
      new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
    );
    const a = await context.newPage();
    await a.goto(url.href).catch(() => {
      throw Error('Local fixture launch failed');
    });
    const select = (p) => p.locator('select[data-feature-target="account"]');
    const selected = (p, id) =>
      p.locator('.account-context strong').filter({ hasText: id }).waitFor();
    const open = async (p) => button(p.getByRole('navigation'), '持仓简报').click();
    await open(a);
    await select(a).selectOption({ value: 'DU1' });
    await selected(a, 'DU1');
    const b = await context.newPage();
    await b.goto(a.url());
    await open(b);
    await selected(b, 'DU1');
    await select(b).waitFor();
    await select(a).waitFor();
    const pausedRead = Promise.withResolvers();
    const started = Promise.withResolvers();
    await a.route('**/api/session/account-selection', async (r) => {
      if (r.request().method() !== 'GET') return r.continue();
      started.resolve();
      await pausedRead.promise;
      await r.continue();
    });
    try {
      await select(b).selectOption({ value: 'DU2' });
      await selected(b, 'DU2');
      await started.promise;
      await a.getByText('正在核对服务端账户选择…').waitFor({ timeout: 2000 });
      assert.equal(await select(a).count(), 0);
      assert.doesNotMatch(await a.locator('.account-context').innerText(), /DU1/);
    } finally {
      pausedRead.resolve();
    }
    await selected(a, 'DU2');
    await a.unroute('**/api/session/account-selection');
    const write = Promise.withResolvers();
    const changed = Promise.withResolvers();
    await a.route('**/api/session/account-selection', async (r) => {
      if (r.request().method() !== 'POST') return r.continue();
      const response = await r.fetch();
      changed.resolve();
      await write.promise;
      return r.fulfill({ response });
    });
    try {
      await select(a).selectOption({ value: 'DU1' });
      await changed.promise;
      await b.reload();
      await open(b);
      await selected(b, 'DU1');
      await select(b).selectOption({ value: 'DU2' });
      await selected(b, 'DU2');
    } finally {
      write.resolve();
    }
    await selected(a, 'DU2');
    await select(a).waitFor();
    assert.equal(await select(a).inputValue(), 'DU2');
    assert.equal(await select(b).inputValue(), 'DU2');
    assert.equal(runtime.service.store.list('tradeIntent').length, 0);
  },
);

test(
  'the standalone study reads exactly two directions from an in-memory provider, keeps the COMBO blocked and removes results on revocation',
  { timeout: 70000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'study-ui-'));
    const config = {
      mode: 'synthetic',
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] },
      fixtures: { 'broker.accounts': [{ accountId: 'DU1' }] },
    };
    const year = new Date().getUTCFullYear() + 1;
    const suffix = String(year).slice(-2);
    const calls = [];
    const referenceSearches = [];
    let listings = [];
    const guard = [];
    const providers = createProviders(config, {
      env: {},
      fetchImpl: async () => {
        guard.push('network');
        throw Error('no network');
      },
    });
    const reader = {
      get: async (source, path, params) => {
        assert.equal(source, 'ibkr');
        if (path === '/iserver/accounts')
          return { accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true };
        if (path === '/iserver/secdef/search' && params.symbol === 'INDEX') {
          referenceSearches.push(params);
          return [
            {
              symbol: 'INDEX',
              conid: 12,
              description: 'NYSE',
              sections: [{ secType: 'STK' }, { secType: 'OPT', months: 'JAN' + suffix + ';' }],
            },
          ];
        }
        if (path === '/iserver/secdef/search')
          return [
            {
              symbol: 'TEST',
              conid: 10,
              description: listings.shift() ?? 'NASDAQ',
              sections: [{ secType: 'STK' }, { secType: 'OPT', months: 'JAN' + suffix + ';' }],
            },
          ];
        if (path === '/iserver/secdef/strikes') return { call: [100], put: [100] };
        if (path === '/iserver/secdef/info')
          return [
            {
              symbol: 'TEST',
              maturityDate: year + '0115',
              right: 'C',
              secType: 'OPT',
              strike: 100,
              conid: 11,
              currency: 'USD',
              multiplier: '100',
            },
          ];
        if (path === '/iserver/marketdata/snapshot')
          return [
            { conid: '11', 84: '2', 86: '2.2', 7638: '51', 6509: 'RpB', _updated: Date.now() },
          ];
        if (
          ['/iserver/contract/10/info-and-rules', '/iserver/contract/11/info-and-rules'].includes(
            path,
          )
        ) {
          const option = path.includes('/11/');
          calls.push([option ? '11' : '10', params.isBuy]);
          return {
            symbol: 'TEST',
            currency: 'USD',
            instrument_type: option ? 'OPT' : 'STK',
            con_id: option ? 11 : 10,
            ...(option
              ? { local_symbol: 'TEST  ' + suffix + '0115C00100000', multiplier: '100' }
              : {}),
            rules: {
              canTradeAcctIds: ['DU1'],
              orderTypes: option ? ['limit'] : ['stop_limit', 'limit'],
              tifTypes: option ? ['GTC/o'] : ['DAY/o'],
            },
          };
        }
        guard.push('unknown');
        throw Error('unexpected provider operation');
      },
    };
    const runtime = await createStandaloneRuntime({
      home,
      config: { scheduler: { enabled: false }, providers: config },
      providers: {
        ...providers,
        ibkrOptions: (accountId, query, signal) =>
          readIbkrOptions(
            reader,
            { mode: 'live', ibkr: { accountIds: ['DU1'], paperOnly: true } },
            accountId,
            query,
            signal,
          ),
      },
      runner: async () => {
        guard.push('model');
        throw Error('no model');
      },
    });
    const server = await startTradingServer({ runtime, port: 0 });
    t.after(async () => {
      await server.close();
      rmSync(home, { recursive: true, force: true });
    });
    const url = new URL(server.url);
    const store = runtime.service.store;
    const instance = createOrderStudyAdapter({
      store,
      now: Date.now,
      configured: () => false,
      listed: () => false,
    });
    const spec = {
      ...combo,
      legs: [combo.legs[0], { ...combo.legs[1], expiration: year + '-01-15', strike: '100' }],
    };
    const saved = instance.create(
      study(spec, {
        startsAt: new Date(Date.now() - 1000).toISOString(),
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      }),
      { actor: 'human', signal: new AbortController().signal },
    );
    for (const rule of [oco, cross]) {
      instance.create(
        study(
          rule,
          {
            startsAt: new Date(Date.now() - 1000).toISOString(),
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
          },
          rule.kind,
        ),
        { actor: 'human', signal: new AbortController().signal },
      );
    }
    const original = store.list('orderStudy');
    assert.equal(saved.capability.status, 'BLOCKED');
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH },
    });
    t.after(() => browser.close());
    const p = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 390, height: 844 },
      serviceWorkers: 'block',
    });
    p.setDefaultTimeout(9000);
    p.on('pageerror', (e) => guard.push(e.name));
    await p
      .context()
      .route('**/*', (r) =>
        new URL(r.request().url()).origin === url.origin ? r.continue() : r.abort(),
      );
    await p.goto(url.href).catch(() => {
      throw Error('Local fixture failed to open');
    });
    const nav = p.getByRole('navigation');
    await button(nav, '持仓简报').click();
    await p.locator('select[data-feature-target="account"]').selectOption('DU1');
    await p.locator('.account-context strong').filter({ hasText: 'DU1' }).waitFor();
    await button(nav, '对话').click();
    const scope = p.locator('details.permissions');
    await scope.locator('summary').first().click();
    const allow = (name) => scope.getByRole('checkbox', { name, exact: true });
    for (const name of ['私人研究与策略', '订单拟定/查询', '券商只读', '市场数据', '确定性计算'])
      await allow(name).check();
    await p
      .locator('details.task-workbench > summary')
      .filter({ hasText: '研究与交易任务' })
      .click();
    await button(p, '拟定订单').click();
    await button(p, '条件与多腿演练').click();
    await button(p, '读取本地演练').click();
    await p.getByRole('button', { name: /Local scenario.*COMBO/ }).click();
    const box = p.locator('.study-rule-read');
    await box.waitFor();
    assert.equal(calls.length, 0);
    await button(box, '只读查询各腿的 IBKR 规则').click();
    await box.getByText(/未见计划有效期 DAY/).waitFor();
    assert.deepEqual(calls, [
      ['10', 'false'],
      ['11', 'true'],
    ]);
    assert.equal(await box.locator('li').count(), 2);
    await box.getByText(/底层股票.*TEST.*10.*NASDAQ/).waitFor();
    await box.getByText(/规则分次查询/).waitFor();
    assert.equal(await box.locator('.study-read-window time').count(), 2);
    // A fresh request must remove old results even if only the final lookup disagrees.
    listings = ['NASDAQ', 'NYSE'];
    await button(box, '只读查询各腿的 IBKR 规则').click();
    await box.getByText(/上市地不一致/).waitFor();
    assert.equal(await box.locator('li,.study-read-window').count(), 0);
    assert.deepEqual(calls.slice(2), [
      ['10', 'false'],
      ['11', 'true'],
    ]);
    await p.getByText(/含股票的智能路由组合可能分腿成交/).waitFor();
    await p.getByRole('button', { name: /Local scenario.*OCO/ }).click();
    await p.getByText(/默认 OCA 按成交联动/).waitFor();
    const limits = p.locator('.study-restrictions');
    assert.equal(await limits.evaluate((node) => node.open), false);
    await limits.locator('summary').click();
    await limits.getByText(/适配器不支持券商 OCO 互斥/).waitFor();
    await limits.locator('summary').click();
    assert.equal(await box.locator('li').count(), 0);
    await button(box, '只读查询各腿的 IBKR 规则').click();
    await box.getByText(/未报告对应类型.*触价限价单.*LIT/).waitFor();
    assert.equal(await box.locator('li').count(), 1);
    await p.getByRole('button', { name: /Local scenario.*PRICE_CONDITION/ }).click();
    assert.equal(await box.locator('li').count(), 0);
    await button(box, '只读核对合约和参考股票').click();
    await box
      .locator('.study-reference')
      .filter({ hasText: /已核对参考股票.*INDEX.*12/ })
      .waitFor();
    assert.equal(await box.locator('li').count(), 1);
    assert.deepEqual(referenceSearches, [{ symbol: 'INDEX', secType: 'STK' }]);
    await box.getByText(/规则分次查询/).waitFor();
    assert.deepEqual(calls.slice(4), [
      ['10', 'false'],
      ['10', 'false'],
    ]);
    await p.getByText(/券商执行已阻断/).waitFor();
    assert.equal(await p.locator('.human-review').count(), 0);
    await width(p);
    await allow('券商只读').uncheck();
    await box.waitFor({ state: 'detached' });
    assert.equal(await p.getByText(/未见计划有效期/).count(), 0);
    assert.equal(await p.locator('.study-reference').count(), 0);
    assert.deepEqual(store.list('orderStudy'), original);
    assert.equal(store.list('tradeIntent').length, 0);
    assert.deepEqual(guard, []);
  },
);

test(
  'desktop capital tracking can explicitly reuse a checked PAPER snapshot and still requires a human decision',
  { timeout: 90000 },
  async (t) => {
    const home = mkdtempSync(join(tmpdir(), 'funding-check-'));
    let reads = 0;
    const runtime = await createStandaloneRuntime({
      home,
      config: providerConfig(),
      providers: accountProvider(async () => {
        reads++;
        return sample(new Date().toISOString());
      }),
      runner: async () => assert.fail('No model'),
    });
    const { store } = runtime.service;
    const server = await startTradingServer({ runtime, port: 0 });
    t.after(async () => {
      await server.close();
      rmSync(home, { recursive: true, force: true });
    });
    seedFunding(store, Date.now);
    createExecutionBudgets({ store, now: Date.now, allowedAccounts: () => ['DU1'] }).save(
      budget,
      'HUMAN_UI',
    );
    const url = new URL(server.url);
    const executablePath =
      process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
    const browser = await chromium.launch({
      executablePath,
      channel: executablePath ? undefined : 'chrome',
      env: { HOME: home, TMPDIR: home, PATH: process.env.PATH },
    });
    t.after(() => browser.close());
    const page = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 1280, height: 890 },
      serviceWorkers: 'block',
    });
    page.setDefaultTimeout(11000);
    const errors = [];
    const actions = [];
    page.on('pageerror', (e) => errors.push(e.name));
    await page.context().route('**/*', (route) => {
      const req = route.request();
      const target = new URL(req.url());
      if (target.origin !== url.origin) return route.abort();
      if (target.pathname === '/api/human/funding/status') {
        const body = req.postDataJSON();
        actions.push(body.refresh ? 'read' : body.useProtection ? 'use' : 'local');
      }
      return route.continue();
    });
    await page.goto(url.href).catch(() => {
      throw Error('Local start failed');
    });
    const nav = page.getByRole('navigation');
    await button(nav, '持仓简报').click();
    await page.locator('select[data-feature-target="account"]').selectOption({ value: 'DU1' });
    await page.locator('.account-context strong').filter({ hasText: 'DU1' }).waitFor();
    await button(nav, '收件箱').click();
    await page.locator('summary[data-feature-target="funding"]').click();
    const tracking = page.locator('[data-tracking]');
    await tracking.locator('[name="trackingAccess"]').check();
    assert.equal(reads, 0);
    await button(tracking, '刷新并保存账户快照').click();
    const review = async () => {
      await tracking.locator('[name="trackingAmount"]').fill('1000');
      await button(tracking, '核对跟踪金额').click();
      await tracking.locator('[name="trackingAcknowledged"]').waitFor();
    };
    await review();
    assert.equal(reads, 1);
    await page.locator('summary[data-feature-target="budget"]').click();
    const risk = page.getByRole('region', { name: '整户保护复核 · DU1' });
    await risk.locator('[name="grantProtection"]').check();
    await button(risk, '刷新并复核账户').click();
    await risk.locator('[data-protection="CHECKED"]').waitFor();
    await tracking.locator('[name="trackingAcknowledged"]').waitFor({ state: 'detached' });
    assert.equal(store.list('fundingDecision').length, 0);
    await button(tracking, '读取本地跟踪记录').click();
    const use = button(tracking, '使用已复核的账户保护快照');
    await use.waitFor();
    assert.equal(reads, 2);
    assert.deepEqual(actions, ['read', 'local']);
    await use.click();
    await tracking
      .locator('[data-tracking-status="NOT_TRACKED"][data-protection="CHECKED"]')
      .waitFor();
    await review();
    const confirm = button(tracking, '【Human in the loop】');
    assert.equal(await confirm.isDisabled(), true);
    assert.equal(store.list('fundingDecision').length, 0);
    await tracking.locator('[name="trackingAcknowledged"]').check();
    await confirm.click();
    await tracking.locator('[data-tracking-status="ACTIVE"]').waitFor();
    assert.equal(store.list('fundingDecision').length, 1);
    assert.equal(reads, 2);
    assert.deepEqual(actions, ['read', 'local', 'use']);
    await width(page);
    await button(tracking, '刷新并保存账户快照').click();
    await risk.locator('[data-protection="CHECKED"]').waitFor({ state: 'detached' });
    await tracking.locator('[data-tracking-status="ACTIVE"]').waitFor();
    assert.equal(reads, 3);
    assert.equal(store.list('tradeIntent').length, 0);
    assert.deepEqual(errors, []);
  },
);
