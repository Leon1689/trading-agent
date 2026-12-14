import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTaskInput, parseWeights } from '../src/features/chat/task-input.ts';
import { buildWheelEvidence } from '../src/features/inbox/wheel-evidence.ts';
import { TASK_INPUT_SCHEMAS } from '../../../packages/contracts/src/trading-tasks.ts';

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}

test('research fields preserve requested statements, report cadence and exact dates without model defaults', () => {
  const values = form({
    question: '研究',
    symbols: 'aapl msft',
    financialPeriod: 'annual',
    financialLimit: 4,
    historyFrom: '2023-01-01',
    historyTo: '2026-01-01',
    screen: 'active',
  });
  for (const kind of ['income', 'balance', 'cashflow']) values.append('statement', kind);
  const task = buildTaskInput('research', values);
  assert.equal(TASK_INPUT_SCHEMAS.research_market.safeParse(task.input).success, true);
  assert.deepEqual(task.input.financialStatements, {
    statements: ['income', 'balance', 'cashflow'],
    period: 'annual',
    limit: 4,
  });
  assert.deepEqual(task.input.history, { from: '2023-01-01', to: '2026-01-01' });
  assert.deepEqual(task.input.symbols, ['AAPL', 'MSFT']);
  values.delete('historyTo');
  assert.throws(() => buildTaskInput('research', values), /完整且有序/);
  values.delete('historyFrom');
  values.delete('statement');
  assert.deepEqual(buildTaskInput('research', values).input.financialStatements.statements, []);
});

test('strategy preview preserves exact user constraints, saving stays an explicit choice', () => {
  const values = form({
    intent: '轮动策略',
    budget: 10000,
    currency: 'USD',
    pauseDrawdown: 0.2,
    weights: 'AAPL 0.6\nMSFT 0.4',
  });
  const preview = buildTaskInput('strategy', values);
  assert.equal(preview.name, 'design_strategy');
  assert.equal(preview.input.previewOnly, true);
  assert.equal(preview.input.answers.budget, 10000);
  assert.equal(preview.input.answers.pauseDrawdown, 0.2);
  assert.equal('schedule' in preview.input.answers, false);
  assert.equal('horizonMonths' in preview.input.answers, false);
  assert.equal('running' in preview.input, false);
  assert.equal(TASK_INPUT_SCHEMAS.design_strategy.safeParse(preview.input).success, true);
  assert.equal(buildTaskInput('strategy', values, true).input.previewOnly, false);
});

test('backtest does not change user dates, capital, cost units or rebalance frequency', () => {
  const task = buildTaskInput(
    'backtest',
    form({
      weights: 'AAPL 0.6,MSFT 0.4',
      from: '2020-01-01',
      to: '2026-01-01',
      capital: 10000,
      costBps: 10,
      annualRiskFreeRate: 0.03,
      periodsPerYear: 252,
      rebalance: 'ANNUAL',
      benchmark: 'spy',
    }),
  );
  assert.deepEqual(task.input.range, { from: '2020-01-01', to: '2026-01-01' });
  assert.deepEqual(task.input.costs, {
    costBps: 10,
    annualRiskFreeRate: 0.03,
    periodsPerYear: 252,
  });
  assert.equal(task.input.capital, 10000);
  assert.equal(task.input.rebalance, 'ANNUAL');
  assert.equal(task.input.benchmark, 'SPY');
  assert.equal(TASK_INPUT_SCHEMAS.backtest_strategy.safeParse(task.input).success, true);
  assert.throws(() => parseWeights('AAPL 0.5\nAAPL 0.5'), /不可重复/);
});

test('valuation and IV require explicit inputs instead of fabricating financial assumptions', () => {
  const common = {
    model: 'BLACK_SCHOLES',
    right: 'CALL',
    spot: 100,
    strike: 100,
    timeYears: 1,
    rate: 0.03,
    dividendYield: 0,
  };
  assert.throws(() => buildTaskInput('valuation', form(common)), /volatility/);
  const price = buildTaskInput('valuation', form({ ...common, volatility: 0.2 }));
  assert.equal(TASK_INPUT_SCHEMAS.research_market.safeParse(price.input).success, true);
  const iv = buildTaskInput(
    'valuation',
    form({
      ...common,
      valuationMode: 'IV',
      targetPrice: 9,
      minVol: 0.001,
      maxVol: 3,
      tolerance: 0.0001,
      maxIterations: 100,
    }),
  );
  assert.equal('volatility' in iv.input.calculation.valuation, false);
  assert.equal(iv.input.calculation.valuation.targetPrice, 9);
  assert.equal(TASK_INPUT_SCHEMAS.research_market.safeParse(iv.input).success, true);
});

