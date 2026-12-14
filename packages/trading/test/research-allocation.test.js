import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateResearchBudget } from '../../domain/src/research-allocation.ts';
import { ResearchAllocationSchema } from '../../contracts/src/research-allocation.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { TradingService } from '../service.js';

const fields = {
  name: '明确研究组合',
  objective: '比较预算情景',
  horizonMonths: 12,
  budget: 100.01,
  currency: 'USD',
  riskTolerance: 'MODERATE',
  maxPositionWeight: 0.6,
  weights: { BBB: 0.5, AAA: 0.5 },
};
const cents = (text) => BigInt(text.replace('.', ''));

test('research allocation preserves exact budget with stable largest-remainder ties', () => {
  const input = structuredClone(fields);
  const result = ResearchAllocationSchema.parse(allocateResearchBudget(input));
  assert.equal(result.status, 'READY');
  assert.deepEqual(result.rows, [
    { symbol: 'BBB', weight: 0.5, amount: '50.00' },
    { symbol: 'AAA', weight: 0.5, amount: '50.01' },
  ]);
  assert.equal(result.total, '100.01');
  assert.equal(result.orderSubmitted, false);
  assert.deepEqual(input, fields);
  const reversed = allocateResearchBudget({ ...fields, weights: { AAA: 0.5, BBB: 0.5 } });
  assert.deepEqual(
    Object.fromEntries(result.rows.map((r) => [r.symbol, r.amount])),
    Object.fromEntries(reversed.rows.map((r) => [r.symbol, r.amount])),
  );
});

test('cent conservation holds for small budgets and decimal/exponent weights without normalization', () => {
  for (const budget of [0.01, 0.02, 1, 100.01, 1000000000]) {
    for (const weights of [
      { A: 0.1, B: 0.2, C: 0.7 },
      { A: 1e-7, B: 0.9999999 },
      { A: 0.3333, B: 0.3333, C: 0.3334 },
    ]) {
      const result = ResearchAllocationSchema.parse(
        allocateResearchBudget({ ...fields, budget, maxPositionWeight: 1, weights }),
      );
      assert.equal(result.status, 'READY');
      assert.equal(
        result.rows.reduce((sum, row) => sum + cents(row.amount), 0n),
        cents(result.budget),
      );
      assert.deepEqual(
        result.rows.map((row) => row.weight),
        Object.values(weights),
      );
    }
  }
  const tiny = allocateResearchBudget({
    ...fields,
    budget: 0.01,
    weights: { A: 0.3333, B: 0.3333, C: 0.3334 },
  });
  assert.deepEqual(
    tiny.rows.map((row) => row.amount),
    ['0.00', '0.00', '0.01'],
  );
});

test('missing preference, budget, currency or limit produces questions and no allocation amounts', () => {
  for (const key of ['budget', 'currency', 'riskTolerance', 'maxPositionWeight', 'weights']) {
    const input = { ...fields };
    delete input[key];
    const result = ResearchAllocationSchema.parse(allocateResearchBudget(input));
    assert.equal(result.status, 'NEEDS_INPUT');
    assert.ok(result.issues.some((issue) => issue.field === key));
    assert.deepEqual(result.rows, []);
    assert.equal('budget' in result, false);
  }
});

test('constraint conflicts and non-cent or inexact-weight input never silently change the proposal', () => {
  for (const patch of [
    { budget: 100.001 },
    { budget: Infinity },
    { budget: 0 },
    { budget: 1e10 },
    { weights: { A: 0.3333333333, B: 0.6666666666 } },
    { weights: { A: -1, B: 2 } },
    { maxPositionWeight: 0.4 },
    { excludedSymbols: ['AAA'] },
    { currency: 'usd' },
  ]) {
    const input = { ...fields, ...patch };
    const before = structuredClone(input);
    const result = allocateResearchBudget(input);
    assert.equal(result.status, 'NEEDS_INPUT');
    assert.deepEqual(result.rows, []);
    assert.deepEqual(input, before);
  }
});

test('allocation response rejects inconsistent budgets, duplicate symbols and unknown authority fields', () => {
  const valid = allocateResearchBudget(fields);
  for (const changed of [
    { ...valid, total: '100.00' },
    { ...valid, total: 'invalid' },
    { ...valid, rows: valid.rows.map((row) => ({ ...row, symbol: 'AAA' })) },
    { ...valid, rows: [{ ...valid.rows[0], amount: '10.00' }, valid.rows[1]] },
    { ...valid, approved: true },
  ])
    assert.equal(ResearchAllocationSchema.safeParse(changed).success, false);
});

test('the existing strategy task clarifies missing constraints and previews without persistence', async () => {
  let saves = 0;
  const tasks = createTradingTasks({
    now: () => 0,
    createId: () => 'allocation-task',
    strategies: {
      getVersion: () => null,
      saveVersion: () => {
        saves++;
        throw Error('preview cannot save');
      },
    },
  });
  const context = { allowedScopes: ['portfolio'] };
  const missing = await tasks.design_strategy(
    { intent: '组合研究', answers: { weights: fields.weights } },
    context,
  );
  assert.equal(missing.status, 'NEEDS_INPUT');
  assert.equal(missing.data.researchAllocation.status, 'NEEDS_INPUT');
  const complete = await tasks.design_strategy({ intent: '组合研究', answers: fields }, context);
  assert.equal(complete.status, 'COMPLETE');
  assert.equal(complete.data.researchAllocation.total, '100.01');
  assert.equal(complete.data.strategy.parameterSources.weights, 'PROPOSED');
  assert.deepEqual(complete.effects, []);
  assert.equal(saves, 0);
  const denied = await tasks.design_strategy(
    { intent: '组合研究', answers: fields },
    { allowedScopes: [] },
  );
  assert.equal(denied.status, 'BLOCKED');
});

test('saved allocation strategy preserves versions and constraints without broker or approval ports', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'allocation-test-'));
  const service = new TradingService({ path: join(directory, 'store.sqlite') });
  try {
    const tasks = service.modelTools(['portfolio', 'researchWrite']);
    assert.equal(tasks.length, 10);
    const tool = tasks.find((candidate) => candidate.name === 'design_strategy');
    const result = await tool.execute('allocation-save', {
      intent: '明确研究预算',
      answers: fields,
      previewOnly: false,
    });
    const value = result.details;
    assert.equal(value.data.strategy.persisted, true);
    assert.equal(value.data.strategy.running, false);
    assert.equal(value.data.researchAllocation.total, '100.01');
    const saved = service.store.require('taskStrategyVersion', value.data.strategy.id);
    assert.equal(saved.fields.budget, fields.budget);
    assert.deepEqual(saved.fields.weights, fields.weights);
    assert.equal(service.store.list('orderIntent').length, 0);
    assert.equal(service.store.list('approval').length, 0);
  } finally {
    await service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
