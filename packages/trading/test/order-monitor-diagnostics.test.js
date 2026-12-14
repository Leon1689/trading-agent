import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { TradeFlow } from '../trade-flow.js';
import { resolveConfig } from '../config.js';
import {
  createOrderMonitor,
  SqliteOrderWatchRepository,
} from '../../infrastructure/src/order-monitor-adapters.ts';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';

const fail = (...args) => new TradingError(...args);
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'order-diagnostics-'));
  const path = join(root, 'state.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  let now = Date.parse('2026-12-11T00:00:00Z');
  const state = {
    calls: 0,
    refresh: null,
    diagnostics: null,
    receipt: {
      orderId: '101',
      status: 'Submitted',
      filledQuantity: 0,
      remainingQuantity: 2,
      snapshot: true,
      avgPrice: null,
    },
  };
  const settings = {
    enabled: true,
    intervalMs: 30000,
    maxFailures: 2,
    listLimit: 100,
    executionMode: 'IBKR_PAPER',
  };
  const config = resolveConfig({
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
  });
  const trades = new TradeFlow(store, config, {
    now: () => now,
    gateway: {
      find: async () => {
        state.calls++;
        return state.receipt;
      },
      submit: () => assert.fail('no submission'),
      cancel: () => assert.fail('no cancellation'),
    },
  });
  store.put(
    'tradeIntent',
    'intent',
    {
      status: 'ACKNOWLEDGED',
      fields: {
        accountId: 'DU1',
        symbol: 'TEST',
        assetClass: 'STOCK',
        currency: 'USD',
        side: 'BUY',
        conid: 101,
        quantity: 2,
      },
      clientOrderId: 'synthetic-client-ref',
      brokerOrderId: '101',
      receipt: state.receipt,
      approval: null,
    },
    0,
  );
  const monitor = createOrderMonitor({
    store,
    settings,
    now: () => now,
    createError: fail,
    orders: {
      require: (id) => store.require('tradeIntent', id),
      ensureEnabled: () => trades.enabled(),
      refresh: async (id, signal, guard, diagnostics) => {
        state.diagnostics = structuredClone(diagnostics);
        const correlation = { traceId: diagnostics.traceId, taskId: diagnostics.taskId };
        diagnostics.traceId = 'source-mutation';
        diagnostics.accounts[0].environment = 'LIVE';
        if (state.refresh) return state.refresh(id, signal, guard, correlation);
        return trades.refresh({ id }, signal, guard, correlation);
      },
    },
  });
  const watch = monitor.watch({ id: 'intent', revision: 0, enabled: true });
  return {
    path,
    store,
    state,
    monitor,
    watch,
    trades,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('order polls link status events, notification and durable watch without assuming DU account environment', async (t) => {
  const f = fixture(t);
  f.state.receipt = {
    ...f.state.receipt,
    status: 'Filled',
    filledQuantity: 2,
    remainingQuantity: 0,
    avgPrice: '100',
  };
  const [result] = await f.monitor.tick();
  assert.equal(result.enabled, false);
  const d = result.diagnostics;
  assert.deepEqual(d, f.state.diagnostics);
  assert.equal(d.traceId, d.taskId);
  assert.equal(d.trigger, 'SCHEDULED');
  assert.deepEqual(d.accounts, [
    { accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
  ]);
  assert.deepEqual(
    f.store
      .events()
      .filter((event) => event.operation === 'trade.monitor')
      .reverse()
      .map((event) => event.status),
    ['STARTED', 'OK'],
  );
  assert.deepEqual(f.store.list('notification')[0].diagnostics, d);
  const events = createEventRepository({ database: f.store.db }).read({
    taskId: d.taskId,
    allowedScopes: ['trade'],
  }).events;
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.traceId, d.traceId);
  assert.equal(events[0].payload.state, 'FILLED');
  assert.equal(events[0].correlationId, 'synthetic-client-ref');
  const second = new TradingStore(f.path);
  try {
    assert.deepEqual(second.require('tradeWatch', 'intent').diagnostics, d);
  } finally {
    second.close();
  }
  assert.equal('runId' in result, false);
  assert.equal('leaseUntil' in result, false);
  assert.doesNotMatch(
    JSON.stringify([result, f.store.events(), f.store.list('notification')]),
    /source-mutation/,
  );
  await f.monitor.tick();
  assert.equal(f.state.calls, 1);
});

test('order run audit failures roll back claim or monitor result, and keep already-observed broker state explicit', async (t) => {
  const f = fixture(t);
  const append = f.store.append.bind(f.store);
  f.store.append = (event) => {
    if (event.status === 'STARTED') throw Error('start failure');
    append(event);
  };
  await assert.rejects(f.monitor.tick(), /start failure/);
  assert.deepEqual(f.monitor.status({ id: 'intent' }), f.watch);
  assert.equal(f.state.calls, 0);
  f.store.append = (event) => {
    if (event.status === 'OK') throw Error('private-end-failure');
    append(event);
  };
  f.state.receipt = {
    ...f.state.receipt,
    status: 'Filled',
    filledQuantity: 2,
    remainingQuantity: 0,
  };
  const [failed] = await f.monitor.tick();
  assert.equal(failed.lastError.code, 'MONITOR_UNAVAILABLE');
  assert.equal(failed.fingerprint, f.watch.fingerprint);
  assert.equal(f.store.list('notification').length, 1);
  assert.equal(f.store.list('notification')[0].event, 'MONITOR_ERROR');
  assert.deepEqual(f.store.list('notification')[0].diagnostics, failed.diagnostics);
  // The earlier read-only receipt transaction is committed evidence, not a rolled-back broker action.
  assert.equal(f.trades.get('intent').state.kind, 'FILLED');
  assert.doesNotMatch(JSON.stringify(f.store.events()), /private-end-failure/);
  f.store.append = append;
  f.advance(60000);
  const [recovered] = await f.monitor.tick();
  assert.equal(recovered.enabled, false);
  assert.notEqual(recovered.diagnostics.taskId, failed.diagnostics.taskId);
  assert.equal(
    f.store.list('notification').filter((row) => row.event === 'STATUS_CHANGED').length,
    1,
  );
});

test('cancelled and paused order reads are audited without late business writes or raw abort values', async (t) => {
  const f = fixture(t);
  let finish;
  f.state.refresh = async (_id, signal, guard) => {
    await new Promise((resolve) => {
      finish = resolve;
    });
    signal.throwIfAborted();
    guard();
    return f.store.require('tradeIntent', 'intent');
  };
  const controller = new AbortController();
  const running = f.monitor.tick(controller.signal);
  const claim = f.store.require('tradeWatch', 'intent');
  controller.abort(Error('private-abort'));
  finish();
  await assert.rejects(running, /private-abort/);
  assert.deepEqual(f.store.require('tradeWatch', 'intent'), claim);
  assert.equal(f.store.events()[0].status, 'ABORTED');
  f.advance(120001);
  const late = f.monitor.tick();
  const active = f.monitor.status({ id: 'intent' });
  const paused = f.monitor.watch({ id: 'intent', revision: active.revision, enabled: false });
  finish();
  assert.deepEqual(await late, [{ id: 'intent', discarded: true }]);
  assert.deepEqual(f.monitor.status({ id: 'intent' }), paused);
  assert.equal(f.store.events()[0].status, 'DISCARDED');
  assert.equal(f.store.list('notification').length, 0);
  assert.doesNotMatch(JSON.stringify(f.store.events()), /private-abort/);
});

test('malformed order run metadata and caller correlations reject before persistence or broker reads', async (t) => {
  const f = fixture(t);
  const repo = new SqliteOrderWatchRepository(f.store, fail);
  assert.throws(
    () =>
      repo.save(
        'intent',
        { ...f.watch, runId: null, leaseUntil: 0, diagnostics: { traceId: 'untrusted' } },
        f.watch.revision,
      ),
    { code: 'MONITOR_RECORD_INVALID' },
  );
  assert.deepEqual(f.monitor.status({ id: 'intent' }), f.watch);
  await assert.rejects(
    f.trades.refresh({ id: 'intent' }, undefined, undefined, { traceId: 'invalid id' }),
  );
  await assert.rejects(
    f.trades.refresh({ id: 'intent' }, undefined, undefined, {
      traceId: 'valid',
      secret: 'not-allowed',
    }),
  );
  assert.equal(f.state.calls, 0);
  const before = f.store.require('tradeWatch', 'intent');
  f.store.put(
    'tradeWatch',
    'intent',
    { ...before, diagnostics: { traceId: 'bad' } },
    before.revision,
  );
  const corrupt = f.store.require('tradeWatch', 'intent');
  await assert.rejects(f.monitor.tick(), { code: 'MONITOR_RECORD_INVALID' });
  assert.deepEqual(f.store.require('tradeWatch', 'intent'), corrupt);
  assert.equal(f.state.calls, 0);
});

test('invalid cancellation polling preserves the stored order and durable error until a complete recovery arrives', async (t) => {
  const f = fixture(t);
  const original = f.store.require('tradeIntent', 'intent');
  f.state.receipt = { ...f.state.receipt, status: 'Cancelled', remainingQuantity: 3 };
  const [failed] = await f.monitor.tick();
  assert.equal(failed.enabled, true);
  assert.equal(failed.lastError.code, 'ORDER_OBSERVATION_INVALID');
  assert.deepEqual(f.store.require('tradeIntent', 'intent'), original);
  assert.equal(f.store.list('notification')[0].event, 'MONITOR_ERROR');
  const reopened = new TradingStore(f.path);
  try {
    assert.deepEqual(reopened.require('tradeIntent', 'intent'), original);
    assert.equal(
      reopened.require('tradeWatch', 'intent').lastError.code,
      'ORDER_OBSERVATION_INVALID',
    );
    assert.equal(reopened.require('tradeWatch', 'intent').enabled, true);
  } finally {
    reopened.close();
  }
  f.state.receipt = {
    ...f.state.receipt,
    filledQuantity: '0.000000',
    remainingQuantity: '0.000000',
  };
  f.advance(60000);
  const [recovered] = await f.monitor.tick();
  assert.equal(recovered.enabled, false);
  assert.equal(recovered.stoppedReason, 'BROKER_TERMINAL');
  assert.equal(f.trades.get('intent').state.kind, 'CANCELLED');
  assert.equal(
    f.store.list('notification').filter((row) => row.event === 'STATUS_CHANGED').length,
    1,
  );
  assert.equal(f.state.calls, 2);
});

test('identity and fill continuity failures back off without replacing the watch fingerprint or known order', async (t) => {
  for (const code of ['ORDER_RECEIPT_IDENTITY', 'ORDER_FILL_REGRESSION']) {
    const f = fixture(t);
    const row = f.store.require('tradeIntent', 'intent');
    f.store.put(
      'tradeIntent',
      'intent',
      { ...row, receipt: { ...row.receipt, filledQuantity: '1', remainingQuantity: '1' } },
      row.revision,
    );
    const original = f.store.require('tradeIntent', 'intent');
    const fingerprint = f.monitor.status({ id: 'intent' }).fingerprint;
    f.state.receipt = {
      ...f.state.receipt,
      status: 'Cancelled',
      filledQuantity: code === 'ORDER_FILL_REGRESSION' ? '0' : '1',
      remainingQuantity: '0',
      orderId: code === 'ORDER_RECEIPT_IDENTITY' ? 'other' : '101',
    };
    const [failed] = await f.monitor.tick();
    assert.equal(failed.lastError.code, code);
    assert.equal(failed.enabled, true);
    assert.equal(failed.failures, 1);
    assert.equal(failed.fingerprint, fingerprint);
    assert.deepEqual(f.store.require('tradeIntent', 'intent'), original);
    f.state.receipt = { ...f.state.receipt, orderId: '101', filledQuantity: '1' };
    f.advance(60000);
    const [recovered] = await f.monitor.tick();
    assert.equal(recovered.stoppedReason, 'BROKER_TERMINAL');
    assert.equal(recovered.lastError, null);
    assert.equal(f.trades.get('intent').receipt.filledQuantity, '1');
    assert.equal(
      f.store.list('notification').filter((row) => row.event === 'STATUS_CHANGED').length,
      1,
    );
  }
});
