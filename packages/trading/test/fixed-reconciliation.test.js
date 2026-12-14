import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createReconciliationService } from '../../infrastructure/src/reconciliation-adapters.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { compareBrokerOrders } from '../../domain/src/reconciliation-orders.ts';
import { compareExecutions, parseReconciliationDecimal } from '../../domain/src/reconciliation.ts';
const accountId = 'DU1';
const currency = 'USD';
const source = (eventId) => ({
  kind: 'HUMAN_RECONCILED',
  accountId,
  eventId,
  sourceRef: 'receipt-' + eventId,
});
const day = '2026-12-09';
const at = day + 'T13:00:00.000Z';
const end = day + 'T14:00:00Z';
const cutoff = {
  throughDate: '2026-12-08',
  scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
  sourceRef: 'opening statement',
};
const namespace = {
  provider: 'IBKR',
  environment: 'LOCAL_SIM',
  namespace: 'fixed-account',
  confirmed: true,
};
const cashRow = (amount, patch = {}) => ({
  accountId,
  currency,
  cash: amount,
  settledCash: '899.50',
  asOf: end,
  semantic: 'broker_cash_balance_not_csp_available_cash',
  ...patch,
});
const cashEvent = (netAmount = '99.99', patch = {}) => ({
  accountId,
  currency,
  netAmount,
  at,
  kind: 'TRADE',
  sourceRef: 'cash receipt',
  eventId: 'cash1',
  ...patch,
});
const evidence = (events = [cashEvent()], patch = {}) => ({
  currency,
  opening: { balance: '1000', asOf: day + 'T00:00:00Z', sourceRef: 'initial cash' },
  basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
  declaredComplete: true,
  events,
  ...patch,
});
const stock = {
  instrumentId: '101',
  accountId,
  symbol: 'TEST',
  quantity: '100',
  assetClass: 'STK',
  currency,
};
const observed = {
  acct: accountId,
  orderId: 901,
  order_ref: 'client1',
  conid: 202,
  side: 'S',
  currency,
  totalSize: '1',
  filledQuantity: 1,
  remainingQuantity: 0,
  status: 'Filled',
};
const execution = {
  executionId: 'fill1',
  accountId,
  orderRef: 'client1',
  instrumentId: '202',
  side: 'SELL',
  quantity: 1,
  price: '1.01',
  commission: '1.01',
  netAmount: '99.99',
  currency,
  asOf: at,
};
const local = {
  id: 'intent1',
  revision: 1,
  fields: { accountId, symbol: 'TEST', conid: 202, currency, side: 'SELL', quantity: 1 },
  clientOrderId: 'client1',
  brokerOrderId: '901',
  status: 'ACKNOWLEDGED',
  receipt: { orderId: '901', status: 'Filled', filledQuantity: 1, remainingQuantity: 0 },
};
const link = {
  ledgerEventId: 'open1',
  executionId: 'fill1',
  cashEventId: 'cash1',
  instrumentId: '202',
};
const links = (...items) => ({ confirmed: true, items });
const originalTrade = {
  id: 'trade1',
  symbol: 'TEST',
  strategy: 'CC',
  status: 'open',
  contracts: 1,
  grossCents: 10100,
  buybackCents: 0,
  feesCents: 101,
  date: day,
  note: '',
  openEvidence: {
    source: source('open1'),
    asOf: day,
    contracts: 1,
    grossCents: 10100,
    feesCents: 101,
    contractRef: 'TEST synthetic 202',
    relatedTradeId: null,
  },
};
const context = { actor: 'human', humanSessionId: 'test-local-owner', traceId: 'test-decision' };
const allowedScopes = ['broker', 'ledger'];
const denied = (code) => (error) => error.code === code;
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fixed-reconciliation-'));
  const path = join(dir, 'records.sqlite');
  let store = new TradingStore(path);
  const ledger = structuredClone({
    revision: 1,
    positions: { TEST: { shares: 100, openingNetCents: -350, openingCoverage: cutoff } },
    trades: [originalTrade],
  });
  let clock = Date.parse(end) + 100;
  const adapter = () =>
    createReconciliationService({
      store,
      readLedger: () => structuredClone(ledger),
      now: () => clock,
      listLimit: 100,
      createError: (code, message, status) => new TradingError(code, message, status),
    });
  let service = adapter();
  const snapshot = (id = 'snapshot', data = {}, fields = {}) =>
    store.put(
      'snapshot',
      id,
      {
        immutable: true,
        accountId,
        source: 'synthetic receipts',
        mode: 'synthetic',
        inputAuthority: 'SYNTHETIC_FIXTURE',
        receivedAt: end,
        asOf: end,
        data: {
          accountId,
          orders: [observed],
          positions: [stock],
          executions: [execution],
          cash: [cashRow('1099.99')],
          coverage: {
            positionsComplete: true,
            ordersComplete: true,
            executionsComplete: true,
            accountAtomic: true,
          },
          ...data,
        },
        ...fields,
      },
      0,
    );
  snapshot();
  store.put('tradeIntent', local.id, local, 0);
  const create = (patch = {}) =>
    service.create({
      accountId,
      snapshotId: 'snapshot',
      ledgerRevision: 1,
      accountScopeConfirmed: true,
      bindings: [{ symbol: 'TEST', instrumentId: '101', currency }],
      cashEvidence: [evidence()],
      statementLinks: links(link),
      ...patch,
    });
  const observe = (events, patch = {}) =>
    create({
      executionNamespace: namespace,
      observeCash: true,
      cashEvidence: [evidence(events)],
      ...patch,
    });
  const prepare = (report, index = 0, extra = {}) => {
    const item = report.fixed.observations[0];
    return service.humanResolution.prepare(
      {
        reportId: report.id,
        reportRevision: report.revision,
        key: item.key,
        observationRevision: item.revision,
        resolutionRevision: item.resolution?.revision ?? 0,
        action: index === null ? 'REVOKE' : 'SELECT',
        selectedFingerprint: index === null ? null : item.variants[index].fingerprint,
        note: 'checked synthetic source',
        allowedScopes,
        ...extra,
      },
      context,
    );
  };
  const apply = (preview, actor = context, patch = {}) =>
    service.humanResolution.apply(
      { id: preview.id, digest: preview.digest, humanReviewed: true, allowedScopes, ...patch },
      actor,
    );
  const replace = (kind, id, body) =>
    store.db
      .prepare('UPDATE records SET body=? WHERE kind=? AND id=?')
      .run(JSON.stringify(body), kind, id);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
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
    create,
    observe,
    prepare,
    apply,
    replace,
    restart() {
      store.close();
      store = new TradingStore(path);
      service = adapter();
    },
    advance(n) {
      clock += n;
    },
  };
}
test('fixed comparison follows one reviewed option event through positions, contract, order, fill and separately booked cash', (t) => {
  const f = fixture(t);
  const before = structuredClone(f.ledger);
  const report = f.create();
  assert.equal(report.stale, false);
  assert.equal(report.positions[0].status, 'MATCH');
  assert.equal(report.orderFills[0].status, 'VISIBLE_QUANTITY_MATCH');
  const fixed = report.fixed;
  assert.equal(fixed.orderCoverage, 'COMPLETE');
  assert.equal(fixed.brokerOrders[0].status, 'MATCH');
  assert.equal(fixed.brokerOrders[0].localFilled, '1');
  assert.equal(fixed.cashCoverage[0].settledCash, '899.5');
  assert.equal(fixed.openings[0].openingNet, '-3.5');
  assert.equal(fixed.openings[0].recordedNet, '99.99');
  assert.deepEqual(fixed.openings[0].overlappingTradeIds, []);
  const event = fixed.events[0];
  assert.equal(event.sourceRef, 'receipt-open1');
  assert.deepEqual(
    [event.units, event.netUsd, event.executionNet, event.bookedNet, event.status],
    ['CONTRACTS', '99.99', '99.99', '99.99', 'MATCH_DECLARED'],
  );
  assert.equal(fixed.conflicts, 0);
  assert.equal(report.orderSubmissionEnabled, false);
  assert.equal(report.ledgerUpdated, false);
  assert.equal(f.store.list('statementObservation').length, 0);
  assert.equal(f.store.list('executionObservation').length, 0);
  f.restart();
  assert.deepEqual(f.service.get(report.id), report);
  const reviewed = f.service.review({ id: report.id, revision: 1, note: 'checked' });
  assert.equal(reviewed.stale, false);
  assert.notEqual(reviewed.evidenceHash, report.evidenceHash);
  assert.deepEqual(reviewed.fixed, fixed);
  assert.deepEqual(f.ledger, before);
  assert.equal(f.store.require('tradeIntent', local.id).revision, 1);
  const summary = f.service.list()[0];
  for (const key of [
    'cash',
    'positions',
    'fixed',
    'evidenceHash',
    'executions',
    'executionObservations',
  ])
    assert(!Object.hasOwn(summary, key));
});
test('broker order identity guards contradictory aliases, repeated IDs, ambiguous refs, quantity and status', () => {
  const compare = (row, order = local) =>
    compareBrokerOrders(accountId, [{ ...observed, ...row }], [order], true)[0];
  for (const [patch, status, reason] of [
    [{ orderId: 902 }, 'CONFLICT', 'ORDER_ID_CONFLICT'],
    [{ side: 'BUY' }, 'CONFLICT', 'IDENTITY_CONFLICT'],
    [{ clientOrderId: 'other' }, 'CONFLICT', 'ALIAS_CONFLICT'],
    [{ currency: 'EUR' }, 'CONFLICT', 'IDENTITY_CONFLICT'],
    [{ totalSize: 2, filledQuantity: 2 }, 'DIFFERENCE', 'QUANTITY_DIFFERENCE'],
    [{ remainingQuantity: 1 }, 'UNRESOLVED', 'QUANTITY_UNVERIFIED'],
    [{ currency: null }, 'UNRESOLVED', 'IDENTITY_UNKNOWN'],
    [
      { status: 'Submitted', filledQuantity: 0, remainingQuantity: 1 },
      'DIFFERENCE',
      'STATUS_DIFFERENCE',
    ],
    [{ orderId: null, order_ref: null }, 'UNRESOLVED', 'ORDER_ID_UNKNOWN'],
    [{ acct: 'DU2' }, 'CONFLICT', 'ACCOUNT_CONFLICT'],
  ]) {
    const got = compare(patch);
    assert.equal(got.status, status, reason);
    assert(got.issues.includes(reason), reason);
  }
  assert.equal(compare({ acct: 'DU2' }).orderId, null);
  assert.equal(compare({}, { ...local, status: 'PREVIEWED' }).status, 'SNAPSHOT_ONLY');
  assert(
    compareBrokerOrders(accountId, [observed, observed], [local], false).every((r) =>
      r.issues.includes('DUPLICATE_ORDER'),
    ),
  );
  assert(
    compareBrokerOrders(
      accountId,
      [observed],
      [local, { ...local, id: 'other' }],
      false,
    )[0].issues.includes('AMBIGUOUS_ORDER'),
  );
  assert.equal(
    compareBrokerOrders(accountId, null, [local], true)[0].issues[0],
    'ORDER_WINDOW_UNKNOWN',
  );
  assert.equal(
    compareBrokerOrders(accountId, [], [local], true)[0].issues[0],
    'MISSING_BROKER_ORDER',
  );
});
test('unknown execution windows and unsubmitted or out-of-account drafts cannot establish a reported fill', () => {
  for (const value of [[1], {}, undefined, NaN, '1e3', '99.000000000'])
    assert.equal(parseReconciliationDecimal(value), null);
  const s = { accountId, data: { accountId, executions: [execution] } };
  for (const row of [
    { ...local, status: 'READY' },
    { ...local, fields: { ...local.fields, accountId: 'DU9' } },
  ]) {
    const result = compareExecutions(s, [row]);
    assert.equal(result.executions[0].status, 'UNLINKED_ORDER_REF');
    assert.equal(result.orderFills.length, 0);
  }
  s.data.executions = [{ ...execution, executionId: '  ' }];
  assert.equal(compareExecutions(s, [local]).executions[0].status, 'INVALID_EXECUTION_ID');
  s.data.executions = null;
  assert.deepEqual(compareExecutions(s, [local]).executions, []);
  assert.equal(compareExecutions(s, [local]).orderFills[0].status, 'EXECUTIONS_UNAVAILABLE');
});
test('coverage never substitutes a mismatched contract, unsupported account or duplicate currency with zero', (t) => {
  const f = fixture(t);
  for (const [index, row] of [
    { accountId: 'DU2' },
    { instrumentId: '777' },
    { symbol: 'OTHER' },
    { currency: 'CAD' },
  ].entries()) {
    const s = f.snapshot('bad' + index, { positions: [{ ...stock, ...row }] });
    const report = f.create({ snapshotId: s.id });
    assert.equal(report.positions[0].status, 'UNRESOLVED');
    assert.equal(report.positions[0].brokerQuantity, null);
  }
  for (const [index, cash] of [
    [cashRow('1099.99'), cashRow('1099.99')],
    [cashRow('1099.99', { accountId: 'DU2' })],
    [cashRow('1099.99', { asOf: '2026-12-09T13:55:00Z' })],
  ].entries()) {
    const report = f.create({ snapshotId: f.snapshot('cash' + index, { cash }).id });
    assert.notEqual(report.fixed.cashCoverage[0].status, 'MATCH_DECLARED');
    assert.equal(report.cash[0].status, 'UNRESOLVED');
    assert.equal(report.fixed.events[0].status, 'UNRESOLVED');
  }
});
test('no inferred links from similar dates, incomplete statements or omitted fills', (t) => {
  const f = fixture(t);
  const human = f.create({ statementLinks: undefined });
  assert.equal(human.fixed.events[0].status, 'NOT_LINKED');
  assert.equal(human.fixed.events[0].bookedNet, null);
  assert.equal(
    f.create({ cashEvidence: [evidence(undefined, { declaredComplete: false })] }).fixed.events[0]
      .status,
    'UNRESOLVED',
  );
  const report = f.create({
    snapshotId: f.snapshot('no-execution', { executions: null, orders: null }).id,
  });
  assert.equal(report.fixed.orderCoverage, 'UNAVAILABLE');
  assert.equal(report.fixed.events[0].status, 'UNRESOLVED');
  assert.equal(report.fixed.events[0].executionNet, null);
  assert.equal(report.orderFills[0].status, 'EXECUTIONS_UNAVAILABLE');
  const outside = f.create({
    snapshotId: f.snapshot('external', { executions: [{ ...execution, orderRef: null }] }).id,
  });
  assert.equal(outside.executions[0].status, 'UNLINKED_ORDER_REF');
  assert.equal(outside.fixed.events[0].status, 'MATCH_DECLARED');
});
test('one-to-one human link attestation rejects reused cash, execution, ledger IDs, fabricated events or automatic posting fields', (t) => {
  const f = fixture(t);
  for (const field of ['cashEventId', 'executionId', 'ledgerEventId']) {
    const next = {
      ...link,
      cashEventId: 'cash2',
      executionId: 'fill2',
      ledgerEventId: 'close2',
      [field]: link[field],
    };
    assert.throws(() => f.create({ statementLinks: links(link, next) }), denied('INVALID_INPUT'));
  }
  for (const body of [
    { ...links(link), confirmed: false },
    links({ ...link, autoPost: true }),
    links({ ...link, instrumentId: '2.02' }),
  ])
    assert.throws(() => f.create({ statementLinks: body }), denied('INVALID_INPUT'));
  assert.throws(
    () =>
      f.observe([cashEvent()], { statementLinks: links({ ...link, ledgerEventId: 'unbound' }) }),
    denied('LEDGER_EVENT_NOT_FOUND'),
  );
  assert.equal(f.store.list('statementObservation').length, 0);
  assert.equal(f.store.list('executionObservation').length, 0);
  assert.equal(f.store.list('reconciliation').length, 0);
});
test('cash registration normalizes equivalent instant and decimal spellings and isolates each source and currency', (t) => {
  const f = fixture(t);
  const a = f.observe([cashEvent(), cashEvent('99.99000000', { at: '2026-12-09T21:00:00+08:00' })]);
  assert.equal(a.cash[0].duplicateCount, 1);
  assert.equal(a.cash[0].status, 'MATCH_DECLARED');
  const item = a.fixed.observations[0];
  assert.equal(item.variants.length, 1);
  assert.equal(item.submitted.length, 2);
  assert.equal(item.variants[0].firstReportId, a.id);
  const b = f.observe([cashEvent()]);
  assert.equal(b.fixed.observations[0].revision, item.revision);
  assert.equal(f.service.get(a.id).stale, false);
  const other = f.observe([cashEvent()], {
    executionNamespace: { ...namespace, provider: 'OTHER' },
  });
  assert.notEqual(item.key, other.fixed.observations[0].key);
  const eur = cashEvent('0.00000001', { currency: 'EUR', kind: 'FX_LEG' });
  const s = f.snapshot('multi', {
    cash: [
      cashRow('1099.99'),
      cashRow('1000.00000001', { currency: 'EUR' }),
      cashRow('1', { currency: 'JPY' }),
    ],
  });
  const c = f.observe([], {
    snapshotId: s.id,
    cashEvidence: [evidence(), evidence([eur], { currency: 'EUR' })],
  });
  assert.deepEqual(
    c.fixed.cashCoverage.map((v) => v.status),
    ['MATCH_DECLARED', 'MATCH_DECLARED', 'NO_STATEMENT'],
  );
  assert.equal(c.fixed.observations[0].key, item.key);
  assert.notEqual(c.fixed.observations[1].key, item.key);
  assert.equal(c.cash[1].expectedCash, '1000.00000001');
  assert.equal(f.store.list('notification').length, 0);
});
test('cross-snapshot corporate action conflict holds totals for human decision and revoke across restart', (t) => {
  const f = fixture(t);
  const events = (amount) => [cashEvent(amount, { kind: 'CORPORATE_ACTION' })];
  const options = { statementLinks: undefined };
  const original = f.observe(events('99.99'), options);
  f.snapshot('later');
  const current = { ...options, snapshotId: 'later' };
  const second = f.observe(events('100'), current);
  assert.equal(second.fixed.conflicts, 1);
  assert.equal(second.cash[0].expectedCash, null);
  assert.equal(second.fixed.observations[0].variants.length, 2);
  assert.equal(second.cash[0].status, 'UNRESOLVED');
  assert.equal(f.service.get(original.id).stale, true);
  assert.deepEqual(f.store.list('notification')[0].requiredScopes, ['broker', 'ledger']);
  assert.equal(f.store.list('notification')[0].reportId, second.id);
  f.observe(events('100'), current);
  assert.equal(f.store.list('notification').length, 1);
  const preview = f.prepare(second);
  assert.equal(preview.observation.identity.kind, 'CASH_MOVEMENT');
  assert.equal(preview.observation.variants[1].facts.netAmount, '100');
  assert.equal(f.store.list('executionResolutionEvent').length, 0);
  assert.throws(
    () => f.apply(preview, { ...context, humanSessionId: 'another-user' }),
    denied('EXECUTION_RESOLUTION_STALE'),
  );
  assert.throws(() => f.apply(preview, context, { humanReviewed: false }));
  assert.throws(() => f.apply(preview, context, { digest: 'a'.repeat(64) }));
  const saved = f.apply(preview);
  assert.equal(saved.action, 'SELECT');
  assert.equal(f.service.get(second.id).stale, true);
  assert.throws(() => f.apply(preview), denied('EXECUTION_RESOLUTION_STALE'));
  f.restart();
  const resolved = f.observe(events('100'), current);
  assert.equal(resolved.cash[0].status, 'MATCH_DECLARED');
  assert.equal(resolved.cash[0].netMovements, '99.99');
  assert.equal(resolved.fixed.observations[0].submitted[0].netAmount, '100');
  assert(resolved.limitations.includes('HUMAN_SELECTED_STATEMENT_EVIDENCE'));
  assert.equal(resolved.fixed.conflicts, 0);
  const reverse = f.apply(f.prepare(resolved, null));
  assert.equal(reverse.action, 'REVOKE');
  assert.notEqual(saved.eventId, reverse.eventId);
  assert.equal(f.store.list('executionResolutionEvent').length, 2);
  assert.equal(f.service.get(resolved.id).stale, true);
  const again = f.observe(events('100'), current);
  assert.equal(again.cash[0].status, 'UNRESOLVED');
  assert.equal(again.fixed.observations[0].variants.length, 2);
  assert.equal(f.service.get(original.id).cash[0].netMovements, '99.99');
  assert.deepEqual(f.ledger.trades, [originalTrade]);
  assert.equal(f.store.require('tradeIntent', local.id).revision, 1);
});
test('selection cannot survive an extra variant and old preview cannot overwrite a concurrent decision', (t) => {
  const f = fixture(t);
  f.observe([cashEvent()]);
  const second = f.observe([cashEvent('100')]);
  const pending = f.prepare(second);
  f.apply(f.prepare(second));
  assert.throws(() => f.apply(pending), denied('EXECUTION_RESOLUTION_STALE'));
  const selected = f.observe([cashEvent('100')]);
  assert.equal(selected.fixed.events[0].status, 'MATCH_DECLARED');
  const third = f.observe([cashEvent('101')]);
  assert.equal(third.fixed.observations[0].variants.length, 3);
  assert.equal(third.cash[0].netMovements, null);
  assert.equal(third.fixed.events[0].status, 'UNRESOLVED');
  assert.equal(f.service.get(selected.id).stale, true);
  const preview = f.prepare(third, 2);
  f.advance(300000);
  assert.throws(() => f.apply(preview), denied('EXECUTION_RESOLUTION_STALE'));
});
test('observations require affirmative provider scope and matching cash provenance, with atomic rollback on every failure', (t) => {
  const f = fixture(t);
  for (const patch of [
    { executionNamespace: undefined },
    { cashEvidence: [] },
    { cashEvidence: [evidence([])] },
    { executionNamespace: { ...namespace, environment: 'LIVE' } },
  ])
    assert.throws(() => f.observe([cashEvent()], patch), denied('STATEMENT_SCOPE_REQUIRED'));
  for (const patch of [{ accountId: 'DU2' }, { currency: 'EUR' }])
    assert.throws(
      () => f.observe([cashEvent(), cashEvent('99.99', { eventId: 'cash2', ...patch })]),
      denied('STATEMENT_SCOPE_MISMATCH'),
    );
  assert.throws(
    () => f.observe(Array.from({ length: 101 }, (_, i) => cashEvent(String(i)))),
    denied('STATEMENT_LIMIT'),
  );
  assert.equal(f.store.list('statementObservation').length, 0);
  assert.equal(f.store.list('reconciliation').length, 0);
  const report = f.observe([cashEvent()]);
  const original = f.store.put.bind(f.store);
  for (const type of ['reconciliation', 'notification']) {
    f.store.put = (kind, ...args) => {
      if (kind === type) throw new Error('save failed');
      return original(kind, ...args);
    };
    assert.throws(() => f.observe([cashEvent('100')]), /save failed/);
    assert.equal(f.store.list('reconciliation').length, 1);
    assert.equal(f.store.list('statementObservation')[0].revision, 1);
    assert.equal(f.service.get(report.id).stale, false);
  }
  f.store.put = original;
});
test('scope pins reject incorrect existing bindings, source account mixing and repeated event identities', (t) => {
  const f = fixture(t);
  const correct = {
    symbol: 'TEST',
    accountId,
    currency,
    authority: 'HUMAN_UI',
    status: 'BOUND',
    ledgerRevision: 1,
  };
  const first = f.create();
  f.store.put('ledgerAccountBinding', 'TEST', correct, 0);
  assert.equal(f.service.get(first.id).stale, true);
  const second = f.create();
  f.store.put('ledgerAccountBinding', 'TEST', { ...correct, accountId: 'DU2' }, 1);
  assert.equal(f.service.get(second.id).stale, true);
  assert.throws(() => f.create(), denied('ACCOUNT_MISMATCH'));
  f.store.put('ledgerAccountBinding', 'TEST', correct, 2);
  assert.equal(f.service.get(second.id).stale, true);
  f.ledger.trades[0].openEvidence.source.accountId = 'DU2';
  assert.throws(() => f.create(), denied('ACCOUNT_MISMATCH'));
  f.ledger.trades[0].openEvidence.source.accountId = accountId;
  f.ledger.trades.push({ ...originalTrade, id: 'copy' });
  assert.throws(() => f.create(), denied('LEDGER_RECORD_INVALID'));
});
for (const sourceKind of [
  'snapshot',
  'tradeIntent',
  'ledger',
  'reconciliation',
  'missing',
  'legacy',
])
  test(
    'the report is read-only after unversioned source drift or missing pins in ' + sourceKind,
    (t) => {
      const f = fixture(t);
      const first = f.create();
      if (sourceKind === 'snapshot') {
        const row = f.store.require('snapshot', 'snapshot');
        row.data.positions[0].quantity = '123';
        f.replace('snapshot', 'snapshot', row);
      } else if (sourceKind === 'tradeIntent')
        f.replace('tradeIntent', local.id, { ...local, status: 'REJECTED' });
      else if (sourceKind === 'ledger') f.ledger.trades[0].note = 'changed without a version';
      else if (sourceKind === 'reconciliation')
        f.replace('reconciliation', first.id, { ...first, positions: [] });
      else if (sourceKind === 'legacy')
        f.replace('reconciliation', first.id, {
          ...first,
          fixed: undefined,
          evidenceHash: undefined,
        });
      else f.store.db.prepare("DELETE FROM records WHERE kind='snapshot'").run();
      const historical = f.service.get(first.id);
      assert.equal(historical.stale, true);
      assert.throws(
        () => f.service.review({ id: first.id, revision: 1, note: 'outdated' }),
        denied('REPORT_STALE'),
      );
      assert.equal(f.store.require('reconciliation', first.id).revision, 1);
    },
  );
