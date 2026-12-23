import assert from 'node:assert/strict';
import test from 'node:test';
import { executionTemplate, orderFileClue } from '../src/features/inbox/paper-order-file.ts';
import { statementCSV } from './ibkr-statement-fixture.js';
const original = {
  mode: 'IBKR_PAPER',
  synthetic: false,
  clientOrderId: 'local-original',
  brokerOrderId: '901',
  budgetSubmittedAt: '2026-11-02T00:45:00.000Z',
  fields: {
    accountId: 'DU1',
    symbol: 'TEST',
    assetClass: 'STOCK',
    side: 'BUY',
    positionEffect: 'OPEN',
    quantity: 1,
    type: 'LIMIT',
    limitPrice: '10.25',
    currency: 'USD',
    timeInForce: 'DAY',
    session: 'REGULAR',
    conid: 1001,
  },
};
const clue = (csv, order = original, account = 'DU1') =>
  orderFileClue(csv, order, account, '2026-12-23');
const base =
  'DU1,2026-11-02,STK,USD,TEST,1001,BUY,0.3,10.25,-0.0101,USD,local-original,abc.002.11.01';
const second = base.replace('0.3', '0.7').replace('.11.01', '.12.01').replace('10.25', '10.2499');
const file = (...items) => [executionTemplate, ...items].join('\r\n');
test('a daily activity statement never proves the origin or absence of a fill', () => {
  const day = statementCSV();
  const trades =
    'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Quantity\nTrades,Data,Order,Stocks,USD,TEST,1';
  assert.deepEqual(clue(day), { kind: 'NO_TRADES', date: '2026-11-02' });
  assert.equal(clue(day + trades).kind, 'UNLINKED');
  assert.equal(clue(day + trades.replace('TEST,1', 'TEST,-1')).kind, 'NO_MATCH');
  for (const bad of [
    day + trades.replace('TEST,1', 'TEST,0'),
    day + trades.replace('USD', 'EUR'),
    day + day,
    day.replace('DU1', 'DU2'),
    day.replace('November', 'August'),
    day.replace('2026', '2027'),
  ])
    assert.throws(() => clue(bad));
});
test('partial fills and signed fees sum exactly under the same reference without returning identifiers', () => {
  const result = clue(file(base, second));
  assert.deepEqual(result, {
    kind: 'REFERENCE',
    date: '2026-11-02',
    count: 2,
    shares: '1',
    commission: '-0.0202',
  });
  assert.equal(clue(file(base.replace('local-original', 'unrelated'))).kind, 'NO_MATCH');
  const sell = {
    ...original,
    fields: { ...original.fields, side: 'SELL', positionEffect: 'CLOSE' },
  };
  assert.equal(clue(file(base.replace('BUY,0.3', 'SELL,-0.3')), sell).shares, '0.3');
  assert.throws(() =>
    clue(file(base.replace('BUY,0.3', 'SELL,-0.3').replace('10.25', '10.24')), sell),
  );
});
test('ambiguous daily references, quantities, ids, currency, account, dates and price cannot corroborate the original', () => {
  for (const patch of [
    { mode: 'LIVE' },
    { synthetic: true },
    { clientOrderId: '' },
    { brokerOrderId: null },
  ])
    assert.throws(() => clue(file(base), { ...original, ...patch }));
  assert.throws(() => clue(file(base), original, 'DU2'));
  for (const bad of [
    file(base, base),
    file(base, base.replace('.11.01', '.11.02')),
    file(base, second.replace('11-02', '11-03')),
    file(base, second.replace('0.7', '0.700001')),
    file(base).replace('TradePrice', 'Currency'),
    file(base.replace('local-original', '')),
    file(base.replace('10.25', '10.2500000001')),
    file(base.replace('BUY', 'SELL')),
    file(base.replace('DU1', 'DU2')),
    file(base.replace('1001', '1002')),
    file(base.replace('USD', 'CAD')),
    file(base.replace('0.3', '-0.3')),
    file(base.replace('-0.0101', 'N/A')),
    file(base.replace('TEST', 'OTHER')),
    file(base.replace('2026-11-02', '2026-06-02')),
    file(base.replace('2026-11-02', '2026-12-24')),
  ])
    assert.throws(() => clue(bad));
});