test('CSP cash, multiplier and existing obligations stay unknown until explicitly supplied', () => {
  const incomplete = buildTaskInput(
    'csp',
    form({ symbol: 'aapl', cash: 22000, wheelCurrency: 'USD', cashBasis: 'GROSS_SETTLED' }),
  );
  assert.equal('existingObligations' in incomplete.input.wheel, false);
  assert.equal('cashBuffer' in incomplete.input.wheel, false);
  const task = buildTaskInput(
    'csp',
    form({
      symbol: 'aapl',
      cash: 22000,
      wheelCurrency: 'USD',
      cashBasis: 'GROSS_SETTLED',
      cashConfirmed: 'on',
      cashBuffer: 1000,
      estimatedFees: 2,
      candidates: 'put-1 CSP AAPL 1 100 200',
      obligationsComplete: 'on',
      reservationsComplete: 'on',
      deliverable: 'on',
    }),
  );
  assert.equal(TASK_INPUT_SCHEMAS.suggest_csp.safeParse(task.input).success, true);
  assert.equal(task.input.wheel.candidates[0].multiplier, 100);
  assert.deepEqual(task.input.wheel.existingObligations, []);
  assert.equal(task.input.wheel.riskChecks.liquidity, 'UNKNOWN');
});

test('CC rolling identifies its old leg and never adds anticipated premium to P', () => {
  const task = buildTaskInput(
    'cc',
    form({
      symbol: 'AAPL',
      wheelCurrency: 'USD',
      nominalCost: 20000,
      netPremium: 500,
      shares: 100,
      obligations: 'old-call CC AAPL 1 100 210',
      obligationsComplete: 'on',
      obligationId: 'old-call',
      closeContracts: 1,
      closeMultiplier: 100,
      buybackPrice: 2,
      closeFees: 1,
    }),
  );
  assert.equal(TASK_INPUT_SCHEMAS.suggest_cc_roll.safeParse(task.input).success, true);
  assert.deepEqual(task.input.close, {
    obligationId: 'old-call',
    contracts: 1,
    multiplier: 100,
    buybackPrice: '2',
    fees: '1',
  });
  assert.equal(task.input.wheel.position.netPremium, '500');
});

test('order form only drafts; short-option review binds exact frozen order without authority defaults', () => {
  const task = buildTaskInput(
    'order',
    form({
      accountId: 'DU1234',
      symbol: 'AAPL',
      assetClass: 'OPTION',
      side: 'SELL',
      positionEffect: 'OPEN',
      quantity: 1,
      limitPrice: '2.25',
      currency: 'USD',
      timeInForce: 'DAY',
      session: 'REGULAR',
      conid: 123,
      expiration: '2027-01-15',
      right: 'CALL',
      strike: '210',
      multiplier: 100,
    }),
  );
  assert.equal(task.name, 'draft_order');
  assert.equal(TASK_INPUT_SCHEMAS.draft_order.safeParse(task.input).success, true);
  assert.equal('confirmed' in task.input, false);
  assert.equal('confirmationToken' in task.input, false);
  const order = {
    id: 'draft-1',
    revision: 3,
    status: 'PREVIEWED',
    fields: { ...task.input.intent, accountId: task.input.accountId },
  };
  const evidence = buildWheelEvidence(
    order,
    form({ nominalCost: 20000, netPremium: 500, shares: 100 }),
  );
  assert.equal(evidence.candidates[0].id, order.id);
  assert.equal(evidence.candidates[0].strike, '210');
  assert.equal(evidence.candidates[0].multiplier, 100);
  assert.equal(evidence.candidates[0].standardDeliverableVerified, false);
  assert.equal(evidence.position.confirmed, false);
  assert.equal('existingObligations' in evidence, false);
});

test('CSP buffer and fees retain decimal text across the UI and task boundary', () => {
  const task = buildTaskInput(
    'csp',
    form({
      symbol: 'TEST',
      wheelCurrency: 'USD',
      cash: '21000.2',
      cashBuffer: '1000',
      estimatedFees: '0.100001',
      cashBasis: 'GROSS_SETTLED',
      candidates: 'new CSP TEST 1 100 100',
    }),
  );
  assert.equal(task.input.wheel.cashBuffer, '1000');
  assert.equal(task.input.wheel.estimatedFees, '0.100001');
  assert.equal(TASK_INPUT_SCHEMAS.suggest_csp.safeParse(task.input).success, true);
  assert.throws(
    () =>
      buildTaskInput(
        'csp',
        form({ symbol: 'TEST', wheelCurrency: 'USD', cash: '1', cashBuffer: '0.0000001' }),
      ),
    /六位小数/,
  );
});