test('cash registry cannot reuse an identity with a modified original amount or nested event key', (t) => {
  const f = fixture(t);
  const item = f.observe([cashEvent()]).fixed.observations[0];
  for (const part of ['fingerprint', 'facts', 'identity']) {
    const record = f.store.require('statementObservation', item.key);
    if (part === 'fingerprint') record.variants[0].fingerprint = 'a'.repeat(64);
    if (part === 'facts') record.variants[0].facts.netAmount = '42';
    if (part === 'identity') record.identity.currency = 'EUR';
    f.replace('statementObservation', item.key, record);
    assert.throws(() => f.observe([cashEvent()]), denied('STATEMENT_CORRUPT'));
    f.replace('statementObservation', item.key, {
      key: item.key,
      identity: item.identity,
      variants: item.variants,
    });
  }
});
test('assignment uses signed underlying shares, inclusive stock fees and an independent delivery identity', (t) => {
  const f = fixture(t);
  for (const [strategy, price, closing] of [
    ['CC', '5498.75', '6598.74'],
    ['CSP', '-5501.25', '-4401.26'],
  ]) {
    const trade = f.ledger.trades[0];
    trade.strategy = strategy;
    trade.status = 'assigned';
    trade.assignment = {
      deliveryEvidence: source('delivery1'),
      date: day,
      shares: 100,
      multiplier: 100,
      strikeCents: 5500,
      stockFeesCents: 125,
      removedCostCents: 0,
      lossTransferredCents: 0,
      beforeShares: 100,
      beforeNominalCents: 10000,
      afterShares: strategy === 'CC' ? 0 : 200,
      afterNominalCents: 0,
    };
    const snapshotId = f.snapshot('delivery-' + strategy, { cash: [cashRow(closing)] }).id;
    const delivery = {
      ledgerEventId: 'delivery1',
      cashEventId: 'stockcash',
      executionId: null,
      instrumentId: '101',
    };
    const cashEvidence = [
      evidence([cashEvent(), cashEvent(price, { eventId: 'stockcash', kind: 'CORPORATE_ACTION' })]),
    ];
    const report = f.create({ snapshotId, cashEvidence, statementLinks: links(link, delivery) });
    const entry = report.fixed.events[1];
    assert.deepEqual(
      [
        entry.kind,
        entry.units,
        entry.quantity,
        entry.side,
        entry.netUsd,
        entry.bookedNet,
        entry.status,
      ],
      [
        'DELIVERY',
        'SHARES',
        '100',
        strategy === 'CC' ? 'SELL' : 'BUY',
        price,
        price,
        'MATCH_DECLARED',
      ],
    );
    assert.equal(report.fixed.openings[0].recordedNet, '99.99');
    const mismatch = f.create({
      snapshotId,
      cashEvidence,
      statementLinks: links(link, { ...delivery, instrumentId: '202' }),
    });
    assert.deepEqual(mismatch.fixed.events[1].issues, ['CONTRACT_MISMATCH']);
  }
});
test('partial closing fragments do not duplicate opening premiums and use only new buyback and closing fees', (t) => {
  const f = fixture(t);
  const trade = f.ledger.trades[0];
  trade.openEvidence.contracts = 2;
  trade.openEvidence.grossCents = 20200;
  trade.openEvidence.feesCents = 202;
  const closed = {
    ...trade,
    openEvidence: undefined,
    id: 'split',
    status: 'closed',
    buybackCents: 1000,
    feesCents: 151,
    closeEvidence: {
      source: source('close1'),
      sourceTradeId: trade.id,
      asOf: day,
      contracts: 1,
      openingGrossCents: 10100,
      openingFeesCents: 101,
      buybackCents: 1000,
      closingFeesCents: 50,
    },
  };
  f.ledger.trades.push(closed);
  const open = { ...execution, orderRef: null, netAmount: '199.98', quantity: 2 };
  const close = {
    ...execution,
    executionId: 'fill2',
    orderRef: null,
    netAmount: '-10.5',
    side: 'BUY',
  };
  const params = {
    snapshotId: f.snapshot('partial', { cash: [cashRow('1189.48')], executions: [open, close] }).id,
    cashEvidence: [evidence([cashEvent('199.98'), cashEvent('-10.5', { eventId: 'cash2' })])],
    statementLinks: links(link, {
      ...link,
      ledgerEventId: 'close1',
      cashEventId: 'cash2',
      executionId: 'fill2',
    }),
  };
  const report = f.create(params);
  assert.deepEqual(
    report.fixed.events.map((r) => [r.kind, r.netUsd, r.quantity, r.status]),
    [
      ['OPTION_OPEN', '199.98', '2', 'MATCH_DECLARED'],
      ['OPTION_CLOSE', '-10.5', '1', 'MATCH_DECLARED'],
    ],
  );
  assert.equal(report.fixed.openings[0].recordedNet, '189.48');
  f.ledger.positions.TEST.openingCoverage.throughDate = day;
  const overlap = f.create(params);
  assert.deepEqual(overlap.fixed.openings[0].overlappingTradeIds, ['trade1', 'split']);
  assert(
    overlap.fixed.events.every(
      (r) => r.status === 'UNRESOLVED' && r.issues.includes('OPENING_UNVERIFIED'),
    ),
  );
});
test('a net, unit or order contradiction leaves a deduplicated, scoped conflict notice with immutable differences', (t) => {
  const f = fixture(t);
  const params = {
    snapshotId: f.snapshot('different', {
      orders: [{ ...observed, orderId: 902 }],
      executions: [{ ...execution, quantity: 2, netAmount: '100.01' }],
    }).id,
  };
  const r = f.create(params);
  assert.equal(r.fixed.brokerOrders[0].status, 'CONFLICT');
  assert.equal(r.fixed.events[0].status, 'DIFFERENCE');
  assert(r.fixed.events[0].issues.includes('EXECUTION_NET_MISMATCH'));
  assert(r.fixed.events[0].issues.includes('EXECUTION_UNITS_MISMATCH'));
  f.create(params);
  const notices = f.store.list('notification');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].reportId, r.id);
  assert.deepEqual(notices[0].requiredScopes, ['broker', 'ledger']);
  assert.equal(f.store.require('tradeIntent', local.id).receipt.orderId, '901');
});
