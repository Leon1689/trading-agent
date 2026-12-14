import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  existsSync,
  readdirSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { createNativeSessionFiles } from '../../permissions/src/native-session-files.ts';
import { createNativeSessionStore } from '../../agent-runtime/src/native-session-store.ts';
import { emptyUsage } from '../../agent-runtime/src/runtime-support.ts';

const stamp = '2026-12-06T00:00:00Z';
const assistant = (text) => ({
  role: 'assistant',
  content: [{ type: 'text', text }],
  api: 'openai-completions',
  provider: 'openai',
  model: 'offline-fixture',
  usage: emptyUsage(),
  stopReason: 'stop',
  timestamp: 1,
});
function fixture(t, withScope = true) {
  const home = mkdtempSync(join(tmpdir(), 'native-store-'));
  const directory = join(home, 'sessions');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const files = createNativeSessionFiles(directory);
  const busy = new Set();
  const store = createNativeSessionStore(directory, home, files, busy);
  const head = { type: 'session', version: 3, id: 'original-session', timestamp: stamp, cwd: home };
  const rows = [
    head,
    ...(withScope
      ? [
          {
            type: 'custom',
            id: 'scope',
            parentId: null,
            timestamp: stamp,
            customType: 'trading.scope.v1',
            data: { privateScopes: ['portfolio', 'localRead', 'future-private'] },
          },
        ]
      : []),
    {
      type: 'message',
      id: 'user-first',
      parentId: withScope ? 'scope' : null,
      timestamp: stamp,
      message: { role: 'user', content: 'first question 中文', timestamp: 1 },
    },
    {
      type: 'message',
      id: 'answer-first',
      parentId: 'user-first',
      timestamp: stamp,
      message: assistant('first answer'),
    },
    {
      type: 'message',
      id: 'user-second',
      parentId: 'answer-first',
      timestamp: stamp,
      message: { role: 'user', content: 'second question', timestamp: 2 },
    },
    {
      type: 'message',
      id: 'answer-second',
      parentId: 'user-second',
      timestamp: stamp,
      message: assistant('second answer'),
    },
  ];
  const source = files.prepare('source', true);
  const bytes = Buffer.from(rows.map((row) => JSON.stringify(row)).join('\r\n') + '\r\n');
  writeFileSync(source, bytes);
  return { home, directory, files, busy, store, source, bytes, rows };
}

test('native session store opens the official SDK and describes/exports the exact existing JSONL without rewriting it', (t) => {
  const f = fixture(t);
  assert.ok(f.store.open('source') instanceof SessionManager);
  const described = f.store.describe('source');
  assert.equal(described.sessionId, 'original-session');
  assert.equal(described.userMessageCount, 2);
  assert.deepEqual(described.historyScopes, ['future-private', 'localRead', 'portfolio']);
  assert.deepEqual(
    described.entries
      .filter((entry) => entry.role === 'user')
      .map((entry) => entry.userMessageIndex),
    [0, 1],
  );
  const exported = f.store.export('source');
  assert.equal(exported.filename, 'source.pi.jsonl');
  assert.equal(exported.mimeType, 'application/x-ndjson');
  assert.deepEqual(Buffer.from(exported.content), f.bytes);
  assert.deepEqual(readFileSync(f.source), f.bytes);
});

test('forks use SDK parent ancestry and stable target files while keeping original bytes and required scopes', (t) => {
  const f = fixture(t);
  const byEntry = f.store.fork({
    sourceChatId: 'source',
    targetChatId: 'branch-entry',
    userEntryId: 'user-second',
  });
  const byIndex = f.store.fork({
    sourceChatId: 'source',
    targetChatId: 'branch-index',
    userMessageIndex: 1,
  });
  for (const branch of [byEntry, byIndex]) {
    assert.notEqual(branch.sessionId, 'original-session');
    assert.equal(branch.parentSession, f.source);
    assert.equal(branch.userMessageCount, 1);
    assert.deepEqual(branch.historyScopes, ['future-private', 'localRead', 'portfolio']);
    assert.equal(
      branch.entries.some((entry) => entry.id === 'user-second'),
      false,
    );
    assert.equal(branch.entries.at(-1).id, 'answer-first');
  }
  assert.equal(byEntry.sessionFile, f.files.pathFor('branch-entry'));
  assert.deepEqual(readFileSync(f.source), f.bytes);
  assert.deepEqual(readdirSync(f.directory).sort(), [
    'branch-entry.jsonl',
    'branch-index.jsonl',
    'source.jsonl',
  ]);
});

