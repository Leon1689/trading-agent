import assert from 'node:assert/strict';
import test from 'node:test';
import { buildRebalanceInput } from '../src/features/positions/rebalance-input.ts';

const values = {
  currency: 'USD',
  cash: '1000.00',
  estimatedFeePerOrder: '1.00',
  minimumTradeValue: '0.00',
  asOf: '2026-12-06T16:00:00-05:00',
  inputSource: 'Explicit synthetic snapshot',
  assets: 'A,10,100.00,0.5\nB,0,50.00,0.5',
};
function form(patch = {}) {
  const data = new FormData();
  for (const [k, v] of Object.entries({ ...values, ...patch })) data.set(k, v);
  return data;
}

test('rebalance form preserves money precision, source/time and explicit zero positions without account defaults', () => {
  const input = buildRebalanceInput(form());
  assert.deepEqual(input.symbols, []);
  assert.equal(input.calculation.rebalance.positions[1].quantity, 0);
  assert.equal(input.calculation.rebalance.cash, '1000.00');
  assert.equal(input.calculation.rebalance.asOf, values.asOf);
  assert.equal(input.calculation.rebalance.inputSource, values.inputSource);
  assert.deepEqual(input.calculation.rebalance.targetWeights, { A: 0.5, B: 0.5 });
});

test('rebalance form refuses missing inputs, duplicate assets, implicit timezone and unsupported FX/quantities', () => {
  for (const key of Object.keys(values))
    assert.throws(() => buildRebalanceInput(form({ [key]: '' })));
  for (const patch of [
    { currency: 'HKD' },
    { asOf: '2026-12-06T16:00:00' },
    { cash: '-1' },
    { cash: '1.001' },
    { assets: 'A,1,100,50' },
    { assets: 'A,1.5,100,0.5' },
    { assets: 'A,-1,100,0.5' },
    { assets: 'A,1,100,0.5\nA,2,100,0.5' },
    { assets: 'A,1,100,0.5,USD' },
    { assets: 'A,1,100,0x1' },
    { assets: 'A,1,100,Infinity' },
  ])
    assert.throws(() => buildRebalanceInput(form(patch)));
});
