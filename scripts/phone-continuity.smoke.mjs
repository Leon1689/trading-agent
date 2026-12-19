import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { origin } from './phone-fixture.mjs';
import { button } from './study-fixture.mjs';

// The page runs the production private bundle with a controlled clock. Nothing leaves
// the isolated browser. No service credentials, desktop session or live provider.
const now = Date.parse('2026-12-01T01:00:00Z');
const time = (delta) => new Date(now + delta).toISOString();
const amount = (revision = 10, price = '198.57') => ({
  revision,
  scope: 'LOCAL_ONLY',
  truncated: false,
  checkedAt: time(0),
  rows: [
    {
      symbol: 'AAPL',
      status: 'READY',
      asOf: '2026-10-01',
      throughDate: '2026-11-29',
      lastOptionDate: '2026-11-27',
      longContracts: 0,
      broker: null,
      cost: {
        basis: 'PERSONAL_LEDGER',
        currency: 'USD',
        shares: '100',
        nominalCost: '20000',
        flows: null,
        netPremium: price === '198.57' ? '143' : '200',
        adjustedTotal: price === '198.57' ? '19857' : '19800',
        nominalPerShare: '200',
        actualPerShare: price,
        offsetPerShare: price === '198.57' ? '1.43' : '2',
      },
    },
  ],
});
const response = (requestId, state = 'COMPLETED') => ({
  question: '合成案例',
  requestId,
  state,
  text: state === 'COMPLETED' ? '测试结果仅供界面核对。' : '',
  truncated: false,
  symbols: ['AAPL'],
  tools: [{ task: 'research_market', state: 'DONE' }],
  sources: [],
  warnings: [],
});
const grant = () => ({
  state: 'LINKED',
  linkId: randomUUID(),
  expiresAt: time(3600000),
  permissions: { research: true, costs: true },
  scope: 'LOCAL_ONLY',
  remaining: 3,
  current: randomUUID(),
  canApprove: false,
  canTrade: false,
});
async function setup(t, api) {
  const executablePath =
    process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
  const browser = await chromium.launch({
    executablePath,
    channel: executablePath ? undefined : 'chrome',
  });
  t.after(() => browser.close());
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
    permissions: [],
  });
  p.setDefaultTimeout(4500);
  const calls = [];
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.name));
  await p.clock.install({ time: new Date(now - 60000) });
  await p.clock.pauseAt(new Date(now));
  await p.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const file = url.pathname.slice(1) || 'index.html';
    if (
      url.origin === origin &&
      req.method() === 'GET' &&
      [
        'index.html',
        'mobile.css',
        'mobile.js',
        'icon-192.png',
        'icon-512.png',
        'manifest.webmanifest',
      ].includes(file)
    )
      return route.fulfill({
        path: fileURLToPath(new URL('../dist/private-mobile/' + file, import.meta.url)),
      });
    const key = url.pathname;
    if (url.origin !== origin || req.method() !== 'POST' || !Object.hasOwn(api, key)) {
      errors.push('unexpected route ' + key);
      return route.abort();
    }
    calls.push(key);
    const data = await api[key](req.postDataJSON());
    if (data === null) return route.abort();
    return route.fulfill({ json: data });
  });
  await p.goto(origin + '/');
  t.after(() => assert.deepEqual(errors, []));
  return { p, calls };
}
async function display(p, price = '198.57') {
  await p.locator('.cost-view').waitFor();
  await p.clock.runFor(220);
  await p.getByText(price, { exact: true }).waitFor();
}
for (const mode of ['costs only', 'conversation and costs']) {
  test(
    'private mobile removes ' + mode + ' at expiry even with a late state response',
    async (t) => {
      const state = grant();
      state.expiresAt = time(6000);
      if (mode === 'costs only') {
        state.permissions.research = false;
        state.current = null;
      }
      let held = false;
      const release = Promise.withResolvers();
      const hit = Promise.withResolvers();
      const { p, calls } = await setup(t, {
        '/phone/state': async () => {
          if (held) {
            hit.resolve();
            await release.promise;
          }
          return state;
        },
        '/phone/costs': () => amount(),
        '/phone/result': ({ requestId }) => response(requestId),
      });
      await display(p);
      if (state.current) await p.getByText('合成案例').waitFor();
      held = true;
      await p.clock.runFor(4000);
      await hit.promise;
      try {
        await p.clock.runFor(2200);
        await p.locator('.cost-view').waitFor({ state: 'detached', timeout: 1500 });
        assert.equal(await p.locator('.phone-answer,#ask,.stock-cost-card').count(), 0);
      } finally {
        release.resolve();
      }
      await p.clock.runFor(5000);
      await p.waitForLoadState('networkidle');
      assert.equal(await p.locator('.phone-answer,#ask,.stock-cost-card').count(), 0);
      assert.ok(!calls.includes('/phone/ask'));
    },
  );
}
test('a stale pairing code never reappears when the clock has crossed its deadline', async (t) => {
  const { p } = await setup(t, {
    '/phone/state': () => ({ state: 'PENDING', code: '12345678', expiresAt: time(3000) }),
  });
  await p.locator('.digits').waitFor();
  await p.clock.runFor(4300);
  await p.waitForLoadState('networkidle');
  assert.equal(await p.locator('.digits').count(), 0);
});
test('the phone discards a ledger rollback across views and rechecks the new version', async (t) => {
  const state = grant();
  let report = amount();
  const observed = [];
  const { p } = await setup(t, {
    '/phone/state': () => state,
    '/phone/costs': (filter) => {
      observed.push([report.revision, report.scope, filter.symbol ?? 'all']);
      return report;
    },
    '/phone/result': ({ requestId }) => response(requestId),
  });
  await display(p);
  assert.deepEqual(observed, [[10, 'LOCAL_ONLY', 'AAPL']]);
  async function nextReport(next, advance, previous = observed.length) {
    report = next;
    // Mounting the input may precede the effect that arms the timer. Step the
    // paused clock up to the first request, well before another poll is due.
    if (advance) await p.clock.runFor(advance);
    for (let i = 0; i < 12 && observed.length === previous; i++) {
      await p.clock.runFor(50);
      assert.ok(await p.getByPlaceholder('AAPL').isVisible());
    }
    assert.deepEqual(observed.slice(previous), [[next.revision, next.scope, 'all']]);
  }
  const hidden = async () => {
    await p.getByText(/已隐藏旧成本/).waitFor();
    assert.equal(await p.locator('.stock-cost-card').count(), 0);
  };
  report = amount(9, '198.00');
  await button(p, '持股成本').click();
  await p.getByPlaceholder('AAPL').waitFor();
  await nextReport(report, 0, 1);
  await hidden();
  await nextReport(amount(11, '198.00'), 5000);
  await p.getByText('198.00', { exact: true }).waitFor();
  assert.equal(await p.getByText(/已隐藏旧成本/).count(), 0);
  await nextReport({ ...amount(12), scope: 'ACCOUNT' }, 5000);
  await hidden();
});

