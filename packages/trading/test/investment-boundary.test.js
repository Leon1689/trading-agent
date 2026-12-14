import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeHoldings, derivePlan } from '../../domain/src/investment-assistant.ts';
import { createInvestmentAssistant } from '../investment-assistant.js';
import { TradingError } from '../errors.js';
const fail = (code, message, status) => new TradingError(code, message, status);

test('pure investment clarification never adds an unrequested budget, horizon or weight limit', () => {
  const plan = derivePlan(
    { fields: { name: 'Explicit user plan' } },
    null,
    { actor: 'model', allowedScopes: ['portfolio', 'broker'] },
    fail,
  );
  assert(plan.missing.includes('budget'));
  assert(plan.missing.includes('horizonMonths'));
  assert(plan.missing.includes('maxPositionWeight'));
  assert.equal(plan.fields.budget, undefined);
  assert.equal(plan.status, 'NEEDS_INPUT');
  assert.deepEqual(plan.requiredScopes, ['portfolio', 'broker']);
  assert.equal(plan.orderSubmitted, false);
});

test('known constraint violations remain alongside missing user decisions', () => {
  const plan = derivePlan(
    {
      fields: {
        name: 'User plan',
        weights: { A: 0.6, B: 0.4 },
        maxPositionWeight: 0.5,
        excludedSymbols: ['B'],
      },
    },
    null,
    { actor: 'human' },
    fail,
  );
  assert.deepEqual(plan.violations, ['A:WEIGHT_LIMIT', 'B:EXCLUDED']);
  assert(plan.missing.includes('budget'));
  assert.equal(plan.status, 'NEEDS_INPUT');
});

test('holdings never aggregate currency buckets or convert missing cash into spendable zero', () => {
  const analysis = analyzeHoldings(
    {
      id: 'snap',
      immutable: true,
      data: {
        accountId: 'DU1',
        positions: [
          {
            instrumentId: '1',
            assetClass: 'STK',
            symbol: 'A',
            currency: 'USD',
            quantity: '10',
            marketValue: '100',
          },
          {
            instrumentId: '2',
            assetClass: 'STK',
            symbol: 'B',
            currency: 'EUR',
            quantity: '1',
            marketValue: '90',
          },
        ],
        cash: [{ currency: 'EUR', cash: '10' }],
        coverage: { positionsComplete: true },
      },
    },
    fail,
  );
  assert.equal(analysis.currencies.length, 2);
  assert.equal(analysis.currencies.find((row) => row.currency === 'USD').reportedCash, null);
  assert.equal(analysis.currencies.find((row) => row.currency === 'USD').netAssetValue, null);
  assert.equal(analysis.currencies.find((row) => row.currency === 'EUR').netAssetValue, 100);
  assert.equal(analysis.valuationComplete, false);
  assert(analysis.missing.includes('no_cross_currency_total_without_fx'));
});

test('finite source positions cannot overflow into a fabricated aggregate value', () => {
  assert.throws(
    () =>
      analyzeHoldings(
        {
          id: 'overflow',
          immutable: true,
          data: {
            positions: [
              { instrumentId: '1', currency: 'USD', marketValue: 1e308 },
              { instrumentId: '2', currency: 'USD', marketValue: 1e308 },
            ],
            cash: [],
          },
        },
        fail,
      ),
    { code: 'INVALID_SNAPSHOT' },
  );
});

test('invalid or executable fields are refused before plan persistence or market access', () => {
  let writes = 0;
  const assistant = createInvestmentAssistant({
    store: {
      put: () => {
        writes++;
      },
      require: () => assert.fail('not expected'),
      list: () => [],
      transaction: (work) => work(),
    },
    researchBrief: () => assert.fail('not expected'),
    marketScreen: () => assert.fail('not expected'),
    predictionMarkets: () => assert.fail('not expected'),
    now: () => 0,
    fail,
  });
  for (const fields of [
    { budget: -1 },
    { submit: true },
    { maxPositionWeight: 2 },
    { weights: { A: NaN } },
  ]) {
    assert.throws(() => assistant.plan({ fields }, { actor: 'human' }), { code: 'INVALID_PLAN' });
  }
  assert.equal(writes, 0);
  assert.equal(assistant.store, undefined);
  assert.equal(assistant.execute, undefined);
});
