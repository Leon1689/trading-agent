import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import { registerNativeChildBridge } from '../../agent-runtime/src/native-child-bridge.ts';
import { NATIVE_BRIDGE, parseNativeBridgeReply } from '../../contracts/src/native-ipc.ts';
import { createNativeToolDispatcher } from '../../agent-runtime/src/native-tool-dispatcher.ts';

const descriptor = (name) => ({
  name,
  label: name,
  description: 'Synthetic fixture',
  parameters: { type: 'object', properties: {} },
  futureHint: { retain: true },
});
const initialization = (extra = {}) => ({
  bridge: NATIVE_BRIDGE,
  type: 'init',
  tools: [descriptor('read')],
  scopes: ['compute', 'localRead'],
  policy: 'Human UI confirmation only',
  modelAuth: null,
  ...extra,
});
const response = (id, text) => ({
  bridge: NATIVE_BRIDGE,
  type: 'result',
  id,
  result: { content: [{ type: 'text', text }] },
});
function fixture(t, options = {}) {
  const messages = [];
  const registered = new Map();
  const hooks = new Map();
  const providers = [];
  const entries = [];
  const notices = [];
  let receive;
  let disconnect;
  let nextId = 0;
  let activeTransports = 0;
  const pi = {
    registerTool(tool) {
      if (options.registrationFailure) throw Error('synthetic registration failure');
      registered.set(tool.name, tool);
    },
    registerProvider(...args) {
      providers.push(args);
    },
    on(name, callback) {
      hooks.set(name, callback);
      return () => hooks.delete(name);
    },
    appendEntry(customType, data) {
      entries.push({ type: 'custom', customType, data });
    },
    setActiveTools() {
      assert.fail('The bridge must not replace upstream tool selection');
    },
  };
  const ports = {
    newId: () => (options.duplicateId ? 'same-id' : 'id-' + ++nextId),
    hasCredential: (name) => name === 'MODEL_FIXTURE_KEY',
    onMessage(callback) {
      receive = callback;
      activeTransports++;
      return () => {
        activeTransports--;
      };
    },
    onDisconnect(callback) {
      disconnect = callback;
      activeTransports++;
      if (options.disconnected) callback();
      return () => {
        activeTransports--;
      };
    },
    send(message) {
      messages.push(message);
      if (options.failSend === message.type) throw Error('private failure must not escape');
      if (message.type === 'ready' && options.init !== false)
        receive(options.init ?? initialization());
      options.onSend?.(message, receive);
    },
  };
  const ready = registerNativeChildBridge(pi, ports);
  t.after(async () => {
    try {
      (await ready).close();
    } catch {
      hooks.get('session_shutdown')?.();
    }
  });
  return {
    ready,
    pi,
    ports,
    messages,
    registered,
    hooks,
    providers,
    entries,
    notices,
    receive: (message) => receive(message),
    disconnect: () => disconnect(),
    transports: () => activeTransports,
    context: {
      sessionManager: { getBranch: () => entries },
      ui: { notify: (...args) => notices.push(args) },
    },
    execute: (name = 'read', args = {}, signal) =>
      registered.get(name).execute('upstream-id', args, signal),
  };
}

test('child keeps descriptors, separately granted native defaults and selected model env reference', async (t) => {
  const f = fixture(t, {
    init: initialization({
      tools: [
        'read',
        'bash',
        'edit',
        'write',
        'grep',
        'find',
        'ls',
        'powershell',
        'assess_position',
      ].map(descriptor),
      modelAuth: { provider: 'fixture', apiKeyEnv: 'MODEL_FIXTURE_KEY' },
    }),
  });
  await f.ready;
  assert.equal(f.registered.size, 9);
  assert.deepEqual(f.providers, [['fixture', { apiKey: '$MODEL_FIXTURE_KEY' }]]);
  for (const [name, tool] of f.registered) {
    assert.deepEqual(tool.futureHint, { retain: true });
    assert.equal(tool.executionMode, 'sequential');
    if (name !== 'assess_position') assert.equal(tool.defaultActive, name === 'read');
  }
  assert.equal(
    f.hooks.get('before_agent_start')({ systemPrompt: 'Native prompt' }).systemPrompt,
    'Native prompt\n\nHuman UI confirmation only',
  );
  assert.equal(f.messages.at(-1).type, 'turn');
  f.receive(initialization({ tools: [descriptor('injected')] }));
  assert.equal(f.registered.has('injected'), false);
  const noKey = fixture(t, {
    init: initialization({ modelAuth: { provider: 'missing', apiKeyEnv: 'ABSENT' } }),
  });
  await noKey.ready;
  assert.deepEqual(noKey.providers, []);
});

