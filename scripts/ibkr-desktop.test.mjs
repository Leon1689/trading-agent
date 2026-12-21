import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { resolveConfig } from '../packages/trading/config.js';
import { orderProfile, validateOrderDesk } from './ibkr-paper-orders.mjs';
import {
  desktopPlan,
  launchDesktop,
  runDesktop,
  validateOrigin,
  failureMessage,
} from './ibkr-desktop.mjs';

const read = { mode: 'READ_ONLY', port: '5001' };
const review = { mode: 'RECHECK', port: '5001' };
const orders = {
  mode: 'ORDERS',
  port: '5001',
  authorizeSelectedPaper: true,
  allowPriceChange: false,
};
const conversion = {
  authorizeUsdConversion: true,
  target: 'EUR',
  maxDailyDebit: '254.03',
  feeReserve: '4.01',
  keepCash: '15.1',
};
const selected = 'DUT000001';
const simulatedUrl = 'http://127.0.0.1:20101/auth?token=synthetic-only';

test('Mac desktop only accepts deliberate single-purpose settings, with no credentials or instructions to trade', () => {
  assert.deepEqual(desktopPlan(JSON.stringify(read)), read);
  assert.deepEqual(desktopPlan(JSON.stringify(review)), review);
  assert.deepEqual(desktopPlan(JSON.stringify(orders)), orders);
  for (const plan of [
    {},
    { ...orders, mode: 'LIVE' },
    { ...orders, authorizeSelectedPaper: false },
    { ...orders, allowPriceChange: 1 },
    { ...read, authorizeSelectedPaper: true },
    { ...read, accountId: selected },
    { ...read, allowPriceChange: true },
    { ...review, conversion },
    { ...review, port: '1023' },
    { ...review, port: '70000' },
    { ...review, port: '0' },
    { ...orders, draft: {} },
    { ...orders, submit: true },
    { ...orders, mobile: true },
    { ...orders, token: 'x' },
    { ...orders, model: true },
    { ...orders, apiKey: 'x' },
    { ...read, port: '5001/path' },
  ])
    assert.throws(() => desktopPlan(JSON.stringify(plan)), { code: 'OPTIONS' });
  for (const text of [
    '',
    '{"mode":"ORDERS","mode":"READ_ONLY","port":"5001"}',
    ' '.repeat(4096) + JSON.stringify(read),
  ])
    assert.throws(() => desktopPlan(text), { code: 'OPTIONS' });
});

test('Mac conversion needs independent confirmation and explicit exact USD amounts, never a preset', () => {
  for (const patch of [
    { target: 'USD' },
    { target: 'eur' },
    { authorizeUsdConversion: false },
    { allowPriceChange: true },
    { accountId: selected },
    { maxDailyDebit: '4.01' },
    { maxDailyDebit: '0.00' },
    { maxDailyDebit: '1e3' },
    { maxDailyDebit: '1.222' },
    { maxDailyDebit: '999999999999999' },
    { feeReserve: '' },
    { feeReserve: null },
    { feeReserve: '-0.01' },
    { keepCash: '01' },
    { keepCash: 0 },
    { keepCash: '-1' },
  ])
    assert.throws(
      () => desktopPlan(JSON.stringify({ ...orders, conversion: { ...conversion, ...patch } })),
      { code: 'OPTIONS' },
    );
});

