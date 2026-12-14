import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { OrderMonitor } from '../../application/src/order-monitor.ts';
import {
  publicWatch,
  receiptFingerprintPayload,
  terminalReceipt,
} from '../../domain/src/order-monitor.ts';
import {
  createOrderMonitor,
  receiptFingerprint,
  SqliteOrderWatchRepository,
} from '../../infrastructure/src/order-monitor-adapters.ts';

function failure(code, message = code, status = 409) {
  return Object.assign(new Error(message), { code, status });
}

/** A pure application fixture: no TradingService, TradeFlow, SQLite, model or network. */
function fixture(options = {}) {
  let time = Date.parse('2026-12-06T00:00:00Z');
  let sequence = 0;
  let calls = 0;
  let records = new Map();
  const notifications = [];
  const events = [];
  const order = {
    id: 'intent',
    status: 'ACKNOWLEDGED',
    fields: { quantity: 2 },
    receipt: {
      orderId: '101',
      status: 'Submitted',
      filledQuantity: 0,
      remainingQuantity: 2,
      snapshot: true,
      avgPrice: null,
    },
  };
  const state = { refresh: null };

  const watches = {
    get(id) {
      return structuredClone(records.get(id) ?? null);
    },
    require(id) {
      const row = this.get(id);
      if (!row) throw failure('NOT_FOUND');
      return row;
    },
    list(limit) {
      return [...records.values()].slice(0, limit).map((row) => structuredClone(row));
    },
    save(id, data, expectedRevision) {
      const previous = records.get(id);
      if ((previous?.revision ?? 0) !== expectedRevision) throw failure('VERSION_CONFLICT');
      const row = { ...structuredClone(data), id, revision: expectedRevision + 1 };
      records.set(id, row);
      return structuredClone(row);
    },
    dueIds(now, limit) {
      return [...records.values()]
        .filter((row) => row.enabled && row.nextRunAt <= now && row.leaseUntil <= now)
        .sort((left, right) => left.nextRunAt - right.nextRunAt || left.id.localeCompare(right.id))
        .slice(0, limit)
        .map((row) => row.id);
    },
    transaction(work) {
      const saved = structuredClone(records);
      const notificationCount = notifications.length;
      const eventCount = events.length;
      try {
        return work();
      } catch (error) {
        records = saved;
        notifications.length = notificationCount;
        events.length = eventCount;
        throw error;
      }
    },
  };

  const orders = Object.freeze({
    require(id) {
      if (id !== order.id) throw failure('NOT_FOUND');
      return structuredClone(order);
    },
    ensureEnabled() {
      if (options.executionMode === 'READ_ONLY') throw failure('EXECUTION_DISABLED');
    },
    async refresh(id, signal, guard) {
      calls += 1;
      const result = state.refresh
        ? await state.refresh(id, signal, guard)
        : structuredClone(order);
      signal.throwIfAborted();
      guard();
      return result;
    },
  });

  const dependencies = {
    orders,
    watches,
    notifications: { publish: (event) => notifications.push(event) },
    audit: { append: (event) => events.push(event) },
    now: () => time,
    createId: () => `fixture-${++sequence}`,
    fingerprint: (receipt) => receiptFingerprintPayload(receipt),
    createError: failure,
    settings: {
      enabled: true,
      intervalMs: 30_000,
      maxFailures: 2,
      listLimit: 200,
      executionMode: 'IBKR_PAPER',
      ...options,
    },
  };
  const monitor = new OrderMonitor(dependencies);
  return {
    monitor,
    other: () => new OrderMonitor(dependencies),
    order,
    orders,
    state,
    watches,
    notifications,
    events,
    calls: () => calls,
    now: () => time,
    advance: (milliseconds) => {
      time += milliseconds;
    },
    watch: () => monitor.watch({ id: 'intent', revision: 0, enabled: true }),
  };
}

test('monitor application runs with narrow in-memory ports and no execution capability', async () => {
  const f = fixture();
  assert.deepEqual(Object.keys(f.orders), ['require', 'ensureEnabled', 'refresh']);
  assert.equal('service' in f.monitor, false);
  assert.equal('store' in f.monitor, false);
  assert.deepEqual(f.monitor.status({ id: 'intent' }), {
    id: 'intent',
    revision: 0,
    enabled: false,
    lastCheckedAt: null,
  });
  await f.monitor.tick();
  assert.equal(f.calls(), 0);
  f.watch();
  await f.monitor.tick();
  assert.equal(f.calls(), 1);
  assert.equal(f.monitor.status({ id: 'intent' }).failures, 0);
  assert.equal('runId' in f.monitor.status({ id: 'intent' }), false);
  assert.equal('leaseUntil' in f.monitor.status({ id: 'intent' }), false);
});