test('terminal failure permits one user-initiated new question, while unknown transport can only recover the same request', async (t) => {
  const state = grant();
  state.permissions.costs = false;
  const previous = state.current;
  const sent = [];
  const { p, calls } = await setup(t, {
    '/phone/state': () => state,
    '/phone/result': ({ requestId }) =>
      requestId === previous
        ? response(requestId, 'FAILED')
        : { ...response(requestId), question: '下一条合成问题' },
    '/phone/ask': (data) => {
      sent.push(data);
      state.current = data.requestId;
      state.remaining--;
      return null;
    },
  });
  await p.locator('.phone-answer [role=alert]').waitFor();
  assert.equal(sent.length, 0);
  assert.equal(await p.locator('.cost-view').count(), 0);
  await p.locator('#ask').fill('下一条合成问题');
  const send = p.locator('.round-send');
  assert.ok(await send.isEnabled());
  await send.click();
  await button(p, '查回本轮').waitFor();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].restartAfter, previous);
  assert.equal(sent[0].message, '下一条合成问题');
  assert.notEqual(sent[0].requestId, previous);
  assert.equal(sent[0].consent, 'ASK_MY_RESEARCH_AGENT');
  assert.ok(await send.isDisabled());
  await p.clock.runFor(4500);
  assert.equal(sent.length, 1);
  await button(p, '查回本轮').click();
  await p.getByText('测试结果仅供界面核对。').waitFor();
  assert.equal(calls.filter((x) => x === '/phone/ask').length, 1);
  assert.equal(await p.locator('.phone-question').count(), 1);
  assert.equal(await p.getByText('合成案例').count(), 0);
});
