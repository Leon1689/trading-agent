import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  resolvePiNative,
  piSettings,
  textResources,
  nativeCapabilities,
} from '../pi-native-config.js';

function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'native-config-boundary-'));
  const cwd = join(base, 'workspace');
  const agentDir = join(base, 'agent');
  const outside = join(base, 'outside');
  for (const path of [cwd, agentDir, outside]) mkdirSync(path);
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { base, cwd, agentDir, outside };
}
const rejected = (input) =>
  assert.throws(() => resolvePiNative(input), { code: 'PI_NATIVE_CONFIG_ERROR' });

test('native boundary rejects unknown fields, wrong types and non-JSON without echoing inputs', () => {
  for (const input of [
    null,
    [],
    { enable: true },
    { resources: { skill: true } },
    { permissions: { shell: true } },
    { resources: { enabled: 'true' } },
    { tools: ['submit_order'] },
    { settingsSource: 'global' },
    { agentDir: 'relative' },
    { resources: { extensionPaths: ['relative'] } },
    { environment: { BROKER_KEY: 'secret' } },
    { environment: { PI_CODING_AGENT_DIR: '/override' } },
    { permissions: { network: ['localhost:65536'] } },
    { permissions: { loopbackListenPorts: [443] } },
    { settings: { retry: { maxRetries: Infinity } } },
    { settings: { madeUpKey: 'private-input' } },
  ])
    rejected(input);
  const cyclic = {};
  cyclic.resources = cyclic;
  rejected(cyclic);
  assert.throws(
    () => resolvePiNative({ settings: { 'private-input': true } }),
    (error) => error.code === 'PI_NATIVE_CONFIG_ERROR' && !error.message.includes('private-input'),
  );
});

test('validated native settings own nested data and retain independent native capabilities', () => {
  const input = {
    settings: {
      compaction: { enabled: true },
      retry: { enabled: true },
      defaultThinkingLevel: 'max',
      cacheWarming: 'idle',
      codemode: { mode: 'on' },
    },
    tools: ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'powershell'],
    resources: { extensionPaths: ['/allowed/extension.js'], mcp: true },
    permissions: { network: ['api.example.com:443'] },
    environment: { PI_TEST_FLAG: 'one' },
  };
  const native = resolvePiNative(input);
  input.settings.compaction.enabled = false;
  input.tools.pop();
  input.permissions.network.push('localhost:5000');
  input.environment.PI_TEST_FLAG = 'changed';
  assert.equal(native.settings.compaction.enabled, true);
  assert.equal(native.tools.length, 8);
  assert.deepEqual(native.permissions.network, ['api.example.com:443']);
  assert.equal(native.permissions.processExecution, false);
  assert.equal(native.environment.PI_TEST_FLAG, 'one');
  assert.deepEqual(resolvePiNative(native), native);
  const capabilities = nativeCapabilities(native);
  assert.equal(capabilities.effective.autoCompaction, true);
  assert.equal(capabilities.effective.autoRetry, true);
  assert.equal(capabilities.effective.thinking, 'max');
  assert.equal(capabilities.effective.cacheWarming, 'idle');
  assert.equal(capabilities.capabilities.length, 20);
  assert.equal(
    capabilities.capabilities.every((row) => row.retained),
    true,
  );
});

test('official resource discovery retains text resources and policy without executing extensions', async (t) => {
  const f = fixture(t);
  for (const dir of ['skills/example', 'prompts', 'extensions'])
    mkdirSync(join(f.agentDir, dir), { recursive: true });
  writeFileSync(
    join(f.agentDir, 'skills/example/SKILL.md'),
    '---\nname: example\ndescription: native discovery fixture\n---\nExample instructions.',
  );
  writeFileSync(
    join(f.agentDir, 'prompts/hello.md'),
    '---\ndescription: native prompt fixture\n---\nHello $1',
  );
  writeFileSync(join(f.agentDir, 'AGENTS.md'), 'AUTHORIZED_AGENT_CONTEXT');
  writeFileSync(join(f.agentDir, 'SYSTEM.md'), 'AUTHORIZED_SYSTEM_CONTEXT');
  writeFileSync(join(f.agentDir, 'APPEND_SYSTEM.md'), 'AUTHORIZED_APPEND_CONTEXT');
  const marker = join(f.base, 'extension-ran');
  writeFileSync(
    join(f.agentDir, 'extensions/fixture.js'),
    `import{writeFileSync}from'node:fs';writeFileSync(${JSON.stringify(marker)},'bad');export default function(){}`,
  );
  const native = resolvePiNative({ agentDir: f.agentDir });
  const settingsManager = piSettings(native, { cwd: f.cwd, agentDir: f.agentDir });
  const loader = await textResources(native, {
    ...f,
    settingsManager,
    policy: 'TRADING_POLICY_BOUNDARY',
  });
  assert.equal(
    loader.getSkills().skills.some((row) => row.name === 'example'),
    true,
  );
  assert.equal(
    loader.getPrompts().prompts.some((row) => row.name === 'hello'),
    true,
  );
  assert.equal(
    loader
      .getAgentsFiles()
      .agentsFiles.some((row) => row.content.includes('AUTHORIZED_AGENT_CONTEXT')),
    true,
  );
  assert.equal(loader.getSystemPrompt(), 'AUTHORIZED_SYSTEM_CONTEXT');
  assert.deepEqual(loader.getAppendSystemPrompt(), [
    'AUTHORIZED_APPEND_CONTEXT',
    'TRADING_POLICY_BOUNDARY',
  ]);
  assert.equal(existsSync(marker), false);
  assert.equal(loader.getExtensions().extensions.length, 0);
});

