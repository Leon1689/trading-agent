import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

test('domain runs alone with frozen inputs and no ambient clock/random/network across timezones', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'trading-domain-only-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../../domain/src/', import.meta.url), path.join(root, 'domain'), {
    recursive: true,
  });
  await cp(new URL('./domain-isolation-fixture.js', import.meta.url), path.join(root, 'run.js'));
  await writeFile(path.join(root, 'package.json'), '{"type":"module"}\n');
  let baseline;
  for (const timezone of ['UTC', 'Asia/Shanghai', 'America/New_York']) {
    const run = spawnSync(process.execPath, ['run.js'], {
      cwd: root,
      env: { TZ: timezone, PATH: path.dirname(process.execPath), NODE_PATH: '' },
      encoding: 'utf8',
      timeout: 20000,
      maxBuffer: 1024 * 1024,
    });
    assert.equal(run.status, 0, `${timezone}: ${run.stderr}`);
    const result = JSON.parse(run.stdout);
    assert.ok(result.modules >= 4, 'The actual domain source was copied, not stubbed');
    if (baseline === undefined) baseline = result;
    else assert.deepEqual(result, baseline, `Outputs changed with process timezone ${timezone}`);
  }
});
