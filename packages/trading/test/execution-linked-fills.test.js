import test from 'node:test';
import assert from 'node:assert/strict';
import { valueProtectionSnapshot } from '../../domain/src/execution-valuation.ts';
import { evaluateProtection } from '../../domain/src/execution-protection.ts';
import { trackingBalances } from '../../domain/src/funding-tracking.ts';
import { sample, fields, instant, protection } from './execution-protection-fixture.js';

const accountId = 'DU1';
const submitted = '2026-12-12T05:45:00Z';
const asOf = '2026-12-12T05:46:00Z';
const order = {
  id: 'first',
  clientOrderId: 'client',
  brokerOrderId: '901',
  fields,
  submissionStartedAt: submitted,
  updatedAt: asOf,
  status: 'ACKNOWLEDGED',
  receipt: {
    orderId: '901',
    status: 'Filled',
    filledQuantity: '1',
    remainingQuantity: '0',
    snapshot: true,
  },
};
const terminal = {
  accountId,
  orderId: '901',
  status: 'Filled',
  clientOrderId: 'client',
  conid: 1001,
  side: 'BUY',
  currency: 'USD',
  totalSize: '1',
  filledQuantity: '1.0',
  remainingQuantity: '0',
  asOf,
};
const fill = {
  accountId,
  executionId: 'abc.001.22.01',
  orderRef: 'client',
  instrumentId: '1001',
  symbol: 'TEST',
  quantity: '1',
  currency: 'USD',
  asOf,
  side: 'BOT',
  raw: { order_id: 901, sec_type: 'STK', conid: 1001 },
};
const cancelled = {
  ...order,
  receipt: { ...order.receipt, status: 'Cancelled', filledQuantity: '0' },
};
const plan = {
  accountId,
  currency: 'USD',
  environment: 'PAPER',
  pauseBelowNavMinor: '1',
  cashReserveMinor: '1',
  maxSnapshotAgeSeconds: 300,
};
function assess(executions, local = order, orders = [terminal]) {
  const s = {
    ...sample(),
    immutable: true,
    accountId,
    revision: 1,
    inputAuthority: 'SYNTHETIC_FIXTURE',
    id: 'fixed',
  };
  s.data.executions = executions;
  s.data.orders = orders;
  const { issues, value } = valueProtectionSnapshot(s, protection, Date.parse(instant));
  const risk = value
    ? evaluateProtection({
        accountId,
        value,
        limits: protection,
        peak: value.net,
        stop: null,
        orders: [local],
        issues,
      })
    : issues;
  const funding = trackingBalances(s, plan, [local], Date.parse(instant)).issues;
  assert.deepEqual(funding, risk);
  return risk;
}
test('a cancelled order without fills cannot be treated as settled when linked executions report a fill', () => {
  assert.deepEqual(assess([], cancelled, []), []);
  assert.deepEqual(
    assess([{ ...fill, orderRef: 'unrelated', raw: { order_id: '101' } }], cancelled, []),
    [],
  );
  for (const row of [
    fill,
    { ...fill, orderRef: null },
    { ...fill, raw: {} },
    { ...fill, raw: { order_ref: 'other' } },
  ]) {
    assert.ok(assess([row], cancelled, []).includes('LOCAL_ORDERS'));
    assert.ok(
      assess([row], cancelled, [
        { ...terminal, status: 'Cancelled', filledQuantity: '0' },
      ]).includes('LOCAL_ORDERS'),
    );
  }
});
test('contradictory, partial, corrected or misattributed fills keep both exposure and capital under review', () => {
  assert.deepEqual(assess([fill]), []);
  const partial = { ...fill, quantity: '0.25' };
  const other = { ...fill, executionId: 'abc.001.23.01', quantity: '0.75' };
  assert.deepEqual(assess([partial, other]), []);
  for (const rows of [
    [partial],
    [other],
    [partial, { ...other, executionId: partial.executionId }],
    [partial, { ...other, executionId: 'abc.001.22.02' }],
    [partial, { ...other, orderRef: 'other', raw: { order_id: 420 } }],
    [fill, { ...fill, orderRef: 'unrelated', raw: { order_id: 420 } }],
    ...[
      { currency: 'EUR' },
      { executionId: null },
      { quantity: '1.000001' },
      { side: 'S' },
      { instrumentId: '7' },
      { orderRef: 'other' },
      { asOf: '2026-12-12T05:44:59Z' },
      { asOf: '2026-12-12T06:00:01Z' },
      { raw: { acctId: 'DU2' } },
      { raw: { conid: 12 } },
      { raw: { order_id: 902 } },
      { raw: { size: '0.5' } },
      { raw: { execution_id: 'other' } },
    ].map((change) => [{ ...fill, ...change }]),
  ]) {
    assert.ok(assess(rows).includes('LOCAL_ORDERS'), JSON.stringify(rows));
  }
});
test('a stored order whose quantity and identity aliases conflict is not a clean terminal observation', () => {
  for (const patch of [
    { conidex: '999' },
    { order_status: 'Submitted' },
    { cum_fill: '0' },
    { total_size: '999' },
    { quantity: '2' },
    { order_id: 906 },
    { order_ref: 'other' },
    { account: 'DU2' },
    { sec_type: 'OPT' },
    { cashCcy: 'CAD' },
    { ticker: 'OTHER' },
  ]) {
    assert.ok(assess([fill], order, [{ ...terminal, ...patch }]).length > 0, JSON.stringify(patch));
  }
});
test('cash and available-funds times must agree with all supplied valuation timestamps', () => {
  for (const field of ['cash', 'available']) {
    const s = sample();
    const row = field === 'cash' ? s.data.cash[0] : s.data.summary.availablefunds;
    row.valuedAt = '2026-12-12T05:55:00Z';
    assert.deepEqual(valueProtectionSnapshot(s, protection, Date.parse(instant)).issues, ['TIME']);
  }
});

