import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRuleBacktestInput,
  readRuleBacktestFile,
} from '../src/features/chat/rule-backtest-input.ts';
import { revisionRuleData } from '../../../packages/trading/test/strategy-revision-fixture.js';
function form(overrides = {}) {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    from: '2026-01-02',
    to: '2026-01-30',
    capital: '12345',
    costBps: '10',
    annualRiskFreeRate: '0',
    periodsPerYear: '252',
    benchmark: 'BENCH',
    acknowledged: 'on',
    ...overrides,
  }))
    f.set(k, v);
  return f;
}
test('rule replay uses exact version, dates, budget and one-way costs; saving and benchmark omission require explicit choices', () => {
  const data = revisionRuleData();
  const input = buildRuleBacktestInput('fixed-v2', form(), data);
  assert.equal(input.strategyVersionId, 'fixed-v2');
  assert.equal(input.capital, 12345);
  assert.deepEqual(input.range, { from: '2026-01-02', to: '2026-01-30' });
  assert.equal(input.costs.costBps, 10);
  assert.equal(input.benchmark, 'BENCH');
  assert.equal(input.saveRun, false);
  const saved = buildRuleBacktestInput(
    'fixed-v2',
    form({ saveRun: 'on', benchmark: 'NONE' }),
    data,
  );
  assert.equal(saved.saveRun, true);
  assert.equal(saved.benchmark, undefined);
  assert.deepEqual(saved.ruleData, data);
  for (const changed of [
    { capital: '' },
    { costBps: '' },
    { benchmark: '' },
    { capital: 'NaN' },
    { from: '2026-02-01' },
    { acknowledged: '' },
  ])
    assert.throws(() => buildRuleBacktestInput('v2', form(changed), data));
});
test('uploaded rule data rejects wrong extension, size, UTF-8, malformed JSON and canceled reads', async () => {
  const signal = new AbortController().signal;
  const text = JSON.stringify(revisionRuleData());
  assert.deepEqual(
    await readRuleBacktestFile(new File([text], 'data.json'), signal),
    revisionRuleData(),
  );
  for (const file of [
    new File([text], 'data.txt'),
    new File([], 'empty.json'),
    new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'large.json'),
    new File([new Uint8Array([255])], 'bad.json'),
    new File(['{"currency":"USD"}'], 'missing.json'),
  ])
    await assert.rejects(readRuleBacktestFile(file, signal));
  await assert.rejects(readRuleBacktestFile(new File([text], 'data.json'), AbortSignal.abort()));
});