test('resource symlinks require a separate read grant, and write access does not authorize reading', async (t) => {
  const f = fixture(t);
  const skill = join(f.outside, 'SKILL.md');
  writeFileSync(
    skill,
    '---\nname: external\ndescription: granted external fixture\n---\nExternal text',
  );
  symlinkSync(f.outside, join(f.cwd, 'linked'));
  const configured = {
    resources: { skillPaths: [join(f.cwd, 'linked/SKILL.md')] },
    permissions: { writePaths: [f.outside] },
  };
  const native = resolvePiNative(configured);
  await assert.rejects(
    () => textResources(native, { ...f, settingsManager: piSettings(native), policy: 'POLICY' }),
    { code: 'PI_NATIVE_CONFIG_ERROR' },
  );
  const granted = resolvePiNative({ ...configured, permissions: { readPaths: [f.outside] } });
  const loader = await textResources(granted, {
    ...f,
    settingsManager: piSettings(granted),
    policy: 'POLICY',
  });
  assert.equal(
    loader.getSkills().skills.some((row) => row.name === 'external'),
    true,
  );
});

test('SYSTEM and APPEND_SYSTEM sources remain within the read boundary across reloads', async (t) => {
  const f = fixture(t);
  const external = join(f.outside, 'private.md');
  writeFileSync(external, 'PRIVATE_EXTERNAL_TEXT');
  const native = resolvePiNative();
  const settingsManager = piSettings(native);
  const loader = await textResources(native, { ...f, settingsManager, policy: 'POLICY' });
  for (const name of ['SYSTEM.md', 'APPEND_SYSTEM.md']) {
    symlinkSync(external, join(f.agentDir, name));
    await assert.rejects(() => loader.reload(), { code: 'PI_NATIVE_CONFIG_ERROR' });
    assert.throws(() => loader.getSystemPrompt(), { code: 'PI_NATIVE_CONFIG_ERROR' });
    assert.throws(() => loader.getAppendSystemPrompt(), { code: 'PI_NATIVE_CONFIG_ERROR' });
    rmSync(join(f.agentDir, name));
    await loader.reload();
  }
  symlinkSync(external, join(f.agentDir, 'SYSTEM.md'));
  const granted = resolvePiNative({ permissions: { readPaths: [f.outside] } });
  const allowed = await textResources(granted, { ...f, settingsManager, policy: 'POLICY' });
  assert.equal(allowed.getSystemPrompt(), 'PRIVATE_EXTERNAL_TEXT');
});

test('file settings remain explicit and overrides do not rewrite the user settings file', async (t) => {
  const f = fixture(t);
  const file = join(f.agentDir, 'settings.json');
  writeFileSync(
    file,
    JSON.stringify({ compaction: { enabled: false }, retry: { enabled: false } }),
  );
  const native = resolvePiNative({
    settingsSource: 'files',
    agentDir: f.agentDir,
    settings: { retry: { enabled: true } },
  });
  const manager = piSettings(native, {
    cwd: f.cwd,
    agentDir: f.agentDir,
    provider: 'deepseek',
    model: 'deepseek-chat',
  });
  assert.throws(() => piSettings(native), { code: 'PI_NATIVE_CONFIG_ERROR' });
  assert.equal(manager.getCompactionEnabled(), false);
  assert.equal(manager.getRetryEnabled(), true);
  assert.equal(manager.getDefaultProvider(), 'deepseek');
  assert.equal(manager.getDefaultModel(), 'deepseek-chat');
  assert.equal(nativeCapabilities(native, manager).effectiveSource, 'loaded-settings');
  const { readFileSync } = await import('node:fs');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).retry.enabled, false);
});