test('independent workers share one durable lease and can recover it after expiry', async () => {
  const f = fixture();
  f.watch();
  const first = f.monitor.claim('intent');
  assert(first);
  assert.equal(f.other().claim('intent'), null);
  await f.other().tick();
  assert.equal(f.calls(), 0);
  f.advance(120_001);
  await f.other().tick();
  assert.equal(f.calls(), 1);
  assert.throws(() => f.monitor.current(first), { code: 'MONITOR_SUPERSEDED' });
});

test('pause during a query discards the late observation before writes or notification', async () => {
  const f = fixture();
  f.watch();
  let complete;
  f.state.refresh = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const pending = f.monitor.tick();
  const active = f.monitor.status({ id: 'intent' });
  const paused = f.monitor.watch({ id: 'intent', revision: active.revision, enabled: false });
  complete({
    ...f.order,
    receipt: { ...f.order.receipt, status: 'Filled', filledQuantity: 2, remainingQuantity: 0 },
  });
  assert.deepEqual(await pending, [{ id: 'intent', discarded: true }]);
  assert.deepEqual(f.monitor.status({ id: 'intent' }), paused);
  assert.equal(f.notifications.length, 0);
  assert.deepEqual(
    f.events.map((event) => event.status),
    ['STARTED', 'DISCARDED'],
  );
});

