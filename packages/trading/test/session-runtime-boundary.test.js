import test from 'node:test';
import assert from 'node:assert/strict';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import {
  PiRunError,
  resolveNativeRunnerConfig,
  resolveCompatibilityRunnerConfig,
  redactCredential,
  untilRuntimeAbort,
  nativeToolFailure,
} from '../../agent-runtime/src/runtime-support.ts';
import { memoryCredentials } from '../../agent-runtime/src/model-credentials.ts';
import {
  privateSessionScopes,
  nativeSessionMetadata,
  nativeSessionTree,
} from '../../agent-runtime/src/session-history.ts';

const base = { enabled: true, provider: 'synthetic', model: 'test', apiKeyEnv: 'LOCAL_TEST_KEY' };
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

test('native defaults and explicit compatibility limits use strict configuration without environment reads', () => {
  const config = resolveNativeRunnerConfig({
    ...base,
    maxToolCalls: 0,
    native: { settings: { compaction: { enabled: true } } },
  });
  assert.equal(config.timeoutMs, 120000);
  assert.equal(config.maxToolCalls, 0);
  assert.equal(config.maxMessages, 300);
  assert.equal(config.native.settings.compaction.enabled, true);
  assert.deepEqual(resolveCompatibilityRunnerConfig(config), {
    ...base,
    timeoutMs: 120000,
    maxToolCalls: 0,
    maxModelCalls: 8,
    maxTokens: 4096,
    maxMessages: 300,
  });
  assert.deepEqual(
    resolveNativeRunnerConfig({ enabled: false, provider: '', model: '', apiKeyEnv: '' }),
    { enabled: false },
  );
  for (const input of [
    null,
    {},
    { ...base, command: 'arbitrary' },
    { ...base, apiKeyEnv: 'not a variable' },
    { ...base, maxMessages: 1 },
    { ...base, timeoutMs: Infinity },
  ])
    assert.throws(() => resolveNativeRunnerConfig(input), { code: 'CONFIG_ERROR' });
  assert.throws(() => resolveCompatibilityRunnerConfig(base), { code: 'CONFIG_ERROR' });
});

test('redaction preserves benign shapes and shared data, masks secrets and rejects cycles without mutating input', () => {
  const shared = { text: '中文 synthetic-secret emoji 🧮' };
  const input = {
    first: shared,
    again: shared,
    Authorization: 'Bearer other',
    nested: [{ api_key: 'private', value: 3 }],
    absent: undefined,
  };
  const result = redactCredential(input, 'synthetic-secret');
  assert.equal(result.first.text, '中文 [REDACTED] emoji 🧮');
  assert.equal(result.again.text, result.first.text);
  assert.equal(result.Authorization, '[REDACTED]');
  assert.equal(result.nested[0].api_key, '[REDACTED]');
  assert.equal(result.nested[0].value, 3);
  assert.equal(input.first.text, shared.text);
  assert.equal(input.nested[0].api_key, 'private');
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => redactCredential(cyclic, ''), { code: 'INVALID_INPUT' });
  let deep = {};
  for (let i = 0; i < 130; i++) deep = { next: deep };
  assert.throws(() => redactCredential(deep, ''), { code: 'INVALID_INPUT' });
  assert.equal(
    nativeToolFailure({ error: { code: 'BAD KEY synthetic-secret', message: 'private' } }).details
      .code,
    'TOOL_FAILED',
  );
  assert.ok(
    !JSON.stringify(nativeToolFailure({ code: 'UPSTREAM_ERROR', message: 'private' })).includes(
      'private',
    ),
  );
});

test('runtime cancellation preserves its typed reason and a late result cannot fulfill the cancelled wait', async () => {
  const value = deferred();
  const controller = new AbortController();
  const waiting = untilRuntimeAbort(value.promise, controller.signal);
  const reason = new PiRunError('TIMEOUT', 'synthetic deadline', 504);
  controller.abort(reason);
  await assert.rejects(waiting, (error) => error === reason);
  value.resolve('late');
  assert.equal(await untilRuntimeAbort('ready', new AbortController().signal), 'ready');
});

test('credential refreshes serialize per provider, independent providers proceed and logout cannot resurrect a value', async () => {
  const store = memoryCredentials('one', 'initial');
  const entered = deferred();
  const release = deferred();
  const seen = [];
  const first = store.modify('one', async (current) => {
    seen.push(current.key);
    entered.resolve();
    await release.promise;
    return { type: 'api_key', key: 'rotated' };
  });
  await entered.promise;
  const second = store.modify('one', async (current) => {
    seen.push(current.key);
    return { type: 'api_key', key: 'latest' };
  });
  const logout = store.delete('one');
  await store.modify('other', async () => ({
    type: 'oauth',
    refresh: 'synthetic-refresh',
    access: 'synthetic-access',
    expires: 1000,
  }));
  assert.deepEqual(seen, ['initial']);
  assert.deepEqual(await store.list(), [
    { providerId: 'one', type: 'api_key' },
    { providerId: 'other', type: 'oauth' },
  ]);
  release.resolve();
  await Promise.all([first, second, logout]);
  assert.deepEqual(seen, ['initial', 'rotated']);
  assert.equal(await store.read('one'), undefined);
});

