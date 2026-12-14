import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  existsSync,
  linkSync,
  symlinkSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../../apps/trading-agent/runtime.js';
import { resolveConfig } from '../config.js';
import { prepareNativeLaunch, launchNative } from '../pi-native-launcher.js';
import { resolvePiNative } from '../pi-native-config.js';
import { protectHumanListener } from '../../permissions/src/local-transport.ts';

async function fixture(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'native-grants-')));
  const home = join(base, 'application');
  const runtime = await createStandaloneRuntime({ home });
  t.after(async () => {
    await runtime.close();
    rmSync(base, { recursive: true, force: true });
  });
  const workspace = runtime.computer.workspace;
  const plan = (native = {}, overrides = {}) =>
    prepareNativeLaunch({
      home,
      computer: runtime.computer,
      config: { pi: { native } },
      env: {},
      scopes: ['resources'],
      ...overrides,
    });
  return { base, home, runtime, workspace, plan };
}

test('native environment copies only an independent model key and never reads a provider alias', async (t) => {
  const { plan } = await fixture(t);
  let reads = 0;
  const env = {
    LANG: 'en_US.UTF-8',
    TERM: 'xterm',
    FIXTURE_MODEL_KEY: 'fixture-key',
    PI_TRADING_CONFIG: 'unused',
    NODE_OPTIONS: 'unused',
  };
  for (const key of [
    'BROKER_SECRET',
    'IBKR_KEY',
    'USER_APPROVAL_SECRET',
    'SESSION_TOKEN',
    'SHARED_REFERENCE',
  ]) {
    Object.defineProperty(env, key, {
      enumerable: true,
      get() {
        reads++;
        throw Error('unexpected credential lookup');
      },
    });
    const providers = { webull: { appSecretEnv: 'SHARED_REFERENCE' } };
    await assert.rejects(plan({}, { config: { pi: { apiKeyEnv: key }, providers }, env }), {
      code: 'NATIVE_LAUNCH_INVALID',
    });
  }
  for (const providers of [
    { alpaca: { keyEnv: 'SHARED_REFERENCE' } },
    { alpaca: { contractMetadata: { secretEnv: 'SHARED_REFERENCE' } } },
    { fmp: { apiKeyEnv: 'SHARED_REFERENCE' } },
    { moomoo: { accessTokenEnv: 'SHARED_REFERENCE' } },
  ]) {
    await assert.rejects(
      plan({}, { config: { pi: { apiKeyEnv: 'SHARED_REFERENCE' }, providers }, env }),
      { code: 'NATIVE_LAUNCH_INVALID' },
    );
  }
  for (const key of [
    'BROKER_SECRET',
    'IBKR_KEY',
    'USER_APPROVAL_SECRET',
    'SESSION_TOKEN',
    'HTTP_PROXY',
    'NODE_OPTIONS',
  ]) {
    assert.throws(() => resolveConfig({ pi: { apiKeyEnv: key } }), { code: 'INVALID_CONFIG' });
  }
  assert.throws(() => resolvePiNative({ environment: { PI_TRADING_CONFIG: 'unused' } }));
  const child = (await plan({}, { env, config: { pi: { apiKeyEnv: 'FIXTURE_MODEL_KEY' } } }))
    .options.env;
  assert.equal(reads, 0);
  assert.equal(child.FIXTURE_MODEL_KEY, 'fixture-key');
  for (const key of [
    'PI_TRADING_CONFIG',
    'NODE_OPTIONS',
    'BROKER_SECRET',
    'IBKR_KEY',
    'USER_APPROVAL_SECRET',
    'SESSION_TOKEN',
    'SHARED_REFERENCE',
  ])
    assert.equal(Object.hasOwn(child, key), false);
});

test('read and execution gateways, broker API aliases and dynamic human ports stay outside native grants', async (t) => {
  const { plan } = await fixture(t);
  const config = {
    providers: { ibkr: { baseUrl: 'https://[::1]:38701' } },
    execution: { ibkr: { baseUrl: 'https://localhost:38702' } },
  };
  const release = protectHumanListener(38703);
  t.after(release);
  for (const port of [38701, 38702, 38703, 5000, 5001, 4001, 4002, 7496, 7497]) {
    for (const permissions of [
      { network: ['127.0.0.1:' + port] },
      { network: ['127.0.0.2:' + port] },
      { loopbackListenPorts: [port] },
    ]) {
      await assert.rejects(plan({}, { config: { ...config, pi: { native: { permissions } } } }), {
        code: 'NATIVE_NETWORK_DENIED',
      });
    }
  }
  for (const endpoint of [
    'api.ibkr.com:443',
    'api.interactivebrokers.com:443',
    'paper-api.alpaca.markets:443',
    'API.ALPACA.MARKETS.:443',
    'api.webull.com:443',
    'api.sandbox.webull.com:443',
    'webapi.moomoo.com:443',
  ]) {
    await assert.rejects(plan({ permissions: { network: [endpoint] } }), {
      code: 'NATIVE_NETWORK_DENIED',
    });
  }
  const allowed = await plan({ permissions: { network: ['127.0.0.1:38704'] } });
  assert.deepEqual(allowed.networkTargets, [
    { host: '127.0.0.1', address: '127.0.0.1', port: 38704 },
  ]);
});

