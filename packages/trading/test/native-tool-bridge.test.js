import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeToolBridge } from '../../agent-runtime/src/native-tool-bridge.ts';
import {
  emptyUsage,
  PiRunError,
  redactCredential,
} from '../../agent-runtime/src/runtime-support.ts';

const key = 'fixture-only-credential';
const result = (text = 'done', extra = {}) => ({ content: [{ type: 'text', text }], ...extra });
const flush = () => new Promise((resolve) => setImmediate(resolve));
function fixture(execute = async () => result(), options = {}) {
  const controller = new AbortController();
  let closed = false;
  let failure;
  const definition = {
    name: 'research_market',
    label: 'Research',
    description: 'fixture tool',
    parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    execute,
  };
  const ports = {
    sanitize: (value) => redactCredential(value, key),
    failure: () => failure,
    rememberFailure: (error) => {
      failure ??= error;
    },
    closed: () => closed,
    ...options.ports,
  };
  const bridge = createNativeToolBridge([definition], options.limit ?? 3, controller.signal, ports);
  return {
    bridge,
    controller,
    definition,
    currentFailure: () => failure,
    close: () => {
      closed = true;
    },
    fail: () => {
      failure = new PiRunError('AUDIT_FAILURE', 'test failure');
    },
    call: (args = { text: 'question' }, signal, update) =>
      bridge.tools[0].execute('call-id', args, signal, update),
  };
}

test('tool bridge retains the selected schema and implementation, sequential execution and accurate attempt counts', async () => {
  let executed = 0;
  const f = fixture(async () => {
    executed++;
    return result('ok');
  });
  assert.equal(f.bridge.tools[0].parameters, f.definition.parameters);
  assert.equal(f.bridge.tools[0].label, 'Research');
  assert.equal(f.bridge.tools[0].executionMode, 'sequential');
  f.definition.execute = () => {
    throw Error('replacement must not execute');
  };
  assert.equal((await f.call()).content[0].text, 'ok');
  assert.equal(executed, 1);
  assert.deepEqual(f.bridge.usage(), { toolCalls: 1, executedToolCalls: 1 });
});

test('an already-cancelled tool signal, cancelled turn or closed host never invokes an execution function', async () => {
  for (const reason of ['tool', 'turn', 'closed', 'failure']) {
    let executed = 0;
    const f = fixture(() => {
      executed++;
      return result();
    });
    const tool = new AbortController();
    if (reason === 'tool') tool.abort();
    if (reason === 'turn') f.controller.abort();
    if (reason === 'closed') f.close();
    if (reason === 'failure') f.fail();
    const output = await f.call({}, tool.signal);
    assert.equal(output.isError, true);
    assert.equal(output.terminate, true);
    assert.equal(output.details.code, reason === 'failure' ? 'AUDIT_FAILURE' : 'CANCELLED');
    assert.equal(executed, 0);
    assert.deepEqual(f.bridge.usage(), { toolCalls: 1, executedToolCalls: 0 });
  }
});

test('cancellation while projecting arguments is rechecked before executing a tool', async () => {
  let executed = 0;
  let f;
  f = fixture(
    () => {
      executed++;
      return result();
    },
    {
      ports: {
        sanitize: (value) => {
          f.controller.abort();
          return value;
        },
      },
    },
  );
  const output = await f.call();
  assert.equal(output.isError, true);
  assert.equal(output.terminate, true);
  assert.equal(executed, 0);
  assert.equal(f.bridge.usage().executedToolCalls, 0);
});

test('the shared call budget fails closed and never permits a later call after its terminal limit', async () => {
  let executed = 0;
  const f = fixture(
    () => {
      executed++;
      return result();
    },
    { limit: 1 },
  );
  await f.call();
  const exceeded = await f.call();
  assert.equal(exceeded.details.code, 'TOOL_CALL_LIMIT');
  assert.equal(exceeded.terminate, true);
  assert.equal(f.currentFailure().code, 'TOOL_CALL_LIMIT');
  await f.call();
  assert.equal(executed, 1);
  assert.deepEqual(f.bridge.usage(), { toolCalls: 3, executedToolCalls: 1 });
  const zero = fixture(
    () => {
      throw Error('must not execute');
    },
    { limit: 0 },
  );
  assert.equal((await zero.call()).details.code, 'TOOL_CALL_LIMIT');
});

