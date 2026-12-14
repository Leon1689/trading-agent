import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { PaperExecution } from '../paper.js';
import { createConditionalPaper } from '../conditional-paper.js';
import { resolveConfig } from '../config.js';
const time = Date.parse('2026-12-06T12:00:00Z');
const order = {
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'GTC',
  session: 'REGULAR',
  estimatedFees: '0.00',
};
const input = () => ({
  name: 'Scenario',
  kind: 'SINGLE',
  maxAgeMs: 300000,
  expiresAt: '2026-12-07T12:00:00Z',
  legs: [{ type: 'STOP_LIMIT', triggerPrice: '100.00', order }],
});
const quote = () => ({
  symbol: 'TEST',
  assetClass: 'STOCK',
  currency: 'USD',
  priceUnit: 'USD_PER_SHARE',
  price: '100.00',
  asOf: new Date(time).toISOString(),
  source: 'fixture',
  synthetic: true,
});
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'condition-boundary-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  const paper = new PaperExecution(store, resolveConfig(), () => time);
  const state = { previews: 0, badStatus: false };
  const conditional = createConditionalPaper({
    store,
    now: () => time,
    validateOrder: (value) => paper.validateOrder(value),
    previewOrder: (value) => {
      state.previews += 1;
      const preview = paper.preview(value);
      return state.badStatus ? { ...preview, status: 'OPEN' } : preview;
    },
    fail: (code, message, status, details) => new TradingError(code, message, status, details),
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const evaluate = (record, overrides = {}) =>
    conditional.evaluate({
      id: record.id,
      revision: record.revision,
      eventId: 'event-1',
      quote: quote(),
      ...overrides,
    });
  return { store, state, conditional, evaluate };
}

test('condition capability facade cannot confirm, submit or execute an arbitrary operation', (t) => {
  const f = fixture(t);
  assert(Object.isFrozen(f.conditional));
  for (const key of ['ports', 'store', 'paper', 'confirm', 'submit', 'execute'])
    assert.equal(f.conditional[key], undefined);
  assert.throws(() => f.conditional.create({ ...input(), submit: true }), {
    code: 'INVALID_CONDITION',
  });
  assert.deepEqual(f.store.list('conditionOrder'), []);
  assert.equal(f.state.previews, 0);
});

test('old SHA256 event keys and input hashes remain idempotent across the typed migration', (t) => {
  const f = fixture(t);
  const rule = f.conditional.create(input());
  const normalized = {
    symbol: 'TEST',
    assetClass: 'STOCK',
    currency: 'USD',
    priceUnit: 'USD_PER_SHARE',
    contract: null,
    price: '100.00',
    asOf: new Date(time).toISOString(),
    source: 'fixture',
    synthetic: true,
  };
  const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  f.store.put(
    'conditionEvaluation',
    hash([rule.id, 'event-1']),
    {
      inputHash: hash([rule.id, 'event-1', normalized]),
      eventId: 'event-1',
      conditionId: rule.id,
      result: {
        condition: rule,
        matched: false,
        orderSubmitted: false,
        quoteAuthority: 'SYNTHETIC_SCENARIO',
      },
    },
    0,
  );
  const result = f.evaluate(rule, { quote: Object.fromEntries(Object.entries(quote()).reverse()) });
  assert.equal(result.repeated, true);
  assert.equal(result.confirmationTokenAvailable, false);
  assert.equal(f.state.previews, 0);
  assert.deepEqual(f.store.list('order'), []);
});

test('a malformed downstream draft rolls back its persisted order and leaves the condition armed', (t) => {
  const f = fixture(t);
  const rule = f.conditional.create(input());
  f.state.badStatus = true;
  assert.throws(() => f.evaluate(rule), { code: 'ORDER_RECORD_INVALID' });
  assert.deepEqual(f.store.list('order'), []);
  assert.deepEqual(f.store.list('conditionEvaluation'), []);
  assert.equal(f.conditional.get(rule.id).revision, rule.revision);
});

test('state persistence failure after preview creation rolls back draft, rule and dedup event together', (t) => {
  const f = fixture(t);
  const rule = f.conditional.create(input());
  const put = f.store.put.bind(f.store);
  f.store.put = (kind, id, body, revision) => {
    if (kind === 'conditionOrder' && body.status === 'TRIGGERED')
      throw new Error('injected condition write failure');
    return put(kind, id, body, revision);
  };
  assert.throws(() => f.evaluate(rule), /injected condition write failure/);
  assert.deepEqual(f.store.list('order'), []);
  assert.deepEqual(f.store.list('conditionEvaluation'), []);
  assert.equal(f.conditional.get(rule.id).status, 'ARMED');
});

test('corrupt persisted rules and fractional cents cannot turn into local drafts', (t) => {
  const f = fixture(t);
  const rule = f.conditional.create(input());
  assert.throws(() => f.evaluate(rule, { quote: { ...quote(), price: '100.001' } }), {
    code: 'INVALID_MONEY',
  });
  f.store.put('conditionOrder', rule.id, { ...rule, maxAgeMs: 86400001 }, rule.revision);
  assert.throws(() => f.evaluate({ ...rule, revision: rule.revision + 1 }), {
    code: 'CONDITION_RECORD_INVALID',
  });
  assert.equal(f.state.previews, 0);
  assert.deepEqual(f.store.list('order'), []);
});
