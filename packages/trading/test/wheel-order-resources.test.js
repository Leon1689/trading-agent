import assert from 'node:assert/strict';
import test from 'node:test';
import {
  wheelOrderResources,
  requireWheelOrderResourceLinks,
} from '../../domain/src/wheel-order-resources.ts';
const at = '2026-12-10T00:00:00.000Z';
function order(id, fields = {}, extra = {}) {
  return {
    id,
    revision: 2,
    clientOrderId: `client-${id}`,
    status: 'ACKNOWLEDGED',
    updatedAt: at,
    fields: {
      accountId: 'DU1',
      symbol: 'AAA',
      currency: 'USD',
      assetClass: 'OPTION',
      side: 'SELL',
      positionEffect: 'OPEN',
      quantity: 1,
      right: 'CALL',
      multiplier: 100,
      strike: '110',
      ...fields,
    },
    ...extra,
  };
}
const candidate = order('new', {}, { status: 'PREVIEWED' });
function obligation(id, values = {}) {
  return {
    id,
    strategy: 'CC',
    symbol: 'AAA',
    currency: 'USD',
    contracts: 1,
    multiplier: 100,
    strike: '110',
    standardDeliverableVerified: true,
    ...values,
  };
}
function link(id, resourceId = 'held', orderRevision = 2) {
  return { orderId: id, orderRevision, resourceId };
}
function check(rows, evidence, links, next = candidate) {
  return requireWheelOrderResourceLinks(wheelOrderResources(next, rows), evidence, links);
}
const bad = { code: 'WHEEL_ORDER_RESOURCES' };
test('active CC orders must be linked and aggregated once, with exact quantity and identity', () => {
  const rows = [candidate, order('a'), order('b')];
  const evidence = { existingObligations: [obligation('held', { contracts: 2 })] };
  assert.throws(() => check(rows, evidence, []), bad);
  assert.throws(() => check(rows, evidence, [link('a')]), bad);
  assert.doesNotThrow(() => check(rows, evidence, [link('a'), link('b')]));
  assert.throws(
    () => check(rows, { existingObligations: [obligation('held')] }, [link('a'), link('b')]),
    bad,
  );
  for (const links of [
    [link('a'), link('a')],
    [link('a'), link('b', 'held', 1)],
    [link('a'), link('missing')],
  ])
    assert.throws(() => check(rows, evidence, links), bad);
  for (const change of [
    { symbol: 'BBB' },
    { currency: 'HKD' },
    { strategy: 'CSP' },
    { multiplier: 10 },
    { strike: '111' },
    { standardDeliverableVerified: false },
  ])
    assert.throws(
      () => check([order('a')], { existingObligations: [obligation('held', change)] }, [link('a')]),
      bad,
    );
});
test('CC covers working stock sales; partial fills require a fresh base and reserve only remaining shares', () => {
  const stock = order(
    'sell',
    { assetClass: 'STOCK', quantity: 100 },
    {
      receipt: {
        status: 'Submitted',
        snapshot: true,
        filledQuantity: '40',
        remainingQuantity: '60',
      },
    },
  );
  const resources = wheelOrderResources(candidate, [stock]);
  assert.equal(resources.items[0].quantity, 60);
  assert.equal(resources.recheckAfter, at);
  const evidence = {
    stockReservations: [{ id: 'held', symbol: 'AAA', shares: '60' }],
    dataQuality: { asOf: at },
  };
  assert.doesNotThrow(() => check([stock], evidence, [link('sell')]));
  assert.throws(
    () =>
      check([stock], { ...evidence, dataQuality: { asOf: '2026-12-09T23:59:59Z' } }, [
        link('sell'),
      ]),
    bad,
  );
  assert.throws(
    () =>
      check(
        [stock],
        { ...evidence, stockReservations: [{ id: 'held', symbol: 'AAA', shares: '59.999999' }] },
        [link('sell')],
      ),
    bad,
  );
  const pending = { ...stock, status: 'CANCEL_PENDING' };
  assert.equal(wheelOrderResources(candidate, [pending]).items[0].quantity, 60);
  assert.equal(
    wheelOrderResources(candidate, [
      { ...stock, receipt: { ...stock.receipt, remainingQuantity: '59' } },
    ]).unresolved,
    true,
  );
});
test('partial short option fills retain both filled and working obligations, without counting twice', () => {
  const partial = order(
    'a',
    { quantity: 2 },
    {
      receipt: { status: 'Submitted', snapshot: true, filledQuantity: '1', remainingQuantity: '1' },
    },
  );
  const resources = wheelOrderResources(candidate, [partial]);
  assert.equal(resources.items[0].quantity, 2);
  assert.doesNotThrow(() =>
    check(
      [partial],
      { existingObligations: [obligation('held', { contracts: 2 })], dataQuality: { asOf: at } },
      [link('a')],
    ),
  );
  assert.throws(
    () =>
      check([partial], { existingObligations: [obligation('held')], dataQuality: { asOf: at } }, [
        link('a'),
      ]),
    bad,
  );
});
test('terminal observations require refreshed base evidence, and cannot remain linked as working orders', () => {
  for (const status of ['Filled', 'Cancelled', 'Expired', 'Rejected']) {
    const done = order(
      'a',
      {},
      {
        receipt: {
          status,
          snapshot: true,
          filledQuantity: status === 'Filled' ? '1' : '0',
          remainingQuantity: '0',
        },
      },
    );
    const resources = wheelOrderResources(candidate, [done]);
    assert.equal(resources.items.length, 0);
    assert.equal(resources.recheckAfter, at);
    assert.throws(() => check([done], {}, []), bad);
    assert.doesNotThrow(() => check([done], { dataQuality: { asOf: at } }, []));
    assert.throws(() => check([done], { dataQuality: { asOf: at } }, [link('a')]), bad);
    assert.equal(
      wheelOrderResources(candidate, [{ ...done, updatedAt: undefined }]).unresolved,
      true,
    );
  }
});
test('CSP links all account short puts, never funds itself with future receipts and blocks unmodelled active cash spends', () => {
  const put = order('new', { right: 'PUT' });
  const other = order('other', { right: 'PUT', symbol: 'BBB', strike: '90', quantity: 2 });
  assert.equal(wheelOrderResources(put, [other]).items.length, 1);
  const evidence = {
    existingObligations: [
      obligation('held', { strategy: 'CSP', symbol: 'BBB', strike: '90', contracts: 2 }),
    ],
  };
  assert.doesNotThrow(() => check([other], evidence, [link('other')], put));
  assert.equal(
    wheelOrderResources(put, [order('buy', { assetClass: 'STOCK', side: 'BUY' })]).unresolved,
    true,
  );
  assert.throws(() => check([order('buy', { side: 'BUY' })], evidence, [], put), bad);
  assert.equal(
    wheelOrderResources(put, [order('future', { assetClass: 'STOCK' })]).items.length,
    0,
  );
});
test('unsubmitted drafts and irrelevant CC symbols do not consume resources; account and record conflicts reject', () => {
  assert.equal(
    wheelOrderResources(candidate, [
      order('draft', {}, { status: 'PREVIEWED' }),
      order('else', { symbol: 'BBB' }),
    ]).items.length,
    0,
  );
  for (const rows of [[order('x'), order('x')], [order('x', { accountId: 'DU2' })]])
    assert.throws(() => wheelOrderResources(candidate, rows), {
      code: 'ACCOUNT_RESOURCE_IDENTITY',
    });
  assert.equal(
    wheelOrderResources(candidate, [order('unknown', { multiplier: undefined })]).unresolved,
    true,
  );
  assert.equal(
    wheelOrderResources(candidate, [order('unknown-right', { right: undefined })]).unresolved,
    true,
  );
});

