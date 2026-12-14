import { createReconciliationService } from '../../infrastructure/src/reconciliation-adapters.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createWheelRollAdapter } from '../../infrastructure/src/wheel-roll-adapter.ts';
import { rollExecutionCash } from '../../domain/src/wheel-roll-cash.ts';
import {
  WheelRollCashInputSchema,
  WheelRollCashReportSchema,
} from '../../contracts/src/wheel-roll-cash.ts';
const at = '2026-12-11T01:00:00+08:00';
const fields = {
  accountId: 'DU1',
  symbol: 'SYN',
  assetClass: 'OPTION',
  right: 'CALL',
  side: 'BUY',
  positionEffect: 'CLOSE',
  quantity: 2,
  multiplier: 100,
  conid: 1,
  strike: '100',
  expiration: '2027-01-15',
  type: 'LIMIT',
  limitPrice: '1.25',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
};
const old = {
  id: 'old',
  revision: 1,
  clientOrderId: 'client-old',
  brokerOrderId: 'broker-old',
  status: 'ACKNOWLEDGED',
  fields,
  receipt: {
    orderId: 'broker-old',
    snapshot: true,
    status: 'Filled',
    filledQuantity: 2,
    remainingQuantity: 0,
  },
};
const next = {
  ...old,
  id: 'new',
  clientOrderId: 'client-new',
  brokerOrderId: 'broker-new',
  fields: {
    ...fields,
    conid: 2,
    expiration: '2027-02-19',
    side: 'SELL',
    positionEffect: 'OPEN',
    limitPrice: '2.50',
  },
  receipt: { ...old.receipt, orderId: 'broker-new' },
};
function fill(id, order = old, patch = {}) {
  return {
    executionId: id,
    accountId: 'DU1',
    orderRef: order.brokerOrderId,
    instrumentId: String(order.fields.conid),
    side: order.fields.side,
    currency: 'USD',
    quantity: '1',
    price: order.fields.limitPrice,
    commission: '0.65',
    netAmount: null,
    asOf: at,
    ...patch,
  };
}
const rows = [fill('c1'), fill('c2'), fill('o1', next), fill('o2', next)];
const human = { authority: 'HUMAN_UI' };
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'roll-cash-'));
  const store = new TradingStore(join(directory, 'test.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  for (const order of [old, next]) store.put('tradeIntent', order.id, order, 0);
  store.put(
    'snapshot',
    'snap',
    {
      immutable: true,
      accountId: 'DU1',
      source: 'synthetic-explicit',
      mode: 'synthetic',
      inputAuthority: 'SYNTHETIC_FIXTURE',
      asOf: at,
      receivedAt: at,
      data: { accountId: 'DU1', executions: rows },
    },
    0,
  );
  const make = () =>
    createWheelRollAdapter({
      store,
      readLedger: () => ({ revision: 0, rows: [] }),
      now: () => Date.parse(at),
      allowedAccountIds: () => ['DU1'],
      paperEnabled: () => true,
    });
  const service = make();
  const view = service.create(
    {
      accountId: 'DU1',
      closeOrderId: 'old',
      closeRevision: 1,
      openOrderId: 'new',
      openRevision: 1,
      closeEstimatedFeesCents: '0',
      openEstimatedFeesCents: '0',
    },
    human,
  );
  const input = {
    accountId: 'DU1',
    revision: view.record.revision,
    observationHash: view.observationHash,
    snapshotId: 'snap',
    snapshotRevision: 1,
    priceUnit: 'PER_UNDERLYING_UNIT',
    commissionUnit: 'PER_EXECUTION_TOTAL',
    commissionCurrency: 'USD',
    semanticsConfirmed: true,
  };
  return { store, service, make, view, input };
}
test('roll cash deduplicates identical executions, preserves source units and computes exact signed cents', () => {
  const source = [rows[0], rows[0], rows[1]];
  const before = structuredClone(source);
  const result = rollExecutionCash(old, source);
  assert.equal(result.status, 'MATCHED_OBSERVED_FILLS');
  assert.equal(result.grossCents, '25000');
  assert.equal(result.feesCents, '130');
  assert.equal(result.netCashCents, '-25130');
  assert.deepEqual(result.rows[0].rowIndexes, [0, 1]);
  assert.equal(result.rows[0].asOf, at);
  assert.deepEqual(source, before);
  const huge = rollExecutionCash(
    { ...old, fields: { ...fields, quantity: 1 }, receipt: { ...old.receipt, filledQuantity: 1 } },
    [
      fill('big', old, {
        price: '9007199254740993.0001',
        commission: '0.00',
        netAmount: 'DO_NOT_COMPUTE',
      }),
    ],
  );
  assert.equal(huge.netCashCents, '-90071992547409930001');
  assert.equal(huge.rows[0].sourceNetAmount, 'DO_NOT_COMPUTE');
});
test('roll cash blocks missing fees, unsafe numbers, units, times, identities and conflicting stable IDs', () => {
  for (const patch of [
    { commission: null },
    { commission: '-1' },
    { commission: '0.001' },
    { price: '1e3' },
    { price: 9007199254740992 },
    { quantity: '1.5' },
    { currency: 'EUR' },
    { instrumentId: '2' },
    { accountId: 'DU2' },
    { side: 'SELL' },
    { executionId: '' },
    { asOf: '2026-12-11T01:00:00' },
    { asOf: '2026-02-30T00:00:00Z' },
  ]) {
    const result = rollExecutionCash(old, [fill('c1', old, patch), rows[1]]);
    assert.equal(result.netCashCents, null, JSON.stringify(patch));
    assert.ok(result.issues.length);
  }
  for (const patch of [{ commission: '1' }, { orderRef: 'another', instrumentId: '99' }]) {
    const result = rollExecutionCash(old, [...rows, fill('c1', old, patch)]);
    assert.ok(result.issues.includes('EXECUTION_ID_CONFLICT'));
    assert.equal(result.netCashCents, null);
  }
  assert.ok(
    rollExecutionCash(old, [fill('x', old, { orderRef: null })]).issues.includes(
      'UNATTRIBUTED_CONTRACT_EXECUTION',
    ),
  );
  assert.ok(
    rollExecutionCash({ ...old, fields: { ...fields, multiplier: 1 } }, [
      fill('c1', old, { price: '0.0001' }),
      rows[1],
    ]).issues.includes('SUBCENT_CASH'),
  );
});
test('partial and cancelled quantities remain independent; zero or absent fills never invent zero fees', () => {
  const partial = { ...old, receipt: { ...old.receipt, filledQuantity: 1, status: 'Cancelled' } };
  assert.equal(rollExecutionCash(partial, [rows[0]]).netCashCents, '-12565');
  assert.ok(rollExecutionCash(partial, rows).issues.includes('FILLED_QUANTITY_MISMATCH'));
  assert.equal(rollExecutionCash({ ...old, status: 'UNKNOWN' }, rows).netCashCents, null);
  const zero = { ...old, receipt: { ...old.receipt, status: 'Cancelled', filledQuantity: 0 } };
  assert.equal(rollExecutionCash(zero, []).feesCents, null);
  assert.equal(rollExecutionCash(old, null).netCashCents, null);
});
test('roll fixed-source cash reads persist nothing and recreate identically; estimates never supply actual fees', (t) => {
  const f = fixture(t);
  const before = f.store.db.prepare('SELECT * FROM records ORDER BY kind,id').all();
  const events = f.store.events();
  const report = WheelRollCashReportSchema.parse(f.service.cash(f.view.record.id, f.input, human));
  assert.equal(report.observedFeesCents, '260');
  assert.equal(report.observedNetCashCents, '24740');
  assert.equal(report.ledgerUpdated, false);
  assert.equal(report.executionAuthorized, false);
  assert.equal(report.finalSettlementVerified, false);
  assert.equal(report.snapshot.mode, 'synthetic');
  assert.equal(report.authority, 'HUMAN_DECLARED_SOURCE_SEMANTICS');
  assert.deepEqual(f.make().cash(f.view.record.id, f.input, human), report);
  assert.deepEqual(f.store.db.prepare('SELECT * FROM records ORDER BY kind,id').all(), before);
  assert.deepEqual(f.store.events(), events);
  for (const patch of [
    { semanticsConfirmed: false },
    { commissionCurrency: 'EUR' },
    { priceUnit: 'PER_CONTRACT' },
    { commissionUnit: 'CUMULATIVE' },
    { actor: 'human' },
  ])
    assert.equal(WheelRollCashInputSchema.safeParse({ ...f.input, ...patch }).success, false);
});
test('roll cash rejects stale order/roll/snapshot versions, account identity and revoked human context', (t) => {
  const f = fixture(t);
  const call = (patch = {}, ctx = human) =>
    f.service.cash(f.view.record.id, { ...f.input, ...patch }, ctx);
  assert.throws(() => call({ revision: 2 }), { code: 'REVISION_CONFLICT' });
  assert.throws(() => call({ snapshotRevision: 2 }), { code: 'ROLL_SNAPSHOT_MISMATCH' });
  assert.throws(() => call({}, { authority: 'MODEL' }), { code: 'ROLL_ACCESS_DENIED' });
  assert.throws(() => call({}, { ...human, signal: AbortSignal.abort() }));
  const snapshot = f.store.require('snapshot', 'snap');
  f.store.put('snapshot', 'snap', { ...snapshot, accountId: 'DU2' }, 1);
  assert.throws(() => call({ snapshotRevision: 2 }), { code: 'ROLL_SNAPSHOT_MISMATCH' });
  f.store.put(
    'tradeIntent',
    'old',
    { ...old, receipt: { ...old.receipt, status: 'Cancelled', filledQuantity: 1 } },
    1,
  );
  assert.throws(() => call(), { code: 'REVISION_CONFLICT' });
});

function historyFixture(t) {
  const f = fixture(t);
  const reconciliation = createReconciliationService({
    store: f.store,
    readLedger: () => ({ revision: 0, positions: {} }),
    now: () => Date.parse(at),
    listLimit: 100,
    createError: (code, message, status) => new TradingError(code, message, status),
  });
  const namespace = {
    provider: 'IBKR',
    environment: 'LOCAL_SIM',
    namespace: 'roll-history-test',
    confirmed: true,
  };
  let count = 0;
  const snapshot = (executions = rows, patch = {}) =>
    f.store.put(
      'snapshot',
      `history-${++count}`,
      {
        immutable: true,
        accountId: 'DU1',
        source: 'synthetic-explicit',
        mode: 'synthetic',
        inputAuthority: 'SYNTHETIC_FIXTURE',
        asOf: at,
        receivedAt: at,
        data: { accountId: 'DU1', positions: [], executions },
        ...patch,
      },
      0,
    );
  const register = (source, patch = {}) =>
    reconciliation.create({
      snapshotId: source.id,
      ledgerRevision: 0,
      accountScopeConfirmed: true,
      bindings: [],
      executionNamespace: namespace,
      ...patch,
    });
  const cash = (source, service = f.service) =>
    service.cash(
      f.view.record.id,
      {
        ...f.input,
        ...(source ? { snapshotId: source.id, snapshotRevision: source.revision } : {}),
      },
      human,
    );
  const context = {
    actor: 'human',
    humanSessionId: 'synthetic-history-review',
    traceId: 'synthetic-roll-history',
  };
  const decide = (report, executionId, variantIndex) => {
    const item = report.executionObservations.items.find(
      (row) => row.identity.executionId === executionId,
    );
    const preview = reconciliation.humanResolution.prepare(
      {
        reportId: report.id,
        reportRevision: report.revision,
        key: item.key,
        observationRevision: item.revision,
        resolutionRevision: item.resolution?.revision ?? 0,
        action: variantIndex === null ? 'REVOKE' : 'SELECT',
        selectedFingerprint: variantIndex === null ? null : item.variants[variantIndex].fingerprint,
        note: 'Explicit synthetic human review; no broker or ledger action',
        allowedScopes: ['broker', 'ledger'],
      },
      context,
    );
    return reconciliation.humanResolution.apply(
      {
        id: preview.id,
        digest: preview.digest,
        humanReviewed: true,
        allowedScopes: ['broker', 'ledger'],
      },
      context,
    );
  };
  return { ...f, snapshot, register, cash, decide, namespace };
}
test('roll cash reads current registered conflicts and matching human selections without changing source rows or business records', (t) => {
  const f = historyFixture(t);
  assert.equal(f.cash().close.history.items[0].status, 'NOT_REGISTERED');
  const first = f.snapshot();
  f.register(first);
  assert.equal(f.cash().observedNetCashCents, '24740');
  assert.ok(f.cash().close.history.items.every((row) => row.status === 'CONSISTENT'));
  const revised = f.snapshot(
    rows.map((row) => (row.executionId === 'o1' ? { ...row, commission: '1.00' } : row)),
  );
  const report = f.register(revised);
  const blocked = f.cash();
  assert.equal(blocked.close.netCashCents, '-25130');
  assert.equal(blocked.open.netCashCents, null);
  assert.equal(blocked.observedNetCashCents, null);
  assert.equal(blocked.open.history.items[0].reason, 'CONFLICT_WITHOUT_CURRENT_SELECTION');
  f.decide(report, 'o1', 0);
  const before = f.store.db.prepare('SELECT * FROM records ORDER BY kind,id').all();
  const events = f.store.events();
  const chosen = f.cash();
  assert.equal(chosen.observedNetCashCents, '24740');
  assert.equal(chosen.open.history.items[0].status, 'HUMAN_SELECTED');
  assert.equal(chosen.open.rows[0].commission, '0.65');
  assert.deepEqual(f.cash(undefined, f.make()), chosen);
  assert.deepEqual(f.store.db.prepare('SELECT * FROM records ORDER BY kind,id').all(), before);
  assert.deepEqual(f.store.events(), events);
  assert.equal(chosen.ledgerUpdated, false);
  assert.equal(chosen.executionAuthorized, false);
});
test('roll cash never substitutes the selected version; revocation and newly registered references invalidate a prior selection', (t) => {
  const f = historyFixture(t);
  const first = f.snapshot();
  f.register(first);
  const revised = f.snapshot(
    rows.map((row) => (row.executionId === 'o1' ? { ...row, commission: '1.00' } : row)),
  );
  let report = f.register(revised);
  f.decide(report, 'o1', 1);
  assert.equal(f.cash().open.history.items[0].reason, 'DIFFERENT_SELECTED_VARIANT');
  assert.equal(f.cash().observedFeesCents, null);
  assert.equal(f.cash().open.rows[0].commission, '0.65');
  assert.equal(f.cash(revised).observedNetCashCents, '24705');
  report = f.register(revised);
  f.decide(report, 'o1', null);
  assert.equal(f.cash(revised).observedNetCashCents, null);
  report = f.register(revised);
  f.decide(report, 'o1', 1);
  assert.equal(f.cash(revised).observedFeesCents, '295');
  f.register(f.snapshot(revised.data.executions));
  assert.equal(f.cash(revised).open.history.items[0].reason, 'CONFLICT_WITHOUT_CURRENT_SELECTION');
  report = f.register(revised);
  f.decide(report, 'o1', 1);
  assert.equal(f.cash(revised, f.make()).observedNetCashCents, '24705');
});
test('roll cash blocks unknown revisions, omitted registered fills and ambiguous namespaces while keeping sources and accounts separate', (t) => {
  const f = historyFixture(t);
  const first = f.snapshot();
  f.register(first);
  const newer = f.snapshot(
    rows.map((row) => (row.executionId === 'c1' ? { ...row, commission: '0.66' } : row)),
  );
  assert.equal(f.cash(newer).close.history.items[0].reason, 'UNREGISTERED_VARIANT');
  const missing = f.snapshot(
    rows.map((row) => (row.executionId === 'c2' ? { ...row, executionId: 'different' } : row)),
  );
  const missingReport = f.cash(missing);
  assert.equal(missingReport.close.matchedQuantity, 2);
  assert.equal(missingReport.close.netCashCents, null);
  assert.ok(
    missingReport.close.history.items.some(
      (row) => row.executionId === 'c2' && row.reason === 'MISSING_FROM_SNAPSHOT',
    ),
  );
  f.register(
    f.snapshot(
      rows.map((row) => ({ ...row, commission: '3.00' })),
      { source: 'separate-source' },
    ),
  );
  f.register(
    f.snapshot(rows, {
      accountId: 'DU2',
      data: {
        accountId: 'DU2',
        positions: [],
        executions: rows.map((row) => ({ ...row, accountId: 'DU2' })),
      },
    }),
  );
  assert.equal(f.cash().observedNetCashCents, '24740');
  f.register(first, { executionNamespace: { ...f.namespace, namespace: 'different-book' } });
  assert.equal(f.cash().close.history.items[0].reason, 'AMBIGUOUS_NAMESPACE');
  assert.equal(f.cash().observedNetCashCents, null);
});
test('roll history rejects corrupted evidence and resolution heads, and refuses an over-limit history instead of truncating', (t) => {
  const f = historyFixture(t);
  f.register(f.snapshot());
  const record = f.store.list('executionObservation')[0];
  const bad = structuredClone(record);
  bad.variants[0].facts.commission = '7.00';
  f.store.put('executionObservation', record.id, bad, record.revision);
  assert.throws(() => f.cash(), { code: 'EXECUTION_OBSERVATION_CORRUPT' });
  f.store.put('executionObservation', record.id, record, record.revision + 1);
  f.store.put('executionResolution', record.id, { record: { bad: true } }, 0);
  assert.throws(() => f.cash(), { code: 'EXECUTION_RESOLUTION_CORRUPT' });
  f.store.transaction(() => {
    for (let i = 0; i < 1001; i++)
      f.store.put(
        'executionObservation',
        `limit-${i}`,
        {
          ...record,
          identity: { ...record.identity, executionId: rows[0].executionId },
        },
        0,
      );
  });
  assert.throws(() => f.cash(), { code: 'ROLL_HISTORY_LIMIT' });
});

test('roll history bounds combined provenance without presenting a truncated successful total', (t) => {
  const f = historyFixture(t);
  f.register(f.snapshot());
  for (const row of f.store.list('executionObservation')) {
    const value = structuredClone(row);
    value.variants[0].references = Array.from({ length: 600 }, (_, i) => ({
      ...value.variants[0].references[0],
      snapshotId: `synthetic-ref-${i}`,
    }));
    f.store.put('executionObservation', row.id, value, row.revision);
  }
  assert.throws(() => f.cash(), { code: 'ROLL_HISTORY_LIMIT' });
});