test('read-only desktop and original lookup remain separate and never call the order launcher', async () => {
  const calls = [];
  const desk = { url: simulatedUrl, close: () => {} };
  const services = {
    discoverPaper: async (args) => {
      calls.push(['discover', ...args]);
      return { config: read };
    },
    openWorkbench: async (config) => {
      assert.equal(config, read);
      calls.push(['read']);
      return desk;
    },
    recheck: async (args) => {
      calls.push(['recheck', ...args]);
      return {
        order: 'MISSING',
        detail: { kind: 'UNAVAILABLE' },
        executions: 'NO_MATCH',
        quantityCheck: { state: 'NO_RECENT_MATCH' },
        checkedAt: '2026-01-01T00:00:00.000Z',
      };
    },
    openOrderDesk: () => assert.fail('orders'),
  };
  assert.equal(
    (await launchDesktop(JSON.stringify(read), () => assert.fail('prompt'), services)).desk,
    desk,
  );
  assert.deepEqual(calls, [
    ['discover', '--workbench', '--selected-paper', '--port', '5001'],
    ['read'],
  ]);
  const result = await launchDesktop(JSON.stringify(review), () => assert.fail('prompt'), services);
  assert.equal(result.desk, undefined);
  assert.match(result.report, /状态未知/);
  assert.doesNotMatch(result.report, /DUT000001|private-id/);
  assert.deepEqual(calls.slice(2), [['recheck', '--selected-paper', '--port', '5001']]);
});
test('startup can only add the selected account grants, cancellation creates no desk, grant drift closes access', async () => {
  for (const amend of [true, false])
    for (const fx of [true, false]) {
      const plan = { ...orders, allowPriceChange: amend, ...(fx ? { conversion } : {}) };
      const expected = fx
        ? {
            accountId: selected,
            source: 'USD',
            targets: ['EUR'],
            maxDailyDebitMinor: '25403',
            feeReserveMinor: '401',
            keepCashMinor: '1510',
          }
        : undefined;
      let starts = 0;
      const services = {
        openOrderDesk: async (args, mobile, confirmStartup) => {
          assert.equal(mobile, undefined);
          assert.deepEqual(args, [
            '--authorize-selected-paper',
            ...(amend ? ['--allow-price-change'] : []),
            '--port',
            '5001',
          ]);
          const limit = await confirmStartup(selected);
          assert.deepEqual(limit, expected);
          const config = orderProfile(args, selected, limit);
          validateOrderDesk(resolveConfig(config), args, selected, limit);
          assert.deepEqual(config.execution.ibkr.conversionLimits, fx ? [expected] : undefined);
          assert.deepEqual(
            config.execution.ibkr.amendmentAccountIds,
            amend ? [selected] : undefined,
          );
          for (const override of [
            { accountIds: ['DUT000002'] },
            { conversionLimits: fx ? undefined : [] },
            { amendmentAccountIds: amend ? undefined : [selected] },
          ]) {
            const effective = resolveConfig(config);
            const edited = {
              ...effective,
              execution: {
                ...effective.execution,
                ibkr: { ...effective.execution.ibkr, ...override },
              },
            };
            assert.throws(() => validateOrderDesk(edited, args, selected, limit), {
              code: 'IDENTITY',
            });
          }
          starts++;
          return { url: simulatedUrl };
        },
      };
      await assert.rejects(
        launchDesktop(JSON.stringify(plan), async () => false, services),
        { code: 'DECLINED' },
      );
      assert.equal(starts, 0);
      await launchDesktop(
        JSON.stringify(plan),
        async (summary) => {
          assert.doesNotMatch(summary, /DUT000001|token|https?:/);
          assert.match(summary, /0001/);
          assert.equal(summary.includes('允许改价'), amend);
          assert.equal(summary.includes('未成交'), amend);
          assert.equal(summary.includes('买价调低、卖价调高'), amend);
          assert.equal(summary.includes('254.03'), fx);
          return true;
        },
        services,
      );
      assert.equal(starts, 1);
    }
});
test('Mac emits only a loopback port or a fixed actionable message', () => {
  assert.equal(validateOrigin(simulatedUrl), '20101');
  assert.match(failureMessage({ code: 'ENOENT' }), /未找到.*本机.*记录/);
  assert.match(failureMessage({ code: 'READBACK_UNAVAILABLE' }), /核对未完成.*切勿重发/);
  for (const bad of [
    'http://localhost:3010/auth?token=x',
    'http://127.0.0.1:8011/',
    'https://example.com/auth',
    'http://a@127.0.0.1:8080/auth?token=z',
    'http://127.0.0.1:1011/auth?x=1',
    'http://127.0.0.1:1011/auth?token=z&token=1',
  ])
    assert.throws(() => validateOrigin(bad));
  for (const code of [
    'LOGIN',
    'OPTIONS',
    'TLS',
    'DECLINED',
    'SINGLE_ORIGINAL_REQUIRED',
    'UNKNOWN',
    '__proto__',
    'ECONNREFUSED',
  ]) {
    const message = failureMessage({
      code,
      message: 'private data',
      cause: new Error('private data'),
    });
    assert.equal(typeof message, 'string');
    assert.doesNotMatch(message, /private data/);
  }
});