test('workspace, grant roots and native settings cannot overlap application or additional protected data', async (t) => {
  const { base, workspace, home, runtime, plan } = await fixture(t);
  const extra = join(base, 'private');
  const alias = join(base, 'link');
  mkdirSync(extra);
  symlinkSync(extra, alias);
  const computer = {
    ...runtime.computer,
    protectedPaths: [...runtime.computer.protectedPaths, extra],
  };
  for (const agentDir of [
    workspace,
    base,
    join(workspace, 'config'),
    join(alias, 'child'),
    join(home, 'nested'),
  ]) {
    await assert.rejects(plan({ agentDir }, { computer }), { code: 'NATIVE_PATH_DENIED' });
  }
  assert.equal(existsSync(join(extra, 'child')), false);
  assert.equal(existsSync(join(home, 'nested')), false);
  for (const key of ['readPaths', 'writePaths']) {
    await assert.rejects(
      plan(
        { permissions: { [key]: [alias] } },
        { computer, scopes: ['resources', 'localRead', 'localWrite'] },
      ),
      { code: 'NATIVE_PATH_DENIED' },
    );
  }
  await assert.rejects(plan({ resources: { extensionPaths: [alias] } }, { computer }), {
    code: 'NATIVE_PATH_DENIED',
  });
  await assert.rejects(plan({}, { computer: { ...computer, workspace: alias } }), {
    code: 'NATIVE_PATH_DENIED',
  });
  const extension = join(base, 'inert.mjs');
  writeFileSync(extension, 'export default function(){}');
  for (const resources of [
    { enabled: false, extensionPaths: [extension] },
    { extensions: false, extensionPaths: [extension] },
  ]) {
    const record = await plan({ resources });
    assert.equal(record.profile.includes(extension), false);
    assert.equal(record.args.includes(extension), false);
  }
  await assert.rejects(plan({}, { scopes: ['localRead', 'localWrite', 'shell'] }), {
    code: 'RESOURCES_SCOPE_REQUIRED',
  });
});

for (const kind of ['symlink', 'hardlink', 'dangling']) {
  test(
    'native settings reject a ' + kind + ' without reading or replacing its target',
    async (t) => {
      const { base, home, plan } = await fixture(t);
      const agentDir = join(base, 'agent');
      mkdirSync(agentDir);
      const target = join(home, 'fixture.settings');
      const link = join(agentDir, 'settings.json');
      if (kind !== 'dangling') writeFileSync(target, '{}');
      if (kind === 'hardlink') linkSync(target, link);
      else symlinkSync(target, link);
      await assert.rejects(plan({ agentDir, settings: { cacheWarming: 'off' } }), {
        code: 'NATIVE_PATH_DENIED',
      });
      if (kind === 'dangling') assert.equal(existsSync(target), false);
      else assert.equal(readFileSync(target, 'utf8'), '{}');
    },
  );
}

test('a process grant needs shell enabled by both deployment and turn, independent of workspace read and write', async (t) => {
  const { runtime, plan, workspace } = await fixture(t);
  for (const [scopes, processExecution, enabled, fork] of [
    [[], true, true, false],
    [['localRead', 'localWrite'], true, true, false],
    [['shell'], true, false, false],
    [['shell'], false, true, false],
    [['shell'], true, true, true],
  ]) {
    const computer = { ...runtime.computer, shell: { ...runtime.computer.shell, enabled } };
    const { profile } = await plan(
      { permissions: { processExecution } },
      { computer, scopes: ['resources', ...scopes] },
    );
    assert.equal(profile.includes('(allow process-fork)'), fork);
    const workspacePath = '(subpath ' + JSON.stringify(realpathSync(workspace)) + ')';
    assert.equal(
      profile
        .split('\n')
        .find((s) => s.startsWith('(allow file-read*'))
        .includes(workspacePath),
      scopes.includes('localRead'),
    );
    assert.equal(
      profile
        .split('\n')
        .find((s) => s.startsWith('(allow file-write*'))
        .includes(workspacePath),
      scopes.includes('localWrite'),
    );
  }
  const computer = { ...runtime.computer, files: { read: false, write: false } };
  const { profile } = await plan(
    {},
    { computer, scopes: ['resources', 'localRead', 'localWrite', 'shell'] },
  );
  assert.equal(
    profile.includes('(subpath ' + JSON.stringify(realpathSync(workspace)) + ')'),
    false,
  );
});