test('option fill observations cannot understate exposure through contradictory or fractional quantities', () => {
  for (const right of ['CALL', 'PUT']) {
    const next = order('new', { right });
    for (const [filledQuantity, remainingQuantity] of [
      ['2', '1'],
      ['1', '1'],
      ['0.5', '0.5'],
      ['0', '2'],
      ['0.1', '0.9'],
      ['1', null],
      [null, '1'],
      ['-1', '2'],
      ['invalid', '1'],
      ['0', '0'],
    ]) {
      const row = order(
        'a',
        { right },
        { receipt: { status: 'Submitted', snapshot: true, filledQuantity, remainingQuantity } },
      );
      const before = structuredClone(row);
      const resources = wheelOrderResources(next, [row]);
      assert.equal(resources.unresolved, true, `${right} ${filledQuantity}/${remainingQuantity}`);
      assert.throws(
        () =>
          requireWheelOrderResourceLinks(
            resources,
            {
              dataQuality: { asOf: at },
              existingObligations: [
                obligation('held', { strategy: right === 'CALL' ? 'CC' : 'CSP' }),
              ],
            },
            [link('a')],
          ),
        bad,
      );
      assert.deepEqual(row, before);
    }
  }
});

test('terminal labels and fresh timestamps cannot hide missing, excessive or nonzero remaining quantities', () => {
  for (const status of ['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected']) {
    for (const quantities of [
      { filledQuantity: '2', remainingQuantity: '0' },
      { filledQuantity: '0', remainingQuantity: '1' },
      { filledQuantity: null, remainingQuantity: '0' },
      { filledQuantity: '0', remainingQuantity: null },
      { filledQuantity: '0.5', remainingQuantity: '0' },
    ]) {
      const row = order('a', {}, { receipt: { status, snapshot: true, ...quantities } });
      const resources = wheelOrderResources(candidate, [row]);
      assert.equal(resources.unresolved, true, `${status}: ${JSON.stringify(quantities)}`);
      assert.throws(
        () => requireWheelOrderResourceLinks(resources, { dataQuality: { asOf: at } }, []),
        bad,
      );
    }
  }
  assert.equal(
    wheelOrderResources(candidate, [
      order(
        'a',
        {},
        {
          receipt: {
            status: 'Filled',
            snapshot: true,
            filledQuantity: '0',
            remainingQuantity: '0',
          },
        },
      ),
    ]).unresolved,
    true,
  );
});