function pipeDesk(plan, services, openBrowser = () => assert.fail('unexpected Chrome launch')) {
  const stdin = new PassThrough();
  const events = new EventEmitter();
  const messages = [];
  const opened = [];
  const first = Promise.withResolvers();
  const done = runDesktop({
    stdin,
    events,
    services,
    openBrowser(url, signal) {
      opened.push(url);
      return openBrowser(url, signal);
    },
    send(event) {
      messages.push(event);
      first.resolve(event);
    },
  });
  stdin.write(JSON.stringify(plan) + '\n');
  return { stdin, events, messages, opened, first: first.promise, done };
}

function accountReply() {
  return Response.json({ accounts: [selected], selectedAccount: selected, isPaper: true });
}

test(
  'Mac stop interrupts authentication, account discovery and gateway pacing before a desk starts',
  { timeout: 2500 },
  async (t) => {
    for (const [plan, phase, interrupt] of [
      [read, 'auth', 'SIGINT'],
      [orders, 'accounts', 'SIGTERM'],
      [review, 'wait', 'SIGHUP'],
      [read, 'wait', 'EOF'],
    ]) {
      const reached = Promise.withResolvers();
      const calls = [];
      const mock = t.mock.method(globalThis, 'fetch', async (input, { signal }) => {
        const part = new URL(input).pathname.endsWith('/auth/status') ? 'auth' : 'accounts';
        calls.push(part);
        if (part === phase) {
          reached.resolve(signal);
          return new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          );
        }
        if (part === 'auth')
          return Response.json({ authenticated: true, connected: true, competing: false });
        reached.resolve();
        return accountReply();
      });
      const desk = pipeDesk(plan);
      const request = await reached.promise;
      await nextTurn();
      if (interrupt === 'EOF') desk.stdin.end();
      else desk.events.emit(interrupt);
      await desk.done;
      if (request) assert.equal(request.aborted, true);
      assert.deepEqual(desk.messages, []);
      assert.deepEqual(desk.opened, []);
      assert.deepEqual(calls, phase === 'auth' ? ['auth'] : ['auth', 'accounts']);
      assert.deepEqual(desk.events.eventNames(), []);
      mock.mock.restore();
    }
  },
);

test(
  'Mac stop during approval ignores a late answer without opening order history',
  { timeout: 10000 },
  async (t) => {
    const previous = process.env.HOME;
    const home = mkdtempSync(join(tmpdir(), 'desktop-stop-'));
    process.env.HOME = home;
    t.after(() => {
      if (previous === undefined) delete process.env.HOME;
      else process.env.HOME = previous;
      rmSync(home, { recursive: true, force: true });
    });
    assert.equal(homedir(), home);
    const calls = [];
    t.mock.method(globalThis, 'fetch', async (input) => {
      const path = new URL(input).pathname;
      calls.push(path);
      return path.endsWith('/auth/status')
        ? Response.json({ authenticated: true, connected: true, competing: false })
        : accountReply();
    });
    const controller = new AbortController();
    let asked = 0;
    await assert.rejects(
      launchDesktop(
        JSON.stringify(orders),
        async () => {
          asked++;
          controller.abort();
          return true;
        },
        undefined,
        controller.signal,
      ).then(({ desk }) => desk.close()),
      { name: 'AbortError' },
    );
    assert.equal(asked, 1);
    assert.deepEqual(calls, ['/v1/api/iserver/auth/status', '/v1/api/iserver/accounts']);
    assert.deepEqual(readdirSync(home), []);
  },
);

test('Mac closes a late-started service exactly once and never opens Chrome after stop', async () => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  let closed = 0;
  const desk = pipeDesk(orders, {
    async openOrderDesk(args, mobile, reviewAccess, signal) {
      await reviewAccess(selected);
      started.resolve(signal);
      await release.promise;
      return {
        url: simulatedUrl,
        async close() {
          closed++;
        },
      };
    },
  });
  assert.equal((await desk.first).kind, 'REVIEW');
  desk.stdin.write('OPEN_PAPER_DESK\n');
  const signal = await started.promise;
  desk.events.emit('SIGINT');
  desk.stdin.end();
  release.resolve();
  await desk.done;
  assert.equal(signal.aborted, true);
  assert.deepEqual(desk.opened, []);
  assert.equal(closed, 1);
  assert.deepEqual(
    desk.messages.map((m) => m.kind),
    ['REVIEW'],
  );
});

