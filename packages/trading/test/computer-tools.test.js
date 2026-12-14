import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
  symlinkSync,
  linkSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { computerPolicy, createComputerTools } from '../computer-tools.js';
function setup(t, input = {}) {
  const base = mkdtempSync(join(tmpdir(), 'pi-computer-'));
  const workspace = join(base, 'workspace');
  const secret = join(base, 'private');
  mkdirSync(secret);
  writeFileSync(join(secret, 'account.txt'), 'SECRET_ACCOUNT_FIXTURE');
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const policy = computerPolicy(input, { workspace, protectedPaths: [secret] });
  const tools = (scopes = ['localRead', 'localWrite', 'shell']) =>
    createComputerTools(policy, { scopes });
  const run = (name, args, scopes, signal = new AbortController().signal) =>
    tools(scopes)
      .find((x) => x.name === name)
      .execute('test', args, signal);
  return { base, workspace, secret, policy, run };
}
test('official read/write/edit/bash actually operate together inside the configured workspace', async (t) => {
  const f = setup(t);
  await f.run('write', { path: 'notes/a.txt', content: 'first\nsecond\n' });
  const read = await f.run('read', { path: 'notes/a.txt', offset: 2, limit: 1 });
  assert.match(JSON.stringify(read), /second/);
  const edit = await f.run('edit', {
    path: 'notes/a.txt',
    edits: [{ oldText: 'second', newText: 'changed' }],
  });
  assert.match(JSON.stringify(edit), /changed/);
  const bash = await f.run('bash', { command: 'cat notes/a.txt' });
  assert.match(JSON.stringify(bash), /changed/);
  assert.equal(readFileSync(join(f.workspace, 'notes/a.txt'), 'utf8'), 'first\nchanged\n');
});
test('computer grants are independent of broker and business files; policy can disable each tool', async (t) => {
  const f = setup(t);
  await assert.rejects(f.run('read', { path: 'x' }, ['broker', 'files']), {
    code: 'COMPUTER_SCOPE_REQUIRED',
  });
  await assert.rejects(f.run('write', { path: 'x', content: 'x' }, ['localRead']), {
    code: 'COMPUTER_SCOPE_REQUIRED',
  });
  await assert.rejects(f.run('edit', { path: 'x', edits: [] }, ['localWrite']), {
    code: 'COMPUTER_SCOPE_REQUIRED',
  });
  await assert.rejects(f.run('bash', { command: 'true' }, ['localRead', 'localWrite']), {
    code: 'COMPUTER_SCOPE_REQUIRED',
  });
  const g = setup(t, { files: { read: false, write: false }, shell: { enabled: false } });
  for (const [name, args] of [
    ['read', { path: 'x' }],
    ['write', { path: 'x', content: 'x' }],
    ['bash', { command: 'true' }],
  ])
    await assert.rejects(g.run(name, args), { code: 'COMPUTER_PERMISSION_DENIED' });
});
test('traversal, symlinks and hardlinks cannot expose files outside the workspace', async (t) => {
  const f = setup(t);
  symlinkSync(f.secret, join(f.workspace, 'linked'));
  linkSync(join(f.secret, 'account.txt'), join(f.workspace, 'hard'));
  for (const path of [
    '../private/account.txt',
    join(f.secret, 'account.txt'),
    'linked/account.txt',
    'hard',
  ])
    await assert.rejects(f.run('read', { path }), { code: 'PATH_DENIED' });
  await assert.rejects(f.run('write', { path: 'linked/account.txt', content: 'changed' }), {
    code: 'PATH_DENIED',
  });
  assert.equal(readFileSync(join(f.secret, 'account.txt'), 'utf8'), 'SECRET_ACCOUNT_FIXTURE');
});
test('bash cannot read or modify private application files, or link them into its workspace', async (t) => {
  const f = setup(t);
  const result = await f.run('bash', {
    command: `cat '${f.secret}/account.txt'; printf changed > '${f.secret}/account.txt'; ln '${f.secret}/account.txt' leaked; cat leaked`,
  });
  assert.ok(!JSON.stringify(result).includes('SECRET_ACCOUNT_FIXTURE'));
  assert.equal(readFileSync(join(f.secret, 'account.txt'), 'utf8'), 'SECRET_ACCOUNT_FIXTURE');
});
test('bash receives no parent credentials and cannot contact even loopback broker HTTP', async (t) => {
  const f = setup(t);
  process.env.PI_TEST_BROKER_SECRET = 'DO_NOT_INHERIT_FIXTURE';
  t.after(() => delete process.env.PI_TEST_BROKER_SECRET);
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    res.end('ACCOUNT_RESPONSE');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const result = await f.run('bash', {
    command: `env; /usr/bin/curl --max-time 2 http://127.0.0.1:${server.address().port}/orders`,
  });
  assert.equal(calls, 0);
  assert.ok(!JSON.stringify(result).includes('DO_NOT_INHERIT_FIXTURE'));
  assert.ok(!JSON.stringify(result).includes('ACCOUNT_RESPONSE'));
});
test('shell write permission is separate from file-tool write permission', async (t) => {
  const f = setup(t, { shell: { write: false } });
  await f.run('write', { path: 'allowed.txt', content: 'file-tool' });
  await f.run('bash', { command: 'printf forbidden > shell.txt' });
  assert.equal(existsSync(join(f.workspace, 'shell.txt')), false);
  assert.equal(readFileSync(join(f.workspace, 'allowed.txt'), 'utf8'), 'file-tool');
});
test('timeout and cancellation stop command work before later workspace writes', async (t) => {
  const f = setup(t, { shell: { timeoutMs: 1500 } });
  await assert.rejects(f.run('bash', { command: 'sleep 3; echo late > late.txt' }), {
    code: 'TIMEOUT',
  });
  const controller = new AbortController();
  const running = f.run(
    'bash',
    { command: 'sleep 3; echo late > cancelled.txt' },
    undefined,
    controller.signal,
  );
  setTimeout(() => controller.abort(), 100);
  await assert.rejects(running, { code: 'CANCELLED' });
  await new Promise((r) => setTimeout(r, 3200));
  assert.equal(existsSync(join(f.workspace, 'late.txt')), false);
  assert.equal(existsSync(join(f.workspace, 'cancelled.txt')), false);
});
test('workspace cannot overlap protected app data or application source', (t) => {
  const f = setup(t);
  assert.throws(() => computerPolicy({ workspace: f.base }, { protectedPaths: [f.secret] }), {
    code: 'PROTECTED_WORKSPACE',
  });
  assert.throws(() => computerPolicy({ workspace: f.secret }, { sourceRoot: f.base }), {
    code: 'PROTECTED_WORKSPACE',
  });
});

test('optional upstream grep find and ls can be selected and use the same read permission', async (t) => {
  const f = setup(t);
  writeFileSync(join(f.workspace, 'search.txt'), 'NATIVE_SEARCH_FIXTURE');
  const tools = createComputerTools(f.policy, {
    scopes: ['localRead'],
    names: ['grep', 'find', 'ls'],
  });
  for (const [name, args] of [
    ['grep', { pattern: 'NATIVE_SEARCH_FIXTURE' }],
    ['find', { pattern: '*.txt' }],
    ['ls', {}],
  ]) {
    const result = await tools
      .find((t) => t.name === name)
      .execute('optional', args, new AbortController().signal);
    assert.match(JSON.stringify(result), /search.txt/);
  }
  const denied = createComputerTools(f.policy, { scopes: ['broker'], names: ['ls'] });
  await assert.rejects(denied[0].execute('deny', {}, new AbortController().signal), {
    code: 'COMPUTER_SCOPE_REQUIRED',
  });
});
