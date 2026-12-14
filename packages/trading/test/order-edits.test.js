import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeOrderFields } from '../../domain/src/order-edits.ts';

test('changing an instrument cannot silently reuse the displayed old contract or multiplier', () => {
  const original = {
    symbol: 'AAA',
    assetClass: 'OPTION',
    right: 'CALL',
    expiration: '2027-01-15',
    strike: '100',
    conid: 10,
    multiplier: 100,
    quantity: 1,
  };
  for (const patch of [
    { symbol: 'BBB' },
    { strike: '101' },
    { right: 'PUT' },
    { expiration: '2027-02-19' },
  ]) {
    const merged = mergeOrderFields(original, { ...original, ...patch });
    assert.equal(merged.conid, undefined);
    assert.equal(merged.multiplier, undefined);
  }
  assert.equal(original.conid, 10);
  assert.equal(mergeOrderFields(original, { quantity: 2 }).conid, 10);
  assert.equal(mergeOrderFields(original, {}, ['strike']).conid, undefined);
  const explicit = mergeOrderFields(original, { symbol: 'BBB', conid: 20, multiplier: 10 });
  assert.equal(explicit.conid, 20);
  assert.equal(explicit.multiplier, 10);
  assert.equal(mergeOrderFields(original, { symbol: 'BBB', conid: 20 }).multiplier, undefined);
});

test('explicit deletions, stock conversion and initial incomplete drafts preserve their intended field semantics', () => {
  const initial = { assetClass: 'OPTION', symbol: 'AAA', multiplier: 100, strike: '100' };
  assert.deepEqual(mergeOrderFields({}, initial), initial);
  const stock = mergeOrderFields(
    { ...initial, conid: 10, right: 'CALL', expiration: '2027-01-15' },
    { assetClass: 'STOCK' },
  );
  for (const key of ['conid', 'right', 'strike', 'expiration', 'multiplier'])
    assert.equal(stock[key], undefined);
  assert.deepEqual(
    mergeOrderFields({ symbol: 'AAA', quantity: 2, limitPrice: '100' }, { quantity: 3 }, [
      'limitPrice',
    ]),
    { symbol: 'AAA', quantity: 3 },
  );
});