test('Mac serves until the parent closes, cancels a pending browser launch and cleans up failures', async () => {
  for (const outcome of ['started', 'opening', 'failed']) {
    let closed = 0;
    const opened = Promise.withResolvers();
    const desk = pipeDesk(
      read,
      {
        discoverPaper: async () => ({ config: read }),
        openWorkbench: async () => ({
          url: simulatedUrl,
          async close() {
            closed++;
          },
        }),
      },
      async (url, signal) => {
        assert.equal(url, simulatedUrl);
        opened.resolve(signal);
        if (outcome === 'failed') throw Error('synthetic');
        if (outcome === 'opening')
          await new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason), { once: true }),
          );
      },
    );
    const signal = await opened.promise;
    if (outcome === 'failed') await assert.rejects(desk.done, { code: 'BROWSER' });
    else {
      if (outcome === 'started')
        assert.deepEqual(await desk.first, { kind: 'DESK', port: '20101' });
      assert.equal(closed, 0);
      desk.stdin.end();
      await desk.done;
    }
    assert.equal(signal.aborted, true);
    assert.equal(closed, 1);
    assert.deepEqual(desk.opened, [simulatedUrl]);
    assert.equal(desk.messages.length, outcome === 'started' ? 1 : 0);
    assert.deepEqual(desk.events.eventNames(), []);
  }
});

test('Mac stops while waiting for an answer, and a finished lookup exits without waiting for stdin', async () => {
  let started = 0;
  const pending = pipeDesk(orders, {
    async openOrderDesk(args, mobile, reviewAccess) {
      await reviewAccess(selected);
      started++;
    },
  });
  assert.equal((await pending.first).kind, 'REVIEW');
  pending.events.emit('SIGTERM');
  await pending.done;
  assert.equal(started, 0);
  assert.deepEqual(pending.opened, []);
  assert.deepEqual(pending.events.eventNames(), []);
  const checked = pipeDesk(review, {
    recheck: async () => ({
      order: 'MISSING',
      executions: 'NO_MATCH',
      quantityCheck: { state: 'NO_RECENT_MATCH' },
      checkedAt: '2026-01-01T00:00:00.000Z',
    }),
  });
  await checked.done;
  assert.equal(checked.messages.length, 1);
  assert.equal(checked.messages[0].kind, 'REPORT');
  assert.match(checked.messages[0].message, /状态未知/);
  assert.deepEqual(checked.opened, []);
  assert.deepEqual(checked.events.eventNames(), []);
});

test(
  'Mac refuses a different PAPER account with the same suffix if it changes during launch review',
  { timeout: 30000 },
  async (t) => {
    const prior = process.env.HOME;
    const home = mkdtempSync(join(tmpdir(), 'desktop-choice-'));
    process.env.HOME = home;
    t.after(() => {
      if (prior === undefined) delete process.env.HOME;
      else process.env.HOME = prior;
      rmSync(home, { recursive: true, force: true });
    });
    assert.equal(homedir(), home);
    let active = selected;
    let queries = 0;
    t.mock.method(globalThis, 'fetch', async (input) => {
      const path = new URL(input).pathname;
      if (path.endsWith('/auth/status'))
        return Response.json({ authenticated: true, connected: true, competing: false });
      assert.equal(path, '/v1/api/iserver/accounts');
      queries++;
      return Response.json({ accounts: [active], selectedAccount: active, isPaper: true });
    });
    await assert.rejects(
      launchDesktop(JSON.stringify(orders), async () => {
        assert.equal(queries, 1);
        active = 'DUT010001';
        assert.notEqual(active, selected);
        assert.equal(active.slice(-4), selected.slice(-4));
        return true;
      }).then(({ desk }) => desk.close()),
      { code: 'ACCOUNT_CHANGED' },
    );
    assert.equal(queries, 2);
    assert.deepEqual(readdirSync(home), []);
  },
);
