import assert from 'node:assert/strict';
import test from 'node:test';
import { ibkrExecutionConfig } from '../../application/src/deployment-config.ts';
import {
  fxLimit,
  fxInstrument,
  fxFixture,
  setupFx,
  conversionConfig,
  endpoints as e,
} from './paper-conversion-fixture.js';
import { IbkrPaperGateway } from '../../infrastructure/src/ibkr-paper-gateway.ts';
const body = {
  acctId: 'DU1',
  cOID: 'isolated',
  conid: 12087792,
  ticker: 'EUR.USD',
  orderType: 'MKT',
  side: 'BUY',
  tif: 'DAY',
  isCcyConv: true,
  fxQty: 100,
};
test('FX remains opt-in with finite USD limits, distinct approved targets and a separate DU account', async () => {
  const config = conversionConfig().execution.ibkr;
  const original = { ...config };
  delete original.conversionLimits;
  assert.deepEqual(ibkrExecutionConfig(original), original);
  for (const limits of [
    [fxLimit, fxLimit],
    true,
    [{}],
    ...[
      { accountId: 'U1' },
      { accountId: 'DU9' },
      { targets: [] },
      { targets: ['EUR', 'EUR'] },
      { targets: ['USD'] },
      { source: 'JPY' },
      { feeReserveMinor: '200000' },
      { keepCashMinor: 3 },
      { maxDailyDebitMinor: '1.25' },
      { automatic: true },
    ].map((q) => [{ ...fxLimit, ...q }]),
  ]) {
    assert.throws(() => ibkrExecutionConfig({ ...config, conversionLimits: limits }), {
      code: 'INVALID_CONFIG',
    });
  }
  const g = new IbkrPaperGateway(original, { fetchImpl: async () => assert.fail('No contact') });
  for (const [path, query] of [[e.pairs, { currency: 'EUR' }], [e.ledger], [e.summary]])
    await assert.rejects(g.request('GET', path, { query }), { code: 'IBKR_ENDPOINT_DENIED' });
  await assert.rejects(g.request('POST', e.submit, { body: { orders: [body] }, guard: () => {} }), {
    code: 'IBKR_ENDPOINT_DENIED',
  });
});
test('the transport refuses an unrestricted market payload, wrong account, target, size, extra field or missing final guard', async () => {
  const { state, gateway: g } = fxFixture(Date.now);
  assert(Object.isFrozen(g.config.conversionLimits[0].targets));
  const guard = () => assert.fail('No permitted writes');
  for (const patch of [
    { qty: 1 },
    { fxQTY: 10 },
    { quantity: 9 },
    { outsideRTH: false },
    { orderType: 'LIMIT' },
    { ticker: 'USD.EUR' },
    { ticker: 'NZD.USD' },
    { tif: 'GTC' },
    { acctId: 'DU2' },
    { side: 'SELL' },
    { isCcyConv: false },
    { fxQty: 0 },
    { fxQty: 1.002 },
    { fxQty: 2000 },
    { fxQty: '100' },
  ]) {
    await assert.rejects(
      g.request('POST', e.submit, { body: { orders: [{ ...body, ...patch }] }, guard }),
      { code: 'IBKR_ENDPOINT_DENIED' },
    );
  }
  for (const v of [{ orders: [body], price: 1 }, { orders: [body, body] }, { orders: [] }])
    await assert.rejects(g.request('POST', e.submit, { body: v, guard }));
  await assert.rejects(g.request('POST', e.submit, { body: { orders: [body] } }));
  for (const [path, query] of [
    ['/portfolio/DU2/ledger'],
    ['/portfolio/DU2/summary'],
    [e.pairs, { currency: 'AUD' }],
    [e.pairs, { currency: 'EUR', id: 'DU2' }],
    [e.ledger, { id: 'DU2' }],
  ])
    await assert.rejects(g.request('GET', path, { query }));
  assert.equal(state.calls.length, 0);
});
test('pair identity, ledger and summary sources must agree before requesting a quote or sending a market conversion', async (t) => {
  for (const [patch, code] of [
    [(r) => (r[e.accounts][0].id = 'DU2'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.accounts][0].currency = 'EUR'), 'CONVERSION_ACCOUNT'],
    [(r) => r[e.pairs].EUR.push(r[e.pairs].EUR[0]), 'CONVERSION_PAIR'],
    [(r) => (r[e.ledger].USD.currency = 'EUR'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.ledger].USD.exchangerate = '1.02'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.ledger].USD.acctcode = 'DU2'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.summary].accountcode.value = 'DU2'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.summary].availablefunds.isNull = true), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.summary].availablefunds.currency = 'CAD'), 'CONVERSION_ACCOUNT'],
    [(r) => (r[e.positions][0].acctId = 'DU2'), 'CONVERSION_HOLDINGS'],
    [(r) => (r[e.positions][0].assetClass = 'OPT'), 'CONVERSION_HOLDINGS'],
    [(r) => (r[e.positions] = Array(100).fill(r[e.positions][0])), 'CONVERSION_HOLDINGS'],
    [(r) => (r[e.book].snapshot = false), 'CONVERSION_BOOK'],
  ]) {
    const f = setupFx(t);
    f.state.patch = patch;
    await assert.rejects(f.review(), { code });
    assert.equal(
      f.state.calls.some((x) => x.path === e.estimate || x.path === e.quote),
      false,
    );
  }
});
test('quotes require fresh subscribed bid and ask, a matching contract, and an explicit USD commission', async (t) => {
  for (const [patch, code] of [
    [(r) => (r[e.quote][0].conid = 1001), 'CONVERSION_QUOTE'],
    [(r) => (r[e.quote][0]._updated += 10000), 'CONVERSION_STALE'],
    [(r) => (r[e.quote][0]._updated -= 30000), 'CONVERSION_STALE'],
    [(r) => (r[e.quote][0]['84'] = '1.27'), 'CONVERSION_QUOTE'],
    [(r) => (r[e.quote][0]['86'] = '0'), 'CONVERSION_QUOTE'],
    [(r) => (r[e.quote][0]['6509'] = 'ZpB'), 'CONVERSION_QUOTE'],
    [(r) => (r[e.estimate].error = 'Not permitted'), 'CONVERSION_FEE'],
    [(r) => (r[e.estimate].amount.commission = '2 EUR'), 'CONVERSION_FEE'],
    [(r) => (r[e.estimate].amount.commission = '2.50001 USD'), 'CONVERSION_FEE'],
  ]) {
    const f = setupFx(t);
    f.state.patch = patch;
    await assert.rejects(f.review(), { code });
    assert.equal(f.state.actions.length, 0);
  }
});
test('a preflight snapshot only warms up once and the exact same pair and quantity are used for estimates and submission', async (t) => {
  const f = setupFx(t);
  let quotes = 0;
  f.state.patch = (r, q) => {
    if (q.path === e.quote && quotes++ === 0) r[q.path] = [{ conid: 12087792 }];
  };
  const card = await f.review({ debitMinor: '8123' });
  assert.equal(card.basis.estimatedCreditMinor, '6498');
  await f.confirm(card);
  const probes = f.state.calls.filter((q) => q.path === e.estimate);
  assert.equal(quotes, 3);
  assert.equal(probes.length, 2);
  const ids = new Set();
  for (const p of [...probes, ...f.state.actions]) {
    const row = p.body.orders[0];
    ids.add(row.cOID);
    assert.deepEqual(row, { ...body, cOID: row.cOID, fxQty: 81.23 });
  }
  assert.equal(ids.size, 3);
  assert.deepEqual(
    f.state.calls.filter((q) => q.path === e.pairs).map((q) => q.query.currency),
    ['EUR', 'EUR'],
  );
});
test('dispatch is checked at the final transport handoff for submission, reply and cancellation', async () => {
  const { gateway, state } = fxFixture(Date.now);
  const signal = new AbortController().signal;
  let n = 0;
  const stop = () => {
    n += 1;
    throw Error('no permission');
  };
  const g = gateway.conversion;
  await assert.rejects(g.submit(fxInstrument, 'test', signal, stop), /no permission/);
  await assert.rejects(g.reply(fxInstrument, 'warning', true, signal, stop), /no permission/);
  await assert.rejects(g.cancel(fxInstrument, '191', signal, stop), /no permission/);
  await assert.rejects(g.cancel(fxInstrument, '-1', signal, stop));
  assert.equal(n, 3);
  assert.equal(state.actions.length, 0);
});