test('compounding form requires explicit cash-flow assumptions, preserves zero and converts no rate units', async () => {
  const { buildCompoundingInput } = await import('../src/features/chat/compounding-input.ts');
  const data = form({
    principal: 1000,
    annualRate: 0.1,
    years: 2,
    annualContribution: 100,
    currency: 'usd',
    contributionTiming: 'END_OF_YEAR',
    priorResult: 0,
  });
  const result = buildCompoundingInput(data);
  assert.deepEqual(result.calculation.compounding, {
    principal: 1000,
    annualRate: 0.1,
    years: 2,
    annualContribution: 100,
    currency: 'USD',
    contributionTiming: 'END_OF_YEAR',
    priorResult: 0,
  });
  assert.equal(TASK_INPUT_SCHEMAS.research_market.safeParse(result).success, true);
  for (const key of [
    'principal',
    'annualRate',
    'years',
    'annualContribution',
    'currency',
    'contributionTiming',
  ]) {
    const missing = new FormData();
    for (const [k, v] of data.entries()) if (k !== key) missing.set(k, v);
    assert.throws(() => buildCompoundingInput(missing), /请明确填写/);
  }
  data.delete('priorResult');
  assert.equal('priorResult' in buildCompoundingInput(data).calculation.compounding, false);
  data.set('annualRate', '10');
  assert.equal(buildCompoundingInput(data).calculation.compounding.annualRate, 10);
  data.set('years', '1.5');
  assert.throws(() => buildCompoundingInput(data), /整年/);
});

test('allocation form keeps explicit exclusions and leaves missing budget and risk for clarification', () => {
  const values = form({
    intent: '预算研究',
    weights: 'AAA 0.5\nBBB 0.5',
    excludedSymbols: 'bbb,CCC bbb',
  });
  const task = buildTaskInput('strategy', values);
  assert.deepEqual(task.input.answers.excludedSymbols, ['BBB', 'CCC']);
  assert.equal(task.input.parameterSources.excludedSymbols, 'USER');
  assert.equal('budget' in task.input.answers, false);
  assert.equal('riskTolerance' in task.input.answers, false);
  assert.equal(task.input.previewOnly, true);
  assert.equal(TASK_INPUT_SCHEMAS.design_strategy.safeParse(task.input).success, true);
});

test('prediction list uses explicit bounded count and preserves each selected platform', () => {
  for (const platform of ['kalshi', 'polymarket']) {
    const value = buildTaskInput(
      'prediction',
      form({ question: 'Source check', platform, limit: 2 }),
    );
    assert.deepEqual(value.input.platforms, [platform]);
    assert.equal(value.input.limit, 2);
    assert(TASK_INPUT_SCHEMAS.research_prediction.safeParse(value.input).success);
  }
  for (const limit of ['0', '101', '1.5', '1e1', '0x10', ''])
    assert.throws(() =>
      buildTaskInput('prediction', form({ question: 'Source check', platform: 'kalshi', limit })),
    );
  assert.equal(
    buildTaskInput('prediction', form({ question: 'Legacy caller', platform: 'kalshi' })).input
      .limit,
    10,
  );
});

test('one prediction lookup validates the market key without reading a list or inventing a selected outcome', () => {
  for (const [platform, id] of [
    ['kalshi', 'TEST-11-B4'],
    ['polymarket', '00341'],
  ]) {
    const value = buildTaskInput(
      'prediction',
      form({ platform, predictionMarketId: ' ' + id + ' ', question: 'Check', limit: '80' }),
    );
    assert.deepEqual(value, {
      name: 'research_prediction',
      input: {
        platforms: [platform],
        eventIds: [{ platform, id }],
        detailsOnly: true,
        question: 'Check',
      },
    });
    assert.equal(TASK_INPUT_SCHEMAS.research_prediction.safeParse(value.input).success, true);
  }
  for (const [platform, predictionMarketId] of [
    ['polymarket', 'A'],
    ['kalshi', '..'],
    ['kalshi', 'MARKET/OTHER'],
    ['kalshi', 'bad ticker'],
    ['other', 'A'],
  ])
    assert.throws(
      () => buildTaskInput('prediction', form({ platform, predictionMarketId, question: 'x' })),
      /市场 ID/,
    );
});
