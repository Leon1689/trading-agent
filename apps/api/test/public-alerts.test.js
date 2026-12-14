import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  now as at,
  rule,
  bookTarget,
  stockTarget,
  secTarget,
  fedTarget,
  sampleRead,
} from '../../../packages/trading/test/public-alert-fixture.js';
const endpoint = '/api/monitoring/alerts';
async function fixture(t, target = bookTarget) {
  const home = mkdtempSync(join(tmpdir(), 'public-alerts-'));
  const clock = at;
  const calls = [];
  const sample = await sampleRead(target);
  const runtime = await createStandaloneRuntime({
    home,
    now: () => clock,
    config: { scheduler: { enabled: false } },
    runner: async () => assert.fail('No model'),
  });
  runtime.service.providers.request = async (name, input) => {
    calls.push({ name, input });
    return structuredClone(sample);
  };
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No legacy dispatcher');
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: {
      origin,
      launchToken: 'synthetic-alert-fixture-only-key-251',
      now: () => at,
    },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const auth = await raw('/auth?token=synthetic-alert-fixture-only-key-251');
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const session = await raw('/api/session', { headers: { cookie } });
  const csrf = (await session.json()).data.csrfToken;
  const write = (path, input, extra = {}, method = 'POST') =>
    raw(path, {
      method,
      headers: {
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...extra,
      },
      body: JSON.stringify(input),
    });
  const data = async (response) => {
    assert(response.ok, await response.clone().text());
    return (await response.json()).data;
  };
  return {
    write,
    read: async (path) => data(await raw(path, { headers: { cookie } })),
    sample,
    raw,
    calls,
    data,
    store: runtime.service.store,
  };
}

test('Hono accepts only authenticated human alert controls and rejects mixed or unbound operations before network access', async (t) => {
  const { write, raw, calls, store } = await fixture(t);
  assert.equal((await raw(endpoint, { method: 'POST', body: '{}' })).status, 401);
  const input = rule(bookTarget);
  assert.equal((await write(endpoint, input, { 'x-trading-csrf': '' })).status, 403);
  for (const extra of [
    { field: 'data.bestBid' },
    { sourceArgs: { ...input.sourceArgs, depth: 5 } },
    { sourceArgs: { ...input.sourceArgs, platform: 'kalshi' } },
    { publicTarget: undefined },
    { submit: true },
    { enabled: true },
    { marketScope: true },
    { prediction: {} },
    { timezone: 'Not/AZone' },
    { sourceOperation: 'predict.detail' },
  ])
    assert.equal((await write(endpoint, { ...input, ...extra })).status, 400);
  assert.equal((await write(endpoint, rule(fedTarget, { threshold: 0 }))).status, 400);
  assert.deepEqual(calls, []);
  assert.deepEqual(store.list('alert'), []);
});
test('Hono reports immutable public identifiers, exact quotes and paused manual attempts without side effects', async (t) => {
  const { write, data, read, calls, store } = await fixture(t);
  const created = await data(await write(endpoint, rule(bookTarget, { once: true })));
  const path = endpoint + '/' + created.id;
  const v = await data(await write(path + '/evaluate', {}));
  assert(!v.alert.enabled);
  assert.equal(v.notification.exactValue, '0.5');
  assert.equal(v.notification.publicTarget.outcomeLabel, 'Yes');
  assert.equal(v.notification.comparator, 'lte');
  assert.equal((await data(await write(path + '/evaluate', {}))).skipped, 'PAUSED');
  assert.equal(
    (await write(path, { revision: created.revision, enabled: true }, {}, 'PATCH')).status,
    409,
  );
  const revised = await data(
    await write(path, { revision: v.alert.revision, enabled: true }, {}, 'PATCH'),
  );
  assert(revised.enabled);
  assert.equal((await data(await write(path + '/evaluate', {}))).notification, null);
  assert.deepEqual(
    calls,
    Array(2).fill({
      name: 'predict.orderbook',
      input: { platform: 'polymarket', id: '531', outcomeIndex: 0 },
    }),
  );
  const notices = await read('/api/inbox/notices?view=active&filter=unread&limit=50&offset=0');
  assert.equal(notices.total, 1);
  assert.equal(notices.items[0].asOf, v.notification.asOf);
  for (const key of ['tradeIntent', 'approval', 'strategyMonitor', 'paperFill'])
    assert.deepEqual(store.list(key), []);
});
test('Hono public SEC event reads retain source evidence, consume ids once and reject stale scope changes', async (t) => {
  const { write, data, read, calls, sample } = await fixture(t, secTarget);
  const a = await data(await write(endpoint, rule(secTarget)));
  const run = () => write(endpoint + '/' + a.id + '/evaluate', {});
  const first = await data(await run());
  assert.equal(first.notification.events.length, 2);
  assert.equal((await data(await run())).alert.lastValue, 0);
  sample.data.rows[0].symbol = 'OTHER';
  assert(!(await run()).ok);
  const recent = await read('/api/monitoring');
  assert.equal(recent.alerts[0].lastError.code, 'EVENT_PAGE_UNVERIFIED');
  assert.equal(recent.alerts[0].lastEventKeys.length, 2);
  assert.equal(calls.length, 3);
  for (const row of calls)
    assert.deepEqual(row, { name: 'market.disclosures', input: secTarget.requested });
});
test('manual close alerts can check while scheduling is disabled and cannot reuse ticker screens or deliver remote notices', async (t) => {
  const { write, data, sample, store, calls } = await fixture(t, stockTarget);
  const a = await data(await write(endpoint, rule(stockTarget)));
  assert.equal(a.schedulerRunning, false);
  assert.equal(a.delivery, 'LOCAL_INBOX');
  const check = () => write(endpoint + '/' + a.id + '/evaluate', {});
  const v = await data(await check());
  assert.equal(v.diagnostics.trigger, 'MANUAL');
  assert.equal(v.notification.tradingDay, sample.data.day);
  assert.equal(v.notification.asOf, null);
  assert.deepEqual(calls, [{ name: 'market.twseStocks', input: { transient: true } }]);
  sample.data.day = '2024-04-24';
  assert(!(await check()).ok);
  assert.equal(store.list('notification').length, 1);
});
