import test from 'node:test';
import assert from 'node:assert/strict';
import { orderPresentation } from '../src/features/inbox/order-presentation.ts';
import { OrderSchema } from '../src/shared/models.ts';
test('confirmed terminal broker states replace legacy acknowledgement and remove cancel/monitor actions', () => {
  for (const state of [
    { kind: 'CANCELLED' },
    { kind: 'EXPIRED', reason: 'BROKER_REPORTED' },
    { kind: 'FILLED', filledQuantity: 2, remainingQuantity: 0 },
  ]) {
    const parsed = OrderSchema.parse({
      id: 'local',
      revision: 2,
      status: 'ACKNOWLEDGED',
      fields: {},
      state,
    });
    const view = orderPresentation(parsed);
    assert.equal(view.kind, state.kind);
    assert.equal(view.canReviewCancel, false);
    assert.equal(view.canReviewSubmit, false);
    assert.equal(view.canWatch, false);
    assert.equal(view.canRefresh, true);
  }
  const rejected = orderPresentation({ status: 'REJECTED', state: { kind: 'REJECTED' } });
  assert.equal(rejected.canRefresh, false);
});
test('partial fills remain reviewable while human overlays preserve the prior state and malformed states fail', () => {
  const partial = { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 1 };
  const view = orderPresentation({
    status: 'ACKNOWLEDGED',
    state: { kind: 'AWAITING_HUMAN', action: 'CANCEL', previous: partial },
    receipt: { status: 'PartiallyFilled', remainingQuantity: 1 },
  });
  for (const receipt of [
    null,
    undefined,
    { status: 'PendingCancel' },
    { status: 'Submitted', remainingQuantity: 0 },
  ]) {
    const blocked = orderPresentation({ status: 'ACKNOWLEDGED', state: partial, receipt });
    assert.equal(blocked.canReviewCancel, false);
    assert.equal(blocked.canRefresh, true);
  }
  assert.equal(view.kind, 'PARTIALLY_FILLED');
  assert.equal(view.canReviewCancel, true);
  assert.equal(view.canWatch, true);
  assert.equal(orderPresentation({ status: 'ACKNOWLEDGED' }).canReviewCancel, false);
  assert.equal(orderPresentation({ status: 'READY' }).editable, true);
  assert.equal(
    orderPresentation({ status: 'PREVIEWED', state: { kind: 'PREVIEWED' } }).canReviewSubmit,
    true,
  );
  assert.throws(() =>
    OrderSchema.parse({
      id: 'x',
      revision: 1,
      status: 'ACKNOWLEDGED',
      fields: {},
      state: { kind: 'FILLED', filledQuantity: 2, remainingQuantity: 1 },
    }),
  );
});

test('IBKR: inactive broker state allows readback without review, editing or cancellation controls', () => {
  const r = OrderSchema.parse({
    id: 'stock-order',
    revision: 3,
    status: 'ACKNOWLEDGED',
    state: { kind: 'INACTIVE' },
    fields: {},
    receipt: { status: 'Inactive', snapshot: true, filledQuantity: 0, remainingQuantity: 1 },
  });
  const view = orderPresentation(r);
  assert.equal(view.kind, 'INACTIVE');
  assert.ok(view.canRefresh && view.canWatch);
  assert.ok(
    !view.canReviewCancel && !view.editable && !view.canReviewReply && !view.canReviewSubmit,
  );
  const stale = orderPresentation({ ...r, state: { kind: 'ACKNOWLEDGED' } });
  assert.equal(stale.kind, 'INACTIVE');
  assert.equal(stale.canReviewCancel, false);
});

test('IBKR reconnect: both a saved gap and a transient miss make an old working receipt read-only', () => {
  const row = {
    id: 'order',
    revision: 9,
    status: 'ACKNOWLEDGED',
    fields: {},
    state: { kind: 'ACKNOWLEDGED' },
    receipt: { status: 'Submitted', filledQuantity: 0, remainingQuantity: 1 },
  };
  for (const flag of [
    { reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE' },
    { state: { kind: 'UNMATCHED' } },
    { lookupGap: { since: '2026-12-15T08:00:00.000Z', detail: { kind: 'UNAVAILABLE' } } },
  ]) {
    const view = orderPresentation(OrderSchema.parse({ ...row, ...flag }));
    assert.equal(view.kind, 'UNMATCHED');
    assert.equal(view.canReviewCancel, false);
    assert.ok(view.canRefresh && !view.canReviewSubmit && !view.editable && !view.canReviewReply);
  }
  for (const detail of [
    { kind: 'DETAIL_ONLY', status: 'vendor text' },
    { kind: 'UNAVAILABLE', note: 'untrusted' },
  ])
    assert.equal(
      OrderSchema.safeParse({ ...row, lookupGap: { since: '2026-12-15T08:00:00.000Z', detail } })
        .success,
      false,
    );
});

test('IBKR: uncertain or complete receipts cannot offer another cancellation, read-only refresh stays available', () => {
  const prior = { status: 'ACKNOWLEDGED', state: { kind: 'ACKNOWLEDGED' } };
  for (const status of [
    'PendingCancel',
    'PreCancelled',
    'Cancelled',
    'Canceled',
    'Filled',
    'Rejected',
    'Expired',
    'Unrecognized',
  ]) {
    const view = orderPresentation({ ...prior, receipt: { status, snapshot: false } });
    assert.equal(view.canReviewCancel, false, status);
    assert.equal(view.canRefresh, true);
  }
  for (const remainingQuantity of ['0', 0, '0.000000']) {
    assert.equal(
      orderPresentation({ ...prior, receipt: { status: 'Submitted', remainingQuantity } })
        .canReviewCancel,
      false,
    );
  }
  for (const status of [
    'PendingSubmit',
    'PreSubmitted',
    'Submitted',
    'PartiallyFilled',
    'Partially Filled',
  ]) {
    assert.equal(
      orderPresentation({ ...prior, receipt: { status, remainingQuantity: '0.05' } })
        .canReviewCancel,
      true,
      status,
    );
  }
});