test('local exposure and tracked capital reject colliding client references even without the original broker id', () => {
  for (const second of [
    { ...terminal, orderId: '999' },
    { ...terminal, orderId: '999', clientOrderId: undefined, cOID: order.clientOrderId },
    { ...terminal, orderId: '999', clientOrderId: undefined, local_order_id: order.clientOrderId },
  ]) {
    assert.ok(assess([], cancelled, [second]).includes('LOCAL_ORDERS'));
    assert.ok(assess([fill], order, [terminal, second]).includes('LOCAL_ORDERS'));
  }
  assert.deepEqual(
    assess([], cancelled, [{ ...terminal, orderId: '999', clientOrderId: 'different' }]),
    [],
  );
  assert.deepEqual(
    assess([], cancelled, [{ ...terminal, status: 'Canceled', filledQuantity: '0' }]),
    [],
  );
});

test('linked fills cross-check raw and normalized quantities and both execution id spellings', () => {
  for (const patch of [
    { raw: { ...fill.raw, quantity: '0.5' } },
    { size: '0.5' },
    { execution_id: 'another' },
    { raw: { ...fill.raw, executionId: 'another' } },
  ])
    assert.ok(assess([{ ...fill, ...patch }]).includes('LOCAL_ORDERS'), JSON.stringify(patch));
  assert.ok(
    assess([
      fill,
      {
        ...fill,
        orderRef: 'other',
        executionId: 'other',
        raw: { order_id: 999, execution_id: fill.executionId },
      },
    ]).includes('LOCAL_ORDERS'),
  );
  assert.ok(
    assess(
      [{ ...fill, orderRef: null, instrumentId: null, raw: { conidEx: '1001' } }],
      cancelled,
      [],
    ).includes('LOCAL_ORDERS'),
  );
  assert.deepEqual(
    assess([
      {
        ...fill,
        quantity: '1',
        size: 1,
        raw: { ...fill.raw, quantity: '1.00', size: '1', totalSize: 5 },
      },
    ]),
    [],
  );
});

test('an unrelated rejected order with reported fills blocks both funding and portfolio protection', () => {
  const other = { ...terminal, orderId: '3000', clientOrderId: 'unrelated', status: 'Rejected' };
  assert.deepEqual(assess([fill], order, [terminal, { ...other, filledQuantity: '0' }]), []);
  assert.ok(assess([fill], order, [terminal, other]).includes('OPEN_ORDERS'));
});

test('fill prices compared with frozen limits also constrain funding and order protection', () => {
  assert.deepEqual(assess([{ ...fill, price: '99.99' }]), []);
  for (const patch of [
    { price: '100.0000000001' },
    { raw: { ...fill.raw, price: '101' } },
    { price: '99', raw: { ...fill.raw, price: '98' } },
  ])
    assert.ok(assess([{ ...fill, ...patch }]).includes('LOCAL_ORDERS'));
  const sell = { ...order, fields: { ...fields, side: 'SELL' } };
  const book = [{ ...terminal, side: 'SELL' }];
  assert.deepEqual(assess([{ ...fill, side: 'SLD', price: '101' }], sell, book), []);
  assert.ok(assess([{ ...fill, side: 'SLD', price: '99' }], sell, book).includes('LOCAL_ORDERS'));
});
