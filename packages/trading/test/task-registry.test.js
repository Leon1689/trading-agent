import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import {
  createTaskTools,
  presentTaskResult,
  taskToolInventory,
} from '../../agent-runtime/src/task-tools.ts';
import {
  TRADING_TASK_DESCRIPTORS,
  TRADING_TASK_NAMES,
  TaskResultSchema,
} from '../../contracts/src/trading-tasks.ts';
import { createTaskRuntime } from '../task-composition.js';
import { registerCompatibilityTaskTools } from '../agent.js';
import optionalExtension from '../../../.pi/extensions/trading.js';
import nativeBridge from '../pi-native-bridge.js';

function captureExtension() {
  const tools = [];
  const events = new Map();
  return {
    tools,
    events,
    registerTool: (tool) => tools.push(tool),
    on: (name, fn) => {
      events.set(name, fn);
      return () => events.delete(name);
    },
  };
}
const schemas = (tools) =>
  tools
    .filter((tool) => TRADING_TASK_NAMES.includes(tool.name))
    .map((tool) => ({ name: tool.name, parameters: tool.parameters }));

test('standalone, optional native extension, IPC and compatibility host register identical ten task schemas', async (t) => {
  const tools = createTaskRuntime({}).modelTools({ allowedScopes: ['compute'] });
  const expected = schemas(tools);
  assert.equal(expected.length, 10);
  const originalConfig = process.env.PI_TRADING_CONFIG;
  delete process.env.PI_TRADING_CONFIG;
  t.after(() => {
    if (originalConfig === undefined) delete process.env.PI_TRADING_CONFIG;
    else process.env.PI_TRADING_CONFIG = originalConfig;
  });
  const extension = captureExtension();
  optionalExtension(extension);
  assert.deepEqual(schemas(extension.tools), expected);
  assert.equal(extension.tools.filter((tool) => tool.defaultActive !== false).length, 10);
  assert.deepEqual(
    extension.tools
      .filter((tool) => tool.defaultActive === false)
      .map((tool) => tool.name)
      .sort(),
    ['bash', 'edit', 'read', 'write'],
  );
  const legacy = [];
  registerCompatibilityTaskTools(
    { effect: (setup) => setup(), tools: { register: (tool) => legacy.push(tool) } },
    tools,
    { active: new Set(), shutdown: new AbortController() },
  );
  assert.deepEqual(schemas(legacy), expected);
  const originalSend = process.send;
  const connectedDescriptor = Object.getOwnPropertyDescriptor(process, 'connected');
  Object.defineProperty(process, 'connected', { value: true, configurable: true });
  let failNextSend = false;
  const bridge = captureExtension();
  process.send = (message, callback) => {
    if (failNextSend) {
      queueMicrotask(() => callback(Error('synthetic IPC failure')));
      return false;
    }
    if (message.type === 'ready')
      queueMicrotask(() =>
        process.emit('message', {
          bridge: 'pi-trading-v1',
          type: 'init',
          tools: JSON.parse(JSON.stringify(tools)),
          modelAuth: null,
          scopes: ['compute'],
          policy: 'test policy',
        }),
      );
    return true;
  };
  try {
    await nativeBridge(bridge);
    assert.deepEqual(schemas(bridge.tools), expected);
    failNextSend = true;
    const failed = await bridge.tools
      .find((tool) => tool.name === 'assess_position')
      .execute('wrapper-test', {});
    assert.equal(failed.content[0].text, 'Session closed');
    assert.equal(process.listenerCount('disconnect'), 0);
  } finally {
    bridge.events.get('session_shutdown')?.();
    if (connectedDescriptor) Object.defineProperty(process, 'connected', connectedDescriptor);
    else delete process.connected;
    if (originalSend === undefined) delete process.send;
    else process.send = originalSend;
  }
  for (const tool of tools) assert.equal(/confirm|submit/.test(tool.name), false);
});

test('registry inventory separates ten trading tasks from explicitly enabled native and external tools', () => {
  assert.equal(taskToolInventory().total, 10);
  const explicit = taskToolInventory(['read', 'bash', 'edit', 'write']);
  assert.equal(explicit.tradingTaskCount, 10);
  assert.equal(explicit.nativeToolCount, 4);
  assert.equal(explicit.total, 14);
  assert.equal(taskToolInventory(['read'], ['mcp_fixture']).total, 12);
  assert.throws(() => taskToolInventory(['research_market']), /unique/);
  for (const descriptor of TRADING_TASK_DESCRIPTORS) {
    assert.ok(['READ', 'RESEARCH_WRITE', 'DRAFT_WRITE'].includes(descriptor.effect));
    assert.ok(descriptor.timeoutMs > 0 && descriptor.resultBudget >= 2048);
    assert.equal(descriptor.supportsCancellation, true);
    assert.equal(descriptor.version, '1.0.0');
    assert.equal(
      z.toJSONSchema(descriptor.inputSchema, { io: 'input' }).additionalProperties,
      false,
    );
  }
});

test('task timeout returns promptly and the late provider cannot persist after its lease expired', async () => {
  const runtime = createTaskRuntime({});
  let mutated = false;
  let finish;
  const blocked = new Promise((resolve) => {
    finish = resolve;
  });
  const handlers = {
    ...runtime.tasks,
    research_market: async (_input, context) => {
      await blocked;
      context.assertCurrent();
      mutated = true;
    },
  };
  const tool = createTaskTools(handlers, {
    allowedScopes: ['market'],
    limits: { timeoutMs: 10 },
  }).find((tool) => tool.name === 'research_market');
  // Keep the test event loop alive; production also has the server/provider lifecycle.
  const release = setTimeout(() => finish(), 50);
  const result = await tool.execute('timeout', { question: 'test' });
  assert.equal(result.isError, true);
  assert.equal(result.details.error.code, 'TASK_TIMEOUT');
  finish();
  await new Promise((resolve) => setImmediate(resolve));
  clearTimeout(release);
  assert.equal(mutated, false);
});

test('oversized model presentation declares omissions without modifying full financial results', async () => {
  const result = await createTaskRuntime({}).tasks.assess_position(
    {
      symbol: 'TEST',
      valuation: {
        model: 'BLACK_SCHOLES',
        right: 'CALL',
        spot: 100,
        strike: 100,
        timeYears: 1,
        rate: 0.05,
        dividendYield: 0,
        volatility: 0.2,
      },
    },
    { allowedScopes: ['compute'] },
  );
  result.warnings.push('Long source explanation '.repeat(1000));
  const before = structuredClone(result);
  const text = presentTaskResult(result, 2048, 20);
  const summary = TaskResultSchema.parse(JSON.parse(text));
  assert.ok(Buffer.byteLength(text) < 2048);
  assert.equal(summary.status, 'PARTIAL');
  assert.equal(summary.data, null);
  assert.ok(summary.delivery.omittedPaths.includes('data'));
  assert.deepEqual(result, before);
  assert.ok(result.data.valuation.price > 10.45);
});
