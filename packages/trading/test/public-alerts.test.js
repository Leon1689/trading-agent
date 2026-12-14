import test from 'node:test';
import assert from 'node:assert/strict';
import {
  iso,
  stockTarget,
  fedTarget,
  secTarget,
  bookTarget,
  conditionId,
  rule,
  bookWire,
  sampleRead,
  alertHarness,
} from './public-alert-fixture.js';
import { sources as daily } from './daily-market-fixture.js';
import { alertInputSchema } from '../../contracts/src/alerts.ts';
import { AlertBookSchema, publicRoute } from '../../contracts/src/public-alerts.ts';
import { compareObserved } from '../../domain/src/public-alerts.ts';
import { TradingError } from '../errors.js';
import { revision, original } from './public-event-fixture.js';

test('public alerts bind one provider operation, field, unit, request identity, timezone and threshold', () => {
  const good = [stockTarget, fedTarget, secTarget, bookTarget];
  for (const target of good) {
    const clean = rule(target);
    assert.deepEqual(alertInputSchema.parse(clean), clean);
    const bad = [
      { timezone: undefined },
      { sourceArgs: { ...clean.sourceArgs, url: 'https://other.invalid' } },
      { field: 'data.0.price' },
      { sourceOperation: 'market.quote' },
      { publicTarget: undefined },
      { sourceArgs: {} },
      { stock: { symbol: 'AAA', currency: 'USD', quote: 'price' } },
      { order: true },
      { sourceArgs: { ...clean.sourceArgs, __internal: 'override' } },
    ];
    for (const patch of bad)
      assert(!alertInputSchema.safeParse({ ...clean, ...patch }).success, JSON.stringify(patch));
  }
  for (const patch of [
    { threshold: 0 },
    { threshold: 1.5 },
    { threshold: 201 },
    { comparator: 'lte' },
    { publicTarget: { ...fedTarget, since: '2024-01-02' } },
    { publicTarget: { ...fedTarget, lookbackHours: 8761 } },
  ])
    assert(!alertInputSchema.safeParse(rule(fedTarget, patch)).success);
  for (const p of [
    { threshold: 0.4 },
    { publicTarget: { ...bookTarget, side: 'bid' } },
    { publicTarget: { ...bookTarget, thresholdText: '1.0001' } },
    { publicTarget: { ...bookTarget, outcomeIndex: 101 } },
  ])
    assert(!alertInputSchema.safeParse(rule(bookTarget, p)).success);
  assert(!alertInputSchema.safeParse(rule({ ...stockTarget, code: 'ETFX' })).success);
  assert(!alertInputSchema.safeParse(rule({ ...stockTarget, maxLagDays: -1 })).success);
});
test('daily alerts compare an exact TWD close on its trading date and never manufacture a time', async (t) => {
  const response = await sampleRead(stockTarget);
  const h = alertHarness(t, response);
  const a = h.service.create(rule(stockTarget));
  const { matched, notification, alert } = await h.service.evaluate(a.id);
  assert(matched);
  assert.equal(notification.asOf, null);
  assert.equal(notification.exactValue, '104');
  assert.equal(notification.unit, 'TWD');
  assert.equal(notification.tradingDay, '2024-05-08');
  assert.equal(notification.rosterDay, '2024-05-09');
  assert.equal(alert.lastSourceAsOf, undefined);
  assert.deepEqual(h.calls[0].args, { transient: true });
  assert.equal(h.calls[0].operation, 'market.twseStocks');
  assert.equal(alert.lastTradingDay, '2024-05-08');
  assert.equal(alert.nextRunAt, Date.parse(iso(60000)));
  assert.equal((await h.service.evaluate(a.id)).notification, null);
  assert.equal(h.notices().length, 1);
});
test('a public price probe does not supersede an interactive ranking snapshot', async () => {
  const s = daily();
  const lookup = (args) => s.provider.request('market.twseStocks', args);
  const first = await lookup({});
  const id = first.data.snapshot;
  await lookup({ transient: true });
  const same = await lookup({ snapshot: id });
  assert.deepEqual(same, first);
  assert.equal(s.calls.length, 4);
  await assert.rejects(lookup({ transient: true, snapshot: id }));
  assert.equal(s.calls.length, 4);
});
test('calendar age and response freshness are separate, failures preserve the last verified observation', async (t) => {
  const p = await sampleRead(stockTarget);
  const h = alertHarness(t, p);
  const a = h.service.create(rule({ ...stockTarget, maxLagDays: 0 }));
  await assert.rejects(h.service.evaluate(a.id), { code: 'STALE_ALERT_DATA' });
  const b = h.service.create(rule(stockTarget));
  await h.service.evaluate(b.id);
  p.data.rows.find((x) => x.code === '1102').close = '99.5';
  await assert.rejects(h.service.evaluate(b.id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  p.data.day = '2024-05-07';
  await assert.rejects(h.service.evaluate(b.id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  h.advance(120001);
  await assert.rejects(h.service.evaluate(b.id), { code: 'STALE_ALERT_DATA' });
  assert.equal(h.store.require('alert', b.id).lastExactValue, '104');
  assert.equal(h.notices().length, 1);
});
test('unmatched or inactive stock rows and synthetic or future source observations never notify', async (t) => {
  const data = await sampleRead(stockTarget);
  const h = alertHarness(t, data);
  const a = h.service.create(rule(stockTarget));
  const row = data.data.rows[1];
  data.mode = 'synthetic';
  await assert.rejects(h.service.evaluate(a.id));
  data.mode = 'delay_unverified';
  data.receivedAt = iso(1);
  await assert.rejects(h.service.evaluate(a.id), { code: 'STALE_ALERT_DATA' });
  data.receivedAt = iso();
  row.close = null;
  data.data.missingClose = 1;
  data.complete = false;
  data.missing = ['daily_fields'];
  await assert.rejects(h.service.evaluate(a.id), { code: 'ALERT_DATA_MISSING' });
  const unknown = h.service.create(rule({ ...stockTarget, code: '9111' }));
  await assert.rejects(h.service.evaluate(unknown.id), { code: 'ALERT_DATA_MISSING' });
  row.close = '104';
  row.trades = '0';
  data.data.notTraded = 1;
  data.data.missingClose = 0;
  data.complete = true;
  await assert.rejects(h.service.evaluate(a.id), { code: 'ALERT_DATA_MISSING' });
  assert.equal(h.notices().length, 0);
});
test('policy announcements bind publication instants, keywords and source ids, use inclusive windows and persist de-duplication', async (t) => {
  const raw = await sampleRead(fedTarget);
  const h = alertHarness(t, raw);
  const first = raw.data.rows[0];
  const a = h.service.create(rule({ ...fedTarget, since: '2024-05-08T15:00:00-04:00' }));
  const result = await h.service.evaluate(a.id);
  assert(result.matched);
  assert.equal(result.notification.asOf, first.publishedAt);
  assert.equal(result.notification.events[0].url, first.url);
  assert.equal(result.notification.exactValue, '1');
  assert.deepEqual(h.calls[0].args, { category: 'MACRO' });
  const b = h.service.create(rule({ ...fedTarget, since: '2024-05-08T19:00:01Z' }));
  assert(!(await h.service.evaluate(b.id)).matched);
  const c = h.service.create(rule({ ...fedTarget, lookbackHours: 1 }));
  assert(!(await h.service.evaluate(c.id)).matched);
  const d = h.service.create(rule({ ...fedTarget, keyword: 'unrelated' }));
  assert(!(await h.service.evaluate(d.id)).matched);
  const paused = h.service.update({ id: a.id, enabled: false, revision: result.alert.revision });
  const restart = h.restart();
  assert.equal((await restart.evaluate(a.id)).skipped, 'PAUSED');
  restart.update({ id: a.id, revision: paused.revision, enabled: true });
  assert.equal((await restart.evaluate(a.id)).notification, null);
  assert.equal(h.notices().length, 1);
});
test('SEC acceptance keeps original and amendment separate, counts previously unreported ids in one transaction', async (t) => {
  const page = await sampleRead(secTarget);
  const h = alertHarness(t, page);
  const a = h.service.create(rule(secTarget, { threshold: 2 }));
  const full = structuredClone(page.data);
  page.data.rows = page.data.rows.slice(0, 1);
  page.data.matched = 1;
  const early = await h.service.evaluate(a.id);
  assert(!early.matched);
  assert.deepEqual(early.alert.lastEventKeys, []);
  page.data = full;
  const result = await h.service.evaluate(a.id);
  assert.deepEqual(result.alert.lastEventKeys, [revision, original]);
  assert.equal(result.notification.asOf, '2024-03-08T13:58:04.000Z');
  assert.equal(result.notification.events[0].occurredOn, '2024-01-17');
  assert.equal(result.notification.events[0].revisedAt, result.notification.asOf);
  assert.deepEqual(h.calls[0].args, secTarget.requested);
  const next = await h.restart().evaluate(a.id);
  assert.equal(next.alert.lastValue, 0);
  assert(!next.notification);
});
test('public event window rejects duplicate ids, skipped or filtered rows, mismatched companies and unverifiable time', async (t) => {
  const full = await sampleRead(secTarget);
  const p = structuredClone(full);
  const h = alertHarness(t, p);
  const a = h.service.create(rule(secTarget));
  assert.throws(() => h.service.create(rule({ ...fedTarget, since: iso(1) })), {
    code: 'NEWS_WINDOW_INVALID',
  });
  for (const patch of [
    (d) => d.data.rows.push(d.data.rows[0]),
    (d) => (d.data.excluded = 1),
    (d) => {
      d.complete = false;
      d.data.skipped++;
      d.data.matched++;
    },
    (d) => (d.data.requested.symbol = 'BBB'),
    (d) => (d.data.rows[1].acceptedAt = iso(1000)),
    (d) => (d.data.rows[0].url = 'https://other.invalid'),
    (d) => (d.data.rows[0].revisedAt = null),
  ]) {
    Object.assign(p, structuredClone(full));
    patch(p);
    await assert.rejects(h.service.evaluate(a.id), { code: 'EVENT_PAGE_UNVERIFIED' });
  }
  assert.equal(h.notices().length, 0);
  assert.deepEqual(h.store.require('alert', a.id).lastEventKeys, []);
});
test('prediction alert reads verified order book separately from market metadata and compares the requested side', async (t) => {
  const wire = bookWire();
  const { sourceOperation, sourceArgs } = publicRoute(bookTarget);
  const p = await wire.provider.request(sourceOperation, sourceArgs);
  assert.equal(p.asOf, iso(-500));
  assert.deepEqual(wire.requests, [
    ['https://gamma-api.polymarket.com/markets/531', 'GET'],
    ['https://clob.polymarket.com/book?token_id=123', 'GET'],
  ]);
  assert(AlertBookSchema.safeParse(p).success);
  p.receivedAt = iso();
  const h = alertHarness(t, p);
  for (const [side, value] of [
    ['bid', '0.25'],
    ['ask', '0.5'],
  ]) {
    const a = h.service.create(rule({ ...bookTarget, side }));
    const v = await h.service.evaluate(a.id);
    assert(v.matched);
    assert.equal(v.alert.lastExactValue, value);
    assert.deepEqual(v.notification.bookBinding, { conditionId, assetId: '123' });
    assert.equal(v.notification.unit, 'USD_PER_1_USD_PAYOUT');
    assert.equal(v.notification.asOf, iso(-500));
    assert.equal(v.alert.lastSourceReceivedAt, iso());
  }
});
test('price comparisons retain sub-float differences for exact thresholds and reject same-time conflicts', async (t) => {
  const p = await sampleRead(bookTarget);
  const h = alertHarness(t, p);
  const smaller = '0.4999999999999999999999999999';
  const larger = '0.5000000000000000000000000001';
  assert.equal(Number(smaller), Number(larger));
  assert(compareObserved(larger, smaller) > 0);
  const a = h.service.create(rule({ ...bookTarget, thresholdText: smaller }));
  assert.equal((await h.service.evaluate(a.id)).matched, false);
  const b = h.service.create(rule({ ...bookTarget, thresholdText: larger }));
  assert((await h.service.evaluate(b.id)).matched);
  function ask(value) {
    p.data.asks = [{ price: value, quantity: '1' }];
    p.data.bestAsk = value;
    p.data.bids = [];
    p.data.bestBid = null;
    p.data.spread = null;
    delete p.data.liquidity;
  }
  ask(larger);
  await assert.rejects(h.service.evaluate(b.id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  p.data.asOf = p.asOf = iso(-100);
  ask('0.51');
  assert(!(await h.service.evaluate(b.id)).matched);
  p.data.asOf = p.asOf = iso(-50);
  ask('0.50');
  assert((await h.service.evaluate(b.id)).notification);
  assert.equal(h.notices().length, 2);
});
test('book label, market, token and condition are pinned through restart even before the threshold first matches', async (t) => {
  const p = await sampleRead(bookTarget);
  const h = alertHarness(t, p);
  const a = h.service.create(rule({ ...bookTarget, thresholdText: '0.1' }));
  const v = await h.service.evaluate(a.id);
  assert(!v.notification);
  const s = h.restart();
  for (const patch of [
    { binding: { conditionId, assetId: '456' } },
    { binding: { conditionId: '0x' + 'b'.repeat(64), assetId: '123' } },
    { marketId: '533' },
    { outcome: 'No' },
    { outcomeIndex: 1 },
  ]) {
    const original = p.data;
    p.data = { ...original, ...patch };
    await assert.rejects(s.evaluate(a.id), { code: 'ALERT_TARGET_MISMATCH' });
    p.data = original;
  }
  assert.deepEqual(h.store.require('alert', a.id).bookBinding, { conditionId, assetId: '123' });
});
test('unknown, expired, synthetic, unsupported or inconsistent book data cannot become a quote', async (t) => {
  const original = await sampleRead(bookTarget);
  const p = structuredClone(original);
  const h = alertHarness(t, p);
  const a = h.service.create(rule(bookTarget));
  for (const edit of [
    (x) => (x.mode = 'synthetic'),
    (x) => (x.data.active = false),
    (x) => (x.priceUnit = 'POINTS'),
    (x) => (x.data.bestAsk = '0.2'),
    (x) => (x.asOf = null),
    (x) => (x.data.asOf = iso(-10)),
    (x) => (x.data.closesAt = iso()),
    (x) => (x.data.binding.assetId = ''),
    (x) => (x.data.askBasis = 'BINARY_COMPLEMENT_OF_OPPOSITE_BID'),
    (x) => (x.data.asOf = x.asOf = iso(-150000)),
    (x) => (x.data.asOf = x.asOf = iso(1000)),
    (x) => x.missing.push('source_timestamp_unknown_units'),
  ]) {
    Object.assign(p, structuredClone(original));
    edit(p);
    await assert.rejects(h.service.evaluate(a.id));
  }
  Object.assign(p, structuredClone(original));
  p.data.asks = [];
  p.data.bestAsk = null;
  p.data.spread = null;
  delete p.data.liquidity;
  await assert.rejects(h.service.evaluate(a.id), { code: 'ALERT_DATA_MISSING' });
  assert.equal(h.notices().length, 0);
});
test('scheduler only evaluates due alerts, records its trigger, auto-pauses once and preserves state on restart', async (t) => {
  const h = alertHarness(t, await sampleRead(bookTarget));
  const s = h.service;
  const a = s.create(rule(bookTarget, { once: true }));
  const [done] = await s.tick();
  assert.equal(done.notification.diagnostics.trigger, 'SCHEDULED');
  assert(!done.alert.enabled);
  assert.equal(await s.tick().then((x) => x.length), 0);
  const r = h.restart();
  assert.equal((await r.evaluate(a.id)).skipped, 'PAUSED');
  h.advance(60001);
  r.update({ id: a.id, revision: done.alert.revision, enabled: true });
  const next = await r.tick();
  assert.equal(next[0].notification, null);
  assert.equal(h.notices().length, 1);
  assert.equal(h.calls.length, 2);
});
test('notification and public-event keys roll back on failed writes and de-duplication exhaustion is explicit', async (t) => {
  const p = await sampleRead(fedTarget);
  const h = alertHarness(t, p);
  const s = h.service;
  const a = s.create(rule(fedTarget));
  const put = h.store.put.bind(h.store);
  let fail = true;
  h.store.put = (kind, id, body, revision) => {
    if (fail && kind === 'alert' && body.previousMatched) {
      fail = false;
      throw new TradingError('TEST_WRITE_FAILED', 'fixture');
    }
    return put(kind, id, body, revision);
  };
  await assert.rejects(s.evaluate(a.id), { code: 'TEST_WRITE_FAILED' });
  const current = h.store.require('alert', a.id);
  assert.deepEqual(current.lastEventKeys, []);
  assert.equal(h.notices().length, 0);
  put(
    'alert',
    a.id,
    { ...current, lastEventKeys: Array.from({ length: 10000 }, (_, i) => String(i)) },
    current.revision,
  );
  await assert.rejects(s.evaluate(a.id), { code: 'NEWS_DEDUP_LIMIT' });
  assert.equal(h.notices().length, 0);
});
test('busy, cancellation and late replies after pause cannot write a public alert notification or consume any id', async (t) => {
  const h = alertHarness(t, await sampleRead(fedTarget));
  const a = h.service.create(rule(fedTarget));
  const gate = Promise.withResolvers();
  h.hold(gate.promise);
  const slow = h.service.evaluate(a.id);
  await assert.rejects(h.service.evaluate(a.id), { code: 'ALERT_BUSY' });
  h.service.update({ id: a.id, revision: a.revision, enabled: false });
  gate.resolve();
  await assert.rejects(slow, { code: 'VERSION_CONFLICT' });
  const b = h.service.create(rule(fedTarget));
  const controller = new AbortController();
  const other = Promise.withResolvers();
  h.hold(other.promise);
  const pending = h.service.evaluate(b.id, controller.signal);
  controller.abort();
  other.resolve();
  await assert.rejects(pending, { name: 'AbortError' });
  for (const r of h.service.list()) assert.deepEqual(r.lastEventKeys, []);
  assert.equal(h.notices().length, 0);
});

test('resuming a fired one-shot price alert waits through the same match until an actual re-entry', async (t) => {
  const p = await sampleRead(stockTarget);
  const h = alertHarness(t, p);
  const a = h.service.create(rule(stockTarget, { once: true }));
  const first = await h.service.evaluate(a.id);
  assert(!first.alert.enabled);
  h.service.update({ id: a.id, revision: first.alert.revision, enabled: true });
  const waiting = await h.service.evaluate(a.id);
  assert(waiting.alert.enabled);
  assert(!waiting.notification);
  const advance = (day, value) => {
    h.advance(86400000);
    p.receivedAt = iso(day * 86400000);
    p.data.day = p.receivedAt.slice(0, 10);
    p.data.rows.find((r) => r.code === '1102').close = value;
  };
  advance(1, '102');
  assert(!(await h.service.evaluate(a.id)).matched);
  advance(2, '110');
  const fired = await h.service.evaluate(a.id);
  assert(fired.notification);
  assert(!fired.alert.enabled);
  assert.equal(h.notices().length, 2);
});
test('missing persistent deduplication, identity or clock fields cannot cause a new first notification', async (t) => {
  for (const [target, fields] of [
    [bookTarget, ['bookBinding', 'lastSourceAsOf']],
    [stockTarget, ['lastTradingDay', 'lastRosterDay']],
    [secTarget, ['lastEventKeys', 'lastWindowFrom']],
  ]) {
    const h = alertHarness(t, await sampleRead(target));
    const a = h.service.create(rule(target));
    const { alert } = await h.service.evaluate(a.id);
    let next = alert.revision;
    for (const k of [...fields, 'lastSourceReceivedAt', 'lastExactValue']) {
      const corrupt = { ...alert };
      delete corrupt[k];
      const p = h.store.put('alert', a.id, corrupt, next);
      next = p.revision;
      await assert.rejects(h.service.evaluate(a.id), { code: 'ALERT_RECORD_INVALID' });
    }
    assert.equal(h.notices().length, 1);
    assert.equal(h.calls.length, 1);
  }
});
test('uncertain order-book status, duplicate outcome labels and reused asset ids cannot supply verified book alerts', async () => {
  for (const change of [
    (m) => delete m.closed,
    (m) => (m.enableOrderBook = false),
    (m) => (m.closed = true),
    (m) => (m.outcomes = '["Yes","Yes"]'),
    (m) => (m.clobTokenIds = '["123","123"]'),
  ]) {
    const wire = bookWire();
    change(wire.gamma);
    const { sourceOperation, sourceArgs } = publicRoute(bookTarget);
    const v = await wire.provider.request(sourceOperation, sourceArgs);
    assert(!AlertBookSchema.safeParse(v).success);
  }
});
