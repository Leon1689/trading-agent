import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { connect } from 'node:net';
import { createStandaloneRuntime } from '../../../apps/trading-agent/runtime.js';
import { prepareNativeLaunch } from '../pi-native-launcher.js';
import { runNativeProcess } from '../../permissions/src/native-process.ts';
import { runNativeTrading } from '../../agent-runtime/src/native-launch.ts';

const listeners = () => ['SIGINT', 'SIGTERM'].map((name) => process.listenerCount(name));
const plan = (home, args) => ({
  command: process.execPath,
  args,
  options: { cwd: home, env: { PATH: process.env.PATH }, detached: true },
  nativeHome: home,
  networkTargets: [],
  profile: 'fixture',
  scopes: [],
});
function directory(t) {
  const home = mkdtempSync(join(tmpdir(), 'native-lifecycle-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

test('process callback failure kills the owned group, waits for close and restores signal listeners', async (t) => {
  const home = directory(t);
  const before = listeners();
  let child;
  let closed = false;
  let stops = 0;
  await assert.rejects(
    runNativeProcess(plan(home, ['-e', 'setInterval(()=>{},1000)']), {
      stdio: 'pipe',
      bind: (owned) => {
        child = owned;
        owned.once('close', () => {
          closed = true;
        });
      },
      onStop: () => {
        stops++;
      },
      onChild: () => {
        throw Error('synthetic callback failure');
      },
    }),
    /synthetic callback failure/,
  );
  assert.equal(closed, true);
  assert.equal(stops, 1);
  assert.deepEqual(listeners(), before);
  assert.throws(() => process.kill(child.pid, 0), { code: 'ESRCH' });
});

test('spawn error is consumed and all owned listeners are removed', async (t) => {
  const home = directory(t);
  const before = listeners();
  let stops = 0;
  await assert.rejects(
    runNativeProcess(
      { ...plan(home, []), command: join(home, 'missing-executable') },
      {
        stdio: 'ignore',
        bind: () => {},
        onStop: () => {
          stops++;
        },
      },
    ),
    { code: 'ENOENT' },
  );
  assert.equal(stops, 1);
  assert.deepEqual(listeners(), before);
});

test('normal process exit preserves nonzero code and native home while cleanup runs once', async (t) => {
  const home = directory(t);
  const before = listeners();
  let stops = 0;
  const result = await runNativeProcess(plan(home, ['-e', 'process.exit(7)']), {
    stdio: 'ignore',
    bind: () => {},
    onStop: () => {
      stops++;
    },
  });
  assert.deepEqual(result, { code: 7, signal: null, nativeHome: home });
  assert.equal(stops, 1);
  assert.deepEqual(listeners(), before);
});

test('tool construction failure closes an already acquired native proxy before returning', async () => {
  let port;
  let attempts = 0;
  await assert.rejects(
    runNativeTrading({
      prepare: async (proxy) => {
        attempts++;
        if (proxy) port = proxy.port;
        return {
          ...plan(tmpdir(), []),
          networkTargets: [{ host: '127.0.0.1', address: '127.0.0.1', port: 42719 }],
        };
      },
      tools: () => {
        throw Error('synthetic tools failure');
      },
      configuration: {},
    }),
    /synthetic tools failure/,
  );
  assert.equal(attempts, 2);
  assert.ok(port > 0);
  await new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('error', (error) => {
      socket.destroy();
      try {
        assert.equal(error.code, 'ECONNREFUSED');
        resolve();
      } catch (error) {
        reject(error);
      }
    });
    socket.once('connect', () => {
      socket.destroy();
      reject(Error('Proxy leaked'));
    });
  });
});

async function fixture(t) {
  const base = directory(t);
  const runtime = await createStandaloneRuntime({ home: join(base, 'data') });
  t.after(() => runtime.close());
  return {
    base,
    runtime,
    options: {
      home: runtime.home,
      computer: runtime.computer,
      config: runtime.config,
      scopes: ['compute', 'resources'],
      env: {},
    },
  };
}

test('launch input rejects invalid scopes/args and reserved model env keys before resource creation', async (t) => {
  const { runtime, options } = await fixture(t);
  for (const input of [
    { ...options, args: [1] },
    { ...options, scopes: ['approve'] },
    { ...options, unexpected: true },
    { ...options, config: { pi: { apiKeyEnv: 'HOME' } } },
  ])
    await assert.rejects(prepareNativeLaunch(input), { code: 'NATIVE_LAUNCH_INVALID' });
  assert.equal(existsSync(runtime.home + '-pi'), false);
  const valid = await prepareNativeLaunch(options);
  assert.equal(valid.options.env.PI_OFFLINE, '1');
});

test('stored native settings keep unknown future metadata; malformed roots are not overwritten', async (t) => {
  const { base, options } = await fixture(t);
  const agentDir = join(base, 'native');
  mkdirSync(agentDir);
  const settings = join(agentDir, 'settings.json');
  const input = {
    ...options,
    config: { pi: { native: { agentDir, settings: { retry: { enabled: false } } } } },
  };
  writeFileSync(
    settings,
    JSON.stringify({ futureMetadata: { custom: ['preserve'] }, compaction: { enabled: true } }),
  );
  await prepareNativeLaunch(input);
  const value = JSON.parse(readFileSync(settings, 'utf8'));
  assert.deepEqual(value.futureMetadata, { custom: ['preserve'] });
  assert.equal(value.retry.enabled, false);
  assert.equal(value.compaction.enabled, true);
  writeFileSync(settings, '["invalid root"]');
  await assert.rejects(prepareNativeLaunch(input));
  assert.equal(readFileSync(settings, 'utf8'), '["invalid root"]');
});
