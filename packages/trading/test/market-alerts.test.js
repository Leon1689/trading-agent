import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createAlertService } from '../alert-service.js';

const instant = '2026-12-08T08:00:00.000Z';
const base = {
  name: 'Explicit fixture',
  intervalMs: 60_000,
  maxAgeMs: 300_000,
  once: false,
  timezone: 'Asia/Shanghai',
};
const stock = {
  ...base,
  sourceOperation: 'market.quote',
  sourceArgs: { symbol: 'AAA' },
  field: 'data.0.price',
  comparator: 'gte',
  threshold: 100,
  stock: { symbol: 'AAA', currency: 'USD', quote: 'price' },
};
const news = {
  ...base,
  sourceOperation: 'market.news',
  sourceArgs: { symbol: 'AAA', limit: 100 },
  field: 'events.newCount',
  comparator: 'gte',
  threshold: 1,
  event: {
    kind: 'NEWS',
    symbol: 'AAA',
    keyword: 'results',
    since: '2026-12-08T00:00:00Z',
    lookbackHours: 24,
  },
};
const article = (id, patch = {}) => ({
  symbol: 'AAA',
  title: `Results ${id}`,
  url: `https://example.test/${id}`,
  publisher: 'Explicit test fixture',
  publishedAt: '2026-12-08T07:00:00Z',
  publishedAtRaw: '2026-12-08T07:00:00+00:00',
  ...patch,
});
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'market-alerts-test-'));
  const path = join(dir, 'data.sqlite');
  let store = new TradingStore(path);
  let time = Date.parse(instant);
  let gate = null;
  const calls = [];
  const quote = {
    source: 'EXPLICIT_TEST_FIXTURE',
    mode: 'delayed',
    asOf: instant,
    data: [{ symbol: 'AAA', currency: 'USD', asOf: instant, price: 101 }],
  };
  const page = {
    source: 'EXPLICIT_TEST_FIXTURE',
    mode: 'delayed',
    receivedAt: instant,
    asOf: null,
    complete: true,
    data: [article('one')],
  };
  const service = () =>
    createAlertService({
      store,
      active: new Set(),
      settings: { enabled: true, minIntervalMs: 60_000, listLimit: 200 },
      stockQuote: async () => quote,
      predictionDetail: async () => {
        throw Error('not used');
      },
      marketNews: async (args, signal) => {
        calls.push({ args, signal });
        if (gate) await gate;
        return page;
      },
      now: () => time,
      fail: (code, message, status) => new TradingError(code, message, status),
      failure: errorBody,
    });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    service: service(),
    quote,
    page,
    calls,
    get store() {
      return store;
    },
    hold(promise) {
      gate = promise;
    },
    restart() {
      store.close();
      store = new TradingStore(path);
      return service();
    },
    advance(ms) {
      time += ms;
    },
  };
}

test('stock binding rejects mismatched symbol, currency, clock, malformed number and multiple rows', async (t) => {
  for (const patch of [
    { symbol: 'BBB' },
    { currency: null },
    { currency: 'HKD' },
    { asOf: '2026-12-08T07:59:00Z' },
    { price: '0x64' },
    { price: 0 },
  ]) {
    const f = fixture(t);
    Object.assign(f.quote.data[0], patch);
    await assert.rejects(f.service.evaluate(f.service.create(stock).id));
    assert.equal(f.store.list('notification').length, 0);
  }
  const f = fixture(t);
  f.quote.data.push({ ...f.quote.data[0] });
  await assert.rejects(f.service.evaluate(f.service.create(stock).id), {
    code: 'ALERT_TARGET_MISMATCH',
  });
});

