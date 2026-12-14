import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  existsSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
  linkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  resolveComputerPolicy,
  checkWorkspacePath,
  createSandboxProfile,
  computerCapabilities,
} from '../../permissions/src/computer-policy.ts';

function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'computer-policy-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = join(root, 'work');
  const secret = join(root, 'private');
  mkdirSync(secret);
  const context = { workspace, protectedPaths: [secret], defaultToolBinDir: join(root, 'bin') };
  return { root, workspace, secret, context };
}

test('invalid flags, path values and unknown configuration fail before creating a workspace', (t) => {
  const f = fixture(t);
  for (const input of [
    { files: { read: 'true' } },
    { files: { execute: true } },
    { shell: { timeoutMs: 0 } },
    { shell: { timeoutMs: 300001 } },
    { shell: { write: 1 } },
    { shell: { network: true } },
    { workspace: 'bad\0path' },
    { toolBinDir: '' },
    { execution: 'LIVE' },
  ]) {
    assert.throws(() => resolveComputerPolicy(input, f.context), {
      code: 'INVALID_COMPUTER_CONFIG',
    });
    assert.equal(existsSync(f.workspace), false);
  }
  assert.throws(() => resolveComputerPolicy({}, { ...f.context, protectedPaths: [null] }), {
    code: 'INVALID_COMPUTER_CONFIG',
  });
  assert.equal(existsSync(f.workspace), false);
});

test('defaults, tool directory and independent permissions are retained without aliasing configuration', (t) => {
  const f = fixture(t);
  const input = { files: { write: false }, shell: { write: true, timeoutMs: 1234 } };
  const policy = resolveComputerPolicy(input, f.context);
  assert.deepEqual(policy.files, { read: true, write: false });
  assert.deepEqual(policy.shell, { enabled: true, write: true, timeoutMs: 1234 });
  assert.equal(policy.workspace, f.workspace);
  assert.equal(policy.toolBinDir, f.context.defaultToolBinDir);
  input.files.write = true;
  f.context.protectedPaths.length = 0;
  assert.equal(policy.files.write, false);
  assert.deepEqual(policy.protectedPaths, [f.secret]);
  const capability = computerCapabilities(policy);
  assert.deepEqual(capability.tools, ['read', 'bash', 'edit', 'write']);
  assert.equal(capability.shell.network, false);
  assert.equal(capability.shell.credentialsInherited, false);
  capability.files.write = true;
  assert.equal(policy.files.write, false);
});

test('canonical workspace checks reject protected aliases and file traversal without modifying data', (t) => {
  const f = fixture(t);
  symlinkSync(f.secret, join(f.root, 'alias'));
  assert.throws(
    () => resolveComputerPolicy({ workspace: join(f.root, 'alias', 'nested') }, f.context),
    { code: 'PROTECTED_WORKSPACE' },
  );
  assert.equal(existsSync(join(f.secret, 'nested')), false);
  assert.throws(() => resolveComputerPolicy({ workspace: join(f.root, 'alias') }, f.context), {
    code: 'WORKSPACE_SYMLINK',
  });
  assert.throws(() => resolveComputerPolicy({}, { ...f.context, sourceRoot: f.root }), {
    code: 'PROTECTED_WORKSPACE',
  });
  const policy = resolveComputerPolicy({}, f.context);
  writeFileSync(join(f.secret, 'approval'), 'SYNTHETIC_PRIVATE_APPROVAL');
  symlinkSync(join(f.secret, 'missing'), join(f.workspace, 'dangling'));
  linkSync(join(f.secret, 'approval'), join(f.workspace, 'hard'));
  for (const path of [
    '../private/approval',
    join(f.secret, 'approval'),
    'dangling',
    'hard',
    'bad\0path',
  ]) {
    assert.throws(() => checkWorkspacePath(policy.workspace, path), { code: 'PATH_DENIED' });
  }
  assert.throws(() => checkWorkspacePath('.', 'file'), { code: 'PATH_DENIED' });
  assert.equal(checkWorkspacePath(policy.workspace, 'new/child'), join(f.workspace, 'new/child'));
});

test('sandbox generation refuses external temporary writes and keeps explicit denies after read roots', (t) => {
  const f = fixture(t);
  const policy = resolveComputerPolicy({}, f.context);
  const runtime = {
    worker: join(f.root, 'app', 'worker.js'),
    moduleRoot: join(f.root, 'modules'),
    execPath: process.execPath,
  };
  assert.throws(() => createSandboxProfile(policy, true, f.secret, runtime), {
    code: 'PATH_DENIED',
  });
  const temp = join(f.workspace, '.pi-tool-tmp');
  writeFileSync(temp, 'file');
  assert.throws(() => createSandboxProfile(policy, true, temp, runtime), { code: 'PATH_DENIED' });
  rmSync(temp);
  const profile = createSandboxProfile(policy, false, temp, runtime);
  assert.match(profile, /\(deny network\*\)/);
  assert.ok(
    profile.endsWith(`(deny file-read-data file-write* (subpath ${JSON.stringify(f.secret)}))`),
  );
  const writes = profile.split('\n').find((line) => line.startsWith('(allow file-write*'));
  assert.ok(writes.includes(JSON.stringify(temp)));
  assert.ok(!writes.includes(`(subpath ${JSON.stringify(f.workspace)})`));
  assert.throws(() => createSandboxProfile(policy, 'true', temp, runtime), {
    code: 'INVALID_COMPUTER_CONFIG',
  });
  assert.throws(
    () => createSandboxProfile(policy, true, temp, { ...runtime, worker: 'relative.js' }),
    { code: 'INVALID_COMPUTER_CONFIG' },
  );
});
