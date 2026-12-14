import assert from 'node:assert/strict';
import test from 'node:test';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { TASK_INPUT_SCHEMAS } from '../../contracts/src/trading-tasks.ts';
const asOf = '2026-12-09T00:00:00Z';
const envelope = (data) => ({
  source: 'synthetic',
  mode: 'synthetic',
  receivedAt: asOf,
  asOf,
  data,
  missing: [],
});
const input = {
  question: '核对规则',
  platforms: ['kalshi'],
  eventIds: [{ platform: 'kalshi', id: 'EVENT-A', outcomeIndex: 1, outcomeLabel: 'No' }],
};
function fixture(change = {}) {
  const calls = [];
  const tasks = createTradingTasks({
    now: () => Date.parse(asOf),
    createId: () => 'context-task',
    prediction: {
      markets: async () => envelope([]),
      detail: async () =>
        envelope({
          id: 'EVENT-A',
          platform: 'kalshi',
          outcomes: [{ label: 'Yes' }, { label: 'No' }],
          ...change,
        }),
      orderbook: async (request) => {
        calls.push(request);
        return envelope({
          marketId: request.id,
          outcomeIndex: request.outcomeIndex,
          outcome: change.depthLabel ?? 'No',
        });
      },
    },
  });
  return {
    calls,
    run: (value = input, allowedScopes = ['predict']) =>
      tasks.research_prediction(value, { allowedScopes }),
  };
}
test('prediction detail preserves platform, event and selected outcome and reads only that depth', async () => {
  const f = fixture();
  const result = await f.run();
  assert.equal(result.status, 'COMPLETE');
  assert.deepEqual(f.calls, [{ platform: 'kalshi', id: 'EVENT-A', outcomeIndex: 1 }]);
  assert.equal(result.data.events[0].outcomeLabel, 'No');
  assert.equal(result.data.events[0].outcomeIndex, 1);
  assert.equal(result.data.orderSubmissionEnabled, false);
  assert.deepEqual(result.effects, []);
});
test('changed labels, reordered outcomes or mismatched event identity never read or show selected depth', async () => {
  for (const change of [
    { id: 'EVENT-B' },
    { platform: 'polymarket' },
    { outcomes: [{ label: 'No' }, { label: 'Yes' }] },
    { outcomes: [] },
    { outcomes: [null, { label: 'Yes' }, { label: 'No' }] },
  ]) {
    const f = fixture(change);
    const result = await f.run();
    assert.equal(result.status, 'NEEDS_INPUT');
    assert.equal(f.calls.length, 0);
    assert.equal(result.data.events[0].detail, null);
    assert.equal(result.data.events[0].orderbook, null);
    assert.match(result.missing.map((entry) => entry.reason).join(' '), /重新选择/);
  }
});
test('outcome context rejects ambiguous label-only input and cannot gain a research scope', async () => {
  assert.equal(
    TASK_INPUT_SCHEMAS.research_prediction.safeParse({
      ...input,
      eventIds: [{ platform: 'kalshi', id: 'EVENT-A', outcomeLabel: 'No' }],
    }).success,
    false,
  );
  const denied = await fixture().run(input, []);
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
  const mismatch = await fixture().run({
    ...input,
    eventIds: [{ ...input.eventIds[0], platform: 'polymarket' }],
  });
  assert.equal(mismatch.status, 'BLOCKED');
  assert.equal(mismatch.missing[0].field, 'PLATFORM_MISMATCH');
});
test('a changed result between detail and depth reads is rejected after the read', async () => {
  const f = fixture({ depthLabel: 'Yes' });
  const result = await f.run();
  assert.equal(f.calls.length, 1);
  assert.equal(result.status, 'NEEDS_INPUT');
  assert.equal(result.data.events[0].orderbook, null);
});
