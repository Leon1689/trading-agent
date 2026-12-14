import assert from 'node:assert/strict';
import test from 'node:test';
import { planRebalance } from '../../application/src/research-analysis.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { RebalanceReportSchema } from '../../contracts/src/rebalance-report.ts';
import { PortfolioConcentrationSchema } from '../../contracts/src/portfolio-concentration.ts';

const input = {
  currency: 'USD',
  cash: '1000.00',
  estimatedFeePerOrder: '1.00',
  minimumTradeValue: '0.00',
  asOf: '2026-12-06T16:00:00-05:00',
  inputSource: 'Explicit synthetic snapshot',
  positions: [
    { symbol: 'A', quantity: 10, price: '100.00' },
    { symbol: 'B', quantity: 0, price: '50.00' },
  ],
  targetWeights: { A: 0.5, B: 0.5 },
};

test('rebalance report preserves explicit source/time and reconciles all original and projected amounts', () => {
  const before = structuredClone(input);
  const report = planRebalance(input);
  assert.deepEqual(input, before);
  assert.equal(report.asOf, input.asOf);
  assert.equal(report.inputSource, input.inputSource);
  assert.equal(report.projectedCash, '148.00');
  assert.equal(report.projectedNav, '1998.00');
  assert.deepEqual(
    report.projected.map((row) => [row.initialQuantity, row.quantity, row.initialWeight]),
    [
      [10, 9, 0.5],
      [0, 19, 0],
    ],
  );
  assert.equal(
    report.orders.every((row) => !row.executed && row.status === 'RESEARCH_PREVIEW'),
    true,
  );
  const legacy = structuredClone(report);
  delete legacy.asOf;
  delete legacy.inputSource;
  for (const row of legacy.projected) {
    delete row.initialQuantity;
    delete row.initialValue;
    delete row.initialWeight;
  }
  assert.deepEqual(
    RebalanceReportSchema.parse(legacy),
    legacy,
    'Legacy data remains readable without invented original values',
  );
});

test('report boundary rejects corrupt totals, identity, currency, units and execution flags', () => {
  const report = planRebalance(input);
  for (const change of [
    (r) => {
      r.projectedCash = '149.00';
    },
    (r) => {
      r.orders[0].quantity = 2;
    },
    (r) => {
      r.orders[0].currency = 'HKD';
    },
    (r) => {
      r.orders[0].positionEffect = 'OPEN';
    },
    (r) => {
      r.orders[0].executed = true;
    },
    (r) => {
      r.orderSubmissionEnabled = true;
    },
    (r) => {
      r.projected[0].initialWeight = 0.9;
    },
    (r) => {
      r.projected[0].projectedWeight = 1;
    },
    (r) => {
      r.projected[1].symbol = 'A';
    },
    (r) => {
      r.projected[0].initialQuantity = 11;
    },
    (r) => {
      delete r.projected[0].initialValue;
    },
    (r) => {
      r.targetCashWeight = 1;
    },
  ]) {
    const changed = structuredClone(report);
    change(changed);
    assert.equal(RebalanceReportSchema.safeParse(changed).success, false);
  }
  assert.equal(
    planRebalance({
      ...input,
      cash: 0,
      estimatedFeePerOrder: 1,
      positions: [{ symbol: 'A', quantity: 1, price: 1 }],
      targetWeights: { A: 0.5 },
    }).projectedNav,
    '0.00',
    'Zero ending NAV remains an explicit possible fee scenario',
  );
});

test('existing ten-task research uses compute only, no quote/account/order calls and no effects', async () => {
  let calculations = 0;
  const forbidden = () => {
    throw new Error('Unexpected external or write capability');
  };
  const tasks = createTradingTasks({
    now: () => Date.parse('2026-12-06T22:00:00Z'),
    createId: () => 'rebalance-test',
    calculations: {
      rebalance: (parameters) => {
        calculations++;
        return planRebalance(parameters);
      },
    },
    market: { quote: forbidden, profile: forbidden, news: forbidden },
    accounts: { snapshot: forbidden },
    orders: { create: forbidden, preview: forbidden },
  });
  assert.equal(Object.keys(tasks).length, 10);
  const params = { question: 'Review explicit weights only', calculation: { rebalance: input } };
  const result = await tasks.research_market(params, { allowedScopes: ['compute'] });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.calculation.rebalance.projectedCash, '148.00');
  assert.equal(result.sources.find((s) => s.label === 'calculation:rebalance').asOf, input.asOf);
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  const denied = await tasks.research_market(params, { allowedScopes: [] });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(calculations, 1);
});

test('concentration validates gross denominator and preserves missing coverage without fabricated weights', () => {
  const row = {
    currency: 'USD',
    complete: true,
    grossPositionValue: '1200',
    concentration: [
      { symbol: 'A', grossValue: '1000', weightOfGrossPositions: 1000 / 1200 },
      { symbol: 'B', grossValue: '200', weightOfGrossPositions: 200 / 1200 },
    ],
  };
  assert.equal(PortfolioConcentrationSchema.safeParse(row).success, true);
  assert.equal(
    PortfolioConcentrationSchema.safeParse({ ...row, grossPositionValue: '800' }).success,
    false,
  );
  assert.equal(
    PortfolioConcentrationSchema.safeParse({
      ...row,
      concentration: [row.concentration[0], row.concentration[0]],
    }).success,
    false,
  );
  assert.equal(
    PortfolioConcentrationSchema.safeParse({
      ...row,
      complete: false,
      grossPositionValue: null,
      concentration: row.concentration.map((r) => ({ ...r, weightOfGrossPositions: null })),
    }).success,
    true,
  );
  assert.equal(
    PortfolioConcentrationSchema.safeParse({
      ...row,
      concentration: row.concentration.map((r) => ({ ...r, weightOfGrossPositions: null })),
    }).success,
    false,
  );
  assert.equal(
    PortfolioConcentrationSchema.safeParse({
      currency: 'USD',
      complete: true,
      grossPositionValue: '0',
      concentration: [],
    }).success,
    true,
  );
});
