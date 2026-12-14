import { test } from 'node:test';
import assert from 'node:assert/strict';
import { predictionWatchResearch } from '../src/features/chat/research/watchlist-input.ts';
test('saved market references map to the existing strict research task without execution or account fields', () => {
  const value = predictionWatchResearch({
    platform: 'kalshi',
    marketId: 'EVENT-1',
    title: 'A reference',
  });
  assert.deepEqual(value.platforms, ['kalshi']);
  assert.equal(value.detailsOnly, true);
  assert.deepEqual(value.eventIds, [{ platform: 'kalshi', id: 'EVENT-1' }]);
  assert.equal('submit' in value, false);
  assert.equal('accountId' in value, false);
  assert.throws(() =>
    predictionWatchResearch({ platform: 'unrecognized', marketId: '1', title: 'Unknown' }),
  );
});
