import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { computerPolicy, createComputerTools } from '../computer-tools.js';
import { createComputerExecutor } from '../../permissions/src/computer-execution.ts';

function setup(t, input = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'computer-execution-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const workspace = join(home, 'workspace');
  const privatePath = join(home, 'private');
  mkdirSync(privatePath);
  const policy = computerPolicy(input, { workspace, protectedPaths: [privatePath] });
  return { home, workspace, privatePath, policy };
}

function isolatedFixture(f, source) {
  const worker = join(f.home, 'fixture-worker.mjs');
  writeFileSync(worker, source);
  const moduleRoot = realpathSync(
    dirname(
      dirname(
        dirname(dirname(fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent')))),
      ),
    ),
  );
  const executor = createComputerExecutor(
    f.policy,
    { names: ['read'], scopes: ['localRead'] },
    { worker, moduleRoot, execPath: realpathSync(process.execPath) },
    () => {},
  );
  return executor.execute('read', 'synthetic', {});
}

test('registered execution grants and policy cannot be escalated by mutating caller objects', async (t) => {
  const f = setup(t, { files: { write: false } });
  const scopes = ['localRead'];
  const options = { scopes, names: ['read', 'write', 'bash'] };
  const tools = createComputerTools(f.policy, options);
  scopes.push('localWrite', 'shell');
  f.policy.files.write = true;
  for (const [name, args] of [
    ['write', { path: 'unexpected', content: 'x' }],
    ['bash', { command: 'true' }],
  ]) {
    await assert.rejects(tools.find((tool) => tool.name === name).execute('test', args), {
      code: 'COMPUTER_SCOPE_REQUIRED',
    });
  }
  const originalPolicy = computerPolicy({ files: { write: false } }, { workspace: f.workspace });
  const writer = createComputerTools(originalPolicy, {
    scopes: ['localWrite'],
    names: ['write'],
  })[0];
  originalPolicy.files.write = true;
  await assert.rejects(writer.execute('test', { path: 'unexpected', content: 'x' }), {
    code: 'COMPUTER_PERMISSION_DENIED',
  });
  assert.equal(existsSync(join(f.workspace, 'unexpected')), false);
});

test('invalid, nonfinite, cyclic and oversized input is rejected before worker or temporary directory creation', async (t) => {
  const f = setup(t);
  const writer = createComputerTools(f.policy, { scopes: ['localWrite'], names: ['write'] })[0];
  const cyclic = {};
  cyclic.loop = cyclic;
  for (const args of [
    null,
    [],
    { path: 123 },
    { timeout: Infinity },
    { path: 'invalid-content', content: 42 },
    { path: 'missing-content' },
    cyclic,
    { path: 'big', content: 'x'.repeat(4 * 1024 * 1024) },
  ]) {
    await assert.rejects(writer.execute('test', args), { code: 'INVALID_COMPUTER_INPUT' });
    assert.equal(existsSync(join(f.workspace, '.pi-tool-tmp')), false);
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    writer.execute('test', { path: 'cancelled', content: 'x' }, controller.signal),
    { name: 'AbortError' },
  );
  assert.equal(existsSync(join(f.workspace, 'cancelled')), false);
});

test('worker transport joins UTF-8 bytes before decoding and preserves structured upstream results', async (t) => {
  const f = setup(t);
  const result = await isolatedFixture(
    f,
    `
    const value = {result:{content:[{type:'text',text:'中文 🧮'}],details:{lines:1},structuredContent:{output:'中文 🧮'}}};
    const bytes=Buffer.from(JSON.stringify(value)); const i=bytes.indexOf(Buffer.from('中'))+1;
    process.stdout.write(bytes.subarray(0,i));setTimeout(()=>process.stdout.write(bytes.subarray(i)),30);
  `,
  );
  assert.equal(result.content[0].text, '中文 🧮');
  assert.deepEqual(result.structuredContent, { output: '中文 🧮' });
  assert.deepEqual(result.details, { lines: 1 });
});

test('invalid UTF-8, nonfinite or malformed worker envelopes never become successful tool results', async (t) => {
  const f = setup(t);
  const replies = [
    `process.stdout.write(Buffer.from([255]));`,
    `process.stdout.write('{"result":{"content":[],"details":{"bad":1e999}}}');`,
    `process.stdout.write('{"result":{"content":"wrong"}}');`,
    `process.stdout.write('{"result":{"content":[]},"error":{"code":"FAILED","message":"x"}}');`,
    `process.stdout.write('{"result":{"content":[]}}');process.exitCode=1;`,
  ];
  for (const source of replies)
    await assert.rejects(isolatedFixture(f, source), { code: 'SANDBOX_EXECUTION_FAILED' });
});

test('worker output limit kills the process instead of returning a truncated success', async (t) => {
  const f = setup(t);
  await assert.rejects(
    isolatedFixture(f, `process.stdout.write('x'.repeat(4*1024*1024+1));setTimeout(()=>{},5000);`),
    { code: 'OUTPUT_LIMIT' },
  );
});

test('official worker errors remain errors with their original public code', async (t) => {
  const f = setup(t);
  const reader = createComputerTools(f.policy, { scopes: ['localRead'], names: ['read'] })[0];
  await assert.rejects(reader.execute('missing', { path: 'missing.txt' }), {
    code: 'COMPUTER_TOOL_FAILED',
  });
});
