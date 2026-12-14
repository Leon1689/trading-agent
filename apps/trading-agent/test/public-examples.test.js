import { execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPublicExamples, examples } from '../../../scripts/check-examples.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (file) => readFileSync(join(root, file));
test('public templates have no populated credentials or active provider, and validation never opens private configuration', () => {
  const files = [];
  assert.equal(
    checkPublicExamples((name) => {
      files.push(name);
      return read(name);
    }),
    3,
  );
  assert.deepEqual(files, examples);
});
test('example checks reject populated environment variables, credential-shaped values, duplicate keys and active connections without echo', () => {
  const marker = 'LOCAL_TEST_MARKER';
  const replace = (file, transform) =>
    assert.throws(
      () =>
        checkPublicExamples((name) =>
          name === file ? Buffer.from(transform(read(name).toString())) : read(name),
        ),
      (e) => e.message.includes(file) && !e.message.includes(marker),
    );
  for (const line of [
    '# FMP_API_KEY=' + marker,
    'FMP_API_KEY=',
    '# export ALPACA_SECRET_KEY = "' + marker + '"',
    '# NODE_EXTRA_CA_CERTS=' + marker,
    '# PASSWORD = ' + marker,
  ])
    replace('.env.example', (s) => s + '\n' + line);
  for (const edit of [
    (j) => {
      j.pi.native.environment = { EXAMPLE: marker };
    },
    (j) => {
      j.pi.native.settings.providers = { a: { apiKey: marker } };
    },
    (j) => {
      j.pi.native.settings.endpoint = 'https://user:' + marker + '@example.invalid/';
    },
    (j) => {
      j.pi.apiKeyEnv = marker;
    },
    (j) => {
      j.scheduler.enabled = true;
    },
    (j) => {
      j.providers.predict.enabled = true;
    },
    (j) => {
      j.pi.native.permissions.network = ['example.invalid'];
    },
    (j) => {
      j.execution.mode = 'IBKR_PAPER';
    },
  ])
    replace('config.example.json', (s) => {
      const j = JSON.parse(s);
      edit(j);
      return JSON.stringify(j);
    });
  replace('config.example.json', (s) => s.replace('{', '{"pi":{},'));
  replace('config.ibkr-paper.example.json', (s) => s.replace('DU1234567', 'DU7777'));
});
function run(t, name) {
  const temp = mkdtempSync(join(tmpdir(), 'offline-example-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const output = execFileSync(process.execPath, [join(root, 'examples', name + '.mjs')], {
    cwd: temp,
    env: { PATH: process.env.PATH, HOME: temp, TMPDIR: temp },
    timeout: 30000,
    encoding: 'utf8',
  });
  assert.deepEqual(
    readdirSync(temp).filter((n) => n.startsWith('trading-')),
    [],
  );
  return JSON.parse(output);
}
test('offline pricing example produces a non-executable calculation and lists the model units', (t) => {
  const result = run(t, 'option-pricing');
  assert.equal(result.executableQuote, false);
  assert.match(result.units.vegaPerPercentagePoint, /0\.01/);
  assert.match(result.units.thetaPerDay, /365/);
});
test('offline reconciliation runs the current ledger command, highlights one share of difference and never posts it', (t) => {
  const result = run(t, 'reconciliation');
  assert.equal(result.example, 'SYNTHETIC_OFFLINE');
  assert.equal(result.positions.length, 1);
  const p = result.positions[0];
  assert.deepEqual(
    [p.status, p.ledgerQuantity, p.brokerQuantity, p.difference],
    ['DIFFERENCE', '100', '101', '1'],
  );
  assert.ok(result.limitations.includes('SYNTHETIC_INPUT_NOT_ACCOUNT_EVIDENCE'));
  assert.equal(result.ledgerUpdated, false);
  assert.equal(result.orders, 0);
});
test('offline plan example asks for missing fields and accepts research with no model or order', (t) => {
  const result = run(t, 'personal-assistant');
  assert.equal(result.authority, 'SYNTHETIC_SCENARIO');
  assert.ok(result.missing.includes('budget') && result.missing.includes('riskTolerance'));
  assert.equal(result.plan, 'ACCEPTED');
  assert.equal(result.orders, 0);
  assert.equal(result.maxLoss, 402);
  assert.equal(result.maxProfit, 598);
});
