import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWheel } from '../quant.js';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

const put = (id, symbol, strike) => ({
  id,
  strategy: 'CSP',
  symbol,
  currency: 'USD',
  contracts: 1,
  multiplier: 100,
  strike,
  standardDeliverableVerified: true,
});
const scenario = {
  strategy: 'CSP',
  symbol: 'AAA',
  currency: 'USD',
  candidates: [put('new', 'AAA', '90')],
  existingObligations: [put('old', 'BBB', '100')],
  cash: { amount: '20000', basis: 'GROSS_SETTLED', confirmed: true },
  cashBuffer: '999',
  estimatedFees: '1',
  dataQuality: {
    fresh: true,
    complete: true,
    reconciled: true,
    asOf: '2026-12-09T00:00:00Z',
    checkedAt: '2026-12-09T00:01:00Z',
    maxAgeMs: 120000,
  },
  riskChecks: {
    willingToTakeAssignment: true,
    liquidity: 'PASS',
    eventRisk: 'PASS',
    concentration: 'PASS',
  },
};
const reserve = (amount = '10000', obligationId = 'old', currency = 'USD') => ({
  obligationId,
  currency,
  amount,
});
const available = (amount = '10000', deductedReserves = [reserve()]) => ({
  ...scenario,
  cash: {
    amount,
    basis: 'AVAILABLE',
    confirmed: true,
    settledOnlyConfirmed: true,
    deductedReserves,
  },
});

test('gross and available settled cash reconcile to the same remaining balance without charging collateral twice', () => {
  const gross = analyzeWheel(scenario);
  const net = analyzeWheel(available());
  const partial = analyzeWheel(available('17000', [reserve('3000')]));
  for (const result of [gross, net, partial]) {
    assert.equal(result.decision, 'ALLOW');
    assert.equal(result.cashCoverage.requiredCash, '20000');
    assert.equal(result.cashCoverage.remaining, '0');
    assert.equal(result.cashCoverage.shortfall, '0');
    assert.equal(result.cashCoverage.buffer, '999');
    assert.equal(result.cashCoverage.fees, '1');
  }
  assert.equal(gross.cashCoverage.deductedExistingReserves, '0');
  assert.equal(net.cashCoverage.deductedExistingReserves, '10000');
  assert.equal(net.cashCoverage.requiredFromProvidedCash, '10000');
  assert.equal(partial.cashCoverage.requiredFromProvidedCash, '17000');
  assert.deepEqual(
    net.cashCoverage.obligations.map((r) => r.deductedReserve),
    ['10000', '0'],
  );
});

test('available cash never releases future collateral, fees or the buffer and preserves micro-unit precision', () => {
  const input = available('9999.999999');
  input.candidates = [{ ...input.candidates[0], expectedPremium: '999999' }];
  const result = analyzeWheel(input);
  assert.equal(result.decision, 'BLOCK');
  assert.equal(result.cashCoverage.shortfall, '0.000001');
  assert.equal(result.cashCoverage.remaining, '-0.000001');
  assert.equal(analyzeWheel({ ...available('20000', []) }).cashCoverage.remaining, '0');
});

test('reserve identity is idempotent and cannot credit another currency, unknown obligation, candidate or more than its liability', () => {
  assert.equal(
    analyzeWheel(available('10000', [reserve(), reserve()])).cashCoverage.deductedExistingReserves,
    '10000',
  );
  assert.throws(
    () => analyzeWheel(available('10000', [reserve(), reserve('1')])),
    (e) => e.code === 'DUPLICATE_CONFLICT',
  );
  for (const rows of [
    [reserve('10000', 'missing')],
    [reserve('10000', 'new')],
    [reserve('10000', 'old', 'HKD')],
    [reserve('10000.000001')],
  ]) {
    const result = analyzeWheel(available('10000', rows));
    assert.equal(result.decision, 'MANUAL_REVIEW');
    assert.equal(result.cashCoverage.deductedExistingReserves, null);
    assert.equal(result.cashCoverage.requiredFromProvidedCash, null);
    assert.equal(result.cashCoverage.remaining, null);
  }
});

test('missing settlement confirmation, reserve scope, source identity and deliverables remain unknown', () => {
  for (const change of [
    { cash: { ...available().cash, settledOnlyConfirmed: false } },
    { cash: { ...available().cash, deductedReserves: undefined } },
    { cash: { ...available().cash, deductedReserves: null } },
    { cash: { ...scenario.cash, deductedReserves: [reserve()] } },
    { existingObligations: undefined },
    {
      existingObligations: [
        { ...scenario.existingObligations[0], standardDeliverableVerified: false },
      ],
    },
    { existingObligations: [{ ...scenario.existingObligations[0], multiplier: null }] },
    { existingObligations: [{ ...scenario.existingObligations[0], strategy: 'CC' }] },
  ]) {
    const result = analyzeWheel({ ...available(), ...change });
    assert.equal(result.decision, 'MANUAL_REVIEW');
    assert.equal(result.cashCoverage.remaining, null);
  }
  for (const amount of ['-1', '1e4', '0.0000001', Infinity])
    assert.throws(() => analyzeWheel(available('10000', [reserve(amount)])));
  assert.throws(() =>
    analyzeWheel({ ...available(), cash: { ...available().cash, financingConfirmed: true } }),
  );
});

test('the ten-task CSP contract preserves explicit reserve evidence and never grants submission authority', async () => {
  const tasks = createTradingTasks({
    now: () => Date.parse(scenario.dataQuality.checkedAt),
    createId: () => 'reserve-task',
    calculations: { wheel: analyzeWheel },
  });
  const { strategy: _strategy, symbol, ...wheel } = structuredClone(available());
  delete wheel.dataQuality.checkedAt;
  const result = await tasks.suggest_csp({ symbol, wheel }, { allowedScopes: ['compute'] });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.analysis.cashCoverage.remaining, '0');
  assert.equal(result.data.analysis.cashCoverage.deductedExistingReserves, '10000');
  assert.equal(result.submitted, false);
});
