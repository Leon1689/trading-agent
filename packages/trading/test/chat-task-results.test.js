import test from 'node:test';
import assert from 'node:assert/strict';
import {
  projectChatTaskResult,
  CHAT_TASK_RESULT_BYTES,
} from '../../contracts/src/chat-task-results.ts';

function result(patch = {}) {
  return {
    task: 'assess_position',
    taskId: 'calculation-1',
    generatedAt: '2026-12-06T00:00:00Z',
    status: 'COMPLETE',
    data: {
      symbol: 'TEST',
      accountId: null,
      snapshotId: null,
      brokerPositions: [],
      ledger: null,
      wheel: null,
      valuation: { price: 10.450583572185565 },
      scenarios: null,
    },
    sources: [],
    missing: [],
    warnings: [],
    nextActions: [],
    effects: [],
    submitted: false,
    ...patch,
    ...(patch.data
      ? {
          data: {
            symbol: 'TEST',
            accountId: null,
            snapshotId: null,
            brokerPositions: [],
            ledger: null,
            wheel: null,
            scenarios: null,
            ...patch.data,
          },
        }
      : {}),
  };
}
const completion = (details, toolName = 'assess_position') => ({
  type: 'tool_execution_end',
  toolName,
  toolCallId: 'call-1',
  result: { details },
});

test('only validated matching trading task results become cards, including blocked tasks', () => {
  const projected = projectChatTaskResult(completion(result()));
  assert.equal(projected.type, 'chat.task.result');
  assert.equal(projected.payload.result.data.valuation.price, 10.450583572185565);
  assert.equal(projectChatTaskResult(completion(result(), 'bash')), null);
  assert.equal(
    projectChatTaskResult({ ...completion(result()), type: 'tool_execution_start' }),
    null,
  );
  assert.equal(
    projectChatTaskResult(completion(result(), 'research_market')).payload.code,
    'INVALID_RESULT',
  );
  assert.equal(
    projectChatTaskResult(completion(result({ submitted: true }))).payload.code,
    'INVALID_RESULT',
  );
  assert.equal(
    projectChatTaskResult(completion(result({ status: 'BLOCKED', data: null }))).payload.result
      .status,
    'BLOCKED',
  );
});

test('unsafe or oversized results produce a bounded notice without storing secret content', () => {
  const cycle = result();
  cycle.data.valuation.self = cycle;
  for (const input of [
    cycle,
    result({ data: { valuation: { price: Infinity } } }),
    result({ data: { valuation: { confirmationToken: 'secret-marker' } } }),
    result({ data: { valuation: { nested: { password: 'secret-marker' } } } }),
  ]) {
    const projected = projectChatTaskResult(completion(input));
    assert.equal(projected.type, 'chat.task.unavailable');
    assert(['UNSAFE_RESULT', 'INVALID_RESULT'].includes(projected.payload.code));
    assert(!JSON.stringify(projected).includes('secret-marker'));
  }
  const tooLarge = projectChatTaskResult(
    completion(result({ warnings: ['x'.repeat(CHAT_TASK_RESULT_BYTES)] })),
  );
  assert.equal(tooLarge.payload.code, 'RESULT_TOO_LARGE');
  assert(JSON.stringify(tooLarge).length < 1000);
  const optional = projectChatTaskResult(
    completion(result({ data: { valuation: { price: 1, missing: undefined } } })),
  );
  assert.equal(optional.type, 'chat.task.result');
  assert.equal('missing' in optional.payload.result.data.valuation, false);
});