test('child correlates replies, preserves images/details and clears abort listeners on settlement', async (t) => {
  const f = fixture(t);
  await f.ready;
  const controller = new AbortController();
  const pending = f.execute('read', { path: 'fixture.txt' }, controller.signal);
  const id = f.messages.at(-1).id;
  assert.equal(getEventListeners(controller.signal, 'abort').length, 1);
  f.receive(response('unknown', 'ignored'));
  const result = response(id, 'content');
  result.result.content.push({ type: 'image', data: 'c3ludGhldGlj', mimeType: 'image/png' });
  result.result.details = { file: 'fixture.txt' };
  f.receive(result);
  assert.deepEqual(await pending, result.result);
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0);
  const count = f.messages.length;
  controller.abort();
  assert.equal(f.messages.length, count);
});

test('abort before execution sends nothing; pending abort cancels once and ignores late replies', async (t) => {
  const f = fixture(t);
  await f.ready;
  const initialCount = f.messages.length;
  assert.equal((await f.execute('read', {}, AbortSignal.abort())).content[0].text, 'Cancelled');
  assert.equal(f.messages.length, initialCount);
  const control = new AbortController();
  const pending = f.execute('read', {}, control.signal);
  const id = f.messages.at(-1).id;
  control.abort();
  control.abort();
  assert.equal((await pending).content[0].text, 'Cancelled');
  assert.equal(f.messages.filter((m) => m.type === 'cancel').length, 1);
  assert.equal(getEventListeners(control.signal, 'abort').length, 0);
  f.receive(response(id, 'late'));
  const next = f.execute();
  const nextId = f.messages.at(-1).id;
  f.receive(response(nextId, 'next'));
  assert.equal((await next).content[0].text, 'next');
});

test('disconnect settles all pending work and keeps input blocked until final shutdown', async (t) => {
  const f = fixture(t);
  await f.ready;
  const control = new AbortController();
  const pending = [f.execute('read', {}, control.signal), f.execute()];
  f.disconnect();
  f.disconnect();
  for (const value of await Promise.all(pending))
    assert.equal(value.content[0].text, 'Session closed');
  assert.equal(f.transports(), 0);
  assert.equal(getEventListeners(control.signal, 'abort').length, 0);
  assert.deepEqual(f.hooks.get('input')({}, f.context), { action: 'handled' });
  assert.equal((await f.execute()).isError, true);
  assert.deepEqual(f.entries, []);
  f.hooks.get('session_shutdown')();
  assert.equal(f.hooks.size, 0);
});

test('synchronous send/disconnect failures release transport subscriptions including registration races', async (t) => {
  const disconnected = fixture(t, { disconnected: true });
  await assert.rejects(disconnected.ready, /disconnected/);
  assert.equal(disconnected.transports(), 0);
  assert.deepEqual(disconnected.messages, []);
  const failedReady = fixture(t, { failSend: 'ready' });
  await assert.rejects(failedReady.ready, /disconnected/);
  assert.equal(failedReady.transports(), 0);
  const failedTool = fixture(t, { failSend: 'tool' });
  await failedTool.ready;
  assert.equal((await failedTool.execute()).content[0].text, 'Session closed');
  assert.equal(failedTool.transports(), 0);
  assert.deepEqual(failedTool.hooks.get('input')({}, failedTool.context), { action: 'handled' });
  const registration = fixture(t, { registrationFailure: true });
  await assert.rejects(registration.ready, /synthetic registration/);
  assert.equal(registration.transports(), 0);
  assert.deepEqual(registration.hooks.get('input')({}, registration.context), {
    action: 'handled',
  });
});

