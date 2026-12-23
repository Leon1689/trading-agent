// Synthetic only. The test has no configurable gateway, broker profile, session URL or real data.
// Never run the browser steps against an externally supplied server. All gateway I/O stays in memory.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { openOrderDesk } from './ibkr-paper-orders.mjs';

const account = 'DUT000001';
const conid = 1001;
function exampleBroker(manual, inactive) {
  let missingFromList = false;
  let detailReads = 0;
  let awaitingReply = false;
  let order = null;
  const writes = [];
  const receipts = [];
  let histories = 0;
  let previews = 0;
  async function respond(input, options) {
    const u = new URL(input);
    assert.equal(u.origin, 'https://localhost:59999');
    assert.equal(u.pathname.startsWith('/v1/api/'), true);
    const path = u.pathname.slice('/v1/api'.length);
    const method = options.method;
    const body = options.body ? JSON.parse(options.body) : null;
    if (path === '/iserver/auth/status' && method === 'POST')
      return Response.json({ authenticated: true, connected: true, competing: false });
    if (path === '/pa/transactions' && method === 'POST') {
      assert.deepEqual(body, { acctIds: [account], conids: [conid], currency: 'USD', days: 7 });
      histories++;
      assert.ok(missingFromList);
      const at = Date.now();
      return Response.json({
        rc: 0,
        id: 'getTransactions',
        currency: 'USD',
        from: at - 604800000,
        to: at,
        includesRealTime: false,
        transactions: [
          {
            acctid: account,
            conid,
            cur: 'USD',
            qty: 1,
            type: 'Buy',
            date: new Date(at - 1000).toISOString(),
            desc: 'omit-broker-text',
          },
        ],
      });
    }
    if (method === 'GET') {
      if (path === '/iserver/secdef/search') {
        assert.equal(u.searchParams.get('symbol'), 'TEST');
        assert.equal(u.searchParams.get('secType'), 'STK');
        return Response.json([
          {
            symbol: 'TEST',
            conid,
            description: 'Synthetic equity',
            companyName: 'Test Co',
            sections: [{ secType: 'STK' }],
          },
        ]);
      }
      if (path === '/iserver/accounts')
        return Response.json({ accounts: [account], selectedAccount: account, isPaper: true });
      if (path === '/portfolio/accounts') return Response.json([{ id: account, currency: 'USD' }]);
      if (path === '/portfolio/' + account + '/positions/0') return Response.json([]);
      if (path === '/iserver/contract/1001/info-and-rules')
        return Response.json({
          con_id: conid,
          symbol: 'TEST',
          currency: 'USD',
          instrument_type: 'STK',
          multiplier: null,
        });
      if (path === '/iserver/marketdata/snapshot')
        return Response.json([
          { conid, 31: '10.50', 84: '10.49', 86: '10.51', 6509: 'D', _updated: Date.now() },
        ]);
      if (path === '/iserver/account/orders') {
        const blank = missingFromList || u.searchParams.get('force') === 'true';
        if (!blank && order && !awaitingReply) receipts.push([order.status, order.price]);
        return Response.json({
          snapshot: true,
          orders: blank || !order || awaitingReply ? [] : [order],
        });
      }
      if (path === '/iserver/account/order/status/901' && order) {
        detailReads++;
        if (missingFromList) return new Response('Synthetic service unavailable', { status: 503 });
        return Response.json({
          order_id: 901,
          account,
          conid,
          symbol: 'TEST',
          side: 'B',
          sec_type: 'STK',
          currency: 'USD',
          order_type: 'LMT',
          tif: 'DAY',
          order_status: order.status,
          ...(inactive
            ? { order_status_description: 'Order Not Submitted', cannot_cancel_order: true }
            : {}),
          order_not_editable: false,
          size: '1.0',
          cum_fill: '0.0',
          total_size: '1.0',
          limit_price: String(order.price),
          editable_fields: 'price,quantity',
        });
      }
    }
    if (method === 'POST' && path === '/iserver/account/' + account + '/orders/whatif') {
      assert.equal(body.orders.length, 1);
      assert.equal(body.orders[0].acctId, account);
      assert.equal(body.orders[0].price, order ? 10.24 : 10.25);
      previews++;
      return Response.json({ amount: { commission: '1.00 USD' }, warn: 'Synthetic preview only' });
    }
    if (method === 'POST' && path === '/iserver/account/' + account + '/orders') {
      assert.equal(order, null);
      assert.equal(body.orders.length, 1);
      const f = body.orders[0];
      assert.equal(f.acctId, account);
      assert.deepEqual(
        [f.conid, f.side, f.orderType, f.tif, f.quantity, f.price, f.outsideRTH],
        [conid, 'BUY', 'LMT', 'DAY', 1, 10.25, false],
      );
      order = {
        account,
        acct: account,
        orderId: 901,
        order_ref: f.cOID,
        conid,
        ticker: 'TEST',
        cashCcy: 'USD',
        side: 'BUY',
        secType: 'STK',
        price: 10.25,
        totalSize: 1,
        filledQuantity: 0,
        remainingQuantity: 1,
        orderType: 'Limit',
        origOrderType: 'LMT',
        timeInForce: inactive ? 'CLOSE' : 'DAY',
        status: inactive ? 'Inactive' : 'PreSubmitted',
      };
      writes.push('SUBMIT');
      if (inactive)
        return Response.json([{ order_id: '901', error: 'synthetic ambiguous acknowledgement' }]);
      if (manual) {
        awaitingReply = true;
        return Response.json([
          {
            id: 'synthetic-message',
            message: ['Synthetic limit warning'],
            isSuppressed: false,
            messageIds: ['fixture'],
          },
        ]);
      }
      return Response.json([
        { order_id: '901', order_status: order.status, local_order_id: f.cOID },
      ]);
    }
    if (
      method === 'POST' &&
      path === '/iserver/reply/synthetic-message' &&
      order &&
      awaitingReply
    ) {
      assert.deepEqual(body, { confirmed: true });
      awaitingReply = false;
      writes.push('REPLY');
      return Response.json([
        {
          order_id: 901,
          order_status: order.status,
          local_order_id: order.order_ref,
          encrypt_message: '1',
        },
      ]);
    }
    if (path === '/iserver/account/' + account + '/order/901' && order && !awaitingReply) {
      if (method === 'POST') {
        assert.deepEqual(
          [
            body.acctId,
            body.conid,
            body.cOID,
            body.side,
            body.tif,
            body.quantity,
            body.price,
            body.outsideRTH,
          ],
          [account, conid, order.order_ref, 'BUY', 'DAY', 1, 10.24, false],
        );
        order.price = 10.24;
        writes.push('AMEND');
        return Response.json([
          { order_id: '901', order_status: order.status, local_order_id: order.order_ref },
        ]);
      }
      if (method === 'DELETE') {
        assert.equal(body, null);
        writes.push('CANCEL');
        order.status = 'Cancelled';
        order.remainingQuantity = 0;
        return Response.json({ msg: 'Request was submitted', order_id: 901, conid, account });
      }
    }
    throw Error('Unexpected request to the in-memory fixture');
  }
  return {
    respond,
    writes,
    originalReference: () => order?.order_ref,
    histories: () => histories,
    receipts,
    previews: () => previews,
    detailReads: () => detailReads,
    setMissing: (value) => {
      missingFromList = value;
    },
  };
}
function bindOrderHome(t, isolated) {
  const previous = process.env.HOME;
  process.env.HOME = isolated;
  let opening;
  // A timed-out test can still finish its own finally block during the next scenario.
  // Give the runner ownership of HOME and wait for any startup already reading it.
  t.after(async () => {
    try {
      await opening;
    } finally {
      if (previous === undefined) delete process.env.HOME;
      else process.env.HOME = previous;
    }
  });
  return async (args) => {
    t.signal.throwIfAborted();
    assert.equal(process.env.HOME, isolated);
    opening = openOrderDesk(args);
    try {
      const desk = await opening;
      if (t.signal.aborted) {
        await desk.close();
        t.signal.throwIfAborted();
      }
      return desk;
    } finally {
      opening = undefined;
    }
  };
}