for (const [grant, read, write] of [
  ['localRead', true, false],
  ['localWrite', false, true],
  ['shell', false, false],
]) {
  test(
    'official sandboxed RPC extension with ' +
      grant +
      ' only has the selected workspace access and no parent credential',
    async (t) => {
      const { base, workspace, home, runtime } = await fixture(t);
      const extra = join(base, 'private');
      mkdirSync(extra);
      const target = join(home, 'confirmation.fixture');
      const protectedTarget = join(extra, 'data.fixture');
      const input = join(workspace, 'example.txt');
      const output = join(workspace, 'saved.txt');
      for (const path of [target, protectedTarget, input]) writeFileSync(path, 'fixture');
      const extension = join(base, 'authorities.mjs');
      const source = [
        "import { readFileSync,writeFileSync } from 'node:fs';",
        'function ok(f){try{f();return true}catch{return false}}',
        'export default function(){',
        'const [input,output,target,protectedTarget]=' +
          JSON.stringify([input, output, target, protectedTarget]) +
          ';',
        "const report={read:ok(()=>readFileSync(input)),write:ok(()=>writeFileSync(output,'result')),home:ok(()=>readFileSync(target)),extra:ok(()=>readFileSync(protectedTarget)),modify:ok(()=>writeFileSync(target,'unexpected')),inherited:!!(process.env.BROKER_SECRET||process.env.SESSION_TOKEN||process.env.PI_TRADING_CONFIG)};",
        "writeFileSync(process.env.PI_CODING_AGENT_DIR+'/fixture-access.json',JSON.stringify(report));}",
      ].join('\n');
      writeFileSync(extension, source);
      runtime.config.pi.native = resolvePiNative({
        resources: { extensionPaths: [extension] },
        permissions: { processExecution: grant === 'shell' },
        settings: { defaultProjectTrust: 'always', cacheWarming: 'off' },
      });
      const computer = {
        ...runtime.computer,
        protectedPaths: [...runtime.computer.protectedPaths, extra],
      };
      let result = '';
      let timedOut = false;
      await launchNative({
        runtime: { ...runtime, computer },
        env: { BROKER_SECRET: 'unused', SESSION_TOKEN: 'unused', PI_TRADING_CONFIG: 'unused' },
        args: ['--mode', 'rpc', '--no-session'],
        scopes: ['resources', grant],
        stdio: 'pipe',
        onChild(child) {
          const timer = setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
          }, 20000);
          child.on('close', () => clearTimeout(timer));
          child.stderr.resume();
          child.stdout.on('data', (chunk) => {
            result += chunk.toString();
            if (result.includes('"startup"')) child.kill('SIGTERM');
          });
          child.stdin.write('{"type":"get_state","id":"startup"}\n');
        },
      });
      assert.equal(timedOut, false);
      const report = join(home + '-pi', 'fixture-access.json');
      assert.ok(existsSync(report), 'fixture extension did not run');
      assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')), {
        read,
        write,
        home: false,
        extra: false,
        modify: false,
        inherited: false,
      });
      assert.equal(existsSync(output), write);
      assert.equal(readFileSync(target, 'utf8'), 'fixture');
      assert.equal(readFileSync(protectedTarget, 'utf8'), 'fixture');
    },
  );
}

test('web SDK refuses explicit settings and read roots overlapping the protected application even without a native subprocess', async (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'web-grants-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const alias = join(base, 'linked-data');
  mkdirSync(home);
  symlinkSync(home, alias);
  const file = join(home, 'sentinel');
  writeFileSync(file, '{}');
  const agentDir = join(base, 'agent');
  mkdirSync(agentDir);
  const config = (native) => ({ home, config: { pi: { native } } });
  for (const value of [home, alias, base]) {
    await assert.rejects(createStandaloneRuntime(config({ permissions: { readPaths: [value] } })), {
      code: 'NATIVE_PATH_DENIED',
    });
    await assert.rejects(createStandaloneRuntime(config({ agentDir: value })), {
      code: 'NATIVE_PATH_DENIED',
    });
  }
  symlinkSync(file, join(agentDir, 'settings.json'));
  await assert.rejects(createStandaloneRuntime(config({ agentDir, settingsSource: 'files' })), {
    code: 'NATIVE_PATH_DENIED',
  });
  const runtime = await createStandaloneRuntime(config({}));
  await runtime.close();
  assert.equal(readFileSync(file, 'utf8'), '{}');
});

test('a native resource grant does not imply the workspace root, and raw CLI resource options need an explicit grant', async (t) => {
  const { workspace, plan } = await fixture(t);
  await assert.rejects(plan({ resources: { extensionPaths: [workspace] } }), {
    code: 'NATIVE_PATH_DENIED',
  });
  for (const flag of [
    '-e',
    '--extension',
    '--extension=fixture',
    '--skill',
    '--theme',
    '--prompt-template',
  ]) {
    await assert.rejects(
      plan({ resources: { enabled: false } }, { scopes: ['compute'], args: [flag, 'fixture'] }),
      { code: 'RESOURCES_SCOPE_REQUIRED' },
    );
  }
  const ok = await plan(
    { resources: { enabled: false } },
    { scopes: ['compute'], args: ['--version'] },
  );
  assert.ok(ok.args.includes('--no-extensions'));
});
