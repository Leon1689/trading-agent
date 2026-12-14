import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  statSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { Ledger } from '../packages/ledger/ledger.js';
import {
  inspectDatabase,
  verifyDataArchive,
  restoreDataArchive,
} from '../packages/infrastructure/src/data-archive.ts';
import { checkPublicExamples } from './check-examples.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = join(root, 'apps/trading-agent/cli.js');
const title = 'Offline migration fixture';
const legacyPaths = new Map([
  ['ledger.sqlite', 'data/options-ledger/ledger.sqlite'],
  ['workbench.sqlite', 'data/trading-workbench/workbench.sqlite'],
]);
function run(env, command, home, options = [], expectedFailure) {
  const p = spawnSync(process.execPath, [cli, command, '--home', home, ...options], {
    env,
    cwd: root,
    encoding: 'utf8',
    timeout: 30000,
  });
  assert.equal(p.status, expectedFailure ? 1 : 0, command + ' did not exit as expected');
  if (expectedFailure) {
    assert.ok(p.stderr.includes(expectedFailure), command + ' should reject this input');
    return;
  }
  return command === 'init' ? undefined : JSON.parse(p.stdout);
}

async function withServer(env, home, verify) {
  const child = spawn(process.execPath, [cli, 'serve', '--home', home, '--port', '0'], {
    env,
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Do not forward CLI output, a login link or any session header to test logs.
  child.stderr.resume();
  const output = createInterface({ input: child.stdout });
  const ended = new Promise((resolve) => {
    child.once('close', resolve);
    child.once('error', () => resolve(-1));
  });
  let warmup;
  try {
    const url = await Promise.race([
      new Promise((resolve, reject) => {
        warmup = setTimeout(() => reject(new Error('CLI startup timed out.')), 30000);
        output.on('line', (line) => {
          if (!line.startsWith('Open: ')) return;
          const raw = line.slice(6);
          if (!/^http:\/\/127\.0\.0\.1:\d+\/auth\?token=[\w-]+$/.test(raw)) {
            reject(new Error('Expected a loopback-only launch link.'));
            return;
          }
          resolve(new URL(raw));
        });
      }),
      ended.then(() => {
        throw new Error('CLI exited before serving the workbench.');
      }),
    ]);
    clearTimeout(warmup);
    await verify(url);
  } finally {
    clearTimeout(warmup);
    output.close();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    const shutdown = setTimeout(() => child.kill('SIGKILL'), 12000);
    const exit = await ended;
    clearTimeout(shutdown);
    assert.equal(exit, 0, 'the temporary CLI must close cleanly');
  }
}

async function verifySession(url, restored) {
  const origin = url.origin;
  const get = (path, headers = {}) =>
    fetch(origin + path, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
  assert.equal((await get('/api/bootstrap')).status, 401);
  const launch = await get(url.pathname + url.search);
  assert.equal(launch.status, 303);
  const cookie = launch.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie && launch.headers.get('set-cookie').includes('HttpOnly'));
  const read = async (path) => {
    const response = await get(path, { cookie });
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return response;
  };
  const session = (await (await read('/api/session')).json()).data;
  assert.ok(session.csrfToken);
  const post = async (path, body, status, method = 'POST', withToken = true) => {
    const headers = { cookie, origin, 'content-type': 'application/json' };
    if (withToken) headers['x-trading-csrf'] = session.csrfToken;
    const reply = await fetch(origin + path, {
      method,
      headers,
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(reply.status, status, path);
    return (await reply.json()).data;
  };
  const html = await (await read('/')).text();
  assert.match(html, /id="root"/);
  for (const ext of ['js', 'css']) {
    const asset = html.match(new RegExp('(?:src|href)="(/assets/[\\w.-]+\\.' + ext + ')"'))?.[1];
    assert.ok(asset, 'missing application ' + ext);
    const response = await read(asset);
    assert.ok(
      response.headers.get('content-type')?.includes(ext === 'js' ? 'javascript' : 'text/css'),
    );
    assert.ok((await response.text()).length > 100);
  }
  assert.equal((await (await read('/manifest.webmanifest')).json()).name, 'trading agent');
  assert.match(await (await read('/service-worker.js')).text(), /fetch/);
  const snapshot = (await (await read('/api/bootstrap')).json()).data;
  assert.equal(snapshot.capabilities.execution, 'READ_ONLY');
  assert.equal(snapshot.toolInventory.tradingTaskCount, 10);
  const list = async () => (await (await read('/api/chats')).json()).data;
  if (!restored) {
    await post('/api/chats', { title }, 403, 'POST', false);
    await post('/api/chats', { title, actor: 'human' }, 400);
    assert.deepEqual(await list(), []);
    await post('/api/chats', { title }, 201);
    const settings = {
      revision: snapshot.settings.revision,
      timezone: 'Asia/Shanghai',
      language: 'en',
    };
    await post('/api/settings', settings, 200, 'PATCH');
    await post('/api/settings', { ...settings, language: 'zh-TW' }, 409, 'PATCH');
  }
  assert.deepEqual(
    (await list()).map((row) => row.title),
    [title],
  );
  const settings = (await (await read('/api/settings')).json()).data;
  assert.deepEqual([settings.language, settings.timezone], ['en', 'Asia/Shanghai']);
  assert.equal((await post('/api/logout', {}, 200)).loggedOut, true);
  assert.equal((await get('/api/chats', { cookie })).status, 401);
}

function offlineMigration(base, env, home) {
  const source = join(base, 'legacy');
  const destination = join(base, 'migrated');
  const expected = new Map();
  for (const [name, path] of legacyPaths) {
    const original = join(home, name);
    const target = join(source, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(original, target);
    expected.set(name, inspectDatabase(original));
  }
  writeFileSync(join(source, 'config.json'), '{"syntheticMarker":true}', { flag: 'wx' });
  const args = ['--from-harness', source];
  const result = run(env, 'migrate', destination, args);
  assert.equal(result.sourceChanged, false);
  assert.equal(result.credentialsCopied, false);
  assert.deepEqual(result.copied, [...legacyPaths.keys()]);
  assert.equal(existsSync(join(destination, 'config.json')), false);
  run(env, 'migrate', destination, args, 'TARGET_NOT_EMPTY');
  assert.equal(verifyDataArchive(result.backup).layout, 'LEGACY');
  const restore = restoreDataArchive(result.backup, join(base, 'restored'));
  assert.equal(restore.applicationStarted, false);
  for (const [name, path] of legacyPaths) {
    assert.deepEqual(inspectDatabase(join(source, path)), expected.get(name));
    assert.deepEqual(inspectDatabase(join(restore.home, path)), expected.get(name));
    assert.deepEqual(inspectDatabase(join(destination, name)), expected.get(name));
  }
  return destination;
}

test(
  'clean CLI, built web, Hono session, migration, backup restore and cold restart preserve synthetic records',
  { timeout: 150000 },
  async (t) => {
    assert.ok(
      existsSync(join(root, 'apps/web/dist/index.html')),
      'Run npm run build:web before check:startup.',
    );
    checkPublicExamples();
    const base = mkdtempSync(join(tmpdir(), 'trading-agent-startup-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const env = { HOME: base, PATH: process.env.PATH, TMPDIR: base };
    const home = join(base, 'fresh');
    run(env, 'init', home);
    const configPath = join(home, 'config.json');
    const raw = readFileSync(configPath, 'utf8');
    assert.deepEqual(
      JSON.parse(raw),
      JSON.parse(readFileSync(join(root, 'config.example.json'), 'utf8')),
    );
    assert.equal(statSync(configPath).mode & 0o077, 0);
    run(env, 'init', home, [], 'CONFIG_EXISTS');
    assert.equal(raw, readFileSync(configPath, 'utf8'));
    const doctor = run(env, 'doctor', home);
    assert.equal(doctor.capabilities.execution, 'READ_ONLY');
    assert.equal(doctor.capabilities.brokerAccess, 'READ_ONLY');
    const ledger = new Ledger(join(home, 'ledger.sqlite'));
    let before;
    try {
      ledger.change({
        action: 'savePosition',
        revision: 0,
        data: {
          symbol: 'DEMO',
          shares: '100',
          nominalCost: '2500.15',
          openingNetPremium: '22.10',
          asOf: '2026-01-02',
          note: 'Synthetic migration only',
        },
      });
      before = ledger.read();
      assert.equal(before.revision, 1);
    } finally {
      ledger.close();
    }
    await withServer(env, home, (url) => verifySession(url, false));
    const migrated = offlineMigration(base, env, home);
    await withServer(env, migrated, (url) => verifySession(url, true));
    const readback = new Ledger(join(migrated, 'ledger.sqlite'));
    try {
      assert.deepEqual(readback.read(), before);
    } finally {
      readback.close();
    }
  },
);
