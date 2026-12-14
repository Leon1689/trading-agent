import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCompounding } from '../../domain/src/compounding.ts';
import {
  CompoundingInputSchema,
  CompoundingResultSchema,
} from '../../contracts/src/compounding.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

const scenario = {
  principal: 1000,
  annualRate: 0.1,
  years: 2,
  annualContribution: 100,
  contributionTiming: 'END_OF_YEAR',
  currency: 'USD',
};
const close = (actual, expected, tolerance = 1e-8) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${actual} != ${expected}`);

test('annual cash flows reconcile to independent compound annuity benchmarks for both timings', () => {
  const end = calculateCompounding(scenario);
  assert.equal(end.result, 1420);
  assert.equal(end.contributedCapital, 1200);
  assert.equal(end.totalContributions, 200);
  assert.equal(end.totalGrowth, 220);
  assert.deepEqual(
    end.series.map((row) => [row.openingBalance, row.contribution, row.growth, row.balance]),
    [
      [1000, 0, 0, 1000],
      [1000, 100, 100, 1200],
      [1200, 100, 120, 1420],
    ],
  );
  const start = calculateCompounding({ ...scenario, contributionTiming: 'START_OF_YEAR' });
  close(start.result, 1441);
  close(start.totalGrowth, 241);
  for (const annualRate of [-0.2, 0.02, 0.12]) {
    const years = 15;
    const power = (1 + annualRate) ** years;
    const annuity = 300 * ((power - 1) / annualRate);
    for (const contributionTiming of ['START_OF_YEAR', 'END_OF_YEAR']) {
      const value = calculateCompounding({
        ...scenario,
        principal: 5000,
        annualRate,
        years,
        annualContribution: 300,
        contributionTiming,
      });
      close(
        value.result,
        5000 * power + annuity * (contributionTiming === 'START_OF_YEAR' ? 1 + annualRate : 1),
      );
      close(
        value.series.reduce((total, row) => total + row.growth, 0),
        value.totalGrowth,
      );
      assert.equal(CompoundingResultSchema.safeParse(value).success, true);
    }
  }
});

test('zero duration/rate and total-loss rate preserve contribution timing and never add a phantom year', () => {
  for (const contributionTiming of ['START_OF_YEAR', 'END_OF_YEAR']) {
    const zero = calculateCompounding({ ...scenario, contributionTiming, years: 0 });
    assert.equal(zero.result, 1000);
    assert.equal(zero.totalGrowth, 0);
    assert.equal(zero.totalContributions, 0);
    assert.equal(zero.series.length, 1);
    assert.equal(
      calculateCompounding({ ...scenario, contributionTiming, annualRate: 0 }).result,
      1200,
    );
    assert.equal(
      calculateCompounding({ ...scenario, contributionTiming, annualRate: -1 }).result,
      contributionTiming === 'END_OF_YEAR' ? 100 : 0,
    );
  }
});

test('prior value is compared against independent recalculation and never substituted for the answer', () => {
  const corrected = calculateCompounding({ ...scenario, priorResult: 1400 });
  assert.equal(corrected.result, 1420);
  assert.equal(corrected.comparison.status, 'DIFFERENT');
  assert.equal(corrected.comparison.difference, 20);
  assert.match(corrected.comparison.reason, /不推断其错误原因/);
  const matched = calculateCompounding({ ...scenario, priorResult: 1420 + 1e-10 });
  assert.equal(matched.comparison.status, 'MATCH_WITHIN_TOLERANCE');
  assert.equal(calculateCompounding(scenario).comparison, null);
  assert.equal(
    calculateCompounding({ ...scenario, priorResult: 0 }).comparison.status,
    'DIFFERENT',
  );
});

test('legacy omitted assumptions are disclosed without inventing a currency or changing the old formula', () => {
  const value = calculateCompounding({ principal: 1000, annualRate: 0.1, years: 2 });
  close(value.result, 1210);
  assert.equal(value.currency, null);
  assert.equal(value.annualContribution, 0);
  assert.equal(value.contributionTiming, 'END_OF_YEAR');
  assert.equal(value.assumptions.length, 3);
  assert.equal(CompoundingInputSchema.safeParse(scenario).success, true);
  for (const patch of [
    { years: 0.5 },
    { years: 101 },
    { annualRate: -1.001 },
    { principal: -1 },
    { annualContribution: -1 },
    { priorResult: Infinity },
    { currency: 'usd' },
    { contributionTiming: 'MONTHLY' },
    { confirm: true },
  ]) {
    assert.equal(CompoundingInputSchema.safeParse({ ...scenario, ...patch }).success, false);
  }
  assert.throws(() => calculateCompounding({ ...scenario, principal: 1e308, annualRate: 1e308 }), {
    code: 'CALCULATION_RANGE',
  });
});

test('research task computes without provider/model/order capabilities, validates scope and surfaces legacy assumptions', async () => {
  let providerReads = 0;
  const tasks = createTradingTasks({
    createId: () => 'compound-test',
    now: () => Date.parse('2026-12-06T00:00:00Z'),
    market: {
      news: () => {
        providerReads++;
        throw Error('Not allowed');
      },
    },
  });
  const invoke = (compounding, allowedScopes = ['compute']) =>
    tasks.research_market(
      { question: '核对复利', calculation: { compounding } },
      { allowedScopes },
    );
  const result = await invoke({ ...scenario, priorResult: 1400 });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.calculation.compounding.result, 1420);
  assert.equal(result.data.calculation.compounding.comparison.difference, 20);
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  assert.equal(providerReads, 0);
  assert.equal(result.sources[0].source, 'USER_SUPPLIED_SCENARIO');
  const denied = await invoke(scenario, []);
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
  assert.equal(denied.data, null);
  const invalid = await invoke({ ...scenario, confirm: true });
  assert.equal(invalid.status, 'BLOCKED');
  assert.equal(invalid.data, null);
  const overflow = await invoke({ ...scenario, principal: 1e308, annualRate: 1e308 });
  assert.equal(overflow.status, 'BLOCKED');
  assert.equal(overflow.missing[0].field, 'CALCULATION_RANGE');
  assert.equal(overflow.data, null);
  const old = await invoke({ principal: 1000, annualRate: 0.1, years: 2 });
  assert.equal(old.warnings.length, 3);
  assert.equal(providerReads, 0);
});
