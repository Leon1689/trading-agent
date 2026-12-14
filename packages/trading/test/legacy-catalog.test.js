import assert from 'node:assert/strict';
import { test } from 'node:test';
import { catalog, validateInput } from '../catalog.js';
import { validateLegacyCatalog } from '../../contracts/src/legacy-operation.ts';

const shape = {
  type: 'object',
  additionalProperties: false,
  required: ['mode', 'count'],
  properties: {
    mode: { type: 'string', enum: ['READ_ONLY', 'PAPER'] },
    count: { type: 'number', minimum: 1, maximum: 3 },
    note: { type: 'string' },
    flag: { type: 'boolean' },
    rows: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: { id: { type: 'string' } },
      },
    },
  },
};
test('legacy zod validation preserves strict field semantics without coercing or changing caller input', () => {
  const value = { mode: 'READ_ONLY', count: 2, rows: [{ id: 'x' }] };
  const copy = structuredClone(value);
  assert.equal(validateInput(value, shape), undefined);
  assert.deepEqual(value, copy);
  for (const invalid of [
    { ...value, count: '2' },
    { ...value, count: 0 },
    { ...value, count: 4 },
    { ...value, count: NaN },
    { ...value, mode: 'LIVE' },
    { ...value, extra: true },
    { ...value, note: undefined },
    { ...value, flag: 1 },
    { ...value, rows: [{ id: 1 }] },
    { ...value, rows: [{}] },
  ])
    assert.throws(() => validateInput(invalid, shape));
  assert.throws(
    () => validateInput({ ...value, mode: 'private-secret' }, shape),
    (error) => !error.message.includes('private-secret'),
  );
});
test('open legacy JSON fields reject cycles, nonfinite values, pollution keys and excessive depth before schema recursion', () => {
  const schema = { type: 'object', additionalProperties: true };
  const cyclic = {};
  cyclic.self = cyclic;
  let deep = {};
  for (let i = 0; i < 22; i++) deep = { child: deep };
  for (const invalid of [
    cyclic,
    deep,
    { nested: { value: Infinity } },
    { nested: { method() {} } },
    new Date(),
    JSON.parse('{"nested":{"__proto__":{"polluted":true}}}'),
  ])
    assert.throws(() => validateInput(invalid, schema));
  assert.throws(() => validateInput({}, schema, 'args', 21));
  assert.throws(() => validateInput([], { type: 'array' }));
  assert.throws(() =>
    validateInput(Array(20001).fill('x'), { type: 'array', items: { type: 'string' } }),
  );
});
test('typed compatibility catalog rejects duplicate operations, authority inconsistencies and malformed metadata', () => {
  assert.equal(validateLegacyCatalog(catalog).length, 122);
  assert.throws(() => validateLegacyCatalog([...catalog, catalog[0]]));
  assert.throws(() => validateLegacyCatalog([{ ...catalog[0], kind: 'human', model: true }]));
  assert.throws(() => validateLegacyCatalog([{ ...catalog[0], submit: true }]));
  assert.throws(() =>
    validateLegacyCatalog([
      {
        ...catalog[0],
        inputSchema: {
          type: 'object',
          properties: { n: { type: 'number', minimum: 2, maximum: 1 } },
        },
      },
    ]),
  );
  assert.throws(() => validateLegacyCatalog([{ ...catalog[0], scope: 'arbitraryNetwork' }]));
});