test('FX preflight refuses an apparently closed stock order when another field still shows a working order', async (t) => {
  for (const patch of [
    { order_status: 'Submitted' },
    { filled: '0.25' },
    { remainingQuantity: '1' },
    { accountCode: 'DU2' },
    { conidex: 222 },
  ]) {
    const f = setupFx(t);
    f.state.patch = (r) =>
      r[e.book].orders.push({
        orderId: 155,
        account: 'DU1',
        status: 'Cancelled',
        conid: 111,
        totalSize: '3',
        remainingQuantity: '0',
        filledQuantity: '0',
        ...patch,
      });
    await assert.rejects(f.review());
    assert.ok(f.state.calls.every((x) => x.method === 'GET'));
  }
});

test('FX reconciliation checks secondary references, amounts and instrument fields without mixing the debit and credit units', async (t) => {
  const f = setupFx(t);
  await f.confirm(await f.review());
  for (const patch of [
    { order_id: '192' },
    { orderRef: 'other' },
    { clientOrderId: 'other' },
    { conidEx: '111' },
    { sec_type: 'STK' },
    { filled: 1 },
    { remaining: 0 },
    { total_size: 100 },
    { order_status: 'Cancelled' },
  ]) {
    f.state.observed = patch;
    await assert.rejects(f.reconcile(), undefined, JSON.stringify(patch));
    assert.equal(f.status().latest.stage, 'ACKNOWLEDGED');
  }
  f.state.observed = {
    status: 'PartiallyFilled',
    filledQuantity: '12.5000000001',
    remainingQuantity: '67.4999999999',
    filled: '12.5000000001',
    remaining: '67.4999999999',
    total_size: '80.00',
    fxQty: 100,
  };
  assert.equal((await f.reconcile()).latest.stage, 'PARTIAL');
  assert.equal(f.state.actions.length, 1);
});