for (const scenario of ['inactive', 'draft', 'manual']) {
  const manual = scenario === 'manual';
  const inactive = scenario === 'inactive';
  test(
    inactive
      ? 'IBKR PAPER UI: the original inactive order survives an uncertain submission and exposes only readback'
      : manual
        ? 'IBKR PAPER UI: start empty, choose a synthetic contract, approve a warning and read back price and cancellation'
        : 'IBKR PAPER UI: a synthetic stock order requires three independent reviews and a final cancellation readback',
    { timeout: 180000 },
    async (t) => {
      const isolated = mkdtempSync(join(tmpdir(), 'paper-orders-ui-'));
      const openIsolated = bindOrderHome(t, isolated);
      const broker = exampleBroker(manual, inactive);
      const expectedWrites = manual
        ? ['SUBMIT', 'REPLY', 'AMEND', 'CANCEL']
        : ['SUBMIT', 'AMEND', 'CANCEL'];
      t.mock.method(globalThis, 'fetch', broker.respond);
      let app;
      let browser;
      let phase = 'initialization';
      try {
        const command = ['--authorize-selected-paper', '--allow-price-change', '--port', '59999'];
        const args = [...command, '--buy-draft', 'TEST', '1001', '1', '10.25'];
        app = await openIsolated(manual ? command : args);
        assert.equal(app.draft, manual ? 'NONE' : 'CREATED');
        assert.equal(broker.previews(), 0);
        assert.equal(broker.writes.length, 0);
        const executablePath =
          process.env.CHROME_PATH ||
          [
            '/usr/bin/google-chrome',
            '/usr/bin/chromium',
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          ].find((p) => existsSync(p));
        browser = await chromium.launch({
          executablePath,
          channel: executablePath ? undefined : 'chrome',
          env: { HOME: isolated, TMPDIR: isolated, PATH: process.env.PATH },
        });
        const context = await browser.newContext({
          viewport: manual ? { width: 1366, height: 920 } : { width: 390, height: 844 },
          locale: 'zh-CN',
          serviceWorkers: 'block',
        });
        const page = await context.newPage();
        page.setDefaultTimeout(25000);
        const origin = new URL(app.url).origin;
        await page.route('**/*', (r) =>
          new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
        );
        const button = (name) => page.getByRole('button', { name, exact: true });
        const go = async (name, endpoint) => {
          phase = name;
          t.diagnostic(name + ' / synthetic events ' + broker.writes.length);
          const received = page.waitForResponse((r) =>
            new URL(r.url()).pathname.endsWith(endpoint),
          );
          const [, result] = await Promise.all([button(name).click(), received]);
          if (!result.ok()) t.diagnostic('Synthetic HTTP ' + result.status());
          assert.ok(result.ok(), name + ' HTTP ' + result.status());
        };
        const confirm = async (kind, count) => {
          phase = 'synthetic UI ' + kind;
          t.diagnostic(phase);
          const change = kind === 'AMEND';
          const control = change
            ? page.locator('[name="amendChecked"]')
            : page.getByRole('checkbox', { name: /我已逐项核对/ });
          const action = page.getByRole('button', { name: /Human in the loop/ });
          await action.waitFor();
          assert.equal(broker.writes.length, count);
          assert.equal(await action.isDisabled(), true);
          await control.check();
          assert.equal(broker.writes.length, count);
          const done = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/confirm'));
          const [, response] = await Promise.all([action.click(), done]);
          assert.ok(response.ok(), kind + ' HTTP ' + response.status());
          assert.equal(broker.writes[count], kind);
          await action.waitFor({ state: 'hidden' });
        };
        phase = 'select a synthetic account';
        await page.goto(app.url);
        const nav = page.getByRole('navigation');
        await nav.getByRole('button', { name: '持仓简报', exact: true }).click();
        const selection = page.locator('select[data-feature-target="account"]');
        await selection.locator('option').nth(1).waitFor({ state: 'attached' });
        await selection.selectOption({ value: account });
        await page.locator('.account-context strong').filter({ hasText: account }).waitFor();
        if (manual) {
          phase = 'manual form';
          await nav.getByRole('button', { name: '对话', exact: true }).click();
          await page.locator('details.permissions > summary').click();
          await page.getByRole('checkbox', { name: '订单拟定/查询', exact: true }).click();
          const permission = page
            .locator('details.permissions label')
            .filter({ hasText: '订单拟定/查询' })
            .locator('input');
          assert.equal(await permission.isChecked(), true);
          await page
            .locator('details.task-workbench > summary')
            .filter({ hasText: '研究与交易任务' })
            .click();
          await button('拟定订单').click();
          const form = page.locator('.task-workbench form.task-form');
          assert.equal(await form.locator('[name=accountId]').inputValue(), account);
          const fill = async (name, v) => form.locator('[name=' + name + ']').fill(v);
          await fill('symbol', 'OLD');
          await fill('quantity', '2');
          await fill('limitPrice', '20.50');
          await fill('conid', '999');
          await form.locator('[name=side]').selectOption('SELL');
          await form.locator('[name=positionEffect]').selectOption('CLOSE');
          await form.locator('[name=timeInForce]').selectOption('GTC');
          const taskBodies = [];
          page.on('request', (r) => {
            if (new URL(r.url()).pathname === '/api/tasks/draft_order')
              taskBodies.push(r.postDataJSON());
          });
          phase = 'local entry never requests a preview or retains a different contract';
          await button('用一句话填写股票条件').click();
          const sheet = form.getByRole('dialog');
          const sentence = sheet.getByRole('textbox');
          assert.equal(await sentence.inputValue(), '');
          const words = '买入开仓 TEST 1 股，限价 10.25 美元，当日有效';
          await sentence.fill('不要' + words);
          await button('填入表单并核对').click();
          await sheet.getByRole('alert').waitFor();
          assert.equal(await form.locator('[name=symbol]').inputValue(), 'OLD');
          assert.equal(await form.locator('[name=conid]').inputValue(), '999');
          await sentence.press('Escape');
          await sheet.waitFor({ state: 'hidden' });
          await button('用一句话填写股票条件').click();
          assert.equal(await sentence.inputValue(), '');
          await sentence.fill(words);
          await button('填入表单并核对').click();
          await sheet.waitFor({ state: 'hidden' });
          for (const [name, value] of Object.entries({
            accountId: account,
            side: 'BUY',
            positionEffect: 'OPEN',
            timeInForce: 'DAY',
            symbol: 'TEST',
            quantity: '1',
            limitPrice: '10.25',
            conid: '',
          })) {
            assert.equal(await form.locator('[name=' + name + ']').inputValue(), value, name);
          }
          assert.equal(broker.previews(), 0);
          assert.equal(broker.writes.length, 0);
          assert.equal(taskBodies.length, 0);
          await go('准备未提交草案', '/api/tasks/draft_order');
          assert.equal(taskBodies.length, 1);
          assert.equal(taskBodies[0].input.intent.conid, undefined);
          assert.equal(JSON.stringify(taskBodies).includes(words), false);
          phase = 'stock candidates from contract lookup';
          const candidate = button('选择此股票合约并预览');
          await candidate.waitFor();
          assert.equal(broker.previews(), 0);
          assert.equal(broker.writes.length, 0);
          assert.equal(await candidate.count(), 1);
          await go('选择此股票合约并预览', '/api/tasks/draft_order');
          assert.equal(broker.previews(), 1);
          assert.equal(broker.writes.length, 0);
          await button('前往收件箱核对当前草案').click();
        } else {
          await nav.getByRole('button', { name: '收件箱', exact: true }).click();
          await go('刷新券商预览', '/preview');
        }
        phase = 'inbox preview';
        await page.getByText('Synthetic preview only', { exact: true }).waitFor();
        await go('核对并生成冻结确认卡', '/challenge');
        if (scenario === 'draft') {
          phase = 'invalidate a checked review in a second synthetic tab';
          const review = page.getByRole('button', { name: /Human in the loop/ });
          await page.getByRole('checkbox', { name: /我已逐项核对/ }).check();
          assert.ok(await review.isEnabled());
          const other = await page.context().newPage();
          await other.route('**/*', (r) =>
            new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
          );
          phase = 'open a second account view';
          await other.goto(page.url());
          await other
            .getByRole('navigation')
            .getByRole('button', { name: '持仓简报', exact: true })
            .click();
          const select = other.locator('select[data-feature-target="account"]');
          phase = 'clear the selected account in the second tab';
          await select.selectOption({ value: '' });
          await other
            .locator('.account-context strong')
            .filter({ hasText: '未限定账户' })
            .waitFor();
          await review.waitFor({ state: 'detached' });
          assert.equal(broker.writes.length, 0);
          phase = 'return to the original account';
          await select.selectOption({ value: account });
          await page.locator('.account-context strong').filter({ hasText: account }).waitFor();
          await other.close();
          await page.bringToFront();
          phase = 'require new approval on returning';
          await button('核对并生成冻结确认卡').waitFor();
          assert.equal(await review.count(), 0);
          assert.equal(broker.writes.length, 0);
          await go('核对并生成冻结确认卡', '/challenge');
          assert.equal(
            await page.getByRole('checkbox', { name: /我已逐项核对/ }).isChecked(),
            false,
          );
        }
        await confirm('SUBMIT', 0);
        if (inactive) {
          phase = 'ambiguous submission';
          await page.locator('.order-card .status-unknown').waitFor();
        }
        if (manual) {
          phase = 'separate simulated warning review';
          await page.getByText('Synthetic limit warning', { exact: true }).first().waitFor();
          assert.deepEqual(broker.writes, ['SUBMIT']);
          await go('核对本次券商警告', '/challenge');
          await confirm('REPLY', 1);
        }
        await go('只读查询最新状态', '/refresh');
        await page.locator('.receipt').filter({ hasText: '1' }).waitFor();
        if (inactive) {
          phase = 'checking the inactive receipt and available actions';
          const problem = page.locator('[data-order-inactive]');
          await problem.waitFor();
          for (const message of [
            'Order Not Submitted',
            '当前不可撤单',
            '有效期不一致',
            'CLOSE',
            'DAY',
          ])
            assert.ok((await problem.innerText()).includes(message));
          assert.equal(await page.locator('.order-card .status-inactive').count(), 1);
          assert.equal(await page.locator('[data-order-file]').count(), 1);
          assert.equal(await button('只读核对近 7 天活动').count(), 0);
          for (const name of [
            '准备撤单确认',
            '检查改价条件',
            '保存替代计划',
            '核对并生成冻结确认卡',
          ])
            assert.equal(await button(name).count(), 0);
          assert.equal(
            await page.locator('[data-price-change],.order-replacement,.human-review').count(),
            0,
          );
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            true,
          );
          await go('只读查询最新状态', '/refresh');
          await problem.waitFor();
          assert.equal(broker.previews(), 1);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          assert.deepEqual(broker.receipts.at(-1), ['Inactive', 10.25]);
          phase = 'simulated reconnect with an empty list and unavailable detail';
          const beforeRead = broker.detailReads();
          broker.setMissing(true);
          await go('只读查询最新状态', '/refresh');
          const missing = page.locator('[data-order-unmatched]');
          await missing.waitFor();
          await page.locator('.order-card .status-unmatched').waitFor();
          assert.equal(broker.detailReads(), beforeRead + 1);
          assert.ok((await missing.innerText()).includes('单笔详情暂不可用'));
          assert.ok((await missing.innerText()).includes('上次已知记录'));
          assert.equal(await problem.count(), 0);
          assert.equal(
            await page.locator('[data-price-change],.order-replacement,.human-review').count(),
            0,
          );
          assert.equal(await button('准备撤单确认').count(), 0);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          phase = 'statement stays in browser and cannot change the order';
          const checkFile = page.locator('[data-order-file]');
          await checkFile.locator('summary').first().click();
          const day = new Date().toISOString().slice(0, 10);
          const statement = [
            'Statement,Header,Field Name,Field Value',
            'Statement,Data,Title,Activity Statement',
            'Statement,Data,Period,' + day,
            'Account Information,Header,Field Name,Field Value',
            'Account Information,Data,Name,PRIVATE-LOCAL-CSV',
            'Account Information,Data,Account,' + account,
            'Account Information,Data,Base Currency,USD',
            'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity',
            'Trades,Data,Order,Stocks,USD,TEST,1',
          ].join('\n');
          const uploaded = [];
          page.on('request', (r) => {
            if (r.postData()?.includes('PRIVATE-LOCAL-CSV')) uploaded.push(r.method());
          });
          const picker = checkFile.locator('input[type=file]');
          const loadFile = (text) =>
            picker.setInputFiles({
              name: 'statement.csv',
              mimeType: 'text/csv',
              buffer: Buffer.from(text),
            });
          await loadFile(statement.replace(account, 'DU9876'));
          await checkFile.getByRole('alert').waitFor();
          await loadFile(statement);
          await checkFile.getByText(/报表中有同股票同方向交易/).waitFor();
          assert.equal(await picker.inputValue(), '');
          const ref = broker.originalReference();
          assert.ok(ref);
          const columns = await checkFile.locator('code').textContent();
          await loadFile(
            columns +
              '\n' +
              [
                account,
                day,
                'STK',
                'USD',
                'TEST',
                conid,
                'BUY',
                '1',
                '10.25',
                '-0.29',
                'USD',
                ref,
                'test.002.01.01',
              ].join(','),
          );
          await checkFile.getByText(/参考号相符 1 笔，共 1 股，佣金合计 -0.29 USD/).waitFor();
          assert.equal(await button('准备撤单确认').count(), 0);
          assert.deepEqual(uploaded, []);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          assert.equal(broker.histories(), 0);
          await checkFile.locator('summary').first().click();
          await checkFile.getByText(/参考号相符/).waitFor({ state: 'detached' });
          phase = 'independent read returns only an unlinked activity clue';
          assert.equal(broker.histories(), 0);
          await go('只读核对近 7 天活动', '/history');
          await page.getByText('同合约有同方向交易，无法确认来自本单。', { exact: true }).waitFor();
          await page.getByText(/未含实时数据/).waitFor();
          assert.equal(broker.histories(), 1);
          assert.equal(await page.getByText(/omit-broker-text/).count(), 0);
          assert.equal(await button('准备撤单确认').count(), 0);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          await go('只读核对近 7 天活动', '/history');
          await page.getByText(/后手动复查/).waitFor();
          assert.equal(broker.histories(), 1);
          phase = 'restoring a persisted gap after navigation';
          await nav.getByRole('button', { name: '持仓简报', exact: true }).click();
          await nav.getByRole('button', { name: '收件箱', exact: true }).click();
          await missing.waitFor();
          assert.equal(broker.detailReads(), beforeRead + 1);
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
            true,
          );
          assert.equal(await page.getByText(/后手动复查/).count(), 0);
          assert.equal(broker.histories(), 1);
          broker.setMissing(false);
          await go('只读查询最新状态', '/refresh');
          await problem.waitFor();
          assert.equal(await missing.count(), 0);
          assert.equal(await button('准备撤单确认').count(), 0);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          await browser.close();
          await app.close();
          app = null;
          phase = 'reopening the inactive order without resubmitting';
          app = await openIsolated(args);
          assert.equal(app.draft, 'RESUMED');
          assert.equal(broker.previews(), 1);
          assert.deepEqual(broker.writes, ['SUBMIT']);
          return;
        }
        const changes = page.locator('[data-price-change]');
        async function checkPrice() {
          const details = changes.locator('details').first();
          if (!(await details.evaluate((el) => el.open)))
            await details.locator('summary').first().click();
          await go('检查改价条件', '/amendments/status');
        }
        await checkPrice();
        await changes.locator('[name=newLimit]').fill('10.24');
        await go('请求改价预览', '/amendments/review');
        await confirm('AMEND', manual ? 2 : 1);
        phase = 'waiting for the revision that acknowledged the amendment';
        await page.locator('[data-amendment="ACKNOWLEDGED"]').waitFor();
        await checkPrice();
        await go('查询并核实新限价', '/amendments/reconcile');
        phase = 'waiting for independent price verification';
        await page.locator('[data-amendment="OBSERVED"][data-protection="CHECKED"]').waitFor();
        await page.getByText('10.24', { exact: true }).first().waitFor();
        await go('准备撤单确认', '/challenge');
        await confirm('CANCEL', manual ? 3 : 2);
        await button('准备撤单确认').waitFor({ state: 'hidden' });
        await go('只读查询最新状态', '/refresh');
        await page
          .locator('.receipt')
          .filter({ hasText: /Cancelled|已撤|已取消/ })
          .waitFor();
        assert.equal(await button('准备撤单确认').count(), 0);
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          true,
        );
        assert.deepEqual(broker.writes, expectedWrites);
        assert.ok(broker.receipts.some(([s, v]) => s === 'PreSubmitted' && v === 10.24));
        assert.deepEqual(broker.receipts.at(-1), ['Cancelled', 10.24]);
        assert.ok(broker.previews() >= 2);
        await browser.close();
        await app.close();
        app = null;
        phase = 'reopening an isolated order history';
        const before = broker.previews();
        app = await openIsolated(args);
        assert.equal(app.draft, 'RESUMED');
        assert.equal(broker.previews(), before);
        assert.deepEqual(broker.writes, expectedWrites);
      } catch (e) {
        t.diagnostic(
          'Synthetic transport events ' +
            broker.writes.join(', ') +
            ', reads ' +
            broker.receipts.length,
        );
        throw Error('Synthetic workflow halted at ' + phase + ' (' + (e?.code || e.name) + ')');
      } finally {
        await browser?.close();
        await app?.close();
        rmSync(isolated, { recursive: true, force: true });
      }
    },
  );
}
