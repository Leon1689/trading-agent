import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWheel } from '../quant.js';
import { TASK_INPUT_SCHEMAS } from '../../contracts/src/trading-tasks.ts';

const asOf = '2026-12-09T00:00:00Z';
const input = {
  strategy: 'CC',
  symbol: 'AAA',
  currency: 'USD',
  position: { shares: '100', nominalCost: '10000', netPremium: '100', confirmed: true },
  existingObligations: [],
  stockReservations: [],
  estimatedFees: '1.25',
  candidates: [
    {
      id: 'new',
      strategy: 'CC',
      symbol: 'AAA',
      currency: 'USD',
      contracts: 1,
      multiplier: 100,
      strike: '100',
      standardDeliverableVerified: true,
    },
  ],
  dataQuality: {
    fresh: true,
    reconciled: true,
    complete: true,
    asOf,
    checkedAt: '2026-12-09T00:01:00Z',
    maxAgeMs: 60000,
  },
  riskChecks: {
    willingToTakeAssignment: true,
    batchPolicyConfirmed: true,
    liquidity: 'PASS',
    eventRisk: 'PASS',
    concentration: 'PASS',
  },
};

test('Wheel TTL has an inclusive exact boundary, preserves source offsets and blocks the first expired millisecond', () => {
  const valid = analyzeWheel(input);
  assert.equal(valid.decision, 'ALLOW');
  assert.deepEqual(valid.freshness, {
    asOf,
    checkedAt: input.dataQuality.checkedAt,
    maxAgeMs: 60000,
    ageMs: 60000,
    status: 'PASS',
  });
  const expired = analyzeWheel({
    ...input,
    dataQuality: { ...input.dataQuality, checkedAt: '2026-12-09T00:01:00.001Z' },
  });
  assert.equal(expired.decision, 'BLOCK');
  assert.equal(expired.checks.data_fresh, 'FAIL');
  const offset = analyzeWheel({
    ...input,
    dataQuality: { ...input.dataQuality, asOf: '2026-12-09T08:00:00+08:00' },
  });
  assert.equal(offset.freshness.ageMs, 60000);
  assert.equal(offset.freshness.asOf, '2026-12-09T08:00:00+08:00');
});

test('legacy freshness flag, absent policy, missing clock and future observations remain unknown', () => {
  for (const patch of [
    { asOf: undefined },
    { maxAgeMs: undefined },
    { checkedAt: undefined },
    { asOf: '2026-12-09T00:01:01Z' },
    { fresh: false },
  ]) {
    const result = analyzeWheel({ ...input, dataQuality: { ...input.dataQuality, ...patch } });
    assert.equal(result.decision, 'MANUAL_REVIEW');
    assert.equal(result.checks.data_fresh, 'UNKNOWN');
  }
});

test('CC fees remain unknown when omitted, explicit zero is valid, and never alter personal N/P/Q', () => {
  const unknown = analyzeWheel({ ...input, estimatedFees: undefined });
  assert.equal(unknown.decision, 'MANUAL_REVIEW');
  assert.equal(unknown.checks.estimated_fees, 'UNKNOWN');
  const zero = analyzeWheel({ ...input, estimatedFees: '0' });
  assert.equal(zero.decision, 'ALLOW');
  assert.equal(zero.cashCoverage.fees, '0');
  assert.deepEqual(unknown.position, zero.position);
  assert.equal(zero.position.actualCostPerShare, '99');
});

test('known rule failures and unknown evidence are reported together, with no execution authority', () => {
  const result = analyzeWheel({
    ...input,
    estimatedFees: undefined,
    candidates: [{ ...input.candidates[0], strike: '98' }],
    dataQuality: { ...input.dataQuality, maxAgeMs: 1 },
  });
  assert.equal(result.decision, 'BLOCK');
  assert.ok(result.blockingReasons.length >= 2);
  assert.ok(result.reviewReasons.some((x) => x.includes('fees')));
  assert.equal(result.orderSubmissionEnabled, false);
  assert.equal(result.requiresHumanApproval, true);
});

test('model task input cannot set the evaluation clock or fabricate a nonpositive TTL', () => {
  for (const quality of [
    { ...input.dataQuality },
    { asOf, maxAgeMs: 0 },
    { asOf: '2026-12-09T00:00:00', maxAgeMs: 60000 },
  ]) {
    assert.equal(
      TASK_INPUT_SCHEMAS.assess_position.safeParse({
        symbol: 'AAA',
        wheel: { currency: 'USD', dataQuality: quality },
      }).success,
      false,
    );
  }
});

test('calculation evidence retains exact proposed and existing scenario identities without inventing absent lists', () => {
  const known = analyzeWheel(input);
  assert.deepEqual(known.scenario, {
    candidates: input.candidates,
    existingObligations: [],
    stockReservations: [],
  });
  const missing = analyzeWheel({
    ...input,
    existingObligations: undefined,
    stockReservations: undefined,
  });
  assert.equal(missing.scenario.existingObligations, null);
  assert.equal(missing.scenario.stockReservations, null);
  assert.equal(missing.decision, 'MANUAL_REVIEW');
});