test('valid partial options and cancelled remainders preserve conservative existing resource rules', () => {
  const partial = order(
    'a',
    { quantity: 2 },
    {
      receipt: { status: 'Submitted', snapshot: true, filledQuantity: '1', remainingQuantity: '1' },
    },
  );
  const resources = wheelOrderResources(candidate, [partial]);
  assert.equal(resources.unresolved, false);
  assert.equal(resources.items[0].quantity, 2);
  for (const status of ['Cancelled', 'Canceled', 'Expired']) {
    const cancelled = {
      ...partial,
      receipt: { ...partial.receipt, status, remainingQuantity: '0' },
    };
    const result = wheelOrderResources(candidate, [cancelled]);
    assert.equal(result.unresolved, false);
    assert.equal(result.recheckAfter, at);
    assert.throws(() => requireWheelOrderResourceLinks(result, {}, []), bad);
  }
  assert.equal(
    wheelOrderResources(candidate, [order('a', {}, { receipt: { status: 'Submitted' } })]).items[0]
      .quantity,
    1,
    'acknowledgement without quantity claims retains full order reservation',
  );
  assert.equal(
    wheelOrderResources(candidate, [
      order('a', {}, { receipt: { status: 'Submitted', snapshot: false, filledQuantity: '2' } }),
    ]).unresolved,
    true,
    'even a non-snapshot observation cannot claim more fills than the original order',
  );
});

test('stock observations use exact six-decimal quantities rather than floating tolerance', () => {
  const row = order(
    'sell',
    { assetClass: 'STOCK', quantity: 0.3 },
    {
      receipt: {
        status: 'Submitted',
        snapshot: true,
        filledQuantity: '0.1',
        remainingQuantity: '0.2',
      },
    },
  );
  const resources = wheelOrderResources(candidate, [row]);
  assert.equal(resources.unresolved, false);
  assert.equal(resources.items[0].quantity, 0.2);
  assert.equal(
    wheelOrderResources(candidate, [
      { ...row, receipt: { ...row.receipt, remainingQuantity: '0.200001' } },
    ]).unresolved,
    true,
  );
});

test('a conflicting cancellation cannot remove collateral, including fractional stock observations', () => {
  for (const [fields, remaining] of [
    [{ assetClass: 'OPTION', quantity: 1 }, 1],
    [{ assetClass: 'STOCK', quantity: 0.3 }, 0.3],
  ]) {
    const receipt = {
      status: 'Cancelled',
      snapshot: true,
      filledQuantity: 0,
      remainingQuantity: 0,
    };
    const was = order('held', fields, { receipt });
    for (const extra of [
      { remaining },
      { order_ref: 'other' },
      { filled: remaining },
      { order_status: 'Submitted' },
    ]) {
      assert.equal(
        wheelOrderResources(candidate, [{ ...was, receipt: { ...receipt, ...extra } }]).unresolved,
        true,
        JSON.stringify(extra),
      );
    }
    assert.equal(wheelOrderResources(candidate, [was]).unresolved, false);
  }
});