test('credentials are redacted in arguments, progress, structured results and final native image metadata', async () => {
  const updates = [];
  let received;
  const f = fixture((_id, args, _signal, update) => {
    received = args;
    update(result(key, { details: { apiKey: key } }));
    return {
      content: [
        { type: 'text', text: key },
        { type: 'image', data: 'fixture-image', mimeType: 'image/png', extension: 'kept' },
      ],
      details: { message: key },
      structuredContent: { password: key },
      usage: emptyUsage(),
    };
  });
  const input = { text: key, authorization: 'private' };
  const output = await f.call(input, undefined, (value) => updates.push(value));
  assert.equal(input.text, key);
  assert.deepEqual(received, { text: '[REDACTED]', authorization: '[REDACTED]' });
  assert.equal(updates[0].content[0].text, '[REDACTED]');
  assert.equal(output.content[0].text, '[REDACTED]');
  assert.deepEqual(output.content[1], {
    type: 'image',
    data: 'fixture-image',
    mimeType: 'image/png',
    extension: 'kept',
  });
  assert.deepEqual(output.usage, emptyUsage());
  assert.equal(JSON.stringify(output).includes(key), false);
});

test('malformed progress is dropped and malformed final content or usage cannot masquerade as successful output', async () => {
  for (const invalid of [
    null,
    { content: 'text' },
    { content: [{ type: 'text', text: false }] },
    { content: [{ type: 'image', data: 'missing mime' }] },
    result('bad usage', { usage: { input: Infinity } }),
  ]) {
    const updates = [];
    const f = fixture((_id, _args, _signal, update) => {
      update(invalid);
      return invalid;
    });
    assert.equal(
      (await f.call({}, undefined, (value) => updates.push(value))).details.code,
      'INVALID_TOOL_RESULT',
    );
    assert.equal(updates.length, 0);
  }
  const cyclic = {};
  cyclic.self = cyclic;
  const f = fixture(() => result('cycle', { details: cyclic }));
  assert.equal((await f.call()).isError, true);
});

test('only a matching validated BLOCKED task result retains its actionable failure details', async () => {
  const task = {
    task: 'research_market',
    taskId: 'fixture-task',
    generatedAt: '2026-12-06T00:00:00Z',
    status: 'BLOCKED',
    data: null,
    sources: [],
    missing: [{ field: 'source', reason: 'Need source data' }],
    warnings: [],
    nextActions: [],
    effects: [],
    submitted: false,
  };
  const valid = fixture(() =>
    result('Ask for missing source data', { isError: true, details: task }),
  );
  assert.deepEqual((await valid.call()).details, task);
  for (const details of [
    { ...task, task: 'assess_position' },
    { ...task, submitted: true },
    { code: 'SOURCE_UNAVAILABLE', secret: key },
  ]) {
    const f = fixture(() => result('raw diagnostic ' + key, { isError: true, details }));
    const output = await f.call();
    assert.equal(output.isError, true);
    assert.equal(JSON.stringify(output).includes('raw diagnostic'), false);
    assert.equal(JSON.stringify(output).includes(key), false);
  }
});

test('in-flight cancellation and host closure suppress late progress without claiming a started operation was rolled back', async () => {
  for (const mode of ['cancel', 'close']) {
    let resolve;
    let report;
    let executed = 0;
    const updates = [];
    const f = fixture((_id, _args, _signal, update) => {
      executed++;
      report = update;
      return new Promise((done) => {
        resolve = done;
      });
    });
    const pending = f.call({}, undefined, (value) => updates.push(value));
    if (mode === 'cancel') f.controller.abort();
    else f.close();
    report(result('late'));
    resolve(result('late final'));
    const output = await pending;
    await flush();
    assert.equal(output.isError, true);
    assert.equal(output.terminate, true);
    assert.equal(updates.length, 0);
    assert.equal(executed, 1);
    assert.equal(f.bridge.usage().executedToolCalls, 1);
  }
});

test('progress callback failures remain tool failures and cannot turn a failed write into a success claim', async () => {
  const f = fixture((_id, _args, _signal, update) => {
    update(result('progress'));
    return result('success');
  });
  const output = await f.call({}, undefined, () => {
    throw Object.assign(Error('private ' + key), { code: 'AUDIT_FAILURE' });
  });
  assert.equal(output.isError, true);
  assert.equal(output.details.code, 'AUDIT_FAILURE');
  assert.equal(JSON.stringify(output).includes(key), false);
});
