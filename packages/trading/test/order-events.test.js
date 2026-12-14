import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
import {
  SqliteOrderRepository,
  createOrderApplication,
} from '../../infrastructure/src/order-adapters.ts';

const fail = (code, message, status) => Object.assign(new Error(message), { code, status });
const fields = {
  accountId: 'DU1',
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 2,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 100,
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'order-events-'));
  const path = join(dir, 'business.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const events = createEventRepository({ database: store.db });
  return { store, events, path };
}

test('order version and event append commit or roll back together, including optimistic conflicts', (t) => {
  const { store, events } = fixture(t);
  const repository = new SqliteOrderRepository(store, fail, events);
  const body = {
    fields,
    status: 'READY',
    clientOrderId: 'client-1',
    chatId: 'chat-1',
    approval: null,
  };
  const first = repository.save('draft-1', body, 0);
  assert.equal(first.revision, 1);
  assert.deepEqual(events.read({ allowedScopes: [] }).events, []);
  assert.equal(events.read({ allowedScopes: ['trade'] }).events[0].entityVersion, 1);
  const failing = new SqliteOrderRepository(store, fail, {
    ...events,
    append() {
      throw new Error('outbox unavailable');
    },
  });
  assert.throws(
    () => failing.save('draft-1', { ...first, status: 'PREVIEWED' }, first.revision),
    /outbox unavailable/,
  );
  assert.equal(repository.require('draft-1').revision, 1);
  assert.equal(repository.require('draft-1').status, 'READY');
  assert.equal(events.latestSequence(), 1);
  assert.throws(() => repository.save('draft-1', body, 0));
  assert.equal(events.latestSequence(), 1);
});

test('durable approval consumption precedes broker call and unknown recovery never resubmits', async (t) => {
  const { store, events, path } = fixture(t);
  let submitted = 0;
  let receipt = null;
  const app = createOrderApplication({
    store,
    now: Date.now,
    config: {
      execution: { mode: 'IBKR_PAPER', ibkr: { accountIds: ['DU1'] } },
      limits: { orderPreviewTtlMs: 300000 },
    },
    analyzeWheel: () => ({ decision: 'ALLOW' }),
    createError: fail,
    gateway: {
      preview: async () => {
        assert.equal(store.db.isTransaction, false);
        return { source: 'test', commission: '1 USD' };
      },
      session: async () => {
        assert.equal(store.db.isTransaction, false);
      },
      positionEffect: async () => {
        assert.equal(store.db.isTransaction, false);
      },
      submit: async (_fields, clientId) => {
        assert.equal(store.db.isTransaction, false);
        submitted++;
        // A separately opened SQLite reader sees both facts before external IO begins.
        const observer = new TradingStore(path);
        try {
          const observed = createEventRepository({ database: observer.db }).read({
            allowedScopes: ['trade'],
          }).events;
          const consumed = observed.find((event) => event.type === 'order.approval.consumed');
          assert.equal(consumed.correlationId, clientId);
          assert.equal(observer.require('tradeIntent', consumed.entityId).approval, null);
          assert.equal(observer.require('tradeIntent', consumed.entityId).status, 'SUBMITTING');
        } finally {
          observer.close();
        }
        throw new Error('socket closed after submission');
      },
      find: async () => receipt,
    },
  });
  let row = app.upsert({ fields }, { actor: 'model', chatId: 'chat-1' });
  row = await app.prepare({ id: row.id, revision: row.revision });
  const review = app.human.review({ id: row.id, revision: row.revision, action: 'SUBMIT' });
  const confirmation = {
    id: row.id,
    revision: review.revision,
    confirmationToken: review.confirmationToken,
  };
  row = await app.human.confirm(confirmation);
  assert.equal(row.state.kind, 'UNKNOWN');
  await assert.rejects(() => app.human.confirm(confirmation), { code: 'CONFIRMATION_REQUIRED' });
  row = await app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'UNKNOWN');
  receipt = {
    orderId: 'broker-1',
    status: 'Submitted',
    filledQuantity: 0,
    remainingQuantity: 2,
    snapshot: true,
  };
  row = await app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'ACKNOWLEDGED');
  assert.equal(submitted, 1);
  const stream = events.read({ allowedScopes: ['trade'] }).events;
  assert.equal(stream.filter((event) => event.type === 'order.approval.consumed').length, 1);
  assert.equal(stream.at(-1).payload.state, 'ACKNOWLEDGED');
  assert.equal(stream.at(-1).entityVersion, row.revision);
  assert.equal(JSON.stringify(stream).includes(review.confirmationToken), false);
  assert.equal(JSON.stringify(stream).includes('tokenHash'), false);
});