test('credential views, undefined modifications and OAuth extension metadata do not alias stored secrets', async () => {
  const store = memoryCredentials('one', 'initial');
  const read = await store.read('one');
  read.key = 'changed';
  await store.modify('one', async (current) => {
    current.key = 'ignored';
    return undefined;
  });
  assert.equal((await store.read('one')).key, 'initial');
  const value = {
    type: 'oauth',
    refresh: 'r',
    access: 'a',
    expires: 1000,
    metadata: { tenant: 'original' },
  };
  await store.modify('one', async () => value);
  value.metadata.tenant = 'caller';
  const saved = await store.read('one');
  saved.metadata.tenant = 'reader';
  assert.equal((await store.read('one')).metadata.tenant, 'original');
  assert.deepEqual(await store.list(), [{ providerId: 'one', type: 'oauth' }]);
});

test('failed or malformed credential updates leave prior state intact and do not poison the queue', async () => {
  const store = memoryCredentials('one', 'initial');
  await assert.rejects(
    store.modify('one', async (current) => {
      current.key = 'ignored';
      throw Error('synthetic failure');
    }),
  );
  await assert.rejects(
    store.modify('one', async () => ({
      type: 'oauth',
      access: 'x',
      refresh: 'x',
      expires: Infinity,
    })),
  );
  assert.equal((await store.read('one')).key, 'initial');
  await store.modify('one', async () => ({ type: 'api_key', key: 'valid' }));
  assert.equal((await store.read('one')).key, 'valid');
});

test('cancelled credential waits retain the active queue until callback settlement and never commit late values', async () => {
  const store = memoryCredentials('one', 'initial');
  const entered = deferred();
  const release = deferred();
  const controller = new AbortController();
  const first = store.modify(
    'one',
    async () => {
      entered.resolve();
      await release.promise;
      return { type: 'api_key', key: 'late' };
    },
    { signal: controller.signal },
  );
  await entered.promise;
  controller.abort();
  await assert.rejects(first, { name: 'AbortError' });
  let secondEntered = false;
  const second = store.modify('one', async (current) => {
    secondEntered = true;
    assert.equal(current.key, 'initial');
    return current;
  });
  await Promise.resolve();
  assert.equal(secondEntered, false);
  release.resolve();
  await second;
  assert.equal((await store.read('one')).key, 'initial');
  await assert.rejects(store.read('one', { signal: controller.signal }), { name: 'AbortError' });
});

test('native session metadata reads real SDK history and preserves entry identities and bytes', () => {
  const manager = SessionManager.inMemory();
  manager.appendCustomEntry('trading.scope.v1', {
    privateScopes: ['broker', 'files', 'broker'],
    sourceVersion: 'historical',
  });
  const first = manager.appendMessage({
    role: 'user',
    content: [{ type: 'text', text: 'first' }],
    timestamp: 1,
  });
  manager.appendCustomEntry('trading.scope.v1', { privateScopes: ['localRead'] });
  const second = manager.appendMessage({
    role: 'user',
    content: [{ type: 'text', text: 'second' }],
    timestamp: 2,
  });
  const before = JSON.stringify(manager.getEntries());
  const metadata = nativeSessionMetadata(manager);
  assert.equal(metadata.userMessageCount, 2);
  assert.equal(metadata.lastUserEntryId, second);
  assert.deepEqual(metadata.historyScopes, ['broker', 'files', 'localRead']);
  assert.deepEqual(
    nativeSessionTree(manager)
      .filter((entry) => entry.role === 'user')
      .map((entry) => [entry.id, entry.userMessageIndex]),
    [
      [first, 0],
      [second, 1],
    ],
  );
  assert.equal(JSON.stringify(manager.getEntries()), before);
});

test('invalid private-scope history fails closed while unknown future scopes remain required', () => {
  for (const data of [
    { privateScopes: 'broker' },
    { privateScopes: [null] },
    { privateScopes: [''] },
  ]) {
    const manager = SessionManager.inMemory();
    manager.appendCustomEntry('trading.scope.v1', data);
    const before = JSON.stringify(manager.getEntries());
    assert.throws(() => privateSessionScopes(manager), { code: 'SESSION_CORRUPT' });
    assert.equal(JSON.stringify(manager.getEntries()), before);
  }
  const manager = SessionManager.inMemory();
  manager.appendCustomEntry('trading.scope.v1', { privateScopes: ['future_private_scope'] });
  assert.deepEqual(privateSessionScopes(manager), ['future_private_scope']);
});
