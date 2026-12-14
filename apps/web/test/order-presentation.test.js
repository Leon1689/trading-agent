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
  });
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