test('stock crossing notifies once, preserves currency, rejects conflict and resumes below-to-above', async (t) => {
  const f = fixture(t);
  const id = f.service.create(stock).id;
  const first = await f.service.evaluate(id);
  assert.equal(first.notification.unit, 'USD');
  assert.equal(first.notification.timezone, 'Asia/Shanghai');
  assert.equal((await f.service.evaluate(id)).notification, null);
  f.quote.data[0].price = 102;
  await assert.rejects(f.service.evaluate(id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  for (const price of [99, 103]) {
    f.advance(60_000);
    f.quote.asOf = new Date(Date.parse(f.quote.asOf) + 60_000).toISOString();
    Object.assign(f.quote.data[0], { asOf: f.quote.asOf, price });
    await f.service.evaluate(id);
  }
  assert.equal(f.store.list('notification').length, 2);
  assert.equal(f.store.list('order').length, 0);
  assert.equal(f.store.list('draft').length, 0);
});

test('news threshold counts unique unseen matching titles inside an explicit rolling window', async (t) => {
  const f = fixture(t);
  const id = f.service.create({ ...news, threshold: 2 }).id;
  f.page.data.push(
    article('one', { url: 'https://example.test/one#copy' }),
    article('other', { title: 'Unrelated' }),
    article('old', { publishedAt: '2026-12-07T07:00:00Z', publishedAtRaw: '2026-12-07T07:00:00Z' }),
  );
  assert.equal((await f.service.evaluate(id)).notification, null);
  assert.deepEqual(f.store.require('alert', id).lastEventKeys, []);
  f.page.data.push(article('two'));
  const result = await f.service.evaluate(id);
  assert.equal(result.notification.value, 2);
  assert.equal(result.notification.articles.length, 2);
  assert.equal(result.notification.unit, 'NEW_ARTICLES');
  assert.equal(result.notification.sourceScope, 'RETURNED_PAGE');
  assert.equal(result.notification.asOf, '2026-12-08T07:00:00.000Z');
  assert.equal(result.notification.receivedAt, instant);
  assert.deepEqual(f.calls[0].args, {
    symbol: 'AAA',
    limit: 100,
    from: '2026-12-07',
    to: '2026-12-09',
  });
  assert.equal((await f.service.evaluate(id)).notification, null);
});

test('news dedup survives restart and consecutive new batches notify without crossing reset', async (t) => {
  const f = fixture(t);
  const id = f.service.create(news).id;
  await f.service.evaluate(id);
  const restarted = f.restart();
  assert.equal((await restarted.evaluate(id)).notification, null);
  f.page.data = [article('two')];
  assert.equal(
    (await restarted.evaluate(id)).notification.articles[0].url,
    'https://example.test/two',
  );
  assert.equal(f.store.list('notification').length, 2);
  assert.deepEqual(f.store.require('alert', id).lastEventKeys, [
    'https://example.test/one',
    'https://example.test/two',
  ]);
});

test('news refuses unknown timezone, normalized/raw mismatch, future dates, unsafe links and wrong identity', async (t) => {
  for (const patch of [
    { publishedAtRaw: '2026-12-08 07:00:00' },
    { publishedAt: null },
    { publishedAtRaw: '2026-12-08T06:00:00Z' },
    { publishedAt: '2026-12-09T07:00:00Z' },
    { url: 'javascript:alert(1)' },
    { url: 'https://user:pass@example.test/article' },
    { symbol: 'BBB' },
  ]) {
    const f = fixture(t);
    f.page.data = [article('one', patch)];
    await assert.rejects(f.service.evaluate(f.service.create(news).id));
    assert.equal(f.store.list('notification').length, 0);
  }
});

test('news rejects partial pages, stale receipt, synthetic mode and overlong pages', async (t) => {
  for (const patch of [
    { complete: false },
    { receivedAt: null },
    { receivedAt: '2026-12-08T06:00:00Z' },
    { receivedAt: '2026-12-09T08:00:00Z' },
    { mode: 'synthetic' },
    { data: Array.from({ length: 101 }, (_, i) => article(String(i))) },
  ]) {
    const f = fixture(t);
    Object.assign(f.page, patch);
    await assert.rejects(f.service.evaluate(f.service.create(news).id));
    assert.equal(f.store.list('notification').length, 0);
  }
});

test('news boundaries require explicit fields and cannot route arbitrary operations or source arguments', (t) => {
  const f = fixture(t);
  for (const patch of [
    { event: undefined },
    { timezone: undefined },
    { timezone: 'Wrong/Zone' },
    { threshold: 0 },
    { threshold: 1.5 },
    { comparator: 'lte' },
    { field: 'data.0.price' },
    { sourceArgs: { symbol: 'AAA', limit: 100, url: 'https://example.test' } },
    { event: { ...news.event, since: '2026-12-09T00:00:00Z' } },
    { event: { ...news.event, lookbackHours: 0 } },
    { stock: stock.stock },
  ])
    assert.throws(() => f.service.create({ ...news, ...patch }));
  assert.equal(f.calls.length, 0);
  assert.equal(f.store.list('alert').length, 0);
});

test('news pause during provider read prevents notification and once stops after a match', async (t) => {
  const f = fixture(t);
  const saved = f.service.create(news);
  let release;
  f.hold(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const pending = f.service.evaluate(saved.id);
  f.service.update({ id: saved.id, revision: saved.revision, enabled: false });
  release();
  await assert.rejects(pending, { code: 'VERSION_CONFLICT' });
  assert.equal(f.store.list('notification').length, 0);
  f.hold(null);
  const once = f.service.create({ ...news, once: true });
  await f.service.evaluate(once.id);
  assert.deepEqual(await f.service.evaluate(once.id), { id: once.id, skipped: 'PAUSED' });
});

test('news cancellation and persistence failure never commit dedup or orphan notifications', async (t) => {
  const f = fixture(t);
  const id = f.service.create(news).id;
  let release;
  f.hold(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const controller = new AbortController();
  const pending = f.service.evaluate(id, controller.signal);
  controller.abort();
  release();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(f.store.require('alert', id).revision, 1);
  f.hold(null);
  const put = f.store.put.bind(f.store);
  f.store.put = (kind, key, body, revision) => {
    if (kind === 'alert' && revision > 0) throw new TradingError('TEST_WRITE_FAILED', 'fixture');
    return put(kind, key, body, revision);
  };
  await assert.rejects(f.service.evaluate(id), { code: 'TEST_WRITE_FAILED' });
  assert.equal(f.store.list('notification').length, 0);
  assert.deepEqual(f.store.require('alert', id).lastEventKeys, []);
});

test('news dedup capacity fails closed without evicting prior keys', async (t) => {
  const f = fixture(t);
  const saved = f.service.create(news);
  const keys = Array.from({ length: 10000 }, (_, i) => `https://example.test/old-${i}`);
  f.store.put('alert', saved.id, { ...saved, lastEventKeys: keys }, saved.revision);
  await assert.rejects(f.service.evaluate(saved.id), { code: 'NEWS_DEDUP_LIMIT' });
  assert.deepEqual(f.store.require('alert', saved.id).lastEventKeys, keys);
  assert.equal(f.store.list('notification').length, 0);
});
