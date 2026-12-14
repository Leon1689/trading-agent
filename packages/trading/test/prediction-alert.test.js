import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createAlertService } from '../alert-service.js';
import { readPredictionAlertPrice } from '../../domain/src/alerts.ts';

const input = {
  name: 'Recorded event price fixture',
  sourceOperation: 'predict.detail',
  sourceArgs: { platform: 'kalshi', id: 'EVENT-X' },
  field: 'data.0.outcomes.0.price',
  comparator: 'gte',
  threshold: 0.6,
  intervalMs: 60000,
  maxAgeMs: 300000,
  once: false,
  timezone: 'Asia/Shanghai',
  prediction: {
    platform: 'kalshi',
    marketId: 'EVENT-X',
    outcomeIndex: 0,
    outcomeLabel: 'Yes',
    quote: 'price',
  },
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'prediction-alert-'));
  const path = join(dir, 'local.sqlite');
  let store = new TradingStore(path);
  let now = Date.parse('2026-12-06T00:00:00Z');
  let calls = 0;
  const data = {
    source: 'LOCAL_RECORDED_FIXTURE',
    mode: 'live',
    asOf: new Date(now).toISOString(),
    data: [
      {
        id: 'EVENT-X',
        platform: 'kalshi',
        asOf: new Date(now).toISOString(),
        outcomes: [{ label: 'Yes', price: '0.7', bid: '0.68', ask: '0.72' }],
      },
    ],
  };
  let source = async () => {
    calls++;
    return data;
  };
  const make = (enabled) =>
    createAlertService({
      store,
      active: new Set(),
      settings: { enabled, minIntervalMs: 60000, listLimit: 100 },
      predictionDetail: (args, signal) => source(args, signal),
      stockQuote: async () => {
        throw Error('Wrong source');
      },
      now: () => now,
      fail: (code, message, status) => new TradingError(code, message, status),
      failure: errorBody,
    });
  let service = make(true);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get service() {
      return service;
    },
    data,
    calls: () => calls,
    advance(price, millis = 60000) {
      now += millis;
      data.asOf = new Date(now).toISOString();
      data.data[0].asOf = data.asOf;
      data.data[0].outcomes[0].price = String(price);
    },
    restart(enabled = true) {
      store.close();
      store = new TradingStore(path);
      service = make(enabled);
    },
    source(fn) {
      source = fn;
    },
  };
}

test('prediction alerts bind the exact platform, event, outcome, quote, unit and timezone before saving', (t) => {
  const f = fixture(t);
  for (const patch of [
    { threshold: 60 },
    { threshold: -0.1 },
    { timezone: undefined },
    { timezone: 'Invalid/Zone' },
    { sourceArgs: { platform: 'polymarket', id: 'EVENT-X' } },
    { sourceArgs: { ...input.sourceArgs, order: 'BUY' } },
    { field: 'data.0.outcomes.1.price' },
    { prediction: { ...input.prediction, platform: 'polymarket' } },
    { prediction: { ...input.prediction, outcomeIndex: 0.5 } },
    { actor: 'human' },
  ])
    assert.throws(() => f.service.create({ ...input, ...patch }));
  assert.equal(f.store.list('alert').length, 0);
  assert.equal(f.calls(), 0);
  const saved = f.service.create(input);
  assert.deepEqual(saved.prediction, input.prediction);
  assert.equal(saved.timezone, 'Asia/Shanghai');
});

test('crossing notifications are atomic, survive pause/restart/resume and do not repeat on the same observation', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  await f.service.tick();
  await f.service.evaluate(alert.id);
  assert.equal(f.store.list('notification').length, 1);
  const notice = f.store.list('notification')[0];
  assert.equal(notice.unit, 'USD_PER_1_USD_PAYOUT');
  assert.equal(notice.prediction.outcomeLabel, 'Yes');
  assert.equal(notice.timezone, 'Asia/Shanghai');
  assert.match(notice.message, /未下注或下单/);
  const current = f.store.require('alert', alert.id);
  f.service.update({ id: alert.id, revision: current.revision, enabled: false });
  const calls = f.calls();
  assert.equal((await f.service.evaluate(alert.id)).skipped, 'PAUSED');
  assert.equal(f.calls(), calls);
  f.restart(false);
  assert.equal(f.service.list()[0].schedulerRunning, false);
  assert.equal(f.service.list()[0].enabled, false);
  const paused = f.store.require('alert', alert.id);
  f.service.update({ id: alert.id, revision: paused.revision, enabled: true });
  f.advance(0.7);
  await f.service.evaluate(alert.id);
  assert.equal(f.store.list('notification').length, 1);
  f.advance(0.4);
  await f.service.evaluate(alert.id);
  f.advance(0.6);
  await f.service.evaluate(alert.id);
  assert.equal(f.store.list('notification').length, 2);
  assert.equal(f.store.list('order').length, 0);
  assert.equal(f.store.list('orderDraft').length, 0);
});

