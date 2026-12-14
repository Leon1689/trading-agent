import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setupCollateral,
  optionFields,
  userEvidence,
  snapshotData,
  instant,
} from './wheel-collateral-fixture.js';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
const mismatch = { code: 'WHEEL_SNAPSHOT_MISMATCH' };
const changed = { code: 'WHEEL_SNAPSHOT_CHANGED' };
const blocked = { code: 'WHEEL_SNAPSHOT_INCOMPLETE' };
const evidence = (f, row) => userEvidence(row.fields.right, f.resources(row).collateral.binding);
const current = (f, row) => f.store.require('tradeIntent', row.id);
function working(f, overrides = {}) {
  return f.store.put(
    'tradeIntent',
    'working-local',
    {
      status: 'ACKNOWLEDGED',
      fields: optionFields('CALL', {
        conid: 101,
        multiplier: 50,
        strike: '60',
        quantity: 2,
        expiration: '2027-01-15',
      }),
      brokerOrderId: 'working-call',
      clientOrderId: 'call-client',
      receipt: {
        status: 'Submitted',
        orderId: 'working-call',
        snapshot: true,
        filledQuantity: 1,
        remainingQuantity: 1,
      },
      ...overrides,
    },
    0,
  );
}
test('W03 holding and working remainder share one contract identity; distinct sell and other holds are counted once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(instant) });
  const f = setupCollateral(t);
  const order = working(f);
  const row = await f.draft();
  const view = f.resources(row);
  assert.deepEqual(view.collateral.represented, [{ orderId: order.id, resourceId: '101' }]);
  assert.deepEqual(
    view.collateral.obligations.map((q) => [q.id, q.held, q.working, q.multiplier]),
    [['101', 1, 1, 50]],
  );
  const links = [{ orderId: order.id, orderRevision: 1, resourceId: '101' }];
  const before = current(f, row);
  for (const patch of [
    (e) => e.existingObligations.pop(),
    (e) => (e.existingObligations[0].contracts = 1),
    (e) => e.stockReservations.pop(),
    (e) => (e.stockReservations[0].shares = '24.999999'),
    (e) => (e.position.shares = '241'),
    (e) => (e.existingObligations[0].id = 'renamed'),
    (e) => (e.dataQuality.asOf = '2026-12-12T05:59:59Z'),
  ]) {
    const data = evidence(f, row);
    patch(data);
    assert.throws(() => f.review(row, data, links), mismatch);
    assert.deepEqual(current(f, row), before);
  }
  assert.throws(() => f.review(row, userEvidence()), changed);
  const card = f.review(row, evidence(f, row), links);
  const result = current(f, card).approval.wheel.result;
  assert.equal(result.position.reservedShares, '140');
  assert.equal(result.position.availableShares, '100');
  assert.equal(result.position.proposedShares, '100');
  assert.equal(card.accountResourceReview.snapshot.digest, view.collateral.binding.digest);
  assert.equal(f.calls.submit, 0);
  await f.confirm(card, f.worker().orders);
  assert.equal(f.calls.submit, 1);
});
test('W03 unobserved local order cannot reuse a broker-held contract or stock reservation', async (t) => {
  const f = setupCollateral(t);
  const row = await f.draft();
  const old = working(f, { brokerOrderId: 'late', clientOrderId: 'late', receipt: null });
  const links = [{ orderId: old.id, orderRevision: old.revision, resourceId: '101' }];
  assert.throws(() => f.review(row, evidence(f, row), links), mismatch);
  const input = evidence(f, row);
  input.existingObligations.push({ ...input.existingObligations[0], id: 'new-work' });
  assert.throws(() => f.review(row, input, [{ ...links[0], resourceId: 'new-work' }]), {
    code: 'WHEEL_BLOCKED',
  });
  assert.equal(f.calls.submit, 0);
});
test('W04 gross and net cash agree at exact boundary, no estimated premium, duplicate credits, financing or fee omission', async (t) => {
  const f = setupCollateral(t);
  const row = await f.draft('PUT');
  for (const patch of [
    (e) => (e.cash.amount = '6602'),
    (e) => (e.cash.deductedReserves[0].amount = '3001'),
    (e) => (e.cash = { amount: '9651', basis: 'GROSS_SETTLED', confirmed: true }),
    (e) => {
      e.cash.deductedReserves = [];
      e.cash.amount = '9601';
    },
    (e) => {
      e.existingObligations = [];
      e.cash.deductedReserves = [];
    },
  ]) {
    const input = evidence(f, row);
    patch(input);
    assert.throws(() => f.review(row, input), mismatch);
  }
  const rejected = evidence(f, row);
  rejected.estimatedFees = '1.000001';
  assert.throws(() => f.review(row, rejected), { code: 'WHEEL_BLOCKED' });
  const card = f.review(row);
  const report = current(f, card).approval.wheel.result;
  assert.equal(report.cashCoverage.requiredCash, '9601');
  assert.equal(report.cashCoverage.deductedExistingReserves, '3000');
  assert.equal(report.cashCoverage.remaining, '0');
  const second = await f.draft('PUT');
  const input = evidence(f, second);
  input.cash = { amount: '9601', basis: 'GROSS_SETTLED', confirmed: true };
  const gross = f.review(second, input);
  assert.equal(current(f, gross).approval.wheel.result.cashCoverage.remaining, '0');
  assert.equal(f.calls.submit, 0);
});
for (const right of ['CALL', 'PUT']) {
  test(
    'fixed ' +
      right +
      ' approvals race across independent connections, only one reservation survives restart',
    async (t) => {
      const f = setupCollateral(t);
      const a = f.review(await f.draft(right));
      const b = f.review(await f.draft(right));
      const worker = f.worker();
      const results = await Promise.allSettled([f.confirm(a), f.confirm(b, worker.orders)]);
      assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
      const index = results.findIndex((x) => x.status === 'rejected');
      assert(['ACCOUNT_RESOURCES_CHANGED', 'BROKER_PENDING'].includes(results[index].reason.code));
      assert(current(f, [a, b][index]).approval);
      assert.equal(f.calls.submit, 1);
      const reopened = f.worker();
      await assert.rejects(f.confirm([a, b][index], reopened.orders), {
        code: 'ACCOUNT_RESOURCES_CHANGED',
      });
      assert.equal(f.calls.submit, 1);
    },
  );
  test(
    'fixed ' +
      right +
      ' review is invalidated even by a new equal snapshot and cannot be downgraded to manual facts',
    async (t) => {
      const f = setupCollateral(t);
      const row = await f.draft(right);
      const data = evidence(f, row);
      const card = f.review(row, data);
      const before = current(f, card);
      f.worker().store.put('snapshot', 'source-again', snapshotData(), 0);
      await assert.rejects(f.confirm(card), changed);
      assert.throws(() => f.review(card, data), changed);
      assert.throws(() => f.review(card, userEvidence(right)), changed);
      assert.deepEqual(current(f, card), before);
      assert.equal(f.calls.submit, 0);
    },
  );
}
test('source identity, authority, revocation and version are checked at reserve, including disconnect and reconnect', async (t) => {
  for (const mutate of [
    (f) => f.revoke(),
    (f) => {
      const w = f.worker();
      w.store.put('brokerReadConnection', 'ibkr-read', { enabled: false }, 0);
      w.store.put('brokerReadConnection', 'ibkr-read', { enabled: true }, 1);
    },
    (f) => f.store.put('snapshot', 'source', snapshotData(), 1),
  ]) {
    const f = setupCollateral(t);
    const card = f.review(await f.draft());
    const before = current(f, card);
    mutate(f);
    await assert.rejects(f.confirm(card), (e) => [blocked.code, changed.code].includes(e.code));
    assert.deepEqual(current(f, card), before);
    assert.equal(f.calls.submit, 0);
  }
});
test('an unusable latest snapshot never falls back to a prior valid one or a synthetic balance for an external gateway', async (t) => {
  const f = setupCollateral(t);
  const row = await f.draft();
  const put = await f.draft('PUT');
  let index = 0;
  for (const [target, mutate] of [
    [row, (s) => (s.asOf = null)],
    [row, (s) => (s.data.coverage.ordersComplete = false)],
    [row, (s) => (s.data.positions[1].deliverableShares = '100')],
    [row, (s) => (s.data.positions[1].multiplier = '0')],
    [row, (s) => (s.data.positions[0].accountId = 'DU2')],
    [row, (s) => (s.data.accountId = 'DU2')],
    [row, (s) => s.data.positions.push({ ...s.data.positions[0] })],
    [row, (s) => (s.data.stockReservations[0].shares = '35')],
    [row, (s) => s.data.orders.push({ ...s.data.orders[0] })],
    [row, (s) => (s.data.orders[0].filledQuantity = '0.5')],
    [row, (s) => (s.receivedAt = '2026-12-13T00:00:00Z')],
    [row, (s) => (s.data.orders[0].expiration = '2026-02-30')],
    [put, (s) => (s.data.orders[0].side = 'BUY')],
    [put, (s) => (s.data.positions[2].currency = 'HKD')],
    [put, (s) => (s.data.cash[0].settledCash = null)],
    [put, (s) => (s.data.cash[0].deductedReserves[0].amount = '4001')],
    [put, (s) => (s.data.cash[0].settledAvailable = '6602')],
    [put, (s) => (s.data.cash[0].otherReserved = null)],
    [put, (s) => s.data.cash[0].deductedReserves.push({ ...s.data.cash[0].deductedReserves[0] })],
    [put, (s) => (s.data.cash[0].deductedReserves[0].obligationId = 'current')],
  ]) {
    const value = snapshotData();
    mutate(value);
    f.save(value, 'bad-' + index++);
    assert.equal(f.resources(target).collateral.status, 'REVIEW_REQUIRED', String(mutate));
    assert.throws(() => f.review(target, userEvidence(target.fields.right)), blocked);
  }
  const external = setupCollateral(t, { fixture: false });
  const realRow = await external.draft();
  assert.equal(external.resources(realRow).collateral.reason, 'SYNTHETIC');
  assert.throws(() => external.review(realRow), blocked);
  const required = setupCollateral(t, { withSource: false, required: true });
  const empty = await required.draft();
  assert.equal(required.resources(empty).collateral.reason, 'MISSING');
  assert.throws(() => required.review(empty), blocked);
  assert.equal(f.calls.submit + external.calls.submit + required.calls.submit, 0);
});
test('a new source for a different account leaves the bound approval intact', async (t) => {
  const f = setupCollateral(t);
  const card = f.review(await f.draft());
  const other = snapshotData();
  other.accountId = other.data.accountId = 'DU2';
  f.save(other, 'second-account');
  await f.confirm(card);
  assert.equal(f.calls.submit, 1);
});
test('terminal opening fills without a complete post-fill source retain only filled contracts even on a fresh timestamp', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(instant) });
  for (const right of ['CALL', 'PUT']) {
    const f = setupCollateral(t, { withSource: false });
    const row = await f.draft(right);
    const observed = working(f, {
      fields: optionFields(right, { quantity: 2 }),
      receipt: { status: 'Cancelled', snapshot: true, filledQuantity: '1', remainingQuantity: '0' },
    });
    const data = userEvidence(right);
    data.existingObligations = [];
    data.stockReservations = [];
    if (right === 'PUT') data.cash = { amount: '12000', basis: 'GROSS_SETTLED', confirmed: true };
    assert.equal(f.resources(row).items[0].quantity, 1);
    assert.throws(() => f.review(row, data), { code: 'WHEEL_ORDER_RESOURCES' });
    data.existingObligations = [{ ...data.candidates[0], id: 'retained' }];
    const linked = f.review(row, data, [
      { orderId: observed.id, orderRevision: observed.revision, resourceId: 'retained' },
    ]);
    assert.equal(linked.accountResourceReview.otherSubmittedOrders, 1);
    assert.equal(f.calls.submit, 0);
  }
});
test('candidate deliverable, multiplier and decimal counts must be explicit before showing known coverage', () => {
  const input = userEvidence();
  input.candidates[0].standardDeliverableVerified = false;
  const result = analyzeWheel(input);
  assert.equal(result.decision, 'MANUAL_REVIEW');
  assert.equal(result.position.availableShares, null);
  assert.equal(result.checks.cc_share_coverage, 'UNKNOWN');
  for (const value of ['1e2', '0x10', '+10', ' 10', '10.0']) {
    input.candidates[0].multiplier = value;
    assert.throws(() => analyzeWheel(input));
  }
});

