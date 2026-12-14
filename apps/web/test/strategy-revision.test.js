import test from 'node:test';
import assert from 'node:assert/strict';
import {
  revisionValues,
  buildRevisionInput,
  revisionDifferences,
} from '../src/features/chat/strategy-revision.ts';
import {
  revisionAnswers,
  revisionSources,
} from '../../../packages/trading/test/strategy-revision-fixture.js';
const version = () => ({
  id: 'v1',
  strategyId: 's1',
  version: 1,
  fields: structuredClone(revisionAnswers),
  parameterSources: revisionSources,
  requiredScopes: ['portfolio'],
  status: 'READY',
  running: false,
  isLatest: true,
  archivedAt: null,
});
function form(v, overrides = {}) {
  const f = new FormData();
  for (const [key, value] of Object.entries({
    ...revisionValues(v),
    intent: 'Explicit revision',
    accepted: 'on',
    ...overrides,
  }))
    f.set(key, String(value));
  return f;
}
test('revision prefill retains zero, explicit NONE, original rules and user proposal sources without template defaults', () => {
  const v = version();
  const initial = structuredClone(v);
  const fields = revisionValues(v);
  assert.equal(fields.earningsExclusionSessions, '0');
  assert.equal(fields.stopLossFraction, 'NONE');
  assert.equal(fields.lookbackSessions, '20');
  assert.equal(fields.intent, '');
  const input = buildRevisionInput(v, form(v, { lookbackSessions: 12, budget: 12000 }));
  assert.equal(input.strategyId, 'v1');
  assert.equal(input.expectedVersion, 1);
  assert.equal(input.previewOnly, true);
  assert.equal(input.answers.budget, 12000);
  assert.equal(input.answers.rulePlan.lookbackSessions, 12);
  assert.equal(input.answers.rulePlan.risk.stopLossFraction, null);
  assert.deepEqual(v, initial);
  delete v.fields.rulePlan.lookbackSessions;
  assert.equal(revisionValues(v).lookbackSessions, undefined);
  assert.throws(() => buildRevisionInput(v, form(v)));
});
test('revision requires acceptance, current visible version, live strategy and precise finite inputs', () => {
  const v = version();
  for (const changed of [
    { accepted: '' },
    { budget: 'NaN' },
    { intent: '' },
    { stopLossFraction: '' },
  ])
    assert.throws(() => buildRevisionInput(v, form(v, changed)));
  for (const isLatest of [false, null, undefined])
    assert.throws(() => buildRevisionInput({ ...v, isLatest }, form(v)));
  assert.throws(() => buildRevisionInput({ ...v, archivedAt: '2026-12-08T00:00:00Z' }, form(v)));
});
test('portfolio revision preserves explicit weights and can clear exclusions without erasing optional historical limits', () => {
  const v = version();
  delete v.fields.rulePlan;
  v.fields.weights = { AAA: 0.6, BBB: 0.4 };
  v.fields.maxPositionWeight = 0.8;
  v.fields.excludedSymbols = ['CCC'];
  v.fields.pauseDrawdown = 0.15;
  const input = buildRevisionInput(v, form(v, { excludedSymbols: '', pauseDrawdown: '' }));
  assert.deepEqual(input.answers.weights, { AAA: 0.6, BBB: 0.4 });
  assert.deepEqual(input.answers.excludedSymbols, []);
  assert.equal(input.answers.pauseDrawdown, undefined);
  const rows = revisionDifferences(
    { budget: 1000, rulePlan: { risk: { stopLossFraction: null } }, compiledRule: { x: 1 } },
    { budget: 2000, rulePlan: { risk: { stopLossFraction: 0.1 } }, compiledRule: { x: 2 } },
  );
  assert.deepEqual(
    rows.map((r) => r.field),
    ['budget', 'rulePlan.risk.stopLossFraction'],
  );
  assert.equal(rows[1].before, 'null');
});