test('wrong event/outcome/time, absent prices, incorrect payout units and synthetic modes fail without delivery', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  const original = structuredClone(f.data);
  const cases = [
    [(x) => (x.data[0].id = 'OTHER'), 'ALERT_TARGET_MISMATCH'],
    [(x) => (x.data[0].platform = 'polymarket'), 'ALERT_TARGET_MISMATCH'],
    [(x) => (x.data[0].outcomes[0].label = 'No'), 'ALERT_OUTCOME_MISMATCH'],
    [(x) => (x.data[0].asOf = null), 'ALERT_TARGET_MISMATCH'],
    [(x) => (x.asOf = null), 'STALE_ALERT_DATA'],
    [(x) => (x.asOf = '2026-12-01T00:00:00Z'), 'STALE_ALERT_DATA'],
    [(x) => (x.asOf = '2026-12-07T00:00:00Z'), 'STALE_ALERT_DATA'],
    [(x) => (x.data[0].outcomes[0].price = null), 'ALERT_DATA_MISSING'],
    [(x) => (x.data[0].outcomes[0].price = true), 'ALERT_DATA_MISSING'],
    [(x) => (x.data[0].outcomes[0].price = 60), 'ALERT_PRICE_UNIT_INVALID'],
    [(x) => (x.mode = 'SYNTHETIC'), 'SYNTHETIC_ALERT'],
    [(x) => (x.mode = 'synthetic'), 'SYNTHETIC_ALERT'],
  ];
  for (const [mutate, code] of cases) {
    const next = structuredClone(original);
    mutate(next);
    Object.assign(f.data, next);
    await assert.rejects(f.service.evaluate(alert.id), { code });
    assert.equal(f.store.list('notification').length, 0, code);
    assert.equal(f.store.require('alert', alert.id).lastError.code, code);
  }
});

test('source timestamp regressions and conflicting values do not rearm a prediction alert', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  await f.service.evaluate(alert.id);
  f.data.data[0].outcomes[0].price = '0.2';
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  f.data.asOf = f.data.data[0].asOf = '2026-12-05T23:59:59Z';
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_OBSERVATION_CONFLICT' });
  const record = f.store.require('alert', alert.id);
  assert.equal(record.previousMatched, true);
  assert.equal(record.lastValue, 0.7);
  assert.equal(f.store.list('notification').length, 1);
  f.store.put(
    'alert',
    alert.id,
    { ...record, lastSourceAsOf: 'corrupt timestamp' },
    record.revision,
  );
  const calls = f.calls();
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_RECORD_INVALID' });
  assert.equal(f.calls(), calls);
});

test('concurrent checks and pause during an in-flight read cannot deliver late notifications', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  let release;
  f.source(
    () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  );
  const pending = f.service.evaluate(alert.id);
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_BUSY' });
  f.service.update({ id: alert.id, revision: alert.revision, enabled: false });
  release(f.data);
  await assert.rejects(pending, { code: 'VERSION_CONFLICT' });
  assert.equal(f.store.list('notification').length, 0);
  assert.equal(f.store.require('alert', alert.id).enabled, false);
});

test('one-shot prediction alerts pause after delivery and cannot substitute missing selected bid with last price', async (t) => {
  const f = fixture(t);
  const alert = f.service.create({
    ...input,
    once: true,
    field: 'data.0.outcomes.0.bid',
    prediction: { ...input.prediction, quote: 'bid' },
  });
  f.data.data[0].outcomes[0].bid = null;
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_DATA_MISSING' });
  f.data.data[0].outcomes[0].bid = '0.68';
  await f.service.evaluate(alert.id);
  assert.equal(f.store.require('alert', alert.id).enabled, false);
  assert.equal((await f.service.evaluate(alert.id)).skipped, 'PAUSED');
  assert.equal(f.store.list('notification').length, 1);
});

test('valid decimal scientific prices remain available while hexadecimal and blank values are refused', (t) => {
  const f = fixture(t);
  for (const [value, expected] of [
    ['1e-7', 1e-7],
    ['.5', 0.5],
    [' 0.70 ', 0.7],
    [0, 0],
    ['1.0', 1],
  ]) {
    f.data.data[0].outcomes[0].price = value;
    assert.deepEqual(readPredictionAlertPrice(f.data, input.prediction), {
      price: expected,
      failure: null,
    });
  }
  for (const value of ['0x1', '', ' ', 'NaN', Infinity]) {
    f.data.data[0].outcomes[0].price = value;
    assert.notEqual(readPredictionAlertPrice(f.data, input.prediction).failure, null);
  }
});
