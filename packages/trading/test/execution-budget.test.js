import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createOrderApplication } from '../../infrastructure/src/order-adapters.ts';
import { createExecutionBudgets } from '../../infrastructure/src/execution-budget-adapters.ts';
import { assessExecutionBudget, budgetCommitment } from '../../domain/src/execution-budget.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';

const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
};
const policy = {
  accountId: 'DU1',
  currency: 'USD',
  status: 'ACTIVE',
  cashLimitMinor: '20100',
  shareLimits: [{ symbol: 'TEST', shares: '100' }],
  feeReserveMinor: '100',
  maxOrdersPerWindow: 10,
  windowMs: 60000,
  revision: 0,
  acknowledgedAllocationBasis: true,
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'execution-budget-'));
  const path = join(home, 'state.sqlite');
  const stores = [new TradingStore(path)];
  let now = Date.parse('2026-12-07T12:00:00Z');
  let allowed = ['DU1', 'DU2'];
  const state = { submits: 0, cancels: 0, replies: 0, response: null, receipt: null, fail: false };
  const config = {
    execution: { mode: 'IBKR_PAPER', ibkr: { accountIds: allowed } },
    limits: { orderPreviewTtlMs: 300000 },
  };
  const gateway = {
    preview: async () => ({ receivedAt: new Date(now).toISOString() }),
    session: async () => ({}),
    positionEffect: async () => ({}),
    submit: async () => {
      state.submits += 1;
      if (state.fail) throw new Error('uncertain');
      return state.response ?? [{ order_id: String(state.submits), order_status: 'Submitted' }];
    },
    cancel: async () => {
      state.cancels += 1;
      return { msg: 'Submitted' };
    },
    reply: async () => {
      state.replies += 1;
      return state.response ?? [{ order_id: '1', order_status: 'Submitted' }];
    },
    find: async () => state.receipt,
  };
  const make = (store) => ({
    orders: createOrderApplication({
      store,
      gateway,
      config,
      now: () => now,
      analyzeWheel,
      createError: (...args) => new TradingError(...args),
    }),
    budgets: createExecutionBudgets({ store, allowedAccounts: () => allowed, now: () => now }),
  });
  const original = make(stores[0]);
  t.after(() => {
    stores.reverse().forEach((store) => store.close());
    rmSync(home, { recursive: true, force: true });
  });
  async function reviewed(service = original.orders, override = {}, wheelEvidence) {
    const draft = service.upsert({ fields: { ...fields, ...override } }, { actor: 'human' });
    const preview = await service.prepare({ id: draft.id, revision: draft.revision });
    return service.human.review({
      id: draft.id,
      revision: preview.revision,
      action: 'SUBMIT',
      ...(wheelEvidence ? { wheelEvidence } : {}),
    });
  }
  const confirm = (row, service = original.orders) =>
    service.human.confirm({
      id: row.id,
      revision: row.revision,
      confirmationToken: row.confirmationToken,
    });
  return {
    ...original,
    store: stores[0],
    state,
    config,
    reviewed,
    confirm,
    advance: (ms) => {
      now += ms;
    },
    revoke: () => {
      allowed = [];
      config.execution.ibkr.accountIds = [];
    },
    worker: () => {
      const store = new TradingStore(path);
      stores.push(store);
      return make(store);
    },
    configure: (changes = {}) => original.budgets.save({ ...policy, ...changes }, 'HUMAN_UI'),
  };
}

test('deterministic allocation uses principal, verified multiplier, one upward cent rounding and no future premium', () => {
  const order = {
    id: 'o',
    clientOrderId: 'c',
    status: 'READY',
    fields: { ...fields, quantity: 3, limitPrice: '0.3333' },
  };
  assert.equal(budgetCommitment(order, '7').cashMinor, '107');
  const put = {
    ...order,
    fields: {
      ...fields,
      assetClass: 'OPTION',
      side: 'SELL',
      right: 'PUT',
      strike: '200',
      quantity: 2,
      multiplier: 50,
    },
  };
  assert.equal(budgetCommitment(put, '50').cashMinor, '2000050');
  const call = { ...put, fields: { ...put.fields, right: 'CALL' } };
  assert.deepEqual(budgetCommitment(call, '50').shares, [{ symbol: 'TEST', quantity: '100' }]);
  assert.equal(budgetCommitment(call, '50').cashMinor, '50');
  assert.throws(
    () => budgetCommitment({ ...call, fields: { ...call.fields, multiplier: undefined } }, '50'),
    { code: 'BUDGET_DATA_UNKNOWN' },
  );
  assert.throws(() => budgetCommitment({ ...order, fields: { ...fields, currency: 'EUR' } }, '0'), {
    code: 'BUDGET_DATA_UNKNOWN',
  });
});

