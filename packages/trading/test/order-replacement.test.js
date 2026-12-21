import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelledFilledQuantity,
  sameReplacementInstrument,
} from '../../domain/src/order-replacement.ts';

const source = {
  status: 'ACKNOWLEDGED',
  clientOrderId: 'local',
  brokerOrderId: '101',
  fields: { quantity: 2 },
  receipt: {
    orderId: '101',
    snapshot: true,
    status: 'Cancelled',
    filledQuantity: 1,
    remainingQuantity: 0,
  },
};
test('replacement final cancellation requires explicit whole, bounded quantities and exact broker identity', () => {
  assert.equal(cancelledFilledQuantity(source), 1);
  assert.equal(
    cancelledFilledQuantity({ ...source, lookupGap: { detail: { kind: 'UNVERIFIED' } } }),
    null,
  );
  assert.equal(cancelledFilledQuantity({ ...source, status: 'CANCEL_PENDING' }), null);
  assert.equal(
    cancelledFilledQuantity({
      ...source,
      clientOrderId: 'local',
      receipt: { ...source.receipt, order_ref: 'other' },
    }),
    null,
  );
  for (const filled of [null, undefined, '', ' ', false, -1, 3, 0.5, '1e0', '0.99999999999999999'])
    assert.equal(
      cancelledFilledQuantity({
        ...source,
        receipt: { ...source.receipt, filledQuantity: filled },
      }),
      null,
    );
  for (const patch of [
    { snapshot: false },
    { orderId: '102' },
    { order_id: '102' },
    { order_status: 'Submitted' },
    { remaining: 1 },
    { filled: 2 },
    { total_size: 1 },
    { remainingQuantity: null },
    { remainingQuantity: 1 },
    { remainingQuantity: '0.00000000000000000001' },
    { status: 'Filled' },
    { status: 'Expired' },
    { status: 'Submitted' },
  ])
    assert.equal(
      cancelledFilledQuantity({ ...source, receipt: { ...source.receipt, ...patch } }),
      null,
    );
  assert.equal(
    cancelledFilledQuantity({
      ...source,
      receipt: {
        ...source.receipt,
        status: 'Canceled',
        filledQuantity: '1.0',
        remainingQuantity: '0.00',
      },
    }),
    1,
  );
});
test('replacement preserves execution identity except explicit quantity and price', () => {
  const fields = {
    accountId: 'DU1',
    conid: 1,
    symbol: 'SYN',
    assetClass: 'OPTION',
    side: 'SELL',
    positionEffect: 'OPEN',
    quantity: 2,
    limitPrice: '1',
    expiration: '2027-01-15',
    right: 'CALL',
    strike: '10',
    multiplier: 100,
    timeInForce: 'DAY',
  };
  assert.equal(
    sameReplacementInstrument(fields, { ...fields, quantity: 1, limitPrice: '2' }),
    true,
  );
  for (const key of [
    'accountId',
    'conid',
    'symbol',
    'side',
    'positionEffect',
    'expiration',
    'right',
    'strike',
    'multiplier',
    'timeInForce',
  ])
    assert.equal(sameReplacementInstrument(fields, { ...fields, [key]: undefined }), false);
});
