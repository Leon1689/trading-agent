import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingService } from '../service.js';
import { createHttpHandler } from '../integration.js';
import { TradingStore } from '../storage.js';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';

const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '20.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 101,
};
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'legacy-diagnostics-'));
  const path = join(root, 'state.sqlite');
  const service = new TradingService({
    path,
    config: {
      execution: {
        mode: 'IBKR_PAPER',
        ibkr: {
          baseUrl: 'http://127.0.0.1:59999/v1/api',
          environment: 'PAPER',
          accountIds: ['DU1'],
        },
      },
    },
    gateway: {
      submit: () => assert.fail('no submission'),
      cancel: () => assert.fail('no cancellation'),
    },
  });
  t.after(async () => {
    await service.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { service, path, events: createEventRepository({ database: service.store.db }) };
}
const request = (operation, args = {}, headers = {}) =>
  new Request('http://localhost/api/trading-workbench?token=DO_NOT_LOG_URL', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ operation, args }),
  });

test('direct legacy calls receive unique host task IDs and request-only accounts linked to durable order events', async (t) => {
  const { service, events, path } = fixture(t);
  const one = await service.execute(
    'trade.intent',
    { fields },
    { actor: 'model', allowedScopes: ['trade'], traceId: 'parent-trace' },
  );
  const two = await service.execute(
    'trade.intent',
    { fields },
    { actor: 'human', traceId: 'parent-trace' },
  );
  const audits = service.store.events().filter((x) => x.operation === 'trade.intent');
  assert.equal(new Set(audits.map((x) => x.taskId)).size, 2);
  assert(
    audits.every((x) => x.traceId === 'parent-trace' && x.operationContext.taskId === x.taskId),
  );
  assert(
    audits.every(
      (x) =>
        x.accountContexts[0].environment === 'UNKNOWN' &&
        x.accountContexts[0].evidence === 'REQUEST_ONLY',
    ),
  );
  const rows = events.read({ allowedScopes: ['trade'] }).events;
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert(audits.some((x) => x.taskId === row.taskId));
    assert.equal(row.payload.traceId, 'parent-trace');
    assert.equal(row.payload.requestTaskId, undefined);
  }
  assert.equal(service.store.require('tradeIntent', one.id).approval, null);
  assert.equal(service.store.require('tradeIntent', two.id).approval, null);
  const reopened = new TradingStore(path);
  t.after(() => reopened.close());
  assert.deepEqual(reopened.events(), service.store.events());
  await assert.rejects(service.execute('trade.intent', { fields }, { taskId: 'caller-task' }), {
    code: 'INVALID_CONTEXT',
  });
  await assert.rejects(service.execute('trade.intent', { fields }, { traceId: 'bad trace' }), {
    code: 'INVALID_CONTEXT',
  });
  assert.equal(service.store.list('tradeIntent').length, 2);
});

test('actual optional legacy HTTP wrapper preserves parent request and child operation IDs without raw URL or unknown operation leakage', async (t) => {
  const { service, events } = fixture(t);
  const handler = createHttpHandler(service);
  const response = await handler(
    request(
      'trade.intent',
      { fields },
      { 'x-trading-trace-id': 'forged', 'x-trading-request-id': 'forged' },
    ),
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.traceId, response.headers.get('x-trading-trace-id'));
  assert.notEqual(body.traceId, 'forged');
  assert.equal(response.headers.get('x-trading-audit-status'), 'recorded');
  const operation = service.store.events().find((x) => x.operation === 'trade.intent');
  assert.equal(operation.traceId, body.traceId);
  assert.notEqual(operation.taskId, response.headers.get('x-trading-request-id'));
  assert.equal(operation.request.diagnostics.taskId, response.headers.get('x-trading-request-id'));
  const row = events.read({ allowedScopes: ['trade'] }).events[0];
  assert.equal(row.taskId, operation.taskId);
  assert.equal(row.payload.requestTraceId, body.traceId);
  assert.equal(row.payload.requestTaskId, response.headers.get('x-trading-request-id'));
  const rejected = await handler(request('DO_NOT_LOG_UNKNOWN_OPERATION'));
  assert.equal(rejected.status, 404);
  assert(
    service.store
      .events()
      .some((x) => x.operation === 'unknown.operation' && x.status === 'ERROR' && x.taskId),
  );
  const audit = JSON.stringify(service.store.events());
  assert(!audit.includes('DO_NOT_LOG_URL'));
  assert(!audit.includes('DO_NOT_LOG_UNKNOWN_OPERATION'));
});

test('legacy HTTP audit faults preserve the same start gating and committed-response contract', async (t) => {
  const { service } = fixture(t);
  const handler = createHttpHandler(service);
  const append = service.store.append.bind(service.store);
  let fault = 'STARTED';
  service.store.append = (event) => {
    if (event.operation === 'http.request' && event.phase === fault)
      throw new Error('private audit fault');
    append(event);
  };
  assert.equal((await handler(request('trade.intent', { fields }))).status, 503);
  assert.equal(service.store.list('tradeIntent').length, 0);
  fault = 'RESPONSE_READY';
  const response = await handler(request('trade.intent', { fields }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-trading-audit-status'), 'incomplete');
  assert.equal(service.store.list('tradeIntent').length, 1);
  assert(!JSON.stringify(service.store.events()).includes('private audit fault'));
});