const otherDraft = (f, right, quantity = 1) =>
  f.draft(right, {
    assetClass: 'STOCK',
    side: right === 'CALL' ? 'SELL' : 'BUY',
    positionEffect: right === 'CALL' ? 'CLOSE' : 'OPEN',
    quantity,
    conid: 100,
    symbol: right === 'CALL' ? 'TEST' : 'OTHER',
    limitPrice: '1.00',
  });
const reviewOther = (f, row) => f.orders.human.review({ ...f.version(row), action: 'SUBMIT' });
const conflict = { code: 'WHEEL_COMMITMENT_CONFLICT' };
for (const right of ['CALL', 'PUT']) {
  test(
    'reverse competition ' +
      right +
      ' keeps prior Wheel commitments reserved against a fresh stock trade, including after restart',
    async (t) => {
      const f = setupCollateral(t);
      const prior = await otherDraft(f, right);
      const preReviewed = reviewOther(f, prior);
      const approved = f.review(await f.draft(right));
      assert.equal(approved.wheelCoverage.strategy, right === 'CALL' ? 'CC' : 'CSP');
      assert.equal(approved.wheelCoverage.scenario, undefined);
      await f.confirm(approved);
      const before = current(f, preReviewed);
      await assert.rejects(f.confirm(preReviewed, f.worker().orders), conflict);
      assert.deepEqual(current(f, preReviewed), before);
      const fresh = await otherDraft(f, right);
      assert.throws(() => reviewOther(f, fresh), conflict);
      assert.equal(f.calls.submit, 1);
    },
  );
  test(
    'reverse competition ' +
      right +
      ' allows verified residual capacity and refuses the last excess unit',
    async (t) => {
      const f = setupCollateral(t, { withSource: false });
      const base = snapshotData();
      if (right === 'CALL') base.data.positions[0].quantity = '242';
      else {
        base.data.cash[0].settledCash = '9654';
        base.data.cash[0].settledAvailable = '6604';
      }
      f.save(base);
      const row = await f.draft(right);
      const input = evidence(f, row);
      if (right === 'CALL') input.position.shares = '242';
      else input.cash.amount = '6604';
      await f.confirm(f.review(row, input));
      const oversized = await otherDraft(f, right, 3);
      assert.throws(() => reviewOther(f, oversized), conflict);
      const fits = await otherDraft(f, right, 2);
      await f.confirm(reviewOther(f, fits));
      const third = await otherDraft(f, right);
      assert.throws(() => reviewOther(f, third), conflict);
      assert.equal(f.calls.submit, 2);
    },
  );
}
test('W03 reverse stock guard also protects frozen manual evidence without any personal budget', async (t) => {
  const f = setupCollateral(t, { withSource: false });
  const source = await f.draft('CALL');
  await f.confirm(f.review(source, userEvidence()));
  const later = await otherDraft(f, 'CALL');
  assert.throws(() => reviewOther(f, later), conflict);
});
test('warning recheck cannot accept an alternate source, but explicit decline remains available', async (t) => {
  const f = setupCollateral(t);
  f.calls.warning = true;
  const active = await f.confirm(f.review(await f.draft('CALL')));
  assert.equal(active.status, 'AWAITING_BROKER_REPLY');
  f.save(snapshotData(), 'replacement');
  assert.throws(() => f.orders.human.review({ ...f.version(active), action: 'REPLY' }), changed);
  assert.equal(
    f.orders.human.review({ ...f.version(active), action: 'DECLINE' }).confirmAction,
    'DECLINE',
  );
  assert.equal(f.calls.reply, 0);
});
test('manual evidence reviewed before a first snapshot cannot be consumed after it arrives', async (t) => {
  const f = setupCollateral(t, { withSource: false });
  const card = f.review(await f.draft('CALL'));
  f.save();
  await assert.rejects(f.confirm(card), changed);
  assert.equal(f.calls.submit, 0);
});
test('the original approval remains unconsumed when the source crosses the chosen time limit', async (t) => {
  const f = setupCollateral(t);
  const row = await f.draft('CALL');
  const data = evidence(f, row);
  data.dataQuality.maxAgeMs = 1000;
  const card = f.review(row, data);
  const before = current(f, card);
  f.advance(1001);
  await assert.rejects(f.confirm(card), { code: 'WHEEL_BLOCKED' });
  assert.deepEqual(current(f, card), before);
  assert.equal(f.calls.submit, 0);
});

