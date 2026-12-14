import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import {
  TASK_CONTRACTS,
  TASK_INPUT_SCHEMAS,
  TRADING_TASK_NAMES,
  TaskResultSchema,
} from '../../contracts/src/trading-tasks.ts';
import {
  priceOption,
  impliedVolatility,
  optionScenario,
  analyzeWheel,
  portfolioRisk,
  backtestPortfolio,
  rankOptions,
} from '../quant.js';
import { analyzeOptionStrategy } from '../option-strategy.js';

const now = Date.parse('2026-12-06T04:00:00.000Z');
const asOf = '2026-12-06T03:59:00.000Z';
const context = (...allowedScopes) => ({ allowedScopes });
const calculations = {
  price: priceOption,
  iv: impliedVolatility,
  scenario: optionScenario,
  wheel: analyzeWheel,
  portfolioRisk,
  backtest: backtestPortfolio,
  rankOptions,
  optionStrategy: analyzeOptionStrategy,
};
function tasks(extra = {}) {
  let sequence = 0;
  return createTradingTasks({
    now: () => now,
    createId: () => `task-${++sequence}`,
    calculations,
    ...extra,
  });
}
const provider = (data) => ({
  source: 'fixture',
  asOf,
  receivedAt: asOf,
  data,
  mode: 'test',
  missing: [],
});
function market(log = []) {
  return Object.fromEntries(
    ['quote', 'profile', 'financials', 'news', 'options', 'history', 'screen', 'earnings'].map(
      (name) => [
        name,
        async (input) => {
          log.push({ name, input });
          return provider({ name, symbol: input.symbol ?? null });
        },
      ],
    ),
  );
}
function snapshot(accountId = 'DU1', patch = {}) {
  return {
    id: `snapshot-${accountId}`,
    accountId,
    immutable: true,
    source: 'broker-test',
    asOf,
    receivedAt: asOf,
    mode: 'PAPER',
    data: {
      accountId,
      positions: [
        {
          instrumentId: '100',
          symbol: 'AAPL',
          assetClass: 'STK',
          currency: 'USD',
          quantity: '200',
          marketValue: '12000',
        },
      ],
      cash: [{ currency: 'USD', cash: '1000' }],
      executions: [],
      coverage: { positionsComplete: true },
    },
    ...patch,
  };
}
const ledger = (patch = {}) => ({
  revision: 4,
  positions: [
    {
      symbol: 'AAPL',
      shares: '200',
      nominalCost: '11000',
      netPremium: '500',
      currency: 'USD',
      accountId: 'DU1',
      accountScopeConfirmed: true,
      ...patch,
    },
  ],
});
const valuation = {
  model: 'BLACK_SCHOLES',
  right: 'CALL',
  spot: 100,
  strike: 100,
  timeYears: 30 / 365,
  rate: 0.05,
  dividendYield: 0,
  volatility: 0.2,
};
const oldCall = {
  id: 'old-call',
  strategy: 'CC',
  symbol: 'AAPL',
  currency: 'USD',
  contracts: 1,
  multiplier: 100,
  strike: '55',
  standardDeliverableVerified: true,
};
const newCall = {
  id: 'new-call',
  strategy: 'CC',
  symbol: 'AAPL',
  currency: 'USD',
  contracts: 1,
  multiplier: 100,
  strike: '54',
  standardDeliverableVerified: true,
};
function wheel(patch = {}) {
  return {
    currency: 'USD',
    position: { shares: '200', nominalCost: '11000', netPremium: '500', confirmed: true },
    existingObligations: [oldCall],
    stockReservations: [],
    candidates: [newCall],
    estimatedFees: '1',
    dataQuality: {
      fresh: true,
      reconciled: true,
      complete: true,
      asOf: '2026-12-06T03:59:00Z',
      maxAgeMs: 120000,
    },
    riskChecks: {
      willingToTakeAssignment: true,
      batchPolicyConfirmed: true,
      liquidity: 'PASS',
      eventRisk: 'PASS',
      concentration: 'PASS',
    },
    ...patch,
  };
}
const strategyAnswers = {
  name: 'Wheel capital',
  objective: 'Preserve assignment capacity',
  budget: 10000,
  currency: 'USD',
  riskTolerance: 'CONSERVATIVE',
  horizonMonths: 12,
  maxPositionWeight: 0.6,
  weights: { AAPL: 0.5, MSFT: 0.5 },
};
const backtestInput = {
  weights: { AAPL: 1 },
  capital: 1000,
  range: { from: '2026-01-02', to: '2026-01-05' },
  costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
  rebalance: 'NONE',
  series: {
    AAPL: [
      { date: '2026-01-01', adjustedClose: 20 },
      { date: '2026-01-02', adjustedClose: 100 },
      { date: '2026-01-05', adjustedClose: 110 },
      { date: '2026-01-06', adjustedClose: 1000 },
    ],
  },
};
const stockIntent = {
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 100,
};
function orderPorts(log = [], initial = null) {
  let draft = initial;
  return {
    getIntent: (id) => {
      log.push(['get', id]);
      return draft;
    },
    upsertIntent: (input) => {
      log.push(['upsert', input]);
      draft = {
        id: input.id ?? 'draft-1',
        revision: (draft?.revision ?? 0) + 1,
        fields: { ...draft?.fields, ...input.fields },
        status: 'NEEDS_INPUT',
        approval: { tokenHash: 'must-not-leak' },
      };
      return draft;
    },
    searchContracts: async (symbol) => {
      log.push(['search', symbol]);
      return [{ conid: 100, symbol }];
    },
    prepareIntent: async (input) => {
      log.push(['prepare', input]);
      return {
        ...draft,
        revision: input.revision + 1,
        status: 'PREVIEWED',
        preview: { estimatedCost: '100' },
      };
    },
    refreshIntent: async (id) => {
      log.push(['refresh', id]);
      return { ...draft, status: 'SUBMITTED', brokerOrderId: 'broker-1' };
    },
  };
}