test('forking before the first root user turn produces an empty child with the native parent link', (t) => {
  const f = fixture(t, false);
  const branch = f.store.fork({
    sourceChatId: 'source',
    targetChatId: 'before-first',
    userMessageIndex: 0,
  });
  assert.equal(branch.userMessageCount, 0);
  assert.equal(branch.entryCount, 0);
  assert.equal(branch.parentSession, f.source);
  assert.notEqual(branch.sessionId, 'original-session');
  assert.deepEqual(readFileSync(f.source), f.bytes);
});

test('missing history stays missing and invalid fork positions, busy targets and existing files never create or overwrite branches', (t) => {
  const f = fixture(t);
  assert.equal(f.store.describe('never-run'), null);
  assert.throws(() => f.store.export('never-run'), { code: 'SESSION_NOT_FOUND' });
  assert.equal(f.store.fork({ sourceChatId: 'never-run', targetChatId: 'missing-child' }), null);
  assert.equal(existsSync(f.files.pathFor('missing-child')), false);
  for (const userMessageIndex of [-1, 0.5, '1', 99, NaN]) {
    assert.throws(
      () => f.store.fork({ sourceChatId: 'source', targetChatId: 'invalid', userMessageIndex }),
      { code: 'INVALID_INPUT' },
    );
    assert.equal(existsSync(f.files.pathFor('invalid')), false);
  }
  assert.throws(
    () =>
      f.store.fork({
        sourceChatId: 'source',
        targetChatId: 'invalid',
        userEntryId: 'missing',
        userMessageIndex: 0,
      }),
    { code: 'INVALID_INPUT' },
  );
  for (const id of ['source', 'target']) {
    f.busy.add(id);
    assert.throws(
      () => f.store.fork({ sourceChatId: 'source', targetChatId: 'target', userMessageIndex: 0 }),
      { code: 'CHAT_BUSY' },
    );
    f.busy.delete(id);
  }
  assert.throws(
    () => f.store.fork({ sourceChatId: 'source', targetChatId: 'source', userMessageIndex: 0 }),
    { code: 'SESSION_EXISTS' },
  );
  assert.deepEqual(readFileSync(f.source), f.bytes);
});

test('unsafe identities, linked histories and corrupt permission records cannot bypass the file boundary', (t) => {
  const f = fixture(t);
  for (const id of ['../source', '', null, 'bad/id']) {
    assert.throws(() => f.store.describe(id), { code: 'INVALID_INPUT' });
    assert.throws(() => f.store.export(id), { code: 'INVALID_INPUT' });
  }
  symlinkSync(f.source, f.files.pathFor('linked'));
  assert.throws(() => f.store.export('linked'), { code: 'SESSION_PATH_DENIED' });
  assert.throws(
    () =>
      f.store.fork({ sourceChatId: 'linked', targetChatId: 'unsafe-child', userMessageIndex: 0 }),
    { code: 'SESSION_PATH_DENIED' },
  );
  const corrupt = f.rows.map((row) =>
    row.id === 'scope' ? { ...row, data: { privateScopes: 'portfolio' } } : row,
  );
  const text = corrupt.map((row) => JSON.stringify(row)).join('\n') + '\n';
  writeFileSync(f.files.pathFor('corrupt'), text);
  assert.throws(() => f.store.describe('corrupt'), { code: 'SESSION_CORRUPT' });
  assert.equal(readFileSync(f.files.pathFor('corrupt'), 'utf8'), text);
  assert.equal(existsSync(f.files.pathFor('unsafe-child')), false);
  assert.deepEqual(readFileSync(f.source), f.bytes);
});