test('fixed identities reject collisions across strategies and uncovered partial opening fills', async (t) => {
  const f = setupCollateral(t);
  const row = await f.draft();
  let serial = 0;
  for (const alter of [
    (source) => source.data.positions.splice(1, 1),
    (source) =>
      source.data.orders.push({
        ...source.data.orders[0],
        orderId: 'more',
        clientOrderId: 'another',
      }),
    (source) => (source.data.orders[0].underlyingSymbol = 'ANOTHER'),
    (source) => (source.data.orders[0].right = 'P'),
    (source) => (source.data.orders[0].instrumentId = '100'),
    (source) => (source.data.orders[1].symbol = 'test'),
  ]) {
    const source = snapshotData();
    alter(source);
    f.save(source, 'conflict-' + serial++);
    assert.equal(f.resources(row).collateral.status, 'REVIEW_REQUIRED');
    assert.throws(() => f.review(row, userEvidence()), blocked);
  }
  assert.equal(f.calls.submit, 0);
});
test('case variants and padding do not hide a held call or another stock hold', () => {
  const input = userEvidence();
  input.dataQuality.checkedAt = instant;
  input.existingObligations[0].symbol = 'test';
  input.stockReservations[0].symbol = ' TEST ';
  assert.equal(analyzeWheel(input).position.availableShares, '100');
  input.position.shares = '239.999999';
  assert.equal(analyzeWheel(input).decision, 'BLOCK');
});
test('previewed commission is a lower bound, never a second fee or implicit FX conversion', async (t) => {
  for (const quote of [
    { commission: '1.000001', currency: 'USD' },
    { commission: '1 HKD' },
    { commission: '1 USD', currency: 'HKD' },
    { commission: null },
    { commission: '0.01' },
  ]) {
    const f = setupCollateral(t, { quote });
    const row = await f.draft('PUT');
    assert.throws(() => f.review(row), { code: 'WHEEL_PREVIEW_FEES' });
    assert.equal(f.calls.submit, 0);
  }
  const f = setupCollateral(t, { quote: { commission: '1 USD' } });
  const row = await f.draft('PUT');
  const insufficient = evidence(f, row);
  insufficient.estimatedFees = '0.999999';
  assert.throws(() => f.review(row, insufficient), { code: 'WHEEL_PREVIEW_FEES' });
  assert.equal(f.review(row).wheelCoverage.cashCoverage.remaining, '0');
});
for (const [right, capacity] of [
  ['CALL', 100],
  ['PUT', 5600],
])
  test(
    'external ' + right + ' collateral without a local opening order survives a competing order',
    async (t) => {
      const f = setupCollateral(t);
      const within = await otherDraft(f, right, capacity);
      assert.ok(reviewOther(f, within).accountResourceReview);
      const excess = await otherDraft(f, right, capacity + 1);
      assert.throws(() => reviewOther(f, excess), conflict);
      assert.equal(f.calls.submit, 0);
    },
  );

test('W04 multiple opening previews enforce the combined commission floor but apply the declared buffer and fees once', async (t) => {
  const f = setupCollateral(t, { withSource: false });
  const source = snapshotData();
  source.data.cash[0].settledCash = '15152';
  source.data.cash[0].settledAvailable = '12102';
  f.save(source);
  const a = await f.draft('PUT');
  const initial = evidence(f, a);
  initial.cash.amount = '12102';
  await f.confirm(f.review(a, initial));
  const b = await f.draft('PUT', { conid: 601 });
  const data = evidence(f, b);
  data.cash.amount = '12102';
  const first = current(f, a);
  data.existingObligations.push({ ...data.candidates[0], id: 'pending' });
  const links = [{ orderId: a.id, orderRevision: first.revision, resourceId: 'pending' }];
  assert.throws(() => f.review(b, data, links), { code: 'WHEEL_PREVIEW_FEES' });
  data.estimatedFees = '2';
  const card = f.review(b, data, links);
  assert.equal(card.wheelCoverage.cashCoverage.remaining, '0');
  assert.equal(card.wheelCoverage.cashCoverage.fees, '2');
  assert.equal(card.wheelCoverage.cashCoverage.buffer, '100');
  assert.equal(f.calls.submit, 1);
});
