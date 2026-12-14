import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  existsSync,
  chmodSync,
  statSync,
  symlinkSync,
  linkSync,
  truncateSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import { createNativeSessionFiles } from '../../permissions/src/native-session-files.ts';
import { PiRunError } from '../../agent-runtime/src/runtime-support.ts';
const head = {
  type: 'session',
  version: 3,
  id: 'original-session',
  timestamp: '2026-12-06T00:00:00Z',
  cwd: '/synthetic',
};
const row = {
  type: 'custom',
  id: 'entry',
  parentId: null,
  timestamp: head.timestamp,
  customType: 'test',
  data: { text: '中文🙂' },
};
const text = (...rows) => [head, ...rows].map((value) => JSON.stringify(value)).join('\n') + '\n';
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'native-files-'));
  const directory = join(home, 'sessions');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { home, directory, files: createNativeSessionFiles(directory) };
}

test('native file preparation does not create missing history and preserves validated JSONL bytes', (t) => {
  const f = setup(t);
  assert.equal(f.files.prepare('missing'), null);
  assert.equal(existsSync(f.directory), false);
  const path = f.files.prepare('sample', true);
  assert.equal(readFileSync(path).length, 0);
  const content = text(row).replaceAll('\n', '\r\n');
  writeFileSync(path, content);
  chmodSync(path, 0o644);
  assert.equal(f.files.prepare('sample'), path);
  assert.equal(f.files.read('sample'), content);
  assert.equal(readFileSync(path, 'utf8'), content);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.throws(() => f.files.assertNew('sample'), { code: 'SESSION_EXISTS' });
});
test('corrupt graphs, permissions, JSON and Unicode are refused without changing original bytes or mode', (t) => {
  const f = setup(t);
  mkdirSync(f.directory);
  const invalid = [
    Buffer.from('{not-json\n'),
    Buffer.from([0xc3, 0x28]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text(row))]),
    Buffer.from(text(row).replace('"version":3', '"version":4')),
    Buffer.from(text(row, row)),
    Buffer.from(text({ ...row, parentId: 'missing' })),
    Buffer.from(
      text({ ...row, customType: 'trading.scope.v1', data: { privateScopes: 'localRead' } }),
    ),
    Buffer.from(text(row).replace('"text":"中文🙂"', '"text":1e999')),
  ];
  for (const [i, content] of invalid.entries()) {
    const path = f.files.pathFor(`bad-${i}`);
    writeFileSync(path, content);
    chmodSync(path, 0o640);
    assert.throws(
      () => f.files.prepare(`bad-${i}`),
      (error) => error instanceof PiRunError && error.code === 'SESSION_CORRUPT',
    );
    assert.deepEqual(readFileSync(path), content);
    assert.equal(statSync(path).mode & 0o777, 0o640);
  }
});
test('native file storage bound refuses oversized existing history without truncating it', (t) => {
  const f = setup(t);
  const path = f.files.prepare('large', true);
  truncateSync(path, 64 * 1024 * 1024 + 1);
  assert.throws(() => f.files.read('large'), { code: 'CONTEXT_LIMIT' });
  assert.equal(statSync(path).size, 64 * 1024 * 1024 + 1);
});
test('opaque identifiers, linked files and linked directories cannot redirect native history', (t) => {
  const f = setup(t);
  mkdirSync(f.directory);
  const privateFile = join(f.home, 'private.jsonl');
  writeFileSync(privateFile, text(row));
  for (const id of ['../private', '/absolute', '', 'bad/id', 'x\0y', 'a'.repeat(129)])
    assert.throws(() => f.files.prepare(id, true), { code: 'INVALID_INPUT' });
  symlinkSync(privateFile, f.files.pathFor('linked'));
  linkSync(privateFile, f.files.pathFor('hard'));
  symlinkSync(join(f.home, 'absent'), f.files.pathFor('dangling'));
  for (const id of ['linked', 'hard', 'dangling']) {
    assert.throws(() => f.files.prepare(id), { code: 'SESSION_PATH_DENIED' });
    assert.throws(() => f.files.assertNew(id), { code: 'SESSION_EXISTS' });
  }
  const alias = join(f.home, 'alias');
  symlinkSync(f.directory, alias);
  assert.throws(() => createNativeSessionFiles(alias).prepare('new', true), {
    code: 'SESSION_PATH_DENIED',
  });
  assert.equal(readFileSync(privateFile, 'utf8'), text(row));
});
test('branch persistence uses actual SDK ancestry, preserves source and only removes the generated branch artifact', (t) => {
  const f = setup(t);
  const memory = SessionManager.inMemory();
  const first = memory.appendMessage({ role: 'user', content: 'first', timestamp: 1 });
  memory.appendCustomEntry('trading.scope.v1', { privateScopes: ['localRead', 'future-private'] });
  memory.appendMessage({ role: 'user', content: 'second', timestamp: 2 });
  f.files.writeBranch('source', [memory.getHeader(), ...memory.getEntries()]);
  const before = f.files.read('source');
  const manager = SessionManager.open(f.files.prepare('source'), f.directory, f.directory);
  const generated = manager.createBranchedSession(first);
  f.files.writeBranch('branch', [manager.getHeader(), ...manager.getEntries()], generated);
  assert.equal(f.files.read('source'), before);
  assert.equal(existsSync(generated), false);
  const branch = SessionManager.open(f.files.prepare('branch'), f.directory, f.directory);
  assert.notEqual(branch.getSessionId(), memory.getSessionId());
  assert.equal(branch.getHeader().parentSession, f.files.pathFor('source'));
  assert.equal(branch.getEntries()[0].id, first);
  assert.equal(branch.getEntries().filter((e) => e.type === 'message').length, 1);
  assert.equal(statSync(f.files.pathFor('branch')).mode & 0o777, 0o600);
  assert.throws(() => f.files.writeBranch('branch', [head, row]), { code: 'SESSION_EXISTS' });
});
test('invalid branch content and mismatched or outside artifacts leave existing files untouched', (t) => {
  const f = setup(t);
  mkdirSync(f.directory);
  const original = join(f.directory, 'other.jsonl');
  writeFileSync(original, text(row));
  assert.throws(() => f.files.writeBranch('bad', [head, { ...row, parentId: 'missing' }]), {
    code: 'SESSION_CORRUPT',
  });
  assert.equal(existsSync(f.files.pathFor('bad')), false);
  assert.throws(() => f.files.writeBranch('new', [{ ...head, id: 'another' }, row], original), {
    code: 'SESSION_PATH_DENIED',
  });
  const outside = join(f.home, 'outside.jsonl');
  writeFileSync(outside, text(row));
  assert.throws(() => f.files.writeBranch('new', [head, row], outside), {
    code: 'SESSION_PATH_DENIED',
  });
  assert.equal(existsSync(f.files.pathFor('new')), false);
  assert.equal(readFileSync(original, 'utf8'), text(row));
  assert.equal(readFileSync(outside, 'utf8'), text(row));
});
