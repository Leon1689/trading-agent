import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  loadApplicationConfig,
  createStandaloneRuntime,
} from '../../../apps/trading-agent/runtime.js';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'application-config-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return { home, path: join(home, 'config.json') };
}

test('missing configuration and an omitted override retain explicit application defaults', (t) => {
  const { home } = fixture(t);
  const config = loadApplicationConfig(home);
  assert.equal(config.execution.mode, 'READ_ONLY');
  assert.equal(config.pi.enabled, false);
  assert.equal(existsSync(join(home, 'config.json')), false);
});

test('persisted roots and mergeable sections must be JSON objects before merging', (t) => {
  const { home, path } = fixture(t);
  for (const input of [
    false,
    true,
    [],
    null,
    '',
    1,
    { pi: '' },
    { pi: [] },
    { pi: null },
    { execution: [] },
    { execution: false },
    { execution: null },
    JSON.parse('{"__proto__":{"mode":"LIVE"}}'),
    JSON.parse('{"pi":{"__proto__":{"enabled":true}}}'),
    JSON.parse('{"execution":{"__proto__":{"mode":"IBKR_PAPER"}}}'),
    { pi: { misspelledSetting: true } },
  ]) {
    const bytes = JSON.stringify(input);
    writeFileSync(path, bytes);
    assert.throws(() => loadApplicationConfig(home), { code: 'INVALID_CONFIG' });
    assert.equal(readFileSync(path, 'utf8'), bytes);
  }
});

test('overrides obey the same structure and finite JSON boundaries without mutating input', (t) => {
  const { home } = fixture(t);
  for (const input of [
    false,
    [],
    null,
    '',
    { pi: false },
    { execution: '' },
    { limits: { imageBytes: Infinity } },
    { pi: { timeoutMs: NaN } },
    { pi: { native: { settings: { value: () => 'not JSON' } } } },
    JSON.parse('{"pi":{"__proto__":{"enabled":true}}}'),
  ]) {
    assert.throws(() => loadApplicationConfig(home, input), { code: 'INVALID_CONFIG' });
  }
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => loadApplicationConfig(home, cyclic), { code: 'INVALID_CONFIG' });
  const override = { pi: { enabled: false }, limits: { requestBytes: 8192 } };
  const before = structuredClone(override);
  loadApplicationConfig(home, override);
  assert.deepEqual(override, before);
});

test('only pi and execution merge shallowly while unrelated sections are replaced', (t) => {
  const { home, path } = fixture(t);
  const persisted = {
    pi: {
      enabled: true,
      provider: 'openai',
      model: 'fixture',
      apiKeyEnv: 'FIXTURE_KEY',
      native: { settings: { defaultThinkingLevel: 'off' } },
    },
    execution: {
      mode: 'READ_ONLY',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
    limits: { imageBytes: 1024 },
  };
  const bytes = JSON.stringify(persisted);
  writeFileSync(path, bytes);
  const config = loadApplicationConfig(home, {
    pi: { enabled: false },
    execution: { mode: 'IBKR_PAPER' },
    limits: { requestBytes: 8192 },
  });
  assert.equal(config.pi.enabled, false);
  assert.equal(config.pi.provider, 'openai');
  assert.equal(config.pi.model, 'fixture');
  assert.equal(config.pi.native.settings.defaultThinkingLevel, 'off');
  assert.equal(config.execution.mode, 'IBKR_PAPER');
  assert.deepEqual(config.execution.ibkr.accountIds, ['DU1']);
  assert.equal(config.limits.requestBytes, 8192);
  assert.equal(config.limits.imageBytes, 2 * 1024 * 1024);
  assert.equal(readFileSync(path, 'utf8'), bytes);
});

test('final field validation still permits a valid override to replace a wrong scalar setting', (t) => {
  const { home, path } = fixture(t);
  writeFileSync(path, JSON.stringify({ pi: { timeoutMs: 'wrong' } }));
  assert.throws(() => loadApplicationConfig(home), { code: 'INVALID_CONFIG' });
  assert.equal(loadApplicationConfig(home, { pi: { timeoutMs: 1000 } }).pi.timeoutMs, 1000);
  assert.throws(
    () => loadApplicationConfig(home, { pi: { timeoutMs: 1000 }, execution: { mode: 'LIVE' } }),
    { code: 'INVALID_CONFIG' },
  );
  assert.throws(
    () => loadApplicationConfig(home, { pi: { timeoutMs: 1000 }, unknownField: true }),
    { code: 'INVALID_CONFIG' },
  );
});

test('malformed JSON and numeric overflow fail without exposing file contents', (t) => {
  const { home, path } = fixture(t);
  writeFileSync(path, '{"private":"fixture-private-content",');
  assert.throws(
    () => loadApplicationConfig(home),
    (error) => {
      assert.equal(error.code, 'INVALID_CONFIG');
      assert.equal(error.status, 500);
      assert.ok(!error.message.includes('fixture-private-content'));
      return true;
    },
  );
  writeFileSync(path, '{"pi":{"timeoutMs":1e1000}}');
  assert.throws(() => loadApplicationConfig(home, { pi: { timeoutMs: 1000 } }), {
    code: 'INVALID_CONFIG',
  });
});

test('invalid persisted configuration stops standalone startup before databases or runner work', async (t) => {
  const { home, path } = fixture(t);
  writeFileSync(path, 'false');
  const runner = () => assert.fail('Invalid configuration must not run a model');
  runner.close = () => assert.fail('The runtime has not acquired this caller resource');
  await assert.rejects(createStandaloneRuntime({ home, runner }), { code: 'INVALID_CONFIG' });
  assert.equal(existsSync(join(home, 'ledger.sqlite')), false);
  assert.equal(existsSync(join(home, 'workbench.sqlite')), false);
  assert.equal(readFileSync(path, 'utf8'), 'false');
});

test('configuration rejects escaped duplicate names, malformed UTF-8 and overflow before overrides', (t) => {
  const { home, path } = fixture(t);
  for (const source of [
    '{"pi":{"enabled":true,"en\\u0061bled":false}}',
    '{"pi":{"enabled":false},"pi":{}}',
    '{"pi":{"extra":1e999}}',
    Buffer.concat([Buffer.from('{"pi":{"model":"'), Buffer.from([0xff]), Buffer.from('"}}')]),
  ]) {
    writeFileSync(path, source);
    assert.throws(() => loadApplicationConfig(home, { pi: { enabled: false } }), {
      code: 'INVALID_CONFIG',
    });
  }
});
