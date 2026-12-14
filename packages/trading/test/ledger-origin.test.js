import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../../ledger/ledger.js';
import { TradingStore } from '../storage.js';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
import { createLedgerEventProjector } from '../../infrastructure/src/ledger-event-projector.ts';
import { readLedgerEventOrigin } from '../../infrastructure/src/ledger-event-origin.ts';
import { createStandaloneRuntime } from '../../../apps/trading-agent/runtime.js';

const position = {
  symbol: 'ABC',
  shares: 100,
  nominalCost: 5000,
  openingNetPremium: 100,
  asOf: '2026-12-06',
};
const request = {
  diagnostics: {
    traceId: 'request-trace',
    taskId: 'request-task',
    startedAt: '2026-12-11T00:00:00Z',
    trigger: 'MANUAL',
    accounts: [{ accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
  },
  method: 'POST',
  route: '/api/human/ledger-corrections/save',
  accountScope: 'SESSION_SELECTION',
};
function fixture(t, origin) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-origin-'));
  const store = new TradingStore(join(home, 'business.sqlite'));
  const ledger = new Ledger(join(home, 'ledger.sqlite'), {
    eventOrigin: origin ?? (() => readLedgerEventOrigin(store)),
  });
  const events = createEventRepository({ database: store.db });
  t.after(() => {
    ledger.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const change = (extra = {}) =>
    ledger.change({
      action: 'savePosition',
      revision: ledger.read().revision,
      data: { ...position, ...extra },
    });
  return { home, store, ledger, events, change };
}

test('source outbox captures host correlation atomically; caller metadata and subsequent mutation cannot replace it', async (t) => {
  const f = fixture(t);
  await f.store.withRequestDiagnostics(request, () =>
    f.store.withOperationCorrelation({ traceId: 'child-trace', taskId: 'child-task' }, async () => {
      assert.throws(
        () =>
          f.ledger.change({
            action: 'savePosition',
            revision: 0,
            data: position,
            origin: { credential: 'DO_NOT_STORE' },
          }),
        /命令格式/,
      );
      assert.equal(f.ledger.read().revision, 0);
      assert.deepEqual(f.ledger.readEvents(), []);
      f.ledger.change({ action: 'savePosition', revision: 0, data: position });
    }),
  );
  const [event] = f.ledger.readEvents();
  assert.deepEqual(event.origin.correlation, { traceId: 'child-trace', taskId: 'child-task' });
  assert.deepEqual(event.origin.request, { traceId: 'request-trace', taskId: 'request-task' });
  assert.equal(event.origin.accounts[0].environment, 'UNKNOWN');
  assert.equal(event.origin.accountScope, 'SESSION_SELECTION');
  assert.doesNotMatch(JSON.stringify(event), /DO_NOT_STORE|credential/);
  event.origin.correlation.traceId = 'modified';
  assert.equal(f.ledger.readEvents()[0].origin.correlation.traceId, 'child-trace');
  f.change({ shares: 101 });
  assert.equal(
    f.ledger.readEvents()[1].origin,
    undefined,
    'ended request does not contaminate later work',
  );
});

test('failed origin validation and failed outbox writes leave state, history and source events unchanged', async (t) => {
  let origin = {
    correlation: { traceId: 'good' },
    accounts: [],
    accountScope: 'NONE',
    credential: 'DO_NOT_STORE',
  };
  const f = fixture(t, () => origin);
  const before = JSON.stringify(f.ledger.read());
  assert.throws(() => f.change());
  assert.equal(JSON.stringify(f.ledger.read()), before);
  assert.deepEqual(f.ledger.view().history, []);
  assert.deepEqual(f.ledger.readEvents(), []);
  origin = { correlation: { traceId: 'good' }, accounts: [], accountScope: 'NONE' };
  f.ledger.db.exec(
    "CREATE TRIGGER refuse_origin BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT,'outbox unavailable'); END;",
  );
  assert.throws(() => f.change(), /outbox unavailable/);
  assert.equal(JSON.stringify(f.ledger.read()), before);
  assert.deepEqual(f.ledger.view().history, []);
  f.ledger.db.exec('DROP TRIGGER refuse_origin');
  f.change();
  assert.equal(f.ledger.readEvents().length, 1);
  assert.deepEqual(f.ledger.readEvents()[0].origin, origin);
});

test('restart replays original correlation exactly once after projection failure; account metadata keeps broker scope', async (t) => {
  const f = fixture(t);
  await f.store.withRequestDiagnostics(request, async () => f.change());
  const source = f.ledger.readEvents()[0];
  const projector = createLedgerEventProjector({
    database: f.store.db,
    source: f.ledger,
    events: f.events,
  });
  f.store.db.exec(
    "CREATE TRIGGER refuse_projection BEFORE INSERT ON ledger_event_projection BEGIN SELECT RAISE(ABORT,'projection unavailable'); END;",
  );
  assert.throws(() => projector.flush(), /projection unavailable/);
  assert.equal(f.ledger.read().revision, 1);
  assert.equal(f.events.latestSequence(), 0);
  f.store.db.exec('DROP TRIGGER refuse_projection');
  const reopened = new Ledger(join(f.home, 'ledger.sqlite'));
  const destination = new TradingStore(join(f.home, 'business.sqlite'));
  try {
    const retry = createLedgerEventProjector({ database: destination.db, source: reopened });
    await f.store.withRequestDiagnostics(
      {
        ...request,
        diagnostics: { ...request.diagnostics, traceId: 'retry-request', taskId: 'retry-task' },
      },
      async () => {
        assert.equal(retry.flush().projected, 1);
        assert.equal(retry.flush().projected, 0);
      },
    );
    const [event] = f.events.read({ allowedScopes: ['ledger', 'broker'] }).events;
    assert.equal(event.taskId, 'request-task');
    assert.equal(event.payload.traceId, 'request-trace');
    assert.deepEqual(event.payload.origin, source.origin);
    assert.equal(event.correlationId, source.eventId);
    assert.equal(event.causationId, source.eventId);
    assert.deepEqual(f.events.read({ allowedScopes: ['ledger'] }).events, []);
    assert.deepEqual(f.events.read({ allowedScopes: ['broker'] }).events, []);
    assert.equal(reopened.readEvents().length, 1);
  } finally {
    destination.close();
    reopened.close();
  }
});

test('legacy rows have no fabricated origin, and corrupted stored origins cannot advance the projection cursor', (t) => {
  const f = fixture(t);
  f.change();
  const event = f.ledger.readEvents()[0];
  assert.equal(event.origin, undefined);
  const projector = createLedgerEventProjector({
    database: f.store.db,
    source: f.ledger,
    events: f.events,
  });
  const corrupted = {
    ...event,
    origin: { correlation: { traceId: 'bad\nheader' }, accounts: [], accountScope: 'NONE' },
  };
  f.ledger.db
    .prepare('UPDATE ledger_events SET body=? WHERE revision=1')
    .run(JSON.stringify(corrupted));
  assert.throws(() => projector.flush());
  assert.equal(f.events.latestSequence(), 0);
  f.ledger.db
    .prepare('UPDATE ledger_events SET body=? WHERE revision=1')
    .run(JSON.stringify(event));
  assert.equal(projector.flush().projected, 1);
  const [projected] = f.events.read({ allowedScopes: ['ledger'] }).events;
  assert.equal(projected.taskId, null);
  assert.equal(projected.payload.origin, undefined);
  assert.equal(projected.payload.traceId, undefined);
});

test('independent overlapping operations retain their own origin and partial child IDs never borrow parent IDs', async (t) => {
  const f = fixture(t);
  let release;
  const barrier = new Promise((resolve) => {
    release = resolve;
  });
  const first = f.store.withOperationCorrelation(
    { traceId: 'one', taskId: 'task-one' },
    async () => {
      await barrier;
      f.change({ shares: 101 });
    },
  );
  await f.store.withRequestDiagnostics(request, () =>
    f.store.withOperationCorrelation({ traceId: 'two' }, async () => {
      f.change({ shares: 102 });
      release();
    }),
  );
  await first;
  const [two, one] = f.ledger.readEvents();
  assert.deepEqual(two.origin.correlation, { traceId: 'two' });
  assert.equal(two.origin.request.taskId, 'request-task');
  assert.deepEqual(one.origin.correlation, { traceId: 'one', taskId: 'task-one' });
  assert.equal(one.origin.request, undefined);
  assert.deepEqual(one.origin.accounts, []);
});

test('standalone legacy proposal is linked to its host task while model remains unable to approve or modify holdings', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'standalone-ledger-origin-'));
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const result = await runtime.service.execute(
    'ledger.propose',
    { revision: 0, requestId: 'proposal-1', action: 'savePosition', data: position },
    { actor: 'model', allowedScopes: ['ledger', 'researchWrite'], traceId: 'model-proposal-trace' },
  );
  assert.equal(result.ledgerCommitted, false);
  const source = runtime.ledger.readEvents()[0];
  const audit = runtime.service.store.events().find((x) => x.operation === 'ledger.propose');
  assert.equal(source.origin.correlation.traceId, 'model-proposal-trace');
  assert.equal(source.origin.correlation.taskId, audit.taskId);
  assert.equal(source.type, 'ledger.proposal.created');
  assert.deepEqual(runtime.ledger.read().positions, {});
  assert.equal(runtime.ledger.read().proposals[0].status, 'pending');
  await assert.rejects(
    runtime.service.execute(
      'ledger.approve',
      { id: 'proposal-1', revision: 1 },
      { actor: 'model', allowedScopes: ['ledger'] },
    ),
  );
  assert.equal(runtime.ledger.read().revision, 1);
  assert.equal(runtime.ledgerEvents.flush().projected, 1);
  assert.equal(runtime.ledgerEvents.flush().projected, 0);
  const [event] = runtime.service.businessEvents.read({ allowedScopes: ['ledger'] }).events;
  assert.equal(event.taskId, audit.taskId);
  assert.equal(runtime.service.store.list('order').length, 0);
});
