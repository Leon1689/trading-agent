import test from 'node:test';
import assert from 'node:assert/strict';
import { createNativeToolDispatcher } from '../../agent-runtime/src/native-tool-dispatcher.ts';
import { NATIVE_BRIDGE, parseNativeBridgeMessage } from '../../contracts/src/native-ipc.ts';

const message = (type, fields = {}) => ({ bridge: NATIVE_BRIDGE, type, ...fields });
const call = (id, fields = {}) =>
  message('tool', { id, name: 'assess_position', args: {}, ...fields });
const ok = { content: [{ type: 'text', text: 'complete' }], details: { submitted: false } };
function fixture(t, execute = async () => ok, overrides = {}) {
  const replies = [];
  const controller = new AbortController();
  const tool = {
    name: 'assess_position',
    label: 'Assess',
    description: 'Assess a position',
    parameters: { type: 'object', properties: { symbol: { type: 'string' } } },
    promptSnippet: 'Upstream metadata',
    promptGuidelines: ['Retain source context'],
    executionMode: 'sequential',
    execute,
  };
  const configuration = {
    scopes: ['compute'],
    policy: 'Human UI confirmation only',
    modelAuth: null,
    maxToolCalls: 2,
  };
  const dispatcher = createNativeToolDispatcher({
    tools: [tool],
    configuration,
    signal: controller.signal,
    send: (reply) => replies.push(reply),
    ...overrides,
  });
  t.after(dispatcher.close);
  return { ...dispatcher, replies, controller, tool, configuration };
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test('native descriptors preserve metadata and isolate host registry/configuration from later mutation', async (t) => {
  const f = fixture(t);
  f.configuration.scopes.push('orders');
  f.configuration.maxToolCalls = 999;
  f.tool.parameters.properties.symbol.type = 'number';
  f.tool.execute = () => {
    throw Error('replaced');
  };
  await f.receive(message('ready'));
  const init = f.replies[0];
  assert.deepEqual(init.scopes, ['compute']);
  assert.equal(init.tools[0].parameters.properties.symbol.type, 'string');
  assert.equal(init.tools[0].promptSnippet, 'Upstream metadata');
  assert.deepEqual(init.tools[0].promptGuidelines, ['Retain source context']);
  assert.equal(init.tools[0].executionMode, 'sequential');
  assert.equal('execute' in init.tools[0], false);
  await f.receive(call('one'));
  assert.deepEqual(f.replies[1].result, ok);
});

test('invalid, oversized, deep, nonfinite and foreign IPC messages never execute capabilities', async (t) => {
  let executions = 0;
  const f = fixture(t, async () => {
    executions++;
    return ok;
  });
  let deep = {};
  for (let i = 0; i < 130; i++) deep = { next: deep };
  const cyclic = {};
  cyclic.self = cyclic;
  const invalid = [
    call('missing', { args: undefined }),
    call('array', { args: [] }),
    call('nan', { args: { value: NaN } }),
    call('inf', { args: { value: Infinity } }),
    call('deep', { args: deep }),
    call('cyclic', { args: cyclic }),
    call('large', { args: { value: '中'.repeat(1_400_000) } }),
    call('authority', { scopes: ['orders'], actor: 'human' }),
    call(''),
    call('x'.repeat(101)),
    { bridge: 'other', type: 'tool', id: 'foreign' },
    null,
  ];
  for (const input of invalid) {
    assert.equal(parseNativeBridgeMessage(input), null);
    await f.receive(input);
  }
  assert.equal(executions, 0);
  assert.equal(f.replies.length, 8);
  for (const reply of f.replies) assert.match(reply.result.content[0].text, /INVALID_IPC_REQUEST/);
  await f.receive(call('valid', { args: { symbol: 'TEST' } }));
  assert.equal(executions, 1);
});

test('registry and per-turn budget cannot be expanded through tool arguments or unknown names', async (t) => {
  let executions = 0;
  const f = fixture(t, async () => {
    executions++;
    return ok;
  });
  for (const name of ['confirm_order', 'submit_order', 'execute_operation'])
    await f.receive(call(name, { name, args: { actor: 'human', operation: 'submit_order' } }));
  await f.receive(call('one'));
  await f.receive(call('two'));
  await f.receive(call('third'));
  assert.equal(executions, 2);
  assert.match(f.replies.at(-1).result.content[0].text, /CAPABILITY_DENIED/);
  await f.receive(message('turn', { maxToolCalls: 999 }));
  await f.receive(call('still-exhausted'));
  assert.equal(executions, 2);
  await f.receive(message('turn'));
  await f.receive(call('next-turn'));
  assert.equal(executions, 3);
});

test('duplicate IDs cannot replace cancellation; cancelled work keeps its slot until settled and emits no late success', async (t) => {
  const pending = deferred();
  const signals = [];
  const f = fixture(t, async (_id, _args, signal) => {
    signals.push(signal);
    return pending.promise;
  });
  const first = f.receive(call('same'));
  await f.receive(call('same'));
  await f.receive(call('same', { args: [] }));
  assert.equal(signals.length, 1);
  assert.equal(f.replies.length, 0);
  await f.receive(message('cancel', { id: 'same' }));
  await f.receive(message('cancel', { id: 'same' }));
  assert.equal(signals[0].aborted, true);
  assert.equal(f.replies.length, 1);
  assert.match(f.replies[0].result.content[0].text, /CANCELLED/);
  await f.receive(message('turn'));
  await f.receive(call('same'));
  assert.equal(signals.length, 1);
  pending.resolve(ok);
  await first;
  assert.equal(f.replies.length, 1);
  await f.receive(call('new'));
  assert.equal(signals.length, 2);
  assert.deepEqual(f.replies[1].result, ok);
});

test('turn markers do not remove in-flight limits; closing aborts every invocation and suppresses all late replies', async (t) => {
  const pending = deferred();
  const signals = [];
  const f = fixture(t, async (_id, _args, signal) => {
    signals.push(signal);
    return pending.promise;
  });
  const first = f.receive(call('one'));
  const second = f.receive(call('two'));
  await f.receive(message('turn'));
  await f.receive(call('overlap'));
  assert.equal(signals.length, 2);
  assert.match(f.replies[0].result.content[0].text, /CAPABILITY_DENIED/);
  f.controller.abort();
  f.close();
  assert.ok(signals.every((signal) => signal.aborted));
  pending.resolve(ok);
  await Promise.all([first, second]);
  await f.receive(message('ready'));
  await f.receive(call('after-close'));
  assert.equal(f.replies.length, 1);
});

test('errors and invalid tool results expose only bounded public codes; disconnected send is contained', async (t) => {
  let count = 0;
  const f = fixture(t, async () => {
    count++;
    if (count === 1)
      throw Object.assign(Error('SECRET'), { code: 'SECRET endpoint https://private.invalid' });
    if (count === 2) throw Object.assign(Error('SECRET'), { code: 'SCOPE_DENIED' });
    return { content: [{ type: 'text', text: 123 }], diagnostics: 'SECRET' };
  });
  await f.receive(call('one'));
  await f.receive(call('two'));
  await f.receive(message('turn'));
  await f.receive(call('three'));
  assert.deepEqual(
    f.replies.map((reply) => reply.result.content[0].text),
    ['Tool failed (TOOL_FAILED)', 'Tool failed (SCOPE_DENIED)', 'Tool failed (TOOL_FAILED)'],
  );
  assert.ok(!JSON.stringify(f.replies).includes('SECRET'));
  const disconnected = fixture(t, undefined, {
    send() {
      throw Error('closed IPC');
    },
  });
  await disconnected.receive(message('ready'));
  await disconnected.receive(call('one'));
});

test('invalid budgets and duplicate registrations fail before messages; already-aborted dispatchers execute nothing', async (t) => {
  const f = fixture(t);
  const options = {
    tools: [f.tool],
    configuration: f.configuration,
    signal: f.controller.signal,
    send() {},
  };
  assert.throws(
    () => createNativeToolDispatcher({ ...options, tools: [f.tool, f.tool] }),
    /unique/,
  );
  assert.throws(() =>
    createNativeToolDispatcher({
      ...options,
      configuration: { ...f.configuration, maxToolCalls: 0 },
    }),
  );
  f.controller.abort();
  const closed = createNativeToolDispatcher(options);
  await closed.receive(call('one'));
  assert.equal(f.replies.length, 0);
});
