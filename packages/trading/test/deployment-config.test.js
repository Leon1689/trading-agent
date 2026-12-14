import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveConfig } from '../config.js';
import { ibkrExecutionConfig } from '../ibkr-execution.js';

const paper = {
  baseUrl: 'https://localhost:5000/v1/api/',
  environment: 'PAPER',
  accountIds: ['DU1', 'DU1'],
};
const invalid = (value) =>
  assert.throws(
    () => resolveConfig(value),
    (error) => error.code === 'INVALID_CONFIG',
  );

test('deployment defaults retain native capabilities while execution and computer grants stay separate', () => {
  const config = resolveConfig();
  assert.equal(config.execution.mode, 'READ_ONLY');
  assert.equal(config.execution.ibkr, null);
  assert.deepEqual(config.pi.native.tools, ['read', 'bash', 'edit', 'write']);
  assert.equal(config.pi.native.resources.enabled, true);
  assert.equal(config.pi.native.resources.extensions, true);
  assert.equal(config.pi.native.resources.mcp, true);
  assert.equal(config.pi.native.settingsSource, 'memory');
  assert.equal(config.pi.enabled, false);
  assert.equal(config.scheduler.enabled, false);
  assert.deepEqual(config.computer.files, { read: true, write: true });
  assert.equal(config.computer.shell.enabled, true);
  assert.equal(config.computer.workspace, null);
  const independently = resolveConfig({
    computer: { files: { write: false }, shell: { enabled: false } },
    execution: { ibkr: paper },
  });
  assert.deepEqual(independently.computer.files, { read: true, write: false });
  assert.equal(independently.computer.shell.enabled, false);
  assert.equal(independently.execution.mode, 'READ_ONLY');
  assert.deepEqual(resolveConfig(config), config);
});

test('both published deployment examples resolve without mutation and preserve upstream native settings', () => {
  for (const name of ['config.example.json', 'config.ibkr-paper.example.json']) {
    const input = JSON.parse(readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8'));
    const before = structuredClone(input);
    const config = resolveConfig(input);
    assert.deepEqual(input, before);
    assert.deepEqual(config.pi.native.settings, input.pi.native.settings);
    assert.equal(config.pi.native.settings.compaction.enabled, true);
    assert.equal(config.pi.native.settings.retry.enabled, true);
    assert.deepEqual(config.pi.native.tools, input.pi.native.tools);
    assert.equal(config.execution.mode, input.execution.mode);
  }
  assert.throws(
    () => resolveConfig({ pi: { native: { settings: { compaction: { enabled: 'yes' } } } } }),
    { code: 'PI_NATIVE_CONFIG_ERROR' },
  );
});

test('configuration rejects misspelled fields, truthy strings, unsafe bounds and non-JSON without echoing values', () => {
  for (const value of [
    null,
    [],
    { exec: {} },
    { scheduler: { enabled: 'false' } },
    { pi: { enabled: 'false' } },
    { pi: { maxMessages: 1 } },
    { pi: { timeoutMs: Infinity } },
    { computer: { files: { write: 'false' } } },
    { computer: { shell: { timeoutMs: 300001 } } },
    { providers: { fmp: { apiKey: 'private-value' } } },
    { limits: { listLmit: 10 } },
    { orderMonitoring: { pollMs: 4999 } },
    { orderMonitoring: { maxFailures: 11 } },
    { execution: { mode: 'LIVE' } },
    { callback() {} },
  ])
    invalid(value);
  const cycle = {};
  cycle.pi = cycle;
  invalid(cycle);
  assert.throws(
    () =>
      resolveConfig({
        pi: {
          enabled: true,
          provider: 'deepseek',
          model: 'deepseek-chat',
          apiKeyEnv: 'private-value',
        },
      }),
    (error) => error.code === 'INVALID_CONFIG' && !error.message.includes('private-value'),
  );
});

test('PAPER gateway normalization keeps the historical no-op flag without changing destination or account policy', () => {
  const normalized = {
    baseUrl: 'https://localhost:5000/v1/api',
    environment: 'PAPER',
    accountIds: ['DU1'],
  };
  for (const flag of [undefined, false, true]) {
    assert.deepEqual(
      ibkrExecutionConfig({
        ...paper,
        ...(flag === undefined ? {} : { allowInsecureLocal: flag }),
      }),
      normalized,
    );
  }
  assert.equal(ibkrExecutionConfig(null), null);
  assert.equal(ibkrExecutionConfig(undefined), null);
  for (const value of [
    false,
    { ...paper, environment: 'LIVE' },
    { ...paper, accountIds: ['U1'] },
    { ...paper, accountIds: [] },
    { ...paper, baseUrl: 'https://example.com/v1/api' },
    { ...paper, baseUrl: 'https://user:password@localhost:5000/v1/api' },
    { ...paper, baseUrl: 'https://localhost:5000/v1/api?redirect=other' },
    { ...paper, allowInsecureLocal: 'true' },
    { ...paper, autoConfirm: true },
  ])
    assert.throws(() => ibkrExecutionConfig(value), { code: 'INVALID_CONFIG' });
  invalid({ execution: { mode: 'IBKR_PAPER' } });
  assert.deepEqual(
    resolveConfig({ execution: { mode: 'IBKR_PAPER', ibkr: paper } }).execution.ibkr,
    normalized,
  );
});

test('resolved configuration owns cloned arrays and fixtures while API keys remain environment references', () => {
  const input = {
    providers: {
      mode: 'synthetic',
      fixtures: { 'market.quote': [{ symbol: 'TEST', price: '10' }] },
    },
    pi: {
      enabled: true,
      provider: 'deepseek',
      model: 'deepseek-chat',
      apiKeyEnv: 'DEEPSEEK_API_KEY',
      native: { tools: ['read'], permissions: { network: ['api.deepseek.com:443'] } },
    },
    execution: { ibkr: paper },
  };
  const config = resolveConfig(input);
  input.providers.fixtures['market.quote'][0].price = '999';
  input.pi.native.tools.push('bash');
  input.pi.native.permissions.network.push('localhost:5000');
  assert.equal(config.providers.fixtures['market.quote'][0].price, '10');
  assert.deepEqual(config.pi.native.tools, ['read']);
  assert.deepEqual(config.pi.native.permissions.network, ['api.deepseek.com:443']);
  assert.equal(config.pi.apiKeyEnv, 'DEEPSEEK_API_KEY');
  assert.equal(config.execution.mode, 'READ_ONLY');
});
