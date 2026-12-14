import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { auditRuntimeBoundaries } from './check-runtime-boundaries.mjs';
async function fixture(t, files) {
  const root = await mkdtemp(path.join(tmpdir(), 'runtime-boundary-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const [key, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, key)), { recursive: true });
    await writeFile(path.join(root, key), body);
  }
  const manifest = {
    entries: ['entry.js'],
    javascript: {
      'entry.js': {
        role: 'ENTRY',
        exitPlan:
          'Keep the import-compatible binding while the implementation uses strict TypeScript.',
      },
    },
  };
  return { root, manifest, run: () => auditRuntimeBoundaries({ root, manifest }) };
}
test('runtime closure includes entry bindings and type-only implementation dependencies', async (t) => {
  const f = await fixture(t, {
    'entry.js': 'export { run } from "./main.ts";',
    'main.ts':
      'import type { Data } from "./domain.ts"; export const run = (input: Data) => input;',
    'domain.ts': 'export type Data = string;',
  });
  const r = await f.run();
  assert.equal(r.valid, true);
  assert.equal(r.files.length, 3);
});
test('new JS business modules cannot silently enter the main closure', async (t) => {
  const f = await fixture(t, {
    'entry.js': 'import "./business.js";',
    'business.js': 'export const calculate = () => 1;',
  });
  assert.ok((await f.run()).errors.some((e) => e.code === 'UNREVIEWED_JAVASCRIPT'));
});
test('runtime closure rejects cycles crossing JS and TS including type-only edges', async (t) => {
  const f = await fixture(t, {
    'entry.js': 'import "./main.ts";',
    'main.ts': 'import type X from "./entry.js";',
  });
  assert.ok((await f.run()).errors.some((e) => e.code === 'DEPENDENCY_CYCLE'));
});
test('computed imports, loader capture, stale manifest entries, missing files and symlinks fail closed', async (t) => {
  for (const body of ['import(target);', 'const load = require;', 'import "./missing.ts";']) {
    const f = await fixture(t, { 'entry.js': body });
    assert.equal((await f.run()).valid, false);
  }
  const f = await fixture(t, {
    'entry.js': 'import "./alias.ts";',
    'target.ts': 'export const x = 1;',
  });
  await symlink(path.join(f.root, 'target.ts'), path.join(f.root, 'alias.ts'));
  assert.ok((await f.run()).errors.some((e) => e.code === 'SYMLINK_SOURCE'));
  f.manifest.javascript['unused.js'] = f.manifest.javascript['entry.js'];
  assert.ok((await f.run()).errors.some((e) => e.code === 'STALE_BOUNDARY'));
});
