import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
const contract = (id, symbol = 'TEST') => ({
  id,
  symbol,
  strategy: 'CSP',
  currency: 'USD',
  contracts: 1,
  multiplier: 100,
  strike: '100',
  standardDeliverableVerified: true,
});
const evidence = () => ({
  currency: 'USD',
  cash: { amount: '20000', basis: 'GROSS_SETTLED', confirmed: true },
  cashBuffer: '1000',
  estimatedFees: '0',
  candidates: [contract('new')],
  existingObligations: [contract('old', 'OTHER')],
  dataQuality: { fresh: true, reconciled: true, complete: true },
  riskChecks: {
    willingToTakeAssignment: true,
    liquidity: 'PASS',
    eventRisk: 'PASS',
    concentration: 'PASS',
  },
});
const analyze = (patch = {}) =>
  analyzeWheel({ strategy: 'CSP', symbol: 'TEST', ...evidence(), ...patch });
function tasks(extra = {}) {
  return createTradingTasks({
    now: () => 1796515200000,
    createId: () => 'cash-coverage-test',
    calculations: { wheel: analyzeWheel },
    ...extra,
  });
}

test('CSP task explains the 20000 cash plus 20000 obligations and 1000 buffer shortfall without submitting', async () => {
  const result = await tasks().suggest_csp(
    { symbol: 'TEST', wheel: evidence() },
    { allowedScopes: ['compute'] },
  );
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  const analysis = result.data.analysis;
  assert.equal(analysis.decision, 'BLOCK');
  const cash = analysis.cashCoverage;
  assert.equal(cash.currency, 'USD');
  assert.equal(cash.existingAssignmentDemand, '10000');
  assert.equal(cash.proposedAssignmentDemand, '10000');
  assert.equal(cash.assignmentDemand, '20000');
  assert.equal(cash.requiredCash, '21000');
  assert.equal(cash.remaining, '-1000');
  assert.equal(cash.shortfall, '1000');
  assert.deepEqual(
    cash.obligations.map((row) => [row.id, row.source, row.symbol, row.assignmentDemand]),
    [
      ['old', 'EXISTING', 'OTHER', '10000'],
      ['new', 'PROPOSED', 'TEST', '10000'],
    ],
  );
  assert.equal(analysis.orderSubmissionEnabled, false);
  assert.equal(analysis.requiresHumanApproval, true);
});
test('CSP cash uses exact decimals, all puts across symbols and verified non-100 multipliers', () => {
  const output = analyze({
    cash: { amount: '21000.2', basis: 'GROSS_SETTLED', confirmed: true },
    estimatedFees: '0.100001',
  });
  assert.equal(output.cashCoverage.requiredCash, '21000.100001');
  assert.equal(output.cashCoverage.remaining, '0.099999');
  assert.equal(output.cashCoverage.shortfall, '0');
  const smaller = analyze({ candidates: [{ ...contract('new'), multiplier: 10, contracts: 2 }] });
  assert.equal(smaller.cashCoverage.proposedAssignmentDemand, '2000');
  assert.equal(smaller.cashCoverage.requiredCash, '13000');
  assert.equal(smaller.cashCoverage.remaining, '7000');
});
test('CSP incomplete lists, currencies, multipliers and deliverables stay unknown instead of zero coverage', () => {
  for (const patch of [
    { existingObligations: undefined },
    { cashBuffer: undefined },
    { estimatedFees: undefined },
    { existingObligations: [{ ...contract('old', 'OTHER'), currency: 'HKD' }] },
    { existingObligations: [{ ...contract('old', 'OTHER'), multiplier: undefined }] },
    { existingObligations: [{ ...contract('old', 'OTHER'), standardDeliverableVerified: false }] },
    { candidates: [{ ...contract('new'), standardDeliverableVerified: false }] },
  ]) {
    const output = analyze(patch);
    assert.equal(output.decision, 'MANUAL_REVIEW');
    assert.equal(output.cashCoverage.remaining, null);
    assert.equal(output.cashCoverage.shortfall, null);
    assert.equal(output.checks.csp_cash_coverage, 'UNKNOWN');
    assert.ok(output.reviewReasons.length);
  }
  const unknown = analyze({ existingObligations: undefined }).cashCoverage;
  assert.equal(unknown.existingAssignmentDemand, null);
  assert.equal(unknown.proposedAssignmentDemand, '10000');
  const fx = analyze({
    existingObligations: [{ ...contract('old'), currency: 'HKD' }],
  }).cashCoverage;
  assert.equal(fx.obligations[0].currency, 'HKD');
  assert.equal(fx.obligations[0].assignmentDemand, null);
});
test('available or unconfirmed cash is not deducted again, and expected premiums never fill a deficit', () => {
  for (const cash of [
    { amount: '10000', basis: 'AVAILABLE', confirmed: true },
    { amount: '30000', basis: 'GROSS_SETTLED', confirmed: false },
  ]) {
    const output = analyze({ cash });
    assert.equal(output.decision, 'MANUAL_REVIEW');
    assert.equal(output.cashCoverage.remaining, null);
    assert.equal(output.cashCoverage.shortfall, null);
  }
  const output = analyze({ candidates: [{ ...contract('new'), expectedPremium: '1000000' }] });
  assert.equal(output.cashCoverage.cash, '20000');
  assert.equal(output.cashCoverage.shortfall, '1000');
});
test('CSP identical obligations count once and conflicting or cross-collection identifiers fail', () => {
  const row = contract('old', 'OTHER');
  assert.equal(
    analyze({ existingObligations: [row, { ...row }] }).cashCoverage.existingAssignmentDemand,
    '10000',
  );
  assert.throws(() => analyze({ existingObligations: [row, { ...row, contracts: 2 }] }), {
    code: 'DUPLICATE_CONFLICT',
  });
  assert.throws(() => analyze({ existingObligations: [contract('new')] }), {
    code: 'DUPLICATE_CONFLICT',
  });
});
