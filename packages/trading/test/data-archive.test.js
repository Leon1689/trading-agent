import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
  symlinkSync,
  realpathSync,
  statSync,
  chmodSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
  backupData,
  verifyDataArchive,
  restoreDataArchive,
} from '../../infrastructure/src/data-archive.ts';
import {
  acquireHomeRuntime,
  acquireHomeMaintenance,
  HOME_LOCK_DIRECTORY,
} from '../../infrastructure/src/home-maintenance.ts';
import { prepareNativeLaunch } from '../pi-native-launcher.js';
import { createStandaloneRuntime } from '../../../apps/trading-agent/runtime.js';

async function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'trading-data-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const home = join(root, 'home');
  const runtime = await createStandaloneRuntime({
    home,
    config: { pi: { enabled: false }, execution: { mode: 'READ_ONLY' } },
  });
  runtime.service.store.put(
    'backup-test',
    'retained',
    { exact: '123456789012345678901.23', eventKey: 'original-event', version: 9 },
    0,
  );
  await runtime.close();
  mkdirSync(join(home, 'sessions'), { recursive: true });
  writeFileSync(
    join(home, 'sessions', 'native.jsonl'),
    ' {"type":"session","id":"session-original"}\n{"type":"message","id":"m1"}\n',
  );
  writeFileSync(
    join(home, 'config.json'),
    ' {"pi":{"enabled":false},"execution":{"mode":"READ_ONLY"}}\n',
  );
  writeFileSync(join(home, 'private.txt'), 'synthetic-private-key');
  writeFileSync(join(home, 'native-script.sh'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(home, 'native-script.sh'), 0o700);
  return { root, home, archive: join(root, 'archive'), restored: join(root, 'restored') };
}
test('offline archive preserves complete database rows/keys/versions and raw config/native bytes; restore never launches the application', async (t) => {
  const f = await fixture(t);
  const before = readFileSync(join(f.home, 'workbench.sqlite'));
  const result = backupData({ home: f.home, destination: f.archive, offlineConfirmed: true });
  assert.equal(result.databases, 2);
  const manifest = verifyDataArchive(f.archive);
  const database = manifest.files.find((row) => row.path === 'home/workbench.sqlite');
  assert(database.database.tables.some((row) => row.name === 'records' && row.rows > 0));
  assert.equal(
    manifest.files.find((row) => row.path === 'home/sessions/native.jsonl').jsonlLines,
    2,
  );
  const restored = restoreDataArchive(f.archive, f.restored);
  assert.equal(restored.applicationStarted, false);
  for (const name of [
    'workbench.sqlite',
    'ledger.sqlite',
    'config.json',
    'sessions/native.jsonl',
    'private.txt',
  ])
    assert.deepEqual(readFileSync(join(restored.home, name)), readFileSync(join(f.home, name)));
  assert.deepEqual(readFileSync(join(f.home, 'workbench.sqlite')), before);
  assert.equal(existsSync(join(restored.home, HOME_LOCK_DIRECTORY)), false);
  assert.equal(statSync(join(restored.home, 'private.txt')).mode & 0o777, 0o600);
  assert.equal(statSync(join(restored.home, 'native-script.sh')).mode & 0o777, 0o700);
  const db = new DatabaseSync(join(restored.home, 'workbench.sqlite'), { readOnly: true });
  assert.match(
    db.prepare("SELECT body FROM records WHERE kind='backup-test'").get().body,
    /123456789012345678901.23/,
  );
  db.close();
});
test('live runtime and maintenance barrier exclude one another; clean close releases, stale locks never auto-delete', async (t) => {
  const f = await fixture(t);
  const live = await createStandaloneRuntime({ home: f.home });
  assert.throws(
    () => backupData({ home: f.home, destination: f.archive, offlineConfirmed: true }),
    { code: 'HOME_BUSY' },
  );
  await live.close();
  const release = acquireHomeMaintenance(f.home);
  await assert.rejects(createStandaloneRuntime({ home: f.home }), { code: 'HOME_MAINTENANCE' });
  release();
  const releaseRuntime = acquireHomeRuntime(f.home);
  assert.throws(() => acquireHomeMaintenance(f.home), { code: 'HOME_BUSY' });
  releaseRuntime();
  writeFileSync(join(f.home, HOME_LOCK_DIRECTORY, 'runtime-99999999-stale'), '99999999');
  assert.throws(
    () => backupData({ home: f.home, destination: f.archive, offlineConfirmed: true }),
    { code: 'HOME_BUSY' },
  );
  assert(existsSync(join(f.home, HOME_LOCK_DIRECTORY, 'runtime-99999999-stale')));
});
test('archive rejects omitted offline acknowledgment, sidecars, links, existing/contained targets and corrupt database without partial publication', async (t) => {
  const f = await fixture(t);
  const run = () => backupData({ home: f.home, destination: f.archive, offlineConfirmed: true });
  assert.throws(() => backupData({ home: f.home, destination: f.archive }));
  assert.throws(
    () => backupData({ home: f.home, destination: join(f.home, 'nested'), offlineConfirmed: true }),
    { code: 'ARCHIVE_TARGET' },
  );
  writeFileSync(join(f.home, 'workbench.sqlite-wal'), 'unknown');
  assert.throws(run, { code: 'ARCHIVE_NOT_OFFLINE' });
  rmSync(join(f.home, 'workbench.sqlite-wal'));
  symlinkSync(join(f.home, 'config.json'), join(f.home, 'link'));
  assert.throws(run, { code: 'ARCHIVE_SPECIAL_FILE' });
  rmSync(join(f.home, 'link'));
  const original = readFileSync(join(f.home, 'workbench.sqlite'));
  writeFileSync(join(f.home, 'workbench.sqlite'), 'bad');
  assert.throws(run, { code: 'ARCHIVE_DATABASE' });
  assert.equal(existsSync(f.archive), false);
  assert.equal(
    readdirSync(f.root).some((name) => name.startsWith('.trading-data-')),
    false,
  );
  writeFileSync(join(f.home, 'workbench.sqlite'), original);
  run();
  assert.throws(run, { code: 'ARCHIVE_TARGET' });
});
test('tampered payload or unsafe/duplicate manifest paths cannot restore or overwrite the original', async (t) => {
  const f = await fixture(t);
  backupData({ home: f.home, destination: f.archive, offlineConfirmed: true });
  const path = join(f.archive, 'payload', 'home', 'private.txt');
  const bytes = readFileSync(path);
  writeFileSync(path, 'tampered');
  assert.throws(() => restoreDataArchive(f.archive, f.restored), { code: 'ARCHIVE_MISMATCH' });
  assert.equal(existsSync(f.restored), false);
  writeFileSync(path, bytes);
  const manifestPath = join(f.archive, 'manifest.json');
  const raw = readFileSync(manifestPath);
  const manifest = JSON.parse(raw);
  manifest.files[0].path = '../escaped';
  writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(() => verifyDataArchive(f.archive));
  writeFileSync(manifestPath, raw);
  assert.throws(() => restoreDataArchive(f.archive, f.home), { code: 'ARCHIVE_TARGET' });
});
test('custom native resource home must be explicitly included; bytes and secrets stay private and configuration is not rewritten', async (t) => {
  const f = await fixture(t);
  const external = join(f.root, 'native');
  mkdirSync(external);
  writeFileSync(join(external, 'auth.json'), 'synthetic credential');
  writeFileSync(
    join(f.home, 'config.json'),
    JSON.stringify({ pi: { native: { agentDir: external } } }),
  );
  const request = { home: f.home, destination: f.archive, offlineConfirmed: true };
  assert.throws(() => backupData(request), { code: 'ARCHIVE_EXTERNAL_ROOT' });
  backupData({ ...request, extraRoots: [{ name: 'native', path: external }] });
  const result = restoreDataArchive(f.archive, f.restored);
  assert.equal(
    readFileSync(join(result.extraRoots[0].path, 'auth.json'), 'utf8'),
    'synthetic credential',
  );
  assert.equal(result.configurationRewritten, false);
});
test('CLI verifies and restores an isolated fixture without loading a model or exposing private content', async (t) => {
  const f = await fixture(t);
  const command = (args) =>
    execFileSync(process.execPath, ['scripts/data-archive.mjs', ...args], {
      cwd: new URL('../../../', import.meta.url),
      encoding: 'utf8',
    });
  const output = command([
    'backup',
    '--home',
    f.home,
    '--destination',
    f.archive,
    '--offline-confirmed',
  ]);
  assert(!output.includes('synthetic-private-key'));
  assert.equal(JSON.parse(command(['verify', '--archive', f.archive])).verified, true);
  assert.equal(
    JSON.parse(command(['restore', '--archive', f.archive, '--destination', f.restored]))
      .applicationStarted,
    false,
  );
});

