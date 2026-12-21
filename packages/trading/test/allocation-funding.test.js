import test from 'node:test';
import assert from 'node:assert/strict';
import { fundingWork, fundingSnapshot, fundingScopes } from './allocation-funding-fixture.js';
import { setupCollateral, instant } from './wheel-collateral-fixture.js';
import { AllocationFundingReviewSchema } from '../../contracts/src/allocation-funding.ts';
function setup(t, options = {}) {
  const f = setupCollateral(t, { withSource: false, ...options });
  const sample = fundingSnapshot();
  const work = fundingWork(f.store, f.orders, options);
  const save = (value = sample, id = 'S238') => f.save(value, id);
  const prepare = () =>
    f.orders.prepare({
      id: work.draft.draftId,
      revision: f.orders.get(work.draft.draftId).revision,
    });
  const review = (row) => f.orders.human.review({ ...f.version(row), action: 'SUBMIT' });
  return { ...f, ...work, sample, save, prepare, humanReview: review };
}
test('funding review compares gross and settled cash, available funds, distinct buying power, mixed obligations and draft terms', async (t) => {
  const f = setup(t);
  f.save();
  const before = f.inspect();
  assert.equal(before.status, 'BLOCKED');
  assert.deepEqual(before.issues, ['PREVIEW_REQUIRED']);
  const row = await f.prepare();
  assert.throws(() => f.humanReview(row), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  const v = f.inspect();
  assert.equal(v.status, 'REVIEW_REQUIRED', JSON.stringify(v.issues));
  assert.deepEqual(
    [v.cashMinor, v.settledMinor, v.availableFundsMinor, v.buyingPowerMinor],
    ['1000000', '990000', '550000', '8000000'],
  );
  assert.deepEqual([v.planNavMinor, v.navMinor, v.navChangeMinor], ['1112500', '1113800', '1300']);
  assert.deepEqual(
    [v.existingReserveMinor, v.requiredMinor, v.spendableMinor, v.residualMinor],
    ['421975', '355300', '540000', '184700'],
  );
  assert.equal(v.linePrincipalMinor, v.draftPrincipalMinor);
  assert.equal(v.previewFeeMinor, '100');
  assert(v.positions.every((q) => q.matches));
  assert(v.orders.every((q) => q.matches));
  assert.equal(v.evidence, 'SYNTHETIC_FIXTURE');
  assert.equal(v.environment, 'UNKNOWN');
  assert(!JSON.stringify(v).includes('hidden text'));
  for (const patch of [
    { tradingAuthority: true },
    { orderSubmitted: true },
    { liveWritesAllowed: true },
    { residualMinor: '-1' },
    { environment: 'LIVE' },
  ])
    assert(!AllocationFundingReviewSchema.safeParse({ ...v, ...patch }).success);
  assert.equal(f.bind(v).status, 'RECORDED');
  assert.equal(f.bind(v).status, 'RECORDED');
  assert.equal(f.store.list('strategyAllocationReview')[0].revision, 1);
  assert.equal(f.store.require('tradeIntent', row.id).approval, null);
  const human = f.humanReview(row);
  assert.equal(f.calls.submit, 0);
  const res = await f.confirm(human);
  assert.equal(res.status, 'ACKNOWLEDGED');
  assert.equal(f.calls.submit, 1);
  await assert.rejects(f.confirm(human));
  assert.equal(f.calls.submit, 1);
});
test('funding comparison cannot be used as order approval, on a different selection, by a model, or to inspect another account', (t) => {
  const f = setup(t, { create: false });
  f.save();
  assert.deepEqual(f.inspect().issues, ['DRAFT_REQUIRED']);
  for (const denied of fundingScopes)
    assert.throws(() => f.inspect({ allowedScopes: fundingScopes.filter((q) => q !== denied) }), {
      code: 'SCOPE_DENIED',
    });
  assert.throws(() => f.service.review(f.input, { actor: 'model' }), { code: 'SCOPE_DENIED' });
  for (const patch of [
    { id: 'not-there' },
    { accountId: 'DU2' },
    { reportId: 'other' },
    { symbol: 'XYZ' },
    { selectionRevision: 0 },
    { snapshotId: 'unknown' },
    { expectedRevision: 1 },
    { environment: 'LIVE' },
    { confirm: true },
  ])
    assert.throws(() => f.inspect(patch));
  assert.equal(f.store.list('strategyAllocationReview').length, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
test('funding conflicts never synthesize cash, contract identity, order visibility or statement coverage', async (t) => {
  const f = setup(t);
  await f.prepare();
  let count = 0;
  for (const [change, reason] of [
    [(d) => (d.cash[0].cash = '10000.01'), 'CASH'],
    [(d) => (d.cash[0].settledCash = null), 'CASH'],
    [(d) => (d.cash[0].cash = '10000.001'), 'CASH'],
    [(d) => (d.cash[0].currency = 'EUR'), 'CURRENCY'],
    [(d) => (d.cash[0].asOf = null), 'TIME'],
    [(d) => delete d.summary.availablefunds, 'FUNDS'],
    [(d) => (d.summary.availablefunds.amount = '0'), 'RESERVES'],
    [(d) => (d.summary.availablefunds.amount = '3652.99'), 'RESERVES'],
    [(d) => (d.cash[0].settledCash = '7772.74'), 'RESERVES'],
    [(d) => (d.positions[0].quantity = '131'), 'HOLDINGS'],
    [(d) => (d.positions[0].quantity = '130.01'), 'HOLDINGS'],
    [(d) => (d.positions[2].multiplier = '50'), 'CONTRACT'],
    [(d) => (d.positions[3].adjusted = true), 'CONTRACT'],
    [(d) => (d.positions[2].marketValue = '200.00'), 'HOLDINGS'],
    [(d) => (d.coverage.positionsComplete = false), 'HOLDINGS'],
    [(d) => (d.orders[2].remainingQuantity = '1'), 'OPEN_ORDERS'],
    [(d) => (d.orders[0].status = 'Unknown'), 'OPEN_ORDERS'],
    [(d) => (d.orders[1].positionEffect = 'OPEN'), 'OPEN_ORDERS'],
    [(d) => d.orders.push(d.orders[0]), 'OPEN_ORDERS'],
    [(d) => (d.orders = null), 'OPEN_ORDERS'],
    [(d) => (d.coverage.ordersComplete = false), 'OPEN_ORDERS'],
    [(d) => (d.positions[2].marketValue = '-12000.00'), 'PAUSE_LINE'],
  ]) {
    const value = fundingSnapshot();
    change(value.data);
    f.save(value, 'case-' + ++count);
    const v = f.inspect();
    assert.equal(v.status, 'BLOCKED', String(change));
    assert(v.issues.includes(reason), JSON.stringify([reason, v.issues]));
    assert.throws(() => f.bind(v), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  }
  assert.equal(f.calls.submit, 0);
});
test('allocation source rejects forged digest, stale plan, revoked read scope and changed preview', async (t) => {
  const f = setup(t);
  f.save();
  const first = await f.prepare();
  const v = f.inspect();
  assert.throws(() => f.bind({ ...v, digest: 'a'.repeat(64) }), {
    code: 'ALLOCATION_SOURCE_CHANGED',
  });
  f.bind();
  const edit = f.orders.upsert(
    { ...f.version(first), fields: { quantity: 1, limitPrice: '1.20' } },
    { actor: 'human' },
  );
  const next = await f.orders.prepare(f.version(edit));
  const review = f.inspect();
  assert(review.issues.includes('DRAFT_TERMS'));
  assert.equal(review.draftPrincipalMinor, '120');
  assert.throws(() => f.humanReview(next), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  f.pause();
  assert.throws(() => f.inspect(), { code: 'ALLOCATION_SOURCE_CHANGED' });
  assert.equal(f.calls.submit, 0);
});
test('synthetic review cannot satisfy a non-fixture gateway, even with a whitelisted DU account', async (t) => {
  const f = setup(t, { fixture: false });
  f.save();
  const row = await f.prepare();
  f.bind();
  assert.throws(() => f.humanReview(row), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  assert.equal(f.calls.submit, 0);
});
test('allocation confirmation repeats review in transaction on pause, archive, newer source, disconnect and competing order', async (t) => {
  for (const change of [
    (f) => f.pause(),
    (f) => f.store.put('taskStrategyArchive', 'sv1', { archived: true }, 0),
    (f) => f.save(fundingSnapshot(), 'new-snapshot'),
    (f) => f.revoke(),
    (f) => f.store.put('brokerReadConnection', 'ibkr-read', { enabled: false }, 0),
    (f) => {
      const { id, revision, ...body } = f.store.require('tradeIntent', f.draft.draftId);
      f.store.put(
        'tradeIntent',
        'second',
        { ...body, clientOrderId: 'different', status: 'UNKNOWN', approval: null },
        0,
      );
    },
  ]) {
    const f = setup(t);
    f.save();
    const row = await f.prepare();
    f.bind();
    const review = f.humanReview(row);
    change(f);
    await assert.rejects(f.confirm(review), (error) =>
      [
        'ALLOCATION_REVIEW_REQUIRED',
        'ALLOCATION_SOURCE_CHANGED',
        'ALLOCATION_READ_DENIED',
        'BROKER_PENDING',
      ].includes(error.code),
    );
    assert.equal(f.calls.submit, 0);
  }
});
test('allocation commissions round up to cents and cannot exceed the plan allowance or mix currencies', async (t) => {
  for (const quote of [
    { commission: '1.000001', currency: 'USD' },
    { commission: '0.02', currency: 'EUR' },
    {},
  ]) {
    const f = setup(t, { quote });
    f.save();
    await f.prepare();
    const v = f.inspect();
    assert(v.issues.includes('PREVIEW_FEES'));
    assert.equal(v.previewFeeMinor, quote.currency === 'USD' ? '101' : null);
  }
});
test('read-only session evidence cannot turn LIVE into PAPER or a limited order observation into complete coverage', async (t) => {
  const f = setup(t);
  await f.prepare();
  const data = fundingSnapshot();
  data.mode = 'live';
  data.source = 'ibkr';
  data.asOf = null;
  data.inputAuthority = 'BROKER_REPORTED';
  data.data.brokerSession = {
    source: 'IBKR_ISERVER_ACCOUNTS',
    accountId: 'DU1',
    listed: true,
    selected: true,
    isPaper: false,
    observedAt: instant,
  };
  data.missing = ['non_atomic_snapshot', 'order_visibility_limited_to_current_brokerage_session'];
  f.save(data);
  assert(f.inspect().issues.includes('SOURCE'));
  data.data.brokerSession.isPaper = true;
  f.save(data, 'missing-position-time');
  assert(f.inspect().issues.includes('TIME'));
  for (const position of data.data.positions) position.asOf = instant;
  f.save(data, 'paper');
  const paper = f.inspect();
  assert.equal(paper.environment, 'PAPER');
  assert.equal(paper.orderCoverage, 'LIMITED');
  assert.equal(paper.atomic, false);
  assert.equal(paper.status, 'REVIEW_REQUIRED', JSON.stringify(paper.issues));
  data.missing.push('unattributed_orders_excluded');
  f.save(data, 'incomplete');
  assert(f.inspect().issues.includes('OPEN_ORDERS'));
});

test('funding read in another worker requires the same snapshot and fails closed after review transaction rollback', async (t) => {
  const f = setup(t);
  f.save();
  const preview = await f.prepare();
  const original = f.store.append.bind(f.store);
  f.store.append = (event) => {
    if (event.operation === 'allocation.funding.review') throw Error('synthetic audit rollback');
    return original(event);
  };
  assert.throws(() => f.bind(), /synthetic audit rollback/);
  assert.equal(f.store.list('strategyAllocationReview').length, 0);
  f.store.append = original;
  f.bind();
  const other = f.worker();
  const card = f.humanReview(preview);
  other.store.put('snapshot', 'simultaneous', fundingSnapshot(), 0);
  await assert.rejects(f.confirm(card, other.orders), { code: 'ALLOCATION_SOURCE_CHANGED' });
  assert.equal(f.calls.submit, 0);
});
test('funding decision invalidates on a stale cash timestamp even while the order preview is current', async (t) => {
  const f = setup(t);
  const snap = fundingSnapshot();
  snap.data.cash[0].asOf = new Date(Date.parse(instant) - 86399000).toISOString();
  f.save(snap);
  const preview = await f.prepare();
  f.bind();
  const card = f.humanReview(preview);
  f.advance(2000);
  await assert.rejects(f.confirm(card), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  assert.equal(f.calls.submit, 0);
});

test('funding refuses expired or conflicting position valuations even with current cash and funds', async (t) => {
  const f = setup(t);
  await f.prepare();
  let n = 0;
  for (const patch of [
    { asOf: new Date(Date.parse(instant) - 86400001).toISOString() },
    { asOf: new Date(Date.parse(instant) + 1).toISOString() },
    { asOf: null },
    { asOf: instant, valuationAt: '2026-12-12T05:59:59Z' },
    { asOf: instant, marketValueAsOf: '2026-12-12T06:00:00.0001Z' },
  ]) {
    const s = fundingSnapshot();
    Object.assign(s.data.positions[0], patch);
    f.save(s, 'dated-' + ++n);
    const view = f.inspect();
    assert.equal(view.status, 'BLOCKED', JSON.stringify(patch));
    assert(view.issues.includes('TIME'));
    assert.throws(() => f.bind(view), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  }
  assert.equal(f.store.list('strategyAllocationReview').length, 0);
  assert.equal(f.calls.submit, 0);
});

test('funding checks the age of every position again after a review and before use', async (t) => {
  const f = setup(t);
  const s = fundingSnapshot();
  s.data.positions[1].asOf = new Date(Date.parse(instant) - 86399000).toISOString();
  f.save(s);
  const row = await f.prepare();
  f.bind();
  const card = f.humanReview(row);
  f.advance(2000);
  await assert.rejects(f.confirm(card), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  assert.equal(f.calls.submit, 0);
});

test('a newer cash or funds field cannot conceal a conflicting time, or conflicting working-order aliases', async (t) => {
  const f = setup(t);
  await f.prepare();
  let n = 0;
  for (const [patch, reason] of [
    [(x) => (x.cash[0].cashAsOf = '2025-01-01T00:00:00Z'), 'TIME'],
    [(x) => (x.summary.availablefunds.valuedAt = '2025-01-01T00:00:00Z'), 'TIME'],
    [
      (x) => (x.fundTimes = { availablefunds: new Date(Date.parse(instant) - 1000).toISOString() }),
      'TIME',
    ],
    [(x) => (x.orders[0].quantity = '400'), 'OPEN_ORDERS'],
    [(x) => (x.orders[0].ticker = 'OTHER'), 'OPEN_ORDERS'],
    [(x) => (x.orders[0].order_status = 'Cancelled'), 'OPEN_ORDERS'],
    [(x) => (x.orders[0].limitPrice = '99999'), 'OPEN_ORDERS'],
    [(x) => (x.orders[0].order_id = 'another'), 'OPEN_ORDERS'],
    [(x) => (x.orders[1].remaining = '0'), 'OPEN_ORDERS'],
    [(x) => (x.orders[2].filled = '1'), 'OPEN_ORDERS'],
  ]) {
    const s = fundingSnapshot();
    patch(s.data);
    f.save(s, 'aliases-' + ++n);
    const result = f.inspect();
    assert.equal(result.status, 'BLOCKED', String(patch));
    assert.ok(result.issues.includes(reason));
    assert.throws(() => f.bind(result), { code: 'ALLOCATION_REVIEW_REQUIRED' });
  }
  assert.equal(f.store.list('strategyAllocationReview').length, 0);
  assert.equal(f.calls.submit, 0);
});