test('registry exposes exactly ten strict task contracts without confirmation or generic operation inputs', () => {
  assert.deepEqual(Object.keys(tasks()), [...TRADING_TASK_NAMES]);
  assert.equal(TRADING_TASK_NAMES.length, 10);
  for (const name of TRADING_TASK_NAMES) {
    const schema = z.toJSONSchema(TASK_CONTRACTS[name].inputSchema, { io: 'input' });
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.operation, undefined);
    assert.equal(schema.properties.confirmationToken, undefined);
    assert.equal(TASK_CONTRACTS[name].name, name);
  }
  assert.equal(
    TASK_INPUT_SCHEMAS.draft_order.safeParse({ intent: { ...stockIntent, confirm: true } }).success,
    false,
  );
});

test('unknown parameters and missing scope fail before any read, calculation, or write', async () => {
  const log = [];
  const api = tasks({ market: market(log), orders: orderPorts(log) });
  const unknown = await api.draft_order(
    { accountId: 'DU1', intent: stockIntent, confirmationToken: 'do-not-echo' },
    context('trade'),
  );
  assert.equal(unknown.status, 'BLOCKED');
  assert.equal(JSON.stringify(unknown).includes('do-not-echo'), false);
  const denied = await api.draft_order(
    { accountId: 'DU1', intent: stockIntent },
    context('compute'),
  );
  assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
  const research = await api.research_market(
    { question: 'AAPL', symbols: ['AAPL'], saveReport: { name: 'result.md', content: 'report' } },
    context('market', 'researchWrite'),
  );
  assert.equal(research.status, 'BLOCKED');
  assert.deepEqual(log, []);
});