test('the actual isolated native launcher default sibling directory is included and restored with the main home', async (t) => {
  const f = await fixture(t);
  const runtime = await createStandaloneRuntime({ home: f.home });
  const plan = await prepareNativeLaunch({
    home: runtime.home,
    computer: runtime.computer,
    config: runtime.config,
    args: ['--version'],
    scopes: ['resources'],
  });
  assert.equal(plan.nativeHome, runtime.home + '-pi');
  mkdirSync(join(plan.nativeHome, 'sessions'), { recursive: true });
  writeFileSync(
    join(plan.nativeHome, 'sessions', 'original.jsonl'),
    ' {"type":"session","id":"original-native"}\n',
  );
  writeFileSync(join(plan.nativeHome, 'auth.json'), 'synthetic-native-auth');
  await runtime.close();
  backupData({ home: f.home, destination: f.archive, offlineConfirmed: true });
  const manifest = verifyDataArchive(f.archive);
  assert.equal(manifest.roots.find((row) => row.name === 'native-cli').source, plan.nativeHome);
  const restored = restoreDataArchive(f.archive, f.restored);
  const restoredNative = restored.extraRoots.find((row) => row.name === 'native-cli').path;
  for (const file of ['settings.json', 'auth.json', 'sessions/original.jsonl'])
    assert.deepEqual(
      readFileSync(join(restoredNative, file)),
      readFileSync(join(plan.nativeHome, file)),
    );
  assert.equal(restored.applicationStarted, false);
});

test('explicit native sibling roots are not duplicated and symbolic native homes fail closed', async (t) => {
  const f = await fixture(t);
  const native = f.home + '-pi';
  mkdirSync(native);
  writeFileSync(join(native, 'auth.json'), 'synthetic-only');
  backupData({
    home: f.home,
    destination: f.archive,
    offlineConfirmed: true,
    extraRoots: [{ name: 'chosen', path: native }],
  });
  assert.equal(verifyDataArchive(f.archive).roots.length, 2);
  rmSync(native, { recursive: true });
  symlinkSync(join(f.archive, 'payload', 'chosen'), native, 'dir');
  assert.throws(
    () =>
      backupData({
        home: f.home,
        destination: join(f.root, 'new-archive'),
        offlineConfirmed: true,
      }),
    { code: 'ARCHIVE_PATH' },
  );
});
