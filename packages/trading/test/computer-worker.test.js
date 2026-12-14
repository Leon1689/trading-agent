import test from 'node:test';
import assert from 'node:assert/strict';
import { getEventListeners } from 'node:events';
import {
  mkdtempSync,
  mkdirSync,
  realpathSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  symlinkSync,
  linkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runComputerWorker } from '../../agent-runtime/src/computer-worker.ts';
import {
  readComputerWorkerInput,
  validateComputerWorkerPath,
  executeComputerWorkerBash,
} from '../../permissions/src/computer-worker-io.ts';
import { computerPolicy, sandboxProfile } from '../computer-tools.js';
function setup(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'worker-protocol-')));
  const workspace = join(home, 'workspace');
  mkdirSync(workspace);
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { home, workspace };
}
async function* chunks(buffer, size = 1) {
  for (let i = 0; i < buffer.length; i += size) yield buffer.subarray(i, i + size);
}
async function run(input, size) {
  const replies = [];
  await runComputerWorker(
    chunks(Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input)), size),
    (text) => replies.push(text),
  );
  assert.equal(replies.length, 1);
  return JSON.parse(replies[0]);
}
test('worker decodes one-byte Unicode chunks and executes original write/edit/read definitions', async (t) => {
  const { workspace } = setup(t);
  const request = (name, args) => ({ name, id: 'unicode', workspace, args });
  const path = '中文🧮.txt';
  assert.ok((await run(request('write', { path, content: '原始🙂\n' }))).result);
  assert.ok(
    (await run(request('edit', { path, edits: [{ oldText: '原始', newText: '已核对' }] }))).result,
  );
  const read = await run(request('read', { path }));
  assert.equal(read.result.content[0].text, '已核对🙂\n');
  assert.equal(readFileSync(join(workspace, path), 'utf8'), '已核对🙂\n');
});
test('worker rejects malformed envelopes, invalid UTF-8 and invalid official arguments without writing', async (t) => {
  const { workspace } = setup(t);
  const valid = {
    name: 'write',
    id: 'test',
    workspace,
    args: { path: 'never', content: 'unchanged' },
  };
  for (const input of [
    { ...valid, name: '__proto__' },
    { ...valid, unexpected: true },
    { ...valid, id: '' },
    { ...valid, args: { path: 'never', content: 42 } },
    { ...valid, args: { path: 'never' } },
    Buffer.from('{"bad":'),
    Buffer.from([0xc3, 0x28]),
    Buffer.from(JSON.stringify(valid).replace('"content":"unchanged"', '"content":1e999')),
  ]) {
    const reply = await run(input);
    assert.equal(reply.error.code, 'COMPUTER_TOOL_FAILED');
    assert.ok(!reply.result);
    assert.equal(existsSync(join(workspace, 'never')), false);
  }
});
test('worker enforces its input bound before execution and returns one bounded error', async () => {
  const input = Buffer.alloc(4 * 1024 * 1024 + 1, 0x20);
  await assert.rejects(readComputerWorkerInput(chunks(input, 65536)), /Input too large/);
  const reply = await run(input, 65536);
  assert.equal(reply.error.code, 'COMPUTER_TOOL_FAILED');
  assert.ok(reply.error.message.length <= 2000);
});
test('worker independently rejects traversal, linked targets and noncanonical workspace roots', async (t) => {
  const { home, workspace } = setup(t);
  const privateFile = join(home, 'private.txt');
  writeFileSync(privateFile, 'private');
  symlinkSync(privateFile, join(workspace, 'linked'));
  linkSync(privateFile, join(workspace, 'hard'));
  symlinkSync(workspace, join(home, 'alias'));
  for (const path of ['../private.txt', privateFile, 'linked', 'hard']) {
    assert.throws(() => validateComputerWorkerPath(workspace, path));
    const reply = await run({ name: 'read', id: 'test', workspace, args: { path } });
    assert.ok(reply.error);
    assert.ok(!reply.result);
  }
  assert.throws(() => validateComputerWorkerPath(join(home, 'alias'), 'new'));
  assert.throws(() => validateComputerWorkerPath('relative', 'new'));
  validateComputerWorkerPath(workspace, 'nested/new.txt');
});
test('worker shell rejects pre-abort before effects and cleans listeners after completion or active abort', async (t) => {
  const { workspace } = setup(t);
  const before = new AbortController();
  before.abort(new Error('stopped'));
  await assert.rejects(
    executeComputerWorkerBash('touch never', workspace, { signal: before.signal, onData() {} }),
    /stopped/,
  );
  assert.equal(existsSync(join(workspace, 'never')), false);
  const completed = new AbortController();
  const seen = [];
  assert.deepEqual(
    await executeComputerWorkerBash('printf complete', workspace, {
      signal: completed.signal,
      onData: (b) => seen.push(b),
    }),
    { exitCode: 0 },
  );
  assert.equal(Buffer.concat(seen).toString(), 'complete');
  assert.equal(getEventListeners(completed.signal, 'abort').length, 0);
  const active = new AbortController();
  const stopped = await executeComputerWorkerBash('printf started; exec sleep 30', workspace, {
    signal: active.signal,
    onData: () => active.abort(),
  });
  assert.equal(stopped.exitCode, null);
  assert.equal(getEventListeners(active.signal, 'abort').length, 0);
});
test('worker support files receive literal read grants while directory, network and write restrictions remain', (t) => {
  const { home, workspace } = setup(t);
  const secret = join(home, 'private');
  mkdirSync(secret);
  const policy = computerPolicy({}, { workspace, protectedPaths: [secret] });
  const temp = join(workspace, '.pi-tool-tmp');
  mkdirSync(temp);
  const profile = sandboxProfile(policy, false, temp);
  assert.match(profile, /\(literal "[^"\n]+\/agent-runtime\/src\/computer-worker\.ts"\)/);
  assert.match(profile, /\(literal "[^"\n]+\/permissions\/src\/computer-worker-io\.ts"\)/);
  assert.doesNotMatch(
    profile,
    /\(subpath "[^"\n]+\/packages\/(?:agent-runtime|permissions|contracts)/,
  );
  assert.match(profile, /\(deny network\*\)/);
  assert.ok(
    profile.includes(`(deny file-read-data file-write* (subpath ${JSON.stringify(secret)}))`),
  );
  assert.ok(!profile.includes(`(allow file-write* (subpath ${JSON.stringify(workspace)})`));
});