test('market research composes four sources, explicitly selected files, and deterministic computations', async () => {
  const log = [];
  let saves = 0;
  const api = tasks({
    market: market(log),
    documents: {
      read: async (id) => ({
        id,
        name: 'positions.csv',
        content: 'symbol,quantity\nAAPL,200',
        mimeType: 'text/csv',
      }),
      inspectEvents: () => ({ valid: true, events: 1 }),
      saveReport: ({ name }) => {
        saves++;
        return { id: 'report-1', name };
      },
    },
  });
  const result = await api.research_market(
    {
      question: 'Research my scenario',
      symbols: ['AAPL'],
      fileIds: ['file-1'],
      inspectEventFiles: true,
      calculation: {
        valuation,
        compounding: { principal: 1000, annualRate: 0.1, years: 2, annualContribution: 100 },
      },
      saveReport: { name: 'research.md', content: 'Reviewed scenario' },
    },
    context('market', 'files', 'compute', 'researchWrite'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.deepEqual(
    log.map((row) => row.name),
    ['quote', 'profile', 'financials', 'news'],
  );
  assert.equal(result.data.documents[0].eventInspection.events, 1);
  assert.ok(Math.abs(result.data.calculation.valuation.price - 2.4933768194) < 1e-6);
  assert.equal(result.data.calculation.compounding.result, 1420);
  assert.equal(saves, 1);
  assert.deepEqual(result.effects, ['SAVED_REPORT']);
  assert.equal(TaskResultSchema.safeParse(result).success, true);
});

test('research preserves portfolio Greeks, option spread payoff, and candidate ranking inside one task', async () => {
  const result = await tasks().research_market(
    {
      question: 'Compare explicit scenarios',
      calculation: {
        portfolioRisk: {
          currency: 'USD',
          cash: 100,
          positions: [
            { id: 'stock', symbol: 'AAPL', assetClass: 'STOCK', signedQuantity: 100, price: 50 },
          ],
        },
        optionStrategy: {
          underlying: 'AAPL',
          currency: 'USD',
          totalFees: 2,
          legs: [
            {
              assetClass: 'OPTION',
              side: 'BUY',
              quantity: 1,
              entryPrice: 5,
              right: 'CALL',
              strike: 100,
              expiration: '2027-01-15',
              multiplier: 100,
              standardDeliverableVerified: true,
            },
            {
              assetClass: 'OPTION',
              side: 'SELL',
              quantity: 1,
              entryPrice: 2,
              right: 'CALL',
              strike: 110,
              expiration: '2027-01-15',
              multiplier: 100,
              standardDeliverableVerified: true,
            },
          ],
        },
        optionRanking: {
          candidates: [
            { id: 'valid', bid: 1, ask: 1.1, delta: 0.3, openInterest: 200, volume: 100 },
            { id: 'missing' },
          ],
          criteria: {
            minAbsDelta: 0.2,
            maxAbsDelta: 0.4,
            maxRelativeSpread: 0.2,
            minOpenInterest: 100,
            minVolume: 10,
          },
          limit: 10,
        },
      },
    },
    context('compute'),
  );
  assert.equal(result.data.calculation.optionStrategy.maxProfit, 698);
  assert.equal(result.data.calculation.optionStrategy.maxLoss, 302);
  assert.equal(result.data.calculation.optionRanking.ranked[0].id, 'valid');
  assert.deepEqual(result.data.calculation.optionRanking.review[0].missing, [
    'bid',
    'ask',
    'delta',
    'openInterest',
    'volume',
  ]);
  assert.equal(result.data.calculation.portfolioRisk.greeksByUnderlying.AAPL.delta, 100);
});

test('provider errors are redacted, absent observations are explicit, and credential outputs fail closed', async () => {
  const api = tasks({
    market: {
      ...market(),
      quote: async () => {
        throw new Error('Authorization: Bearer secret-value');
      },
      profile: async () => provider({ apiKey: 'secret-value' }),
    },
  });
  const result = await api.research_market(
    { question: 'AAPL', symbols: ['AAPL'] },
    context('market'),
  );
  assert.equal(result.status, 'BLOCKED');
  assert.equal(JSON.stringify(result).includes('secret-value'), false);
  const absent = await tasks().research_market(
    { question: 'AAPL', symbols: ['AAPL'] },
    context('market'),
  );
  assert.equal(absent.status, 'PARTIAL');
  assert.ok(absent.missing.some((row) => row.field === 'market'));
});

test('pinned snapshots cannot substitute a different account, ID, or mutable record', async () => {
  for (const bad of [
    snapshot('DU2'),
    snapshot('DU1', { id: 'different' }),
    snapshot('DU1', { immutable: false }),
  ]) {
    let ledgerReads = 0;
    const result = await tasks({
      accounts: { snapshot: async () => bad },
      ledger: {
        read: () => {
          ledgerReads++;
          return ledger();
        },
      },
    }).assess_position(
      { symbol: 'AAPL', accountId: 'DU1', snapshotId: 'snapshot-DU1', wheel: wheel() },
      context('compute', 'broker'),
    );
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data.wheel, null);
    assert.equal(ledgerReads, 0);
  }
});

test('model confirmation cannot bind a ledger to an account or make unknown currency USD', async () => {
  const api = tasks({
    accounts: { snapshot: async () => snapshot() },
    ledger: {
      read: () => ledger({ accountId: null, accountScopeConfirmed: false, currency: 'UNKNOWN' }),
    },
  });
  const evidence = wheel();
  delete evidence.currency;
  const result = await api.assess_position(
    { symbol: 'AAPL', accountId: 'DU1', snapshotId: 'snapshot-DU1', wheel: evidence },
    context('compute', 'broker', 'ledger'),
  );
  assert.equal(result.data.wheel, null);
  assert.ok(result.missing.some((row) => row.field === 'wheel.currency'));
  assert.ok(result.missing.some((row) => row.field === 'ledger.accountMapping'));
  assert.deepEqual(result.effects, []);
});

test('assess_position runs signed option scenarios without brokerage or ledger access', async () => {
  const result = await tasks().assess_position(
    {
      symbol: 'AAPL',
      valuation,
      shocks: [{ spotChangePct: 0.1, volatilityChange: 0, daysElapsed: 0 }],
      signedContracts: -1,
      multiplier: 100,
    },
    context('compute'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.ok(result.data.scenarios.rows[0].pnl < 0);
  assert.equal(result.data.scenarios.signedContracts, -1);
  assert.deepEqual(result.effects, []);
});

test('unknown or incomplete broker data cannot be upgraded by model-provided freshness and completeness flags', async () => {
  const account = snapshot('DU1', { asOf: null, missing: ['positions_incomplete'] });
  account.data.coverage.positionsComplete = false;
  const result = await tasks({
    accounts: { snapshot: async () => account },
    ledger: { read: () => ledger() },
  }).assess_position(
    { symbol: 'AAPL', accountId: 'DU1', snapshotId: 'snapshot-DU1', wheel: wheel() },
    context('compute', 'broker', 'ledger'),
  );
  assert.equal(result.data.wheel.checks.data_fresh, 'UNKNOWN');
  assert.equal(result.data.wheel.checks.data_complete, 'UNKNOWN');
  assert.equal(result.data.wheel.decision, 'MANUAL_REVIEW');
  assert.ok(result.missing.some((row) => row.field === 'snapshot.positions_incomplete'));
});

test('CC roll reduces cumulative premium by buyback and fees, removes only closed obligations, and excludes future premium', async () => {
  const result = await tasks().suggest_cc_roll(
    {
      symbol: 'AAPL',
      wheel: wheel(),
      close: {
        obligationId: 'old-call',
        contracts: 1,
        multiplier: 100,
        buybackPrice: '1',
        fees: '2',
      },
    },
    context('compute'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.roll.buybackCostIncludingFees, '102');
  assert.equal(result.data.roll.premiumAfterBuyback, '398');
  assert.equal(result.data.roll.futureNewPremiumIncluded, false);
  assert.equal(result.data.analysis.position.actualCostPerShare, '53.01');
  assert.equal(result.data.analysis.position.reservedShares, '0');
  assert.equal(result.data.analysis.position.proposedShares, '100');
  assert.equal(result.data.analysis.decision, 'ALLOW');
  assert.equal(result.submitted, false);
});

test('CC equality is blocked and partial old-leg close retains the remaining share obligation', async () => {
  const input = {
    symbol: 'AAPL',
    wheel: wheel({
      existingObligations: [{ ...oldCall, contracts: 2 }],
      candidates: [{ ...newCall, strike: '53.01' }],
    }),
    close: {
      obligationId: 'old-call',
      contracts: 1,
      multiplier: 100,
      buybackPrice: '1',
      fees: '2',
    },
  };
  const result = await tasks().suggest_cc_roll(input, context('compute'));
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.data.analysis.checks.cc_cost, 'FAIL');
  assert.equal(result.data.analysis.position.reservedShares, '100');
  const invalid = await tasks().suggest_cc_roll(
    { ...input, close: { ...input.close, multiplier: 10 } },
    context('compute'),
  );
  assert.equal(invalid.data.analysis, null);
  assert.ok(invalid.missing.some((row) => row.field === 'close'));
  const unknownDeliverable = await tasks().suggest_cc_roll(
    {
      ...input,
      wheel: {
        ...input.wheel,
        existingObligations: [{ ...oldCall, contracts: 2, standardDeliverableVerified: false }],
        candidates: [newCall],
      },
    },
    context('compute'),
  );
  assert.equal(unknownDeliverable.data.analysis.decision, 'MANUAL_REVIEW');
  assert.equal(unknownDeliverable.data.analysis.position.reservedShares, null);
  assert.equal(unknownDeliverable.data.analysis.checks['deliverable:old-call'], 'UNKNOWN');
});

test('CSP covers all existing assignments and candidate cash with one buffer and fee charge', async () => {
  const evidence = wheel({
    cash: { amount: '7600', confirmed: true, basis: 'GROSS_SETTLED' },
    cashBuffer: 50,
    estimatedFees: 2,
    existingObligations: [
      { ...oldCall, strategy: 'CSP', strike: '20', standardDeliverableVerified: true },
    ],
    candidates: [{ ...newCall, strategy: 'CSP', strike: '55' }],
  });
  const result = await tasks().suggest_csp({ symbol: 'AAPL', wheel: evidence }, context('compute'));
  assert.equal(result.data.analysis.decision, 'ALLOW');
  assert.equal(result.data.analysis.cashCoverage.assignmentDemand, '7500');
  assert.equal(result.data.analysis.cashCoverage.remaining, '48');
  const blocked = await tasks().suggest_csp(
    { symbol: 'AAPL', wheel: { ...evidence, cash: { ...evidence.cash, amount: '7500' } } },
    context('compute'),
  );
  assert.equal(blocked.data.analysis.decision, 'BLOCK');
});

test('strategy preview asks for absent investment parameters and never persists or runs', async () => {
  let saves = 0;
  const api = tasks({
    strategies: {
      getVersion: () => null,
      saveVersion: () => {
        saves++;
        throw new Error('Must not persist a preview');
      },
    },
  });
  const missing = await api.design_strategy(
    { intent: 'Make a safer Wheel plan' },
    context('portfolio'),
  );
  assert.equal(missing.status, 'NEEDS_INPUT');
  assert.equal(missing.data.strategy.fields.budget, undefined);
  assert.equal(missing.data.strategy.running, false);
  assert.ok(missing.data.questions.some((row) => row.field === 'budget'));
  const complete = await api.design_strategy(
    { intent: 'Use my selected budget', answers: strategyAnswers, previewOnly: true },
    context('portfolio'),
  );
  assert.equal(complete.status, 'COMPLETE');
  assert.equal(complete.data.strategy.persisted, false);
  assert.equal(complete.data.strategy.parameterSources.budget, 'PROPOSED');
  assert.equal(saves, 0);
});

test('strategy updates preserve head identity, history scopes and optimistic versions', async () => {
  const prior = {
    id: 'plan:v2',
    strategyId: 'plan',
    version: 2,
    fields: strategyAnswers,
    parameterSources: { budget: 'USER' },
    requiredScopes: ['portfolio', 'ledger'],
    status: 'READY',
    running: false,
  };
  const calls = [];
  const api = tasks({
    strategies: {
      getVersion: () => prior,
      saveVersion: (input) => {
        calls.push(input);
        return { ...prior, ...input, id: 'plan:v3', version: 3 };
      },
    },
  });
  const denied = await api.design_strategy(
    {
      intent: 'Update',
      strategyId: 'plan',
      expectedVersion: 2,
      answers: { budget: 11000 },
      previewOnly: false,
    },
    context('portfolio', 'researchWrite'),
  );
  assert.equal(denied.status, 'BLOCKED');
  const stale = await api.design_strategy(
    { intent: 'Update', strategyId: 'plan', expectedVersion: 1, previewOnly: false },
    context('portfolio', 'ledger', 'researchWrite'),
  );
  assert.ok(stale.missing.some((row) => row.field === 'VERSION_CONFLICT'));
  assert.equal(calls.length, 0);
  const saved = await api.design_strategy(
    {
      intent: 'Update',
      strategyId: 'plan',
      expectedVersion: 2,
      answers: { budget: 11000 },
      previewOnly: false,
    },
    context('portfolio', 'ledger', 'researchWrite'),
  );
  assert.equal(calls[0].strategyId, 'plan');
  assert.equal(calls[0].running, false);
  assert.equal(saved.data.strategy.id, 'plan:v3');
  assert.deepEqual(saved.effects, ['SAVED_STRATEGY']);
});

test('strategy concentration and exclusion conflicts are disclosed instead of silently rewritten', async () => {
  const result = await tasks().design_strategy(
    {
      intent: 'Allocate',
      answers: { ...strategyAnswers, weights: { AAPL: 0.8, MSFT: 0.2 }, excludedSymbols: ['AAPL'] },
    },
    context('portfolio'),
  );
  assert.equal(result.status, 'NEEDS_INPUT');
  assert.deepEqual(result.data.violations, ['AAPL:WEIGHT_LIMIT', 'AAPL:EXCLUDED_SYMBOL']);
  assert.equal(result.data.strategy.fields.weights.AAPL, 0.8);
});

test('backtest uses exact explicit date range, initial capital, costs and no inserted observations', async () => {
  const result = await tasks().backtest_strategy(backtestInput, context('compute'));
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.executed, true);
  assert.deepEqual(
    result.data.result.equityCurve.map((row) => row.date),
    ['2026-01-02', '2026-01-05'],
  );
  assert.ok(Math.abs(result.data.result.equityCurve.at(-1).equity - 1100) < 1e-8);
  assert.equal(result.data.dataAuthority, 'USER_SUPPLIED_SERIES');
  const charged = await tasks().backtest_strategy(
    { ...backtestInput, costs: { ...backtestInput.costs, costBps: 100 } },
    context('compute'),
  );
  assert.ok(charged.data.result.equityCurve.at(-1).equity < 1100);
});

test('backtest refuses missing parameters and provider synthetic or incomplete history', async () => {
  let calls = 0;
  const api = tasks({
    calculations: {
      ...calculations,
      backtest: (input) => {
        calls++;
        return backtestPortfolio(input);
      },
    },
  });
  const missing = await api.backtest_strategy({ weights: { AAPL: 1 } }, context('compute'));
  assert.equal(missing.status, 'NEEDS_INPUT');
  assert.equal(missing.data.executed, false);
  assert.equal(calls, 0);
  const { series, ...input } = backtestInput;
  for (const extra of [
    { mode: 'synthetic', complete: true },
    { mode: 'live', complete: false },
  ]) {
    const result = await tasks({
      market: {
        ...market(),
        history: async () => ({
          ...provider(series.AAPL),
          priceBasis: 'split_and_dividend_adjusted_eod',
          ...extra,
        }),
      },
    }).backtest_strategy(input, context('compute', 'market'));
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data.executed, false);
  }
});

test('provider history is filtered to requested range and rule strategies are not falsely called backtested', async () => {
  const { series, ...input } = backtestInput;
  const api = tasks({
    market: {
      ...market(),
      history: async () => ({
        ...provider(series.AAPL),
        complete: true,
        priceBasis: 'split_and_dividend_adjusted_eod',
      }),
    },
    strategies: {
      getVersion: () => ({
        id: 'rules:v1',
        strategyId: 'rules',
        version: 1,
        fields: { ...strategyAnswers, entryRule: 'Buy on cross' },
        parameterSources: {},
        requiredScopes: ['portfolio'],
        status: 'READY',
        running: false,
      }),
      saveVersion: () => assert.fail('Unexpected save'),
    },
  });
  const result = await api.backtest_strategy(input, context('compute', 'market'));
  assert.deepEqual(
    result.data.result.equityCurve.map((row) => row.date),
    ['2026-01-02', '2026-01-05'],
  );
  const rules = await api.backtest_strategy(
    { ...input, strategyVersionId: 'rules:v1' },
    context('compute', 'market', 'portfolio'),
  );
  assert.equal(rules.status, 'BLOCKED');
  assert.equal(rules.data.executed, false);
});

test('draft clarifies missing account and order fields without choosing or submitting', async () => {
  const log = [];
  const result = await tasks({ orders: orderPorts(log) }).draft_order(
    { intent: { symbol: 'AAPL' } },
    context('trade'),
  );
  assert.equal(result.status, 'NEEDS_INPUT');
  assert.equal(result.data.accountId, null);
  assert.ok(result.missing.some((row) => row.field === 'order.accountId'));
  assert.deepEqual(
    log.map((row) => row[0]),
    ['upsert', 'search'],
  );
  assert.equal(result.data.draft.approval, undefined);
  assert.equal(JSON.stringify(result).includes('must-not-leak'), false);
  assert.equal(result.data.requiresHumanConfirmation, true);
  assert.equal(result.data.submitted, false);
});

test('complete order can only save and preview; broker failure preserves an honest saved-draft effect', async () => {
  const log = [];
  const result = await tasks({ orders: orderPorts(log) }).draft_order(
    { accountId: 'DU1', intent: stockIntent },
    context('trade'),
  );
  assert.deepEqual(
    log.map((row) => row[0]),
    ['upsert', 'prepare'],
  );
  assert.equal(result.data.draft.status, 'PREVIEWED');
  assert.equal(result.data.draft.revision, 2);
  assert.deepEqual(result.effects, ['SAVED_DRAFT']);
  const failed = await tasks({
    orders: {
      ...orderPorts(),
      prepareIntent: async () => {
        throw Object.assign(new Error('apiKey=secret'), { code: 'BROKER_UNAVAILABLE' });
      },
    },
  }).draft_order({ accountId: 'DU1', intent: stockIntent }, context('trade'));
  assert.equal(failed.status, 'PARTIAL');
  assert.deepEqual(failed.effects, ['SAVED_DRAFT']);
  assert.equal(failed.data.draft.id, 'draft-1');
  assert.equal(JSON.stringify(failed).includes('apiKey=secret'), false);
});

test('existing draft cannot switch accounts or overwrite stale revision, and refresh never resubmits', async () => {
  const log = [];
  const initial = {
    id: 'draft-1',
    revision: 2,
    fields: { ...stockIntent, accountId: 'DU1' },
    status: 'SUBMITTED',
  };
  const api = tasks({ orders: orderPorts(log, initial) });
  const changed = await api.draft_order(
    { accountId: 'DU2', draftId: 'draft-1', expectedRevision: 2 },
    context('trade'),
  );
  assert.equal(changed.status, 'BLOCKED');
  const stale = await api.draft_order(
    { accountId: 'DU1', draftId: 'draft-1', expectedRevision: 1 },
    context('trade'),
  );
  assert.equal(stale.status, 'BLOCKED');
  const refreshed = await api.draft_order(
    { draftId: 'draft-1', refreshExisting: true },
    context('trade'),
  );
  assert.equal(refreshed.data.draft.brokerOrderId, 'broker-1');
  assert.deepEqual(
    log.map((row) => row[0]),
    ['get', 'get', 'get', 'refresh'],
  );
  assert.deepEqual(refreshed.effects, []);
});

test('reconciliation detects exact fractional discrepancies and conflicting duplicate executions without ledger writes', async () => {
  const account = snapshot();
  account.data.positions[0].quantity = '200.00000001';
  account.data.executions = [
    { executionId: 'fill-1', quantity: '1' },
    { executionId: 'fill-1', quantity: '2' },
    { executionId: 'fill-2', quantity: '1' },
  ];
  const result = await tasks({
    accounts: { snapshot: async () => account },
    ledger: { read: () => ledger() },
  }).reconcile_account(
    {
      accountId: 'DU1',
      snapshotId: 'snapshot-DU1',
      bindings: [{ symbol: 'AAPL', instrumentId: '100', currency: 'USD' }],
    },
    context('broker', 'ledger'),
  );
  assert.equal(result.data.positions[0].difference, '0.00000001');
  assert.equal(result.data.positions[0].status, 'PROPOSED_DIFFERENCE');
  assert.equal(result.data.executions[0].status, 'CONFLICTING_DUPLICATES');
  assert.equal(result.data.ledgerUpdated, false);
  assert.equal(result.data.accountMappingConfirmed, false);
  assert.deepEqual(result.effects, []);
});

test('prediction research combines selected platform list, exact event and explicit outcome book without order capability', async () => {
  const calls = [];
  const prediction = Object.fromEntries(
    ['markets', 'detail', 'orderbook'].map((name) => [
      name,
      async (input) => {
        calls.push([name, input]);
        return provider(
          name === 'detail'
            ? {
                platform: input.platform,
                id: input.id,
                outcomes: [{ label: 'Yes' }, { label: 'No' }],
              }
            : name === 'orderbook'
              ? { marketId: input.id, outcomeIndex: input.outcomeIndex, outcome: 'No' }
              : { event: 'list' },
        );
      },
    ]),
  );
  const api = tasks({ prediction });
  const result = await api.research_prediction(
    {
      question: 'Evaluate resolution terms',
      platforms: ['kalshi'],
      eventIds: [{ platform: 'kalshi', id: 'event-1', outcomeIndex: 1 }],
    },
    context('predict'),
  );
  assert.deepEqual(
    calls.map((row) => row[0]),
    ['markets', 'detail', 'orderbook'],
  );
  assert.equal(calls[2][1].outcomeIndex, 1);
  assert.equal(result.data.orderSubmissionEnabled, false);
  const mismatch = await api.research_prediction(
    { question: 'Event', platforms: ['kalshi'], eventIds: [{ platform: 'polymarket', id: 'x' }] },
    context('predict'),
  );
  assert.equal(mismatch.status, 'BLOCKED');
  assert.equal(calls.length, 3);
});

test('portfolio brief keeps accounts, currencies and source IDs separate and computes explicit concentration', async () => {
  const accounts = { DU1: snapshot(), DU2: snapshot('DU2') };
  accounts.DU2.data.positions = [
    {
      instrumentId: '200',
      symbol: 'SAP',
      assetClass: 'STK',
      currency: 'EUR',
      quantity: '10',
      marketValue: '2000',
    },
  ];
  accounts.DU2.data.cash = [{ currency: 'EUR', cash: '50' }];
  const calls = [];
  const result = await tasks({
    accounts: {
      snapshot: async (accountId, id) => {
        calls.push([accountId, id]);
        return accounts[accountId];
      },
    },
  }).prepare_portfolio_brief(
    {
      accountIds: ['DU1', 'DU2'],
      snapshots: { DU1: 'snapshot-DU1', DU2: 'snapshot-DU2' },
      includeNews: false,
    },
    context('broker', 'portfolio'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.deepEqual(calls, [
    ['DU1', 'snapshot-DU1'],
    ['DU2', 'snapshot-DU2'],
  ]);
  assert.equal(result.data.crossCurrencyTotal, null);
  assert.deepEqual(
    result.data.currencies.map((row) => [row.currency, row.netAssetValue]),
    [
      ['USD', '13000'],
      ['EUR', '2050'],
    ],
  );
  assert.equal(result.data.currencies[0].concentration[0].weightOfGrossPositions, 1);
});

test('missing cash, incomplete positions, unavailable account or future snapshot never turns into a complete NAV', async () => {
  for (const kind of ['cash', 'positions', 'time', 'account']) {
    const account = snapshot();
    if (kind === 'cash') account.data.cash = [];
    if (kind === 'positions') account.data.coverage.positionsComplete = false;
    if (kind === 'time') account.asOf = null;
    const api = tasks({
      accounts: {
        snapshot: async (accountId) => {
          if (accountId === 'DU2') throw new Error('unavailable');
          return account;
        },
      },
    });
    const result = await api.prepare_portfolio_brief(
      { accountIds: kind === 'account' ? ['DU1', 'DU2'] : ['DU1'], includeNews: false },
      context('broker', 'portfolio'),
    );
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.data.currencies[0].netAssetValue, null);
  }
  const future = await tasks({
    accounts: { snapshot: async () => snapshot() },
  }).prepare_portfolio_brief(
    { accountIds: ['DU1'], asOf: '2026-12-05T00:00:00.000Z', includeNews: false },
    context('broker', 'portfolio'),
  );
  assert.deepEqual(future.data.accounts, []);
  assert.deepEqual(future.data.currencies, []);
});

test('portfolio news is optional and never acquires market scope by implication', async () => {
  const log = [];
  const result = await tasks({
    accounts: { snapshot: async () => snapshot() },
    market: market(log),
  }).prepare_portfolio_brief({ accountIds: ['DU1'] }, context('broker', 'portfolio'));
  assert.equal(result.status, 'PARTIAL');
  assert.ok(result.missing.some((row) => row.field === 'market'));
  assert.deepEqual(log, []);
});

test('aborted task cannot perform side effects and cancellation remains an abort', async () => {
  const controller = new AbortController();
  controller.abort(new Error('stop'));
  const log = [];
  await assert.rejects(
    tasks({ orders: orderPorts(log) }).draft_order(
      { accountId: 'DU1', intent: stockIntent },
      { allowedScopes: ['trade'], signal: controller.signal },
    ),
    /stop/,
  );
  assert.deepEqual(log, []);
});

test('research retrieves separate financial statements and requested history; one failed statement stays local', async () => {
  const calls = [];
  const ports = market(calls);
  ports.financials = async (input) => {
    calls.push({ name: 'financials', input });
    if (input.statement === 'balance')
      throw Object.assign(new Error('private upstream detail'), { code: 'SUBSCRIPTION_REQUIRED' });
    return provider([
      {
        symbol: input.symbol,
        date: '2025-12-31',
        reportedCurrency: 'USD',
        period: 'FY',
        kind: input.statement,
      },
    ]);
  };
  const output = await tasks({ market: ports }).research_market(
    {
      question: 'Compare financials',
      symbols: ['AAPL'],
      financialStatements: {
        statements: ['income', 'balance', 'cashflow'],
        period: 'annual',
        limit: 4,
      },
      history: { from: '2025-01-01', to: '2025-12-31' },
    },
    context('market'),
  );
  const security = output.data.securities[0];
  assert.equal(security.statements.balance, null);
  assert.equal(security.statements.cashflow.data[0].kind, 'cashflow');
  assert.deepEqual(security.financials, security.statements.income);
  assert.equal(
    output.missing.some(
      (item) => item.field === 'AAPL.financials.balance' && item.reason === 'SUBSCRIPTION_REQUIRED',
    ),
    true,
  );
  assert.equal(JSON.stringify(output).includes('private upstream detail'), false);
  assert.deepEqual(
    calls.filter((item) => item.name === 'financials').map((item) => item.input.statement),
    ['income', 'balance', 'cashflow'],
  );
  assert.deepEqual(calls.find((item) => item.name === 'history').input, {
    symbol: 'AAPL',
    from: '2025-01-01',
    to: '2025-12-31',
  });
  assert.equal(output.submitted, false);
  const before = calls.length;
  await tasks({ market: ports }).research_market(
    {
      question: 'Only quote',
      symbols: ['AAPL'],
      financialStatements: { statements: [], period: 'annual', limit: 4 },
    },
    context('market'),
  );
  assert.equal(
    calls.slice(before).some((item) => item.name === 'financials'),
    false,
  );
});

test('backtest preserves user-declared provenance without upgrading it to verified provider history', async () => {
  const declaration = {
    source: 'Synthetic research input',
    currency: 'USD',
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED',
  };
  const result = await tasks().backtest_strategy(
    { ...backtestInput, seriesDeclaration: declaration },
    context('compute'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.dataAuthority, 'USER_SUPPLIED_SERIES');
  assert.deepEqual(result.data.requested.seriesDeclaration, declaration);
  assert.ok(result.warnings.some((item) => item.includes('未独立验证')));
  const { series: _series, ...withoutSeries } = backtestInput;
  const denied = await tasks().backtest_strategy(
    { ...withoutSeries, seriesDeclaration: declaration },
    context('compute', 'market'),
  );
  assert.equal(denied.status, 'BLOCKED');
  assert.ok(denied.missing.some((row) => row.field === 'HISTORY_SOURCE_CONFLICT'));
});
