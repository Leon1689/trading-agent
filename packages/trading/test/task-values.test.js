import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toJson, TradingTaskError } from '../../application/src/tasks/common.ts';
import { TradingTaskError as PublicTaskError } from '../../application/src/trading-tasks.ts';

test('task value normalization validates JSON and credential keys without an unchecked cast', () => {
  assert.deepEqual(toJson({ a: null, optional: undefined, rows: [{ value: '0.001' }] }), {
    a: null,
    rows: [{ value: '0.001' }],
  });
  assert.equal(toJson(false), false);
  assert.equal(toJson(null), null);
  for (const value of [
    { rows: [{ apiKey: 'must-not-escape' }] },
    { value: { password: 'must-not-escape' } },
    { toJSON: () => ({ authorization: 'must-not-escape' }) },
  ])
    assert.throws(() => toJson(value));
  assert.throws(
    () => toJson({ value: Infinity }),
    (error) => error instanceof TradingTaskError && error.code === 'INVALID_RESULT',
  );
  const cycle = {};
  cycle.child = cycle;
  assert.throws(() => toJson(cycle));
  assert.throws(() => toJson({ value: 1n }));
  assert.throws(
    () => toJson(undefined),
    (error) => error.code === 'INVALID_RESULT',
  );
  assert.equal(PublicTaskError, TradingTaskError);
});
