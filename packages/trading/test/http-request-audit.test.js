import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createHttpRequestAudit } from '../../infrastructure/src/http-request-audit.ts';

const info = (id) => ({
  diagnostics: {
    traceId: 'trace-' + id,
    taskId: 'request-' + id,
    startedAt: '2026-12-11T00:00:00Z',
    trigger: 'MANUAL',
    accounts: [],
  },
  method: 'PATCH',
  route: '/api/settings',
  accountScope: 'NONE',
});
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'http-audit-'));
  const path = join(root, 'state.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  return { store, path, audit: createHttpRequestAudit(store) };
}
const gate = () => {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

test('concurrent request scopes isolate durable audit metadata, preserve run IDs and copy input', async (t) => {
  const { store, path, audit } = fixture(t);
  const a = info('a');
  const b = info('b');
  const entered = gate();
  const wait = gate();
  const first = audit.run(a, async () => {
    entered.release();
    await wait.promise;
    store.append({
      operation: 'manager.a',
      diagnostics: { taskId: 'separate-worker-run' },
      request: { traceId: 'forged' },
    });
    assert(audit.complete(info('a'), { status: 200 }));
  });
  await entered.promise;
  a.diagnostics.traceId = 'mutated-outside';
  await audit.run(b, async () => {
    store.append({ operation: 'manager.b' });
    assert(audit.complete(b, { status: 409 }));
  });
  wait.release();
  await first;
  store.append({ operation: 'outside' });
  const reopened = new TradingStore(path);
  t.after(() => reopened.close());
  const rows = reopened.events();
  assert.equal(
    rows.find((x) => x.operation === 'manager.a').request.diagnostics.traceId,
    'trace-a',
  );
  assert.equal(
    rows.find((x) => x.operation === 'manager.a').diagnostics.taskId,
    'separate-worker-run',
  );
  assert.equal(
    rows.find((x) => x.operation === 'manager.b').request.diagnostics.traceId,
    'trace-b',
  );
  assert.equal(rows.find((x) => x.operation === 'outside').request, undefined);
  assert.equal(rows.filter((x) => x.phase === 'RESPONSE_READY').length, 2);
});

test('nested scopes restore the parent and detached work loses request context after response', async (t) => {
  const { store } = fixture(t);
  const wait = gate();
  let detached;
  await store.withRequestDiagnostics(info('outer'), async () => {
    detached = wait.promise.then(() => store.append({ operation: 'detached' }));
    await store.withRequestDiagnostics(info('inner'), async () => {
      store.append({ operation: 'inner' });
    });
    store.append({ operation: 'outer' });
  });
  wait.release();
  await detached;
  const rows = store.events();
  assert.equal(
    rows.find((x) => x.operation === 'inner').request.diagnostics.taskId,
    'request-inner',
  );
  assert.equal(
    rows.find((x) => x.operation === 'outer').request.diagnostics.taskId,
    'request-outer',
  );
  assert.equal(rows.find((x) => x.operation === 'detached').request, undefined);
});

test('request context does not bypass transaction rollback or retain context after errors', async (t) => {
  const { store } = fixture(t);
  await assert.rejects(
    store.withRequestDiagnostics(info('rollback'), async () => {
      store.transaction(() => {
        store.put('fixture', 'one', { value: 1 }, 0);
        store.append({ operation: 'rolled-back' });
        throw new Error('stop');
      });
    }),
    /stop/,
  );
  assert.equal(store.get('fixture', 'one'), null);
  assert.deepEqual(store.events(), []);
  store.append({ operation: 'after' });
  assert.equal(store.events()[0].request, undefined);
});

test('audit failure blocks start but terminal failure preserves committed result, with strict metadata validation', async (t) => {
  const { store, audit } = fixture(t);
  const append = store.append.bind(store);
  let fault = 'STARTED';
  let calls = 0;
  store.append = (event) => {
    if (event.phase === fault) throw new Error('sensitive-database-message');
    append(event);
  };
  await assert.rejects(
    audit.run(info('fail-start'), async () => {
      calls++;
    }),
    { code: 'AUDIT_UNAVAILABLE' },
  );
  assert.equal(calls, 0);
  fault = 'RESPONSE_READY';
  await audit.run(info('fail-end'), async () => {
    calls++;
    store.put('fixture', 'saved', { value: 1 }, 0);
    assert.equal(audit.complete(info('fail-end'), { status: 201 }), false);
  });
  assert.equal(calls, 1);
  assert.equal(store.require('fixture', 'saved').value, 1);
  await assert.rejects(
    audit.run({ ...info('bad'), token: 'secret' }, async () => assert.fail('no work')),
  );
  await assert.rejects(
    store.withRequestDiagnostics(
      { ...info('bad'), route: '/api/settings?token=secret' },
      async () => assert.fail('no work'),
    ),
  );
  assert.throws(() => audit.complete(info('bad'), { status: Infinity }));
  assert(!JSON.stringify(store.events()).includes('sensitive-database-message'));
});

test('operation scopes isolate concurrent legacy work and expire detached callbacks without mutating parent requests', async (t) => {
  const { store } = fixture(t);
  const wait = gate();
  const started = gate();
  let detached;
  const pending = store.withRequestDiagnostics(info('parent'), async () => {
    await store.withOperationCorrelation(
      { traceId: 'trace-parent', taskId: 'operation-one' },
      async () => {
        detached = wait.promise.then(() => store.append({ operation: 'detached-operation' }));
        const copy = store.operationCorrelation();
        copy.taskId = 'mutated-copy';
        started.release();
        await Promise.resolve();
        store.append({ operation: 'operation-one' });
      },
    );
    assert.equal(store.operationCorrelation(), null);
    assert.equal(store.requestDiagnostics().diagnostics.taskId, 'request-parent');
  });
  await started.promise;
  await store.withOperationCorrelation(
    { traceId: 'trace-other', taskId: 'operation-two' },
    async () => store.append({ operation: 'operation-two' }),
  );
  await pending;
  wait.release();
  await detached;
  const rows = store.events();
  assert.equal(
    rows.find((row) => row.operation === 'operation-one').operationContext.taskId,
    'operation-one',
  );
  assert.equal(
    rows.find((row) => row.operation === 'operation-one').request.diagnostics.taskId,
    'request-parent',
  );
  assert.equal(rows.find((row) => row.operation === 'operation-two').request, undefined);
  const late = rows.find((row) => row.operation === 'detached-operation');
  assert.equal(late.request, undefined);
  assert.equal(late.operationContext, undefined);
});
