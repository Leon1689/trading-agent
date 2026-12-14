import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createReconciliationService } from '../../infrastructure/src/reconciliation-adapters.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
const namespace = {
  provider: 'IBKR',
  environment: 'LOCAL_SIM',
  namespace: 'fixture-source',
  confirmed: true,
};
const original = {
  executionId: 'e1',
  accountId: 'DU1',
  orderRef: 'ref',
  instrumentId: '101',
  side: 'B',
  quantity: '1.00000001',
  price: '50.01',
  commission: null,
  netAmount: null,
  currency: 'USD',
  asOf: '2026-12-09T01:00:00Z',
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'execution-observation-'));
  let store = new TradingStore(join(home, 'state.sqlite'));
  const ledger = { revision: 1, positions: { TEST: { shares: 100 } } };
  const adapter = () =>
    createReconciliationService({
      store,
      readLedger: () => structuredClone(ledger),
      now: () => Date.parse('2026-12-09T01:01:00Z'),
      listLimit: 200,
      createError: (code, message, status) => new TradingError(code, message, status),
    });
  let service = adapter();
  let count = 0;
  const snapshot = (rows = [original], patch = {}) =>
    store.put(
      'snapshot',
      `s-${++count}`,
      {
        immutable: true,
        accountId: 'DU1',
        mode: 'synthetic',
        source: 'fixed-test-source',
        inputAuthority: 'SYNTHETIC_FIXTURE',
        receivedAt: '2026-12-09T01:00:00Z',
        data: { accountId: 'DU1', positions: [], executions: rows },
        ...patch,
      },
      0,
    );
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get service() {
      return service;
    },
    ledger,
    snapshot,
    create: (id, patch = {}) =>
      service.create({
        snapshotId: id,
        ledgerRevision: 1,
        accountScopeConfirmed: true,
        bindings: [],
        executionNamespace: namespace,
        ...patch,
      }),
    restart: () => {
      store.close();
      store = new TradingStore(join(home, 'state.sqlite'));
      service = adapter();
    },
  };
}
test('stable observations survive restart; repeated rows and snapshots are idempotent without ledger posting', (t) => {
  const f = fixture(t);
  const s1 = f.snapshot([original, { ...original }]);
  const first = f.create(s1.id);
  const item = first.executionObservations.items[0];
  assert.equal(item.status, 'NEW');
  assert.equal(item.variants.length, 1);
  assert.equal(item.variants[0].references.length, 2);
  assert.equal(item.variants[0].facts.quantity, '1.00000001');
  assert.equal(item.variants[0].facts.commission, null);
  f.restart();
  const repeat = f.create(s1.id).executionObservations.items[0];
  assert.equal(repeat.status, 'REPEAT');
  assert.equal(repeat.revision, item.revision);
  assert.equal(repeat.variants[0].references[0].firstReportId, first.id);
  assert.equal(f.store.list('notification').length, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.ledger.revision, 1);
});
test('cross-snapshot conflicts preserve both facts, invalidate old review and notify once per new variant', (t) => {
  const f = fixture(t);
  const first = f.create(f.snapshot().id);
  const conflictSnapshot = f.snapshot([{ ...original, quantity: '2' }]);
  const conflict = f.create(conflictSnapshot.id);
  assert.equal(conflict.executionObservations.items[0].status, 'CONFLICT');
  assert.deepEqual(
    conflict.executionObservations.items[0].variants.map((v) => v.facts.quantity),
    ['1.00000001', '2'],
  );
  assert.equal(f.service.get(first.id).stale, true);
  assert.equal(f.service.get(first.id).executionObservations.items[0].variants.length, 1);
  assert.throws(() => f.service.review({ id: first.id, revision: 1, note: 'old' }), {
    code: 'REPORT_STALE',
  });
  const note = f.store.list('notification')[0];
  assert.deepEqual(note.requiredScopes, ['broker', 'ledger']);
  assert.equal(note.reportId, conflict.id);
  assert.equal(JSON.stringify(note).includes('1.00000001'), false);
  f.create(conflictSnapshot.id);
  f.create(f.snapshot([{ ...original, quantity: '2' }]).id);
  assert.equal(f.store.list('notification').length, 1);
  const third = f.create(f.snapshot([{ ...original, quantity: '2', commission: '0.1' }]).id);
  assert.equal(f.store.list('notification').length, 2);
  f.service.review({
    id: third.id,
    revision: 1,
    note: 'requires original statement; not resolved',
  });
  assert.equal(f.store.list('executionObservation')[0].variants.length, 3);
  assert.equal(f.service.list()[0].executionObservations, undefined);
});
test('identity separates account, provider, environment, namespace and exact source provenance', (t) => {
  const f = fixture(t);
  f.create(f.snapshot().id);
  f.create(f.snapshot().id, { executionNamespace: { ...namespace, provider: 'OTHER' } });
  f.create(f.snapshot().id, { executionNamespace: { ...namespace, namespace: 'second' } });
  f.create(f.snapshot([original], { source: 'other-source' }).id);
  f.create(
    f.snapshot([{ ...original, accountId: 'DU2' }], {
      accountId: 'DU2',
      data: { accountId: 'DU2', positions: [], executions: [{ ...original, accountId: 'DU2' }] },
    }).id,
  );
  for (const environment of ['PAPER', 'LIVE'])
    f.create(f.snapshot([original], { mode: 'live', inputAuthority: 'BROKER_REPORTED' }).id, {
      executionNamespace: { ...namespace, environment },
    });
  assert.equal(f.store.list('executionObservation').length, 7);
  assert.equal(f.store.list('notification').length, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
test('missing or incompatible identity remains unresolved; no inferred keys or environment', (t) => {
  const f = fixture(t);
  const report = f.create(
    f.snapshot([
      { ...original, executionId: null },
      { ...original, accountId: 'DU2' },
    ]).id,
  );
  assert.equal(report.executionObservations.unresolved.length, 2);
  assert.equal(report.executionObservations.items.length, 0);
  for (const patch of [{ source: null }, { mode: undefined }, { inputAuthority: undefined }])
    assert.equal(
      f.create(f.snapshot([original], patch).id).executionObservations.unresolved[0].reason,
      'SOURCE_IDENTITY_INCOMPLETE',
    );
  assert.equal(
    f.create(f.snapshot().id, { executionNamespace: { ...namespace, environment: 'PAPER' } })
      .executionObservations.unresolved[0].reason,
    'SOURCE_ENVIRONMENT_MISMATCH',
  );
  assert.equal(f.store.list('executionObservation').length, 0);
});
test('report and conflict notification failures roll back all registry changes and preserve prior evidence', (t) => {
  const f = fixture(t);
  f.create(f.snapshot().id);
  const next = f.snapshot([{ ...original, price: '51' }]);
  const before = JSON.stringify(f.store.list('executionObservation'));
  const put = f.store.put.bind(f.store);
  for (const failureKind of ['reconciliation', 'notification']) {
    f.store.put = (kind, ...args) => {
      if (kind === failureKind) throw new Error('synthetic storage failure');
      return put(kind, ...args);
    };
    assert.throws(() => f.create(next.id), /synthetic storage failure/);
    assert.equal(JSON.stringify(f.store.list('executionObservation')), before);
    assert.equal(f.store.list('reconciliation').length, 1);
    assert.equal(f.store.list('notification').length, 0);
  }
  f.store.put = put;
});
test('opt-in schema rejects missing attestation, unknown fields and invalid namespace without writes', (t) => {
  const f = fixture(t);
  const id = f.snapshot().id;
  for (const declaration of [
    { ...namespace, confirmed: false },
    { ...namespace, namespace: 'bad key' },
    { ...namespace, actor: 'human' },
    { ...namespace, environment: 'AUTO' },
  ])
    assert.throws(() => f.create(id, { executionNamespace: declaration }), {
      code: 'INVALID_INPUT',
    });
  const plain = f.create(id, { executionNamespace: undefined });
  assert.equal(plain.executionObservations, undefined);
  assert.equal(f.store.list('executionObservation').length, 0);
});
test('persistent hash corruption is refused instead of overwriting originals', (t) => {
  const f = fixture(t);
  const id = f.snapshot().id;
  const first = f.create(id);
  const row = f.store.list('executionObservation')[0];
  row.variants[0].facts.price = '999';
  f.store.put('executionObservation', row.id, row, row.revision);
  assert.throws(() => f.create(id), { code: 'EXECUTION_OBSERVATION_CORRUPT' });
  assert.throws(() => f.service.get(first.id), { code: 'EXECUTION_OBSERVATION_CORRUPT' });
  assert.equal(f.store.list('reconciliation').length, 1);
});
test('bounded ingestion rolls back and never silently truncates observations', (t) => {
  const f = fixture(t);
  assert.throws(
    () =>
      f.create(
        f.snapshot(Array.from({ length: 1001 }, (_, i) => ({ ...original, executionId: `e${i}` })))
          .id,
      ),
    { code: 'EXECUTION_OBSERVATION_LIMIT' },
  );
  assert.throws(
    () =>
      f.create(
        f.snapshot(Array.from({ length: 101 }, (_, i) => ({ ...original, price: String(i) }))).id,
      ),
    { code: 'EXECUTION_OBSERVATION_LIMIT' },
  );
  assert.equal(f.store.list('executionObservation').length, 0);
  assert.equal(f.store.list('reconciliation').length, 0);
});
test('new provenance changes registry version but identical numeric formatting is never guessed', (t) => {
  const f = fixture(t);
  f.create(f.snapshot().id);
  const r = f.create(f.snapshot([{ ...original, price: '50.010' }]).id);
  assert.equal(r.executionConflictCount, 1);
  assert.equal(r.executionObservations.items[0].variants.length, 2);
});

test('cross-snapshot conflicting executions cannot contribute to linked order totals', (t) => {
  const f = fixture(t);
  f.store.put(
    'tradeIntent',
    'order',
    {
      status: 'ACKNOWLEDGED',
      fields: { accountId: 'DU1', conid: '101', side: 'BUY', currency: 'USD', quantity: '2' },
      clientOrderId: 'ref',
      receipt: { filledQuantity: '1.00000001' },
    },
    0,
  );
  const first = f.create(f.snapshot().id);
  assert.equal(first.executions[0].status, 'LINKED');
  assert.equal(first.orderFills[0].visibleQuantity, '1.00000001');
  const conflict = f.create(f.snapshot([{ ...original, price: '51' }]).id);
  assert.equal(conflict.executions[0].status, 'CROSS_SNAPSHOT_CONFLICT');
  assert.equal(conflict.orderFills[0].visibleQuantity, '0');
  assert.equal(conflict.orderFills[0].executionCount, 0);
});
