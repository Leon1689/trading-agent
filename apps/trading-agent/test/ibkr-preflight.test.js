import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { assessIbkrConfiguration } from '../../../packages/application/src/ibkr-preflight.ts';
import { resolveConfig } from '../../../packages/trading/config.js';

const script = fileURLToPath(new URL('../../../scripts/check-ibkr.mjs', import.meta.url));
const baseUrl = 'https://localhost:5067/v1/api';
const id = 'DU6789012';
const read = { baseUrl, accountIds: [id, 'DU2'] };
const providers = { ibkr: read };
const execution = {
  mode: 'IBKR_PAPER',
  ibkr: { baseUrl: baseUrl + '/', accountIds: [id], environment: 'PAPER' },
};
const inspect = (config, target = 'IBKR_PAPER') =>
  assessIbkrConfiguration(resolveConfig(config), target);

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ibkr-check-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return (config, ...args) => {
    const contents = typeof config === 'string' ? config : JSON.stringify(config);
    const path = join(home, 'config.json');
    if (contents !== undefined) writeFileSync(path, contents);
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [script, '--home', home, ...args],
      { encoding: 'utf8', timeout: 20000 },
    );
    assert.deepEqual(readdirSync(home), contents === undefined ? [] : ['config.json']);
    if (contents !== undefined) assert.equal(readFileSync(path, 'utf8'), contents);
    for (const value of [home, 'localhost', id, 'PRIVATE_VALUE'])
      assert.equal((stdout + stderr).includes(value), false);
    assert.ok(status !== null);
    return { status, stdout, stderr };
  };
}

test('IBKR read-only preflight uses an explicit isolated home without starting the application', (t) => {
  const run = fixture(t);
  const { status, stdout } = run({ providers });
  assert.equal(status, 0);
  const result = JSON.parse(stdout);
  assert.equal(result.configurationMatches, true);
  assert.equal(result.readAccounts, 2);
  assert.equal(result.paperAccounts, 0);
  assert.equal(result.sessionChecked, false);
  assert.equal(run({ providers, execution }).status, 1);
  assert.equal(run({ providers }, '--paper').status, 1);
});

test('IBKR preflight separates local simulation, fixtures and additional broker connections', () => {
  for (const mode of ['LOCAL_PAPER', 'READ_ONLY'])
    assert.equal(
      inspect({ providers, execution: { ...execution, mode } }).configurationMatches,
      false,
    );
  assert.equal(inspect({ execution }).configurationMatches, false);
  const synthetic = inspect({ providers: { ...providers, mode: 'synthetic' }, execution });
  assert.equal(synthetic.configurationMatches, false);
  assert.equal(synthetic.sharedPaperAccounts, 0);
  const moomoo = { accessTokenEnv: 'EXAMPLE_MOOMOO', accountIds: ['123'], fundsCurrency: 'USD' };
  assert.equal(
    inspect({ providers: { ...providers, moomoo } }, 'READ_ONLY').configurationMatches,
    false,
  );
});

test('IBKR paired preflight checks the full execution list and the normalized gateway', () => {
  for (const other of [
    { baseUrl: 'https://localhost:5040/v1/api' },
    { baseUrl: 'https://127.0.0.1:5067/v1/api' },
    { accountIds: ['DU3'] },
    { accountIds: [id, 'DU3'] },
  ]) {
    const result = inspect({
      providers,
      execution: { ...execution, ibkr: { ...execution.ibkr, ...other } },
    });
    assert.equal(result.configurationMatches, false);
    assert.equal(result.sharedPaperAccounts, other.accountIds?.length === 2 ? 1 : 0);
  }
  const example = inspect(
    { providers: { ibkr: { baseUrl, accountIds: ['DU1234567'] } } },
    'READ_ONLY',
  );
  assert.ok(example.reminders.some((item) => item.includes('公开示例')));
  assert.ok(example.reminders.some((item) => item.includes('多账户')));
});

test('IBKR paired preflight reports independent policy counts without disclosing accounts or limits', (t) => {
  const run = fixture(t);
  const conversionLimits = [
    {
      accountId: id,
      source: 'USD',
      targets: ['EUR'],
      maxDailyDebitMinor: '9876543',
      feeReserveMinor: '10',
      keepCashMinor: '0',
    },
  ];
  const { status, stdout } = run(
    {
      providers,
      execution: {
        ...execution,
        ibkr: { ...execution.ibkr, amendmentAccountIds: [id], conversionLimits },
      },
    },
    '--paper',
  );
  assert.equal(status, 0);
  assert.doesNotMatch(stdout, /9876543|DU2/);
  const result = JSON.parse(stdout);
  assert.equal(result.sharedPaperAccounts, 1);
  assert.equal(result.amendmentAccounts, 1);
  assert.equal(result.conversionAccounts, 1);
  assert.equal(result.sessionChecked, false);
  assert.equal(inspect({ providers, execution }).amendmentAccounts, 0);
  assert.equal(inspect({ providers, execution }).conversionAccounts, 0);
});

test('IBKR preflight rejects missing or invalid inputs without printing private diagnostics', (t) => {
  const run = fixture(t);
  for (const input of [
    undefined,
    '{"PRIVATE_VALUE":',
    { providers, PRIVATE_VALUE: id },
    { providers, execution: { ...execution, ibkr: { ...execution.ibkr, environment: 'LIVE' } } },
    { providers, execution: { ...execution, ibkr: { ...execution.ibkr, accountIds: ['U123'] } } },
  ])
    assert.equal(run(input).status, 2);
  assert.equal(run({ providers }, '--home', 'PRIVATE_VALUE').status, 2);
  assert.equal(run({ providers }, '--PRIVATE_VALUE').status, 2);
});
