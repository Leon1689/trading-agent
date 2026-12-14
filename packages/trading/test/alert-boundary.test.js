import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createAlertService } from '../alert-service.js';
import { readAlertNumber } from '../../domain/src/alerts.ts';

const input = {
  name: 'TEST price',
  sourceOperation: 'market.quote',
  sourceArgs: { symbol: 'TEST' },
  field: 'data.0.price',
  comparator: 'gte',
  threshold: 100,
  intervalMs: 60_000,
  maxAgeMs: 300_000,
  once: false,
};
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'alert-port-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  let calls = 0;
  const quote = {
    source: 'local-test',
    mode: 'live',
    asOf: '2026-12-06T00:00:00Z',
    data: [{ price: '105' }],
  };
  const service = createAlertService({
    store,
    active: new Set(),
    settings: { enabled: true, minIntervalMs: 60_000, listLimit: 200 },
    stockQuote: async () => {
      calls++;
      return quote;
    },
    predictionDetail: async () => {
      throw new Error('not selected');
    },
    now: () => Date.parse('2026-12-06T00:00:00Z'),
    fail: (code, message, status) => new TradingError(code, message, status),
    failure: errorBody,
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, service, quote, calls: () => calls };
}

test('the two read-only source choices cannot become an arbitrary operation or unsafe field path', (t) => {
  const f = fixture(t);
  for (const patch of [
    { sourceOperation: 'trade.confirm' },
    { field: 'constructor.name' },
    { field: 'data.__proto__.price' },
    { threshold: Infinity },
    { intervalMs: 1000 },
  ])
    assert.throws(() => f.service.create({ ...input, ...patch }));
  assert.equal(f.calls(), 0);
  assert.deepEqual(f.store.list('alert'), []);
});

test('persisted source corruption fails closed before any provider call', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  f.store.put('alert', alert.id, { ...alert, sourceOperation: 'trade.confirm' }, alert.revision);
  await assert.rejects(f.service.evaluate(alert.id), { code: 'ALERT_RECORD_INVALID' });
  assert.equal(f.calls(), 0);
  assert.equal(f.store.list('notification').length, 0);
});

test('notification and threshold transition roll back together if record persistence fails', async (t) => {
  const f = fixture(t);
  const alert = f.service.create(input);
  const put = f.store.put.bind(f.store);
  f.store.put = (kind, id, body, revision) => {
    if (kind === 'alert' && revision > 0)
      throw new TradingError('TEST_STORAGE_FAILURE', 'fixture write failure');
    return put(kind, id, body, revision);
  };
  await assert.rejects(f.service.evaluate(alert.id), { code: 'TEST_STORAGE_FAILURE' });
  assert.equal(f.store.list('notification').length, 0);
  assert.equal(f.store.require('alert', alert.id).previousMatched, false);
  assert.equal(f.store.require('alert', alert.id).revision, alert.revision);
});

test('boolean, blank, nonfinite and prototype-inherited values are never treated as price numbers', () => {
  for (const value of [true, false, '', ' ', Infinity, 'NaN', null]) {
    assert.equal(readAlertNumber({ data: [{ price: value }] }, 'data.0.price'), null);
  }
  const inherited = Object.create({ price: 100 });
  assert.equal(readAlertNumber({ data: inherited }, 'data.price'), null);
  assert.equal(readAlertNumber({ data: [{ price: '0' }] }, 'data.0.price'), 0);
});