test('initialization timeout, duplicate tool names and malformed bridge replies fail closed', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = fixture(t, { init: false });
  t.mock.timers.tick(30_000);
  await assert.rejects(waiting.ready, /timed out/);
  assert.equal(waiting.transports(), 0);
  const duplicate = fixture(t, {
    init: initialization({ tools: [descriptor('read'), descriptor('read')] }),
  });
  await assert.rejects(duplicate.ready, /disconnected/);
  const invalid = fixture(t);
  await invalid.ready;
  const pending = invalid.execute();
  invalid.receive({ bridge: 'unrelated', type: 'not-our-protocol' });
  assert.equal(invalid.transports(), 2);
  invalid.receive({
    bridge: NATIVE_BRIDGE,
    type: 'result',
    id: 'id-1',
    result: { content: 'invalid' },
  });
  assert.equal((await pending).content[0].text, 'Session closed');
  assert.equal(invalid.transports(), 0);
  assert.equal(parseNativeBridgeReply(response('oversized', 'x'.repeat(8 * 1024 * 1024))), null);
});

test('invalid requests and colliding ids cannot replace pending invocation ownership', async (t) => {
  const f = fixture(t, { duplicateId: true });
  await f.ready;
  const pending = f.execute();
  assert.equal((await f.execute()).content[0].text, 'Invalid tool request');
  const cycle = {};
  cycle.self = cycle;
  for (const args of [cycle, { value: Infinity }, { value: () => {} }])
    assert.equal((await f.execute('read', args)).isError, true);
  assert.equal(f.messages.filter((m) => m.type === 'tool').length, 1);
  f.receive(response('same-id', 'original'));
  assert.equal((await pending).content[0].text, 'original');
});

test('history requires every prior private scope, rejects malformed data and never downgrades history', async (t) => {
  const f = fixture(t);
  await f.ready;
  const input = () => f.hooks.get('input')({}, f.context);
  assert.deepEqual(input(), { action: 'continue' });
  assert.deepEqual(f.entries[0].data.privateScopes, ['localRead']);
  f.entries.push({
    type: 'custom',
    customType: 'trading.scope.v1',
    data: { privateScopes: ['future-private-scope'] },
  });
  assert.deepEqual(input(), { action: 'handled' });
  assert.match(f.notices.at(-1)[0], /future-private-scope/);
  assert.equal(f.entries.length, 2);
  f.entries[1].data = { privateScopes: 'localRead' };
  assert.deepEqual(input(), { action: 'handled' });
  assert.match(f.notices.at(-1)[0], /invalid/);
  assert.equal(f.entries.length, 2);
});

test('typed child and parent exchange task results and forward cancellation to the domain owner', async (t) => {
  let child;
  let cancellation;
  const controller = new AbortController();
  const dispatcher = createNativeToolDispatcher({
    tools: [
      {
        ...descriptor('read'),
        execute: async (_id, args, signal) => {
          if (!args.wait)
            return {
              content: [{ type: 'text', text: 'parent result' }],
              details: { scope: 'localRead' },
            };
          await new Promise((resolve) => {
            signal.addEventListener(
              'abort',
              () => {
                cancellation = true;
                resolve();
              },
              { once: true },
            );
          });
          return { content: [{ type: 'text', text: 'late parent' }] };
        },
      },
    ],
    configuration: { scopes: ['localRead'], policy: 'UI only', modelAuth: null, maxToolCalls: 3 },
    signal: controller.signal,
    send: (reply) => child.receive(reply),
  });
  t.after(() => dispatcher.close());
  child = fixture(t, {
    init: false,
    onSend: (message) => {
      queueMicrotask(() => dispatcher.receive(message));
    },
  });
  await child.ready;
  assert.equal((await child.execute()).content[0].text, 'parent result');
  const signal = new AbortController();
  const waiting = child.execute('read', { wait: true }, signal.signal);
  await new Promise((resolve) => setImmediate(resolve));
  signal.abort();
  assert.equal((await waiting).content[0].text, 'Cancelled');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(cancellation, true);
});
