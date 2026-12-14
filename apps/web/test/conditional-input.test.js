import test from 'node:test';
import assert from 'node:assert/strict';
import {
  conditionalCreateInput,
  conditionalEvaluateInput,
} from '../src/features/positions/conditional-input.ts';
function form(extra = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    name: 'OCO raw {title}',
    kind: 'OCO',
    assetClass: 'STOCK',
    accountId: '',
    symbol: 'aaa',
    side: 'SELL',
    positionEffect: 'CLOSE',
    quantity: '2',
    timeInForce: 'GTC',
    expiresAt: '2026-12-13T08:00:00+08:00',
    maxAgeSeconds: '300',
    'trigger-0': '90.00',
    'limit-0': '89.00',
    'fees-0': '0',
    'trigger-1': '110.00',
    'limit-1': '111.00',
    'fees-1': '1.25',
    acknowledged: 'on',
    ...extra,
  }))
    data.set(key, value);
  return data;
}
test('conditional form keeps independent stop/take prices and explicit fees, rejects coerced counts and missing acknowledgement', () => {
  const data = form();
  const request = conditionalCreateInput(data);
  assert.deepEqual(request.allowedScopes, ['portfolio', 'compute']);
  assert.equal(request.input.name, 'OCO raw {title}');
  assert.equal(request.input.maxAgeMs, 300000);
  assert.equal(request.input.expiresAt, '2026-12-13T08:00:00+08:00');
  assert.deepEqual(
    request.input.legs.map((x) => [
      x.type,
      x.triggerPrice,
      x.order.limitPrice,
      x.order.estimatedFees,
    ]),
    [
      ['STOP_LIMIT', '90.00', '89.00', '0'],
      ['TAKE_PROFIT_LIMIT', '110.00', '111.00', '1.25'],
    ],
  );
  assert(request.input.legs.every((x) => x.order.accountId === null && x.order.symbol === 'AAA'));
  for (const quantity of ['', '1e2', '0x10', '1.5', '1000001'])
    assert.throws(() => conditionalCreateInput(form({ quantity })));
  data.delete('acknowledged');
  assert.throws(() => conditionalCreateInput(data));
  assert.throws(() => conditionalCreateInput(form({ maxAgeSeconds: '86401' })));
});
test('option quotes inherit exact fixed contract identity and source authority requires explicit selection without execution flags', () => {
  const create = conditionalCreateInput(
    form({
      kind: 'SINGLE',
      legType: 'STOP_LIMIT',
      assetClass: 'OPTION',
      side: 'BUY',
      positionEffect: 'CLOSE',
      symbol: 'AAA-OPTION',
      right: 'CALL',
      underlying: 'AAA',
      multiplier: '100',
      strike: '100.00',
      expiration: '2027-01-15',
      verified: 'on',
    }),
  );
  const order = create.input.legs[0].order;
  const record = {
    id: 'fixed-record',
    revision: 7,
    symbol: order.symbol,
    assetClass: order.assetClass,
    currency: order.currency,
    priceUnit: 'USD_PER_UNDERLYING_UNIT',
    legs: [{ order }],
  };
  const before = structuredClone(record);
  const data = form({
    price: '1.2300',
    asOf: '2026-12-12T08:00:00+08:00',
    source: '原始材料 {event}',
    sourceKind: 'USER_REPORTED_UNVERIFIED',
    symbol: 'WRONG',
  });
  const request = conditionalEvaluateInput(data, record, 'fixed-event');
  assert.equal(request.input.eventId, 'fixed-event');
  assert.equal(request.input.revision, 7);
  assert.equal(request.input.quote.symbol, 'AAA-OPTION');
  assert.deepEqual(request.input.quote.contract, order.contract);
  assert.equal(request.input.quote.price, '1.2300');
  assert.equal(request.input.quote.synthetic, false);
  assert.equal(request.input.quote.source, '原始材料 {event}');
  assert.equal(request.input.quote.asOf, '2026-12-12T08:00:00+08:00');
  assert.equal(request.submit, undefined);
  assert.equal(request.confirmationToken, undefined);
  data.delete('sourceKind');
  assert.throws(() => conditionalEvaluateInput(data, record, 'fixed-event'));
  data.set('sourceKind', 'SYNTHETIC');
  assert.equal(conditionalEvaluateInput(data, record, 'fixed-event').input.quote.synthetic, true);
  data.delete('acknowledged');
  assert.throws(() => conditionalEvaluateInput(data, record, 'fixed-event'));
  assert.deepEqual(record, before);
});