test('unknown submission results only query, back off and pause; no submission method exists', async () => {
  const f = fixture();
  f.order.status = 'UNKNOWN';
  f.state.refresh = async () => ({ ...f.order, reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE' });
  f.watch();
  await f.monitor.tick();
  let row = f.monitor.status({ id: 'intent' });
  assert.equal(row.lastError.code, 'ORDER_NOT_VISIBLE');
  assert.equal(row.nextRunAt, f.now() + 60_000);
  assert.equal(f.order.status, 'UNKNOWN');
  f.advance(30_000);
  await f.monitor.tick();
  assert.equal(f.calls(), 1);
  f.advance(30_000);
  await f.monitor.tick();
  row = f.monitor.status({ id: 'intent' });
  assert.equal(row.enabled, false);
  assert.equal(row.stoppedReason, 'FAILURE_LIMIT');
  assert.equal(f.notifications[1].event, 'MONITOR_PAUSED');
  assert.equal(f.order.status, 'UNKNOWN');
  assert.equal('submit' in f.orders, false);
});

test('partial fills notify once and only a confirmed terminal receipt ends monitoring', async () => {
  const f = fixture();
  f.watch();
  f.order.receipt.filledQuantity = 1;
  f.order.receipt.remainingQuantity = 1;
  await f.monitor.tick();
  assert.equal(f.notifications.length, 1);
  assert.deepEqual(f.notifications[0].requiredScopes, ['trade']);
  f.advance(30_000);
  await f.monitor.tick();
  assert.equal(f.notifications.length, 1);
  f.order.receipt = {
    ...f.order.receipt,
    status: 'Filled',
    filledQuantity: 2,
    remainingQuantity: 0,
    snapshot: false,
  };
  f.advance(30_000);
  await f.monitor.tick();
  assert.equal(f.monitor.status({ id: 'intent' }).enabled, true);
  f.order.receipt.snapshot = true;
  f.advance(30_000);
  await f.monitor.tick();
  assert.equal(f.monitor.status({ id: 'intent' }).stoppedReason, 'BROKER_TERMINAL');
});

test('cancellation propagates and leaves the lease for recovery without recording a fake broker error', async () => {
  const f = fixture();
  const controller = new AbortController();
  f.watch();
  let complete;
  f.state.refresh = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const pending = f.monitor.tick(controller.signal);
  controller.abort();
  complete(f.order);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(f.notifications.length, 0);
  assert.deepEqual(
    f.events.map((event) => event.status),
    ['STARTED', 'ABORTED'],
  );
  assert.equal(f.monitor.status({ id: 'intent' }).failures, 0);
  assert(f.watches.require('intent').runId);
});

test('opaque provider errors stay redacted and known codes survive the adapter boundary', async () => {
  const f = fixture({ maxFailures: 3 });
  f.watch();
  f.state.refresh = async () => {
    throw new Error('private-provider-response');
  };
  await f.monitor.tick();
  assert.equal(f.monitor.status({ id: 'intent' }).lastError.code, 'MONITOR_UNAVAILABLE');
  assert.equal(
    JSON.stringify([f.events, f.notifications, f.monitor.status()]).includes(
      'private-provider-response',
    ),
    false,
  );
  f.advance(60_000);
  f.state.refresh = async () => {
    throw failure('IBKR_SCHEMA');
  };
  await f.monitor.tick();
  assert.equal(f.monitor.status({ id: 'intent' }).lastError.code, 'IBKR_SCHEMA');
});

test('a lost receipt cannot publish a successful state change or overwrite the previous fingerprint', async () => {
  const f = fixture();
  const original = f.watch();
  f.state.refresh = async () => ({ ...f.order, receipt: null });
  await f.monitor.tick();
  const current = f.monitor.status({ id: 'intent' });
  assert.equal(current.fingerprint, original.fingerprint);
  assert.equal(current.lastError.code, 'MONITOR_UNAVAILABLE');
  assert.equal(f.notifications.length, 1);
  assert.equal(f.notifications[0].event, 'MONITOR_ERROR');
  assert.deepEqual(
    f.events.map((event) => event.status),
    ['STARTED', 'ERROR'],
  );
});

test('read-only mode, disabled deployment and invalid timing preserve previous rejection semantics', async () => {
  const readonly = fixture({ executionMode: 'READ_ONLY' });
  assert.throws(readonly.watch, { code: 'EXECUTION_DISABLED' });
  assert.deepEqual(await readonly.monitor.tick(), []);
  const disabled = fixture({ enabled: false });
  assert.throws(disabled.watch, { code: 'MONITOR_DISABLED', status: 403 });
  const f = fixture();
  assert.throws(
    () => f.monitor.watch({ id: 'intent', revision: 0, enabled: true, intervalMs: 1_000 }),
    { code: 'INVALID_INTERVAL' },
  );
});

test('receipt fingerprints retain legacy SHA-256 bytes and terminal decisions', () => {
  const receipt = {
    orderId: '7',
    status: 'Filled',
    filledQuantity: '2',
    remainingQuantity: '0',
    avgPrice: '99.5',
    snapshot: true,
    observedAt: 'ignored',
  };
  const legacy = createHash('sha256')
    .update(
      JSON.stringify(
        ['orderId', 'status', 'filledQuantity', 'remainingQuantity', 'avgPrice', 'snapshot'].map(
          (key) => receipt[key] ?? null,
        ),
      ),
    )
    .digest('hex');
  assert.equal(receiptFingerprint(receipt), legacy);
  assert.equal(receiptFingerprint({ ...receipt, observedAt: 'another-time' }), legacy);
  assert.equal(terminalReceipt(receipt, 2), true);
  assert.equal(terminalReceipt({ ...receipt, snapshot: false }, 2), false);
  assert.equal(terminalReceipt({ status: 'Cancelled', snapshot: true }, 2), false);
  assert.equal(terminalReceipt(null, undefined), false);
});

test('infrastructure projects order observations and rejects malformed stored watches', () => {
  const incomplete = {
    id: 'draft',
    status: 'NEEDS_INPUT',
    fields: {},
    approval: { secret: 'never-needed' },
  };
  const malformed = { id: 'draft', revision: 1, enabled: 'true' };
  const store = {
    require(kind) {
      return kind === 'tradeIntent' ? incomplete : malformed;
    },
    get() {
      return null;
    },
    list() {
      return [malformed];
    },
    put() {
      assert.fail('read must not mutate');
    },
    append() {
      assert.fail('read must not append');
    },
    transaction(work) {
      return work();
    },
    db: {
      prepare() {
        assert.fail('status must not query due jobs');
      },
    },
  };
  const monitor = createOrderMonitor({
    store,
    orders: { require: () => incomplete, ensureEnabled() {}, refresh: async () => incomplete },
    settings: {
      enabled: true,
      intervalMs: 30_000,
      maxFailures: 2,
      listLimit: 200,
      executionMode: 'IBKR_PAPER',
    },
    now: () => 0,
    createError: failure,
  });
  assert.deepEqual(monitor.status({ id: 'draft' }), {
    id: 'draft',
    revision: 0,
    enabled: false,
    lastCheckedAt: null,
  });
  assert.throws(() => monitor.status(), { code: 'MONITOR_RECORD_INVALID' });
});

test('legacy watch metadata survives zod validation, updates and public projection without a schema migration', () => {
  let stored = {
    id: 'intent',
    revision: 7,
    enabled: true,
    intervalMs: 30_000,
    nextRunAt: 0,
    failures: 0,
    lastError: null,
    stoppedReason: null,
    fingerprint: 'previous',
    lastCheckedAt: null,
    legacyMetadata: { importedFrom: 'existing-database', version: 1 },
  };
  const writes = [];
  const store = {
    require() {
      return structuredClone(stored);
    },
    get() {
      return structuredClone(stored);
    },
    list() {
      return [structuredClone(stored)];
    },
    put(kind, id, data, revision) {
      assert.equal(kind, 'tradeWatch');
      assert.equal(revision, stored.revision);
      stored = { ...structuredClone(data), id, revision: revision + 1 };
      writes.push(stored);
      return stored;
    },
    append() {},
    transaction(work) {
      return work();
    },
    db: {
      prepare() {
        return { all: () => [{ id: 'intent', futureQueryColumn: 1 }] };
      },
    },
  };
  const repository = new SqliteOrderWatchRepository(store, failure);
  const previous = repository.require('intent');
  assert.equal(previous.runId, null);
  assert.equal(previous.leaseUntil, 0);
  assert.deepEqual(previous.legacyMetadata, stored.legacyMetadata);
  const view = publicWatch(previous);
  assert.deepEqual(view.legacyMetadata, stored.legacyMetadata);
  assert.equal('runId' in view, false);
  assert.equal('leaseUntil' in view, false);
  assert.deepEqual(repository.dueIds(0, 10), ['intent']);
  repository.save('intent', { ...previous, failures: 1 }, previous.revision);
  assert.deepEqual(stored.legacyMetadata, { importedFrom: 'existing-database', version: 1 });
  assert.equal(writes.length, 1);
});

test('malformed final observations back off and pause with errors, never claim broker termination or lose prior fingerprint', async () => {
  const f = fixture();
  f.watch();
  const fingerprint = f.monitor.status({ id: 'intent' }).fingerprint;
  f.order.receipt = {
    ...f.order.receipt,
    status: 'Cancelled',
    filledQuantity: 0,
    remainingQuantity: 3,
  };
  await f.monitor.tick();
  let status = f.monitor.status({ id: 'intent' });
  assert.equal(status.enabled, true);
  assert.equal(status.stoppedReason, null);
  assert.equal(status.lastError.code, 'ORDER_OBSERVATION_INVALID');
  assert.equal(status.fingerprint, fingerprint);
  assert.equal(f.notifications[0].event, 'MONITOR_ERROR');
  f.advance(60000);
  await f.other().tick();
  status = f.monitor.status({ id: 'intent' });
  assert.equal(status.enabled, false);
  assert.equal(status.stoppedReason, 'FAILURE_LIMIT');
  assert.equal(f.notifications[1].event, 'MONITOR_PAUSED');
  const resumed = f.monitor.watch({ id: 'intent', revision: status.revision, enabled: true });
  assert.equal(resumed.enabled, true);
  f.order.receipt = {
    ...f.order.receipt,
    filledQuantity: '0.000000',
    remainingQuantity: '0.000000',
  };
  await f.other().tick();
  status = f.monitor.status({ id: 'intent' });
  assert.equal(status.stoppedReason, 'BROKER_TERMINAL');
  assert.equal(status.lastError, null);
  assert.equal(f.calls(), 3);
});

test('every final status needs complete consistent counts; unknown statuses, option fractions and null do not terminate', () => {
  for (const status of ['Cancelled', 'Canceled', 'Expired', 'Rejected']) {
    assert.equal(
      terminalReceipt(
        { status, snapshot: true, filledQuantity: '1', remainingQuantity: '0' },
        2,
        'OPTION',
      ),
      true,
    );
    for (const quantities of [
      {},
      { filledQuantity: null, remainingQuantity: 0 },
      { filledQuantity: 0, remainingQuantity: null },
      { filledQuantity: 3, remainingQuantity: 0 },
      { filledQuantity: 0, remainingQuantity: 1 },
      { filledQuantity: '0.5', remainingQuantity: 0 },
    ])
      assert.equal(terminalReceipt({ status, snapshot: true, ...quantities }, 2, 'OPTION'), false);
  }
  assert.equal(
    terminalReceipt(
      { status: 'Filled', snapshot: true, filledQuantity: '2', remainingQuantity: null },
      2,
    ),
    false,
  );
  assert.equal(
    terminalReceipt(
      { status: 'Filled', snapshot: true, filledQuantity: 2, remainingQuantity: 0 },
      2,
      'OPTION',
    ),
    true,
  );
  assert.equal(
    terminalReceipt(
      { status: 'Inactive', snapshot: true, filledQuantity: 0, remainingQuantity: 2 },
      2,
    ),
    false,
  );
});
