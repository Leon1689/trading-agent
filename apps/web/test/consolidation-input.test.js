import assert from 'node:assert/strict';
import { test } from 'node:test';
import { consolidationInput } from '../src/features/positions/consolidation-input.ts';
const available = [
  { id: 's1', accountId: 'DU1' },
  { id: 's2', accountId: 'DU2' },
];
test('multi-account research requires explicit fixed snapshots and never requests news or fresh capture', () => {
  assert.deepEqual(consolidationInput({ DU1: 's1', DU2: 's2', DU3: '' }, available), {
    accountIds: ['DU1', 'DU2'],
    snapshots: { DU1: 's1', DU2: 's2' },
    includeNews: false,
    includeWheel: false,
  });
});
test('missing, mismatched, duplicate and excessive selections are refused', () => {
  for (const selection of [{}, { DU1: 's1' }, { DU1: 's2', DU2: 's1' }, { DU1: 's1', DU2: 'gone' }])
    assert.throws(() => consolidationInput(selection, available));
  assert.throws(() => consolidationInput({ DU1: 's1', DU2: 's2' }, [...available, available[0]]));
  const many = Array.from({ length: 21 }, (_, i) => ({ accountId: `DU${i}`, id: `s${i}` }));
  assert.throws(() =>
    consolidationInput(Object.fromEntries(many.map((item) => [item.accountId, item.id])), many),
  );
});
