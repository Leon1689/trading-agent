import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, copyFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'publication-boundary-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'scripts'));
  await mkdir(path.join(root, 'docs'));
  await copyFile(
    new URL('./check-publication.mjs', import.meta.url),
    path.join(root, 'scripts/check-publication.mjs'),
  );
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  async function put(name, content, tracked = true) {
    await writeFile(path.join(root, name), content);
    if (tracked) execFileSync('git', ['add', '--', name], { cwd: root });
  }
  function run() {
    return spawnSync(process.execPath, ['scripts/check-publication.mjs'], {
      cwd: root,
      encoding: 'utf8',
    });
  }
  return { put, run };
}

test('portable root instructions are checked as public content while nested/private guides remain refused', async (t) => {
  const f = await fixture(t);
  await f.put('AGENTS.md', '# Development\nRead [agent.md](agent.md).\n');
  await f.put('agent.md', '# Development requirements\n');
  assert.equal(f.run().status, 0);
  await f.put(
    'AGENTS.md',
    ['# Development', ['', 'Users', 'example', 'secrets'].join('/')].join('\n'),
  );
  let result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /private home path/);
  await f.put('AGENTS.md', '# Development\n');
  await f.put('docs/AGENTS.md', '# Local instructions\n');
  result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /private runtime file/);
});

test('publication requires every declared implementation and validation proof in the Git candidate', async (t) => {
  const f = await fixture(t);
  await f.put('AGENTS.md', '# Portable guide\n', false);
  await f.put('agent.md', '# Development\n');
  await f.put(
    'docs/agent-requirements.json',
    JSON.stringify({
      requirements: [
        {
          id: 'G07',
          implementation: [{ path: 'AGENTS.md' }],
          verification: [{ path: 'agent.md' }],
        },
      ],
    }),
  );
  let result = f.run();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /G07: untracked implementation evidence AGENTS.md/);
  await f.put('AGENTS.md', '# Portable guide\n');
  result = f.run();
  assert.equal(result.status, 0);
});