test('two reviewed orders cannot spend the same remaining allocation; failed reserve consumes no approval', async (t) => {
  const f = fixture(t);
  f.configure();
  const first = await f.reviewed();
  const second = await f.reviewed();
  const a = await f.confirm(first);
  assert.equal(a.state.kind, 'ACKNOWLEDGED');
  const worker = f.worker();
  await assert.rejects(f.confirm(second, worker.orders), { code: 'BUDGET_BLOCKED' });
  assert.equal(f.state.submits, 1);
  const before = f.store.require('tradeIntent', second.id);
  assert(before.approval);
  assert.equal(before.status, 'PREVIEWED');
  assert.equal(before.budgetCommitment, undefined);
  assert.equal(worker.budgets.list()[0].policy.revision, 1);
  assert.equal(worker.orders.get(first.id).budgetCommitment.cashMinor, '10100');
});

test('concurrent requests from separate workers permit at most one over-budget submission', async (t) => {
  const f = fixture(t);
  f.configure();
  const a = await f.reviewed();
  const b = await f.reviewed();
  const worker = f.worker();
  const results = await Promise.allSettled([f.confirm(a), f.confirm(b, worker.orders)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert(['BROKER_PENDING', 'BUDGET_BLOCKED'].includes(failed.reason.code));
  assert.equal(f.state.submits, 1);
});

test('legacy terminal receipts without a submission timestamp stay in the resource version', async (t) => {
  const f = fixture(t);
  const submitted = await f.confirm(await f.reviewed());
  const original = f.store.require('tradeIntent', submitted.id);
  delete original.submissionStartedAt;
  original.status = 'REJECTED';
  original.receipt = {
    orderId: submitted.brokerOrderId,
    status: 'Rejected',
    filledQuantity: '0.5',
    remainingQuantity: '0',
    snapshot: true,
  };
  const legacy = f.store.put('tradeIntent', original.id, original, original.revision);
  const next = await f.reviewed();
  assert.equal(next.accountResourceReview.otherSubmittedOrders, 1);
  f.store.put(
    'tradeIntent',
    legacy.id,
    { ...legacy, receipt: { ...legacy.receipt, filledQuantity: '1' } },
    legacy.revision,
  );
  await assert.rejects(f.confirm(next), { code: 'ACCOUNT_RESOURCES_CHANGED' });
  assert.equal(f.state.submits, 1);
});

test('new or changed policy invalidates existing approval; invalid configuration and audit failure leave it unchanged', async (t) => {
  const f = fixture(t);
  const draft = await f.reviewed();
  const saved = f.configure();
  await assert.rejects(f.confirm(draft), { code: 'BUDGET_POLICY_CHANGED' });
  const row = f.store.require('tradeIntent', draft.id);
  const renewed = f.orders.human.review({ id: row.id, revision: row.revision, action: 'SUBMIT' });
  f.configure({ revision: saved.revision, cashLimitMinor: '30000' });
  await assert.rejects(f.confirm(renewed), { code: 'BUDGET_POLICY_CHANGED' });
  assert.equal(f.state.submits, 0);
  assert.throws(() => f.budgets.save({ ...policy, submit: true }, 'HUMAN_UI'), {
    code: 'INVALID_EXECUTION_BUDGET',
  });
  assert.throws(() => f.budgets.save(policy, 'MODEL'), { code: 'HUMAN_REQUIRED' });
  assert.throws(() => f.configure({ revision: 0 }), { code: 'VERSION_CONFLICT' });
  const append = f.store.append.bind(f.store);
  f.store.append = () => {
    throw new Error('audit failed');
  };
  assert.throws(() => f.configure({ revision: 2, status: 'PAUSED' }), /audit failed/);
  f.store.append = append;
  assert.equal(f.budgets.list()[0].policy.revision, 2);
  assert.equal(f.budgets.list()[0].policy.status, 'ACTIVE');
});

test('pause and revocation stop submission while cancel/decline remain human-controlled', async (t) => {
  const f = fixture(t);
  f.configure();
  const first = await f.reviewed();
  const accepted = await f.confirm(first);
  f.configure({ revision: 1, status: 'PAUSED' });
  const cancel = f.orders.human.review({
    id: accepted.id,
    revision: accepted.revision,
    action: 'CANCEL',
  });
  await f.confirm(cancel);
  assert.equal(f.state.cancels, 1);
  await assert.rejects(f.reviewed(), { code: 'BUDGET_BLOCKED' });
  f.configure({ revision: 2, status: 'ACTIVE', cashLimitMinor: '50000' });
  const next = await f.reviewed();
  f.revoke();
  await assert.rejects(f.confirm(next), { code: 'BUDGET_ACCOUNT_SCOPE' });
  assert.equal(f.state.submits, 1);
});

test('uncertain, partially filled and filled orders retain allocation after restart; authoritative zero-fill termination releases it', async (t) => {
  const f = fixture(t);
  f.configure();
  const first = await f.reviewed();
  const accepted = await f.confirm(first);
  for (const receipt of [
    { status: 'PartiallyFilled', filledQuantity: 0.5, remainingQuantity: 0.5, snapshot: true },
    { status: 'Filled', filledQuantity: 1, remainingQuantity: 0, snapshot: true },
    { status: 'Cancelled', filledQuantity: 0.5, remainingQuantity: 0, snapshot: true },
  ]) {
    const record = f.store.require('tradeIntent', accepted.id);
    f.store.put('tradeIntent', record.id, { ...record, receipt }, record.revision);
    await assert.rejects(f.reviewed(f.worker().orders), { code: 'BUDGET_BLOCKED' });
  }
  const record = f.store.require('tradeIntent', accepted.id);
  f.store.put(
    'tradeIntent',
    record.id,
    {
      ...record,
      receipt: { status: 'Cancelled', filledQuantity: 0, remainingQuantity: 0, snapshot: true },
    },
    record.revision,
  );
  const next = await f.reviewed(f.worker().orders);
  f.state.fail = true;
  const unknown = await f.confirm(next);
  assert.equal(unknown.state.kind, 'UNKNOWN');
  assert.equal(unknown.budgetCommitment.cashMinor, '10100');
  await assert.rejects(f.reviewed(f.worker().orders), { code: 'BUDGET_BLOCKED' });
});

test('frequency window counts attempts and does not move the original submission clock on warnings or cancellation', async (t) => {
  const f = fixture(t);
  f.configure({ cashLimitMinor: '100000', maxOrdersPerWindow: 1 });
  f.state.response = [{ id: 'warning', message: ['Synthetic warning'] }];
  const first = await f.reviewed();
  const warned = await f.confirm(first);
  f.advance(1000);
  f.state.response = [{ order_id: '10', order_status: 'Submitted' }];
  const reply = f.orders.human.review({
    id: warned.id,
    revision: warned.revision,
    action: 'REPLY',
  });
  const accepted = await f.confirm(reply);
  assert.equal(accepted.budgetSubmittedAt, warned.budgetSubmittedAt);
  assert.notEqual(accepted.submissionStartedAt, warned.submissionStartedAt);
  await assert.rejects(f.reviewed(), { code: 'BUDGET_BLOCKED' });
  f.advance(59000);
  const next = await f.reviewed();
  assert.equal(next.budgetAssessment.ordersInWindow, 1);
});

test('account budgets are independent; legacy and corrupt commitments fail closed without rewriting history', async (t) => {
  const f = fixture(t);
  f.configure();
  f.configure({ accountId: 'DU2' });
  const one = await f.reviewed();
  await f.confirm(one);
  const two = await f.reviewed(f.orders, { accountId: 'DU2' });
  await f.confirm(two);
  const current = f.store.require('tradeIntent', one.id);
  const { budgetCommitment: _removed, ...old } = current;
  f.store.put('tradeIntent', one.id, old, current.revision);
  await assert.rejects(f.reviewed(), { code: 'BUDGET_LEGACY_COMMITMENT_UNKNOWN' });
  const legacy = f.store.require('tradeIntent', one.id);
  f.store.put(
    'tradeIntent',
    one.id,
    { ...legacy, budgetCommitment: { ...current.budgetCommitment, cashMinor: '1' } },
    legacy.revision,
  );
  await assert.rejects(f.reviewed(), { code: 'BUDGET_COMMITMENT_INVALID' });
  assert.equal(f.state.submits, 2);
});

test('share and account identity checks aggregate orders and reject duplicate client identifiers', () => {
  const p = { ...policy, id: 'DU1', revision: 1 };
  const draft = {
    id: 'next',
    clientOrderId: 'c2',
    status: 'READY',
    fields: { ...fields, side: 'SELL', quantity: 60 },
  };
  const held = {
    ...draft,
    id: 'held',
    clientOrderId: 'c1',
    status: 'ACKNOWLEDGED',
    submissionStartedAt: '2026-12-07T12:00:00.000Z',
  };
  held.budgetCommitment = budgetCommitment(held, '100');
  const assessment = assessExecutionBudget(p, [held], draft, Date.parse('2026-12-07T12:00:01Z'));
  assert(assessment.reasons.includes('BUDGET_SHARE_LIMIT:TEST'));
  assert.equal(assessment.nextShares[0].quantity, '120');
  assert.throws(() => assessExecutionBudget(p, [held, held], draft, Date.now()), {
    code: 'BUDGET_DUPLICATE_ORDER',
  });
  assert.throws(
    () =>
      assessExecutionBudget(
        p,
        [{ ...held, fields: { ...held.fields, accountId: 'DU2' } }],
        draft,
        Date.now(),
      ),
    { code: 'BUDGET_ACCOUNT_MISMATCH' },
  );
});

function wheelEvidence(right) {
  const strategy = right === 'CALL' ? 'CC' : 'CSP';
  return {
    strategy,
    symbol: 'TEST',
    currency: 'USD',
    position: { shares: '100', nominalCost: '10000', netPremium: '0', confirmed: true },
    cash: { amount: '50000', basis: 'GROSS_SETTLED', confirmed: true },
    cashBuffer: '100',
    estimatedFees: '1',
    existingObligations: [],
    stockReservations: [],
    candidates: [
      {
        id: 'current',
        strategy,
        symbol: 'TEST',
        currency: 'USD',
        contracts: 1,
        multiplier: 100,
        strike: '110',
        standardDeliverableVerified: true,
      },
    ],
    dataQuality: {
      fresh: true,
      reconciled: true,
      complete: true,
      asOf: '2026-12-07T12:00:00Z',
      maxAgeMs: 120000,
    },
    riskChecks: {
      willingToTakeAssignment: true,
      batchPolicyConfirmed: true,
      liquidity: 'PASS',
      eventRisk: 'PASS',
      concentration: 'PASS',
    },
  };
}
for (const right of ['CALL', 'PUT']) {
  test(`actual ${right} order retains individual Wheel checks and serializes shared account allocation`, async (t) => {
    const f = fixture(t);
    f.configure({ cashLimitMinor: right === 'PUT' ? '2200100' : '100000' });
    const option = {
      assetClass: 'OPTION',
      side: 'SELL',
      quantity: 1,
      expiration: '2026-12-18',
      right,
      strike: '110',
      multiplier: 100,
      limitPrice: '1.00',
    };
    await assert.rejects(f.reviewed(f.orders, option), { code: 'WHEEL_EVIDENCE_REQUIRED' });
    const a = await f.reviewed(f.orders, option, wheelEvidence(right));
    const b = await f.reviewed(f.orders, option, wheelEvidence(right));
    const submitted = await f.confirm(a);
    assert.equal(submitted.wheel.result.decision, 'ALLOW');
    assert.equal(submitted.budgetCommitment.cashMinor, right === 'PUT' ? '1100100' : '100');
    await assert.rejects(f.confirm(b, f.worker().orders), { code: 'BUDGET_BLOCKED' });
    assert.equal(f.state.submits, 1);
  });
}

test('failed reservation event append rolls back approval consumption and allocation together', async (t) => {
  const f = fixture(t);
  f.configure();
  const row = await f.reviewed();
  f.store.db.exec(
    `CREATE TRIGGER reject_budget_event BEFORE INSERT ON business_events WHEN json_extract(NEW.body,'$.type')='order.approval.consumed' BEGIN SELECT RAISE(ABORT, 'injected event failure'); END`,
  );
  await assert.rejects(f.confirm(row), /injected event failure/);
  const unchanged = f.store.require('tradeIntent', row.id);
  assert.equal(unchanged.revision, row.revision);
  assert(unchanged.approval);
  assert.equal(unchanged.budgetCommitment, undefined);
  assert.equal(f.state.submits, 0);
  f.store.db.exec('DROP TRIGGER reject_budget_event');
  await f.confirm(row);
  assert.equal(f.state.submits, 1);
});

for (const right of ['CALL', 'PUT']) {
  test(`account resource fence prevents two stale ${right} confirmations without an optional budget`, async (t) => {
    const f = fixture(t);
    const option = {
      assetClass: 'OPTION',
      side: 'SELL',
      quantity: 1,
      expiration: '2026-12-18',
      right,
      strike: '110',
      multiplier: 100,
      limitPrice: '1.00',
    };
    const evidence = wheelEvidence(right);
    if (right === 'PUT') evidence.cash.amount = '11101';
    const first = await f.reviewed(f.orders, option, evidence);
    const second = await f.reviewed(f.orders, option, evidence);
    assert.equal(first.accountResourceReview.otherSubmittedOrders, 0);
    assert.equal(first.budgetAssessment, null);
    await f.confirm(first);
    const worker = f.worker();
    const before = f.store.require('tradeIntent', second.id);
    await assert.rejects(f.confirm(second, worker.orders), { code: 'ACCOUNT_RESOURCES_CHANGED' });
    assert.deepEqual(f.store.require('tradeIntent', second.id), before);
    assert.equal(f.state.submits, 1);
    // Fresh cards must also include known active orders in their human-reviewed resources.
    assert.throws(
      () =>
        worker.orders.human.review({
          id: second.id,
          revision: second.revision,
          action: 'SUBMIT',
          wheelEvidence: evidence,
        }),
      { code: 'WHEEL_ORDER_RESOURCES' },
    );
    const active = worker.orders.human.resources({ id: second.id, revision: second.revision });
    const linkedEvidence = structuredClone(evidence);
    linkedEvidence.position.shares = '200';
    linkedEvidence.cash.amount = '22101';
    linkedEvidence.existingObligations = [{ ...evidence.candidates[0], id: 'held' }];
    const renewed = worker.orders.human.review({
      id: second.id,
      revision: second.revision,
      action: 'SUBMIT',
      wheelEvidence: linkedEvidence,
      resourceLinks: active.items.map((item) => ({
        orderId: item.orderId,
        orderRevision: item.orderRevision,
        resourceId: 'held',
      })),
    });
    assert.equal(renewed.accountResourceReview.otherSubmittedOrders, 1);
    assert.equal(active.items.length, 1);
    await f.confirm(renewed, worker.orders);
    assert.equal(f.state.submits, 2);
    assert.notEqual(renewed.accountResourceReview.version, second.accountResourceReview.version);
  });
}

test('account resource fence is atomic across connections, survives reopen and isolates accounts and drafts', async (t) => {
  const f = fixture(t);
  const first = await f.reviewed();
  const second = await f.reviewed();
  const otherAccount = await f.reviewed(f.orders, { accountId: 'DU2' });
  const worker = f.worker();
  const results = await Promise.allSettled([f.confirm(first), f.confirm(second, worker.orders)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert(
    ['BROKER_PENDING', 'ACCOUNT_RESOURCES_CHANGED'].includes(
      results.find((r) => r.status === 'rejected').reason.code,
    ),
  );
  assert.equal(f.state.submits, 1);
  // DU1 activity does not invalidate DU2, nor do ordinary unsubmitted edits.
  const unrelated = f.orders.upsert({ fields: { ...fields, accountId: 'DU2' } });
  f.orders.upsert({ id: unrelated.id, revision: unrelated.revision, fields: { quantity: 2 } });
  await f.confirm(otherAccount, f.worker().orders);
  assert.equal(f.state.submits, 2);
});

test('fill/cancel observations invalidate old cards without counting historical fills twice; unwind remains available', async (t) => {
  const f = fixture(t);
  const accepted = await f.confirm(await f.reviewed());
  let next = await f.reviewed();
  f.state.receipt = {
    orderId: accepted.brokerOrderId,
    status: 'Submitted',
    filledQuantity: '0.5',
    remainingQuantity: '0.5',
    snapshot: true,
  };
  const partial = await f.orders.refresh({ id: accepted.id });
  await assert.rejects(f.confirm(next), { code: 'ACCOUNT_RESOURCES_CHANGED' });
  next = await f.reviewed();
  const cancel = f.orders.human.review({
    id: partial.id,
    revision: partial.revision,
    action: 'CANCEL',
  });
  await f.confirm(cancel);
  assert.equal(f.state.cancels, 1);
  await assert.rejects(f.confirm(next), { code: 'ACCOUNT_RESOURCES_CHANGED' });
  f.state.receipt = {
    orderId: accepted.brokerOrderId,
    status: 'Cancelled',
    filledQuantity: '0.5',
    remainingQuantity: '0',
    snapshot: true,
  };
  await f.orders.refresh({ id: accepted.id });
  const current = await f.reviewed();
  assert.equal(current.accountResourceReview.otherSubmittedOrders, 1);
  assert.equal(current.budgetAssessment, null);
  await f.confirm(current);
  assert.equal(f.state.submits, 2);
});

test('missing legacy fence and an ABA order record change cannot revive an old approval', async (t) => {
  const f = fixture(t);
  const old = await f.reviewed();
  const saved = f.store.require('tradeIntent', old.id);
  delete saved.approval.accountResourceVersion;
  const legacy = f.store.put('tradeIntent', old.id, saved, saved.revision);
  await assert.rejects(
    f.orders.human.confirm({
      id: legacy.id,
      revision: legacy.revision,
      confirmationToken: old.confirmationToken,
    }),
    { code: 'ACCOUNT_RESOURCES_CHANGED' },
  );
  assert.equal(f.state.submits, 0);
  const first = await f.reviewed();
  const submitted = await f.confirm(first);
  const candidate = await f.reviewed();
  const original = f.store.require('tradeIntent', submitted.id);
  const intermediate = f.store.put(
    'tradeIntent',
    original.id,
    { ...original, status: 'UNKNOWN' },
    original.revision,
  );
  f.store.put('tradeIntent', original.id, original, intermediate.revision);
  await assert.rejects(f.confirm(candidate), { code: 'ACCOUNT_RESOURCES_CHANGED' });
  assert.equal(f.state.submits, 1);
});

test('existing CCs with unknown deliverables do not create a seemingly verified available share count', () => {
  const evidence = wheelEvidence('CALL');
  evidence.dataQuality.checkedAt = evidence.dataQuality.asOf;
  evidence.position.shares = '200';
  const existing = { ...evidence.candidates[0], id: 'existing', multiplier: 50 };
  for (const verified of [undefined, false]) {
    const analysis = analyzeWheel({
      ...evidence,
      existingObligations: [{ ...existing, standardDeliverableVerified: verified }],
    });
    assert.equal(analysis.decision, 'MANUAL_REVIEW');
    assert.equal(analysis.checks['deliverable:existing'], 'UNKNOWN');
    assert.equal(analysis.checks.cc_share_coverage, 'UNKNOWN');
    assert.equal(analysis.position.availableShares, null);
  }
  const known = analyzeWheel({ ...evidence, existingObligations: [existing, { ...existing }] });
  assert.equal(known.decision, 'ALLOW');
  assert.equal(known.position.reservedShares, '50');
  assert.equal(known.position.availableShares, '150');
});

test('versioned resource read is pure; confirmation reparses persisted links and preserves approval on failure', async (t) => {
  const f = fixture(t);
  const option = {
    assetClass: 'OPTION',
    side: 'SELL',
    expiration: '2026-12-18',
    right: 'CALL',
    strike: '110',
    multiplier: 100,
  };
  const first = await f.confirm(await f.reviewed(f.orders, option, wheelEvidence('CALL')));
  const draft = f.orders.upsert({ fields: { ...fields, ...option } });
  const preview = await f.orders.prepare({ id: draft.id, revision: draft.revision });
  const before = f.store.require('tradeIntent', preview.id);
  const resources = f.orders.human.resources({ id: preview.id, revision: preview.revision });
  assert.deepEqual(f.store.require('tradeIntent', preview.id), before);
  assert.equal(resources.items[0].orderId, first.id);
  assert.throws(
    () => f.orders.human.resources({ id: preview.id, revision: preview.revision - 1 }),
    { code: 'VERSION_CONFLICT' },
  );
  const evidence = wheelEvidence('CALL');
  evidence.position.shares = '200';
  evidence.existingObligations = [{ ...evidence.candidates[0], id: 'held' }];
  const reviewed = f.orders.human.review({
    id: preview.id,
    revision: preview.revision,
    action: 'SUBMIT',
    wheelEvidence: evidence,
    resourceLinks: [{ orderId: first.id, orderRevision: first.revision, resourceId: 'held' }],
  });
  const saved = f.store.require('tradeIntent', reviewed.id);
  assert.equal(saved.approval.wheel.result.position.reservedShares, '100');
  assert.equal(saved.approval.wheel.result.position.availableShares, '100');
  const corrupt = f.store.put(
    'tradeIntent',
    reviewed.id,
    {
      ...saved,
      approval: { ...saved.approval, wheel: { ...saved.approval.wheel, resourceLinks: [] } },
    },
    saved.revision,
  );
  await assert.rejects(
    f.orders.human.confirm({
      id: corrupt.id,
      revision: corrupt.revision,
      confirmationToken: reviewed.confirmationToken,
    }),
    { code: 'WHEEL_ORDER_RESOURCES' },
  );
  assert.deepEqual(f.store.require('tradeIntent', corrupt.id), corrupt);
  assert.equal(f.state.submits, 1);
});

for (const right of ['CALL', 'PUT']) {
  test(`${right} inconsistent persisted fill quantities block fresh human review without changing the observation or submitting`, async (t) => {
    const f = fixture(t);
    const option = {
      assetClass: 'OPTION',
      side: 'SELL',
      expiration: '2026-12-18',
      right,
      strike: '110',
      multiplier: 100,
    };
    const first = await f.confirm(await f.reviewed(f.orders, option, wheelEvidence(right)));
    const previous = f.store.require('tradeIntent', first.id);
    const conflicted = f.store.put(
      'tradeIntent',
      first.id,
      {
        ...previous,
        receipt: {
          status: 'Submitted',
          snapshot: true,
          filledQuantity: '2',
          remainingQuantity: '1',
        },
      },
      previous.revision,
    );
    const draft = f.orders.upsert({ fields: { ...fields, ...option } });
    const preview = await f.orders.prepare({ id: draft.id, revision: draft.revision });
    const before = f.store.require('tradeIntent', preview.id);
    assert.equal(
      f.orders.human.resources({ id: preview.id, revision: preview.revision }).unresolved,
      true,
    );
    const evidence = wheelEvidence(right);
    evidence.position.shares = '200';
    evidence.existingObligations = [{ ...evidence.candidates[0], id: 'held' }];
    assert.throws(
      () =>
        f.orders.human.review({
          id: preview.id,
          revision: preview.revision,
          action: 'SUBMIT',
          wheelEvidence: evidence,
          resourceLinks: [
            { orderId: first.id, orderRevision: conflicted.revision, resourceId: 'held' },
          ],
        }),
      { code: 'WHEEL_ORDER_RESOURCES' },
    );
    assert.deepEqual(f.store.require('tradeIntent', preview.id), before);
    assert.deepEqual(f.store.require('tradeIntent', first.id), conflicted);
    assert.equal(f.state.submits, 1);
    assert.equal(f.state.replies, 0);
  });
}

test('malformed receipt quantities block fresh approval even with enough personal cash, preserving facts and all submission effects', async (t) => {
  const f = fixture(t);
  f.configure({ cashLimitMinor: '1000000' });
  const accepted = await f.confirm(await f.reviewed());
  const badReceipts = [
    { status: 'Cancelled', filledQuantity: 0, remainingQuantity: 2, snapshot: true },
    { status: 'Cancelled', filledQuantity: 0, snapshot: true },
    { status: 'Cancelled', remainingQuantity: 0, snapshot: true },
    { status: 'Cancelled', filledQuantity: 0, remainingQuantity: 0.5, snapshot: true },
    { status: 'Filled', filledQuantity: 0, remainingQuantity: 0, snapshot: true },
    { status: 'Submitted', filledQuantity: 0.5, remainingQuantity: 1, snapshot: true },
    { status: 'Submitted', filledQuantity: 2, remainingQuantity: 0, snapshot: false },
    { status: 'Submitted', filledQuantity: '1e-9', remainingQuantity: '1', snapshot: true },
    { status: 'Cancelled', filledQuantity: -1, remainingQuantity: 0, snapshot: true },
  ];
  for (const receipt of badReceipts) {
    const old = f.store.require('tradeIntent', accepted.id);
    const held = f.store.put('tradeIntent', old.id, { ...old, receipt }, old.revision);
    const draft = f.orders.upsert({ fields });
    const preview = await f.orders.prepare({ id: draft.id, revision: draft.revision });
    const before = f.store.require('tradeIntent', preview.id);
    const events = f.store.events();
    assert.throws(
      () =>
        f
          .worker()
          .orders.human.review({ id: preview.id, revision: preview.revision, action: 'SUBMIT' }),
      { code: 'BUDGET_BLOCKED' },
    );
    assert.deepEqual(f.store.require('tradeIntent', preview.id), before);
    assert.deepEqual(f.store.require('tradeIntent', held.id), held);
    assert.deepEqual(f.store.events(), events);
    assert.equal(f.state.submits, 1);
    assert.equal(f.state.replies, 0);
  }
});

test('legacy broker identity, receipts and budget timestamps cannot silently drop already committed allocation', async (t) => {
  const f = fixture(t);
  f.configure();
  const accepted = await f.confirm(await f.reviewed());
  const original = f.store.require('tradeIntent', accepted.id);
  const candidate = {
    id: 'new-budget-only',
    clientOrderId: 'new-budget-only',
    status: 'PREVIEWED',
    fields,
  };
  for (const evidence of [
    { brokerOrderId: 'synthetic-retained' },
    {
      receipt: {
        status: 'Rejected',
        filledQuantity: '0.5',
        remainingQuantity: '0',
        snapshot: true,
      },
    },
    { budgetSubmittedAt: '2026-12-07T11:59:59Z' },
  ]) {
    const row = { ...original, status: 'REJECTED' };
    delete row.submissionStartedAt;
    delete row.budgetSubmittedAt;
    delete row.brokerOrderId;
    delete row.receipt;
    Object.assign(row, evidence);
    const old = f.store.require('tradeIntent', accepted.id);
    const saved = f.store.put('tradeIntent', old.id, row, old.revision);
    const worker = f.worker();
    const events = f.store.events();
    const result = worker.budgets.assess(candidate);
    assert.equal(result.usedCashMinor, '10100');
    assert.equal(result.nextCashMinor, '20200');
    assert.equal(result.decision, 'BLOCK');
    if (!evidence.budgetSubmittedAt) assert(result.reasons.includes('BUDGET_ORDER_TIME_UNKNOWN'));
    await assert.rejects(f.reviewed(worker.orders), { code: 'BUDGET_BLOCKED' });
    assert.deepEqual(f.store.require('tradeIntent', accepted.id), saved);
    assert.equal(f.state.submits, 1);
    assert(events.every((e) => f.store.events().some((after) => after.seq === e.seq)));
  }
  const old = f.store.require('tradeIntent', accepted.id);
  const legacy = { ...old };
  delete legacy.budgetCommitment;
  f.store.put('tradeIntent', old.id, legacy, old.revision);
  assert.throws(() => f.worker().budgets.assess(candidate), {
    code: 'BUDGET_LEGACY_COMMITMENT_UNKNOWN',
  });
});

test('only complete zero-fill final observations release allocation; Inactive and non-snapshot cancellation retain it', () => {
  const savedPolicy = { ...policy, id: 'DU1', revision: 1, cashLimitMinor: '10100' };
  const candidate = { id: 'candidate', clientOrderId: 'candidate', status: 'PREVIEWED', fields };
  const order = {
    id: 'held',
    clientOrderId: 'held',
    status: 'ACKNOWLEDGED',
    fields,
    submissionStartedAt: '2026-12-07T11:59:59Z',
  };
  order.budgetCommitment = budgetCommitment(order, '100');
  const now = Date.parse('2026-12-07T12:00:00Z');
  for (const status of ['Cancelled', 'Canceled', 'Expired', 'Rejected']) {
    const row = {
      ...order,
      receipt: {
        status,
        filledQuantity: '0.000000',
        remainingQuantity: '0.000000',
        snapshot: true,
      },
    };
    const result = assessExecutionBudget(savedPolicy, [row], candidate, now);
    assert.equal(result.usedCashMinor, '0');
    assert.equal(result.decision, 'ALLOW');
    assert.equal(
      result.ordersInWindow,
      2,
      'release does not remove the submission from the frequency window',
    );
  }
  for (const receipt of [
    { status: 'Inactive', filledQuantity: 0, remainingQuantity: 0, snapshot: true },
    { status: 'Inactive', filledQuantity: 0, remainingQuantity: 1, snapshot: true },
    { status: 'Cancelled', filledQuantity: 0, remainingQuantity: 0, snapshot: false },
    { status: 'Cancelled', filledQuantity: 0.5, remainingQuantity: 0, snapshot: true },
    { status: 'Filled', filledQuantity: 1, remainingQuantity: 0, snapshot: true },
  ]) {
    const result = assessExecutionBudget(savedPolicy, [{ ...order, receipt }], candidate, now);
    assert.equal(result.usedCashMinor, '10100');
    assert.equal(result.decision, 'BLOCK');
  }
  const neverSubmitted = { ...order, status: 'REJECTED' };
  delete neverSubmitted.submissionStartedAt;
  delete neverSubmitted.budgetCommitment;
  assert.equal(
    assessExecutionBudget(savedPolicy, [neverSubmitted], candidate, now).usedCashMinor,
    '0',
    'a rejected local draft without any submission evidence is not a broker commitment',
  );
});

test('fractional option observations block while valid fractional stock observations retain full allocation; candidate warning replies are checked too', () => {
  const savedPolicy = { ...policy, id: 'DU1', revision: 1, cashLimitMinor: '1000000' };
  const now = Date.parse('2026-12-07T12:00:00Z');
  const candidate = { id: 'candidate', clientOrderId: 'candidate', status: 'PREVIEWED', fields };
  const stock = {
    id: 'held',
    clientOrderId: 'held',
    status: 'ACKNOWLEDGED',
    fields,
    submissionStartedAt: '2026-12-07T11:59:59Z',
    receipt: { status: 'Submitted', filledQuantity: '.5', remainingQuantity: '.5', snapshot: true },
  };
  // Numeric strings must include the leading zero, preserving the existing explicit decimal convention.
  stock.receipt.filledQuantity = '0.5';
  stock.receipt.remainingQuantity = '0.5';
  stock.budgetCommitment = budgetCommitment(stock, '100');
  const okay = assessExecutionBudget(savedPolicy, [stock], candidate, now);
  assert.equal(okay.usedCashMinor, '10100');
  assert.equal(okay.decision, 'ALLOW');
  const option = {
    ...stock,
    fields: { ...fields, assetClass: 'OPTION', right: 'CALL', multiplier: 100 },
    budgetCommitment: undefined,
  };
  option.budgetCommitment = budgetCommitment(option, '100');
  const bad = assessExecutionBudget(
    { ...savedPolicy, cashLimitMinor: '100000000' },
    [option],
    candidate,
    now,
  );
  assert(bad.reasons.includes('BUDGET_RECEIPT_QUANTITY_UNKNOWN'));
  const reply = {
    ...stock,
    id: candidate.id,
    clientOrderId: candidate.clientOrderId,
    status: 'AWAITING_BROKER_REPLY',
    receipt: { status: 'Submitted', filledQuantity: '2', remainingQuantity: '0', snapshot: true },
  };
  assert(
    assessExecutionBudget(savedPolicy, [], reply, now).reasons.includes(
      'BUDGET_RECEIPT_QUANTITY_UNKNOWN',
    ),
  );
});