test('reading old records is side effect free and a broker warning is emitted once per new receipt', (t) => {
  const { store, events } = fixture(t);
  const repository = new SqliteOrderRepository(store, fail, events);
  store.put(
    'tradeIntent',
    'old',
    { fields, status: 'READY', clientOrderId: 'old-client', legacyMetadata: { keep: true } },
    0,
  );
  const old = repository.require('old');
  assert.equal(events.latestSequence(), 0);
  let row = repository.save(
    'old',
    { ...old, status: 'AWAITING_BROKER_REPLY', replyId: 'warning-1' },
    old.revision,
  );
  row = repository.save('old', { ...row, checkedAt: 'later' }, row.revision);
  row = repository.save('old', { ...row, replyId: 'warning-2' }, row.revision);
  assert.deepEqual(row.legacyMetadata, { keep: true });
  const stream = events.read({ allowedScopes: ['trade'] }).events;
  assert.equal(stream.filter((event) => event.type === 'order.warning.received').length, 2);
  assert.equal(stream.filter((event) => event.type === 'order.state.changed').length, 3);
});

test('order event correlation prefers explicit task then operation then request, while preserving the request ancestor', async (t) => {
  const { store, events } = fixture(t);
  const repository = new SqliteOrderRepository(store, fail, events);
  const request = {
    diagnostics: {
      traceId: 'http-trace',
      taskId: 'http-task',
      startedAt: '2026-12-11T00:00:00Z',
      trigger: 'MANUAL',
      accounts: [],
    },
    method: 'POST',
    route: '/api/order-drafts',
    accountScope: 'NONE',
  };
  const body = { fields, status: 'READY', clientOrderId: 'client-ref', approval: null };
  await store.withRequestDiagnostics(request, async () => {
    const copy = store.requestDiagnostics();
    copy.diagnostics.traceId = 'mutated-copy';
    repository.save('request-fallback', body, 0);
    await store.withOperationCorrelation(
      { traceId: 'http-trace', taskId: 'legacy-operation' },
      async () => {
        repository.save('operation-fallback', body, 0);
        repository.save('explicit-task', body, 0, {
          traceId: 'http-trace',
          taskId: 'actual-task-tool',
        });
        repository.save('different-trace', body, 0, { traceId: 'independent-source-trace' });
      },
    );
  });
  repository.save('outside', body, 0);
  const rows = events.read({ allowedScopes: ['trade'] }).events;
  const find = (id) => rows.find((row) => row.entityId === id);
  assert.equal(find('request-fallback').taskId, 'http-task');
  assert.equal(find('operation-fallback').taskId, 'legacy-operation');
  assert.equal(find('explicit-task').taskId, 'actual-task-tool');
  assert.equal(find('different-trace').taskId, null);
  assert.equal(find('different-trace').payload.traceId, 'independent-source-trace');
  assert(
    rows
      .filter((row) => row.entityId !== 'outside')
      .every(
        (row) =>
          row.payload.requestTraceId === 'http-trace' && row.payload.requestTaskId === 'http-task',
      ),
  );
  assert.equal(find('outside').taskId, null);
  assert.equal(find('outside').payload.requestTraceId, undefined);
  assert(rows.every((row) => row.correlationId === 'client-ref'));
});
