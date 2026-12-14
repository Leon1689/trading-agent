import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  statSync,
  symlinkSync,
  existsSync,
  rmSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { prepareStandaloneHome } from '../../infrastructure/src/standalone-home.ts';
import { createStandaloneApplication } from '../../../apps/api/src/standalone-runtime.ts';
import { createStandaloneRuntime, FRAMEWORK } from '../../../apps/trading-agent/runtime.js';
import { TradingService } from '../service.js';
import { resolveConfig } from '../config.js';
import { computerPolicy } from '../computer-tools.js';
function temporary(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'standalone-composition-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('invalid home/source paths fail before resource directories or factories are created', async (t) => {
  const root = temporary(t);
  const home = join(root, 'uncreated');
  for (const value of [undefined, null, '', 42, false, {}, 'bad\0path'])
    assert.throws(() => prepareStandaloneHome(value, root));
  assert.throws(() => prepareStandaloneHome(home, 'bad\0source'), { code: 'INVALID_HOME' });
  assert.equal(existsSync(home), false);
  let calls = 0;
  const fail = () => {
    calls++;
    throw Error('not called');
  };
  const application = createStandaloneApplication({
    sourceRoot: root,
    resolveConfig: fail,
    computerPolicy: fail,
    createRunner: fail,
    createService: fail,
  });
  await assert.rejects(application.createStandaloneRuntime({ home: 42 }), { code: 'INVALID_HOME' });
  assert.equal(calls, 0);
});

test('canonical home preserves existing contents and keeps source-nested computer workspaces outside the project', (t) => {
  const root = temporary(t);
  const source = join(root, 'project');
  const home = join(source, 'private');
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'existing.txt'), 'owned existing content');
  const alias = join(root, 'alias');
  symlinkSync(home, alias, 'dir');
  const sourceAlias = join(root, 'source-alias');
  symlinkSync(source, sourceAlias, 'dir');
  const plan = prepareStandaloneHome(alias, sourceAlias);
  assert.equal(plan.home, home);
  assert.equal(plan.computerContext.workspace, source + '-workspace');
  assert.deepEqual(plan.computerContext.protectedPaths, [home]);
  assert.equal(statSync(home).mode & 0o777, 0o700);
  assert.equal(readFileSync(join(home, 'existing.txt'), 'utf8'), 'owned existing content');
  assert.equal(existsSync(plan.ledgerPath), false);
  const sibling = prepareStandaloneHome(join(root, 'project-sibling'), source);
  assert.equal(sibling.computerContext.workspace, join(root, 'project-sibling-workspace'));
});

test('typed composition keeps supplied runner/provider backend/clock and adds only the persisted broker read gate', async (t) => {
  const root = temporary(t);
  const sourceRoot = join(root, 'source');
  mkdirSync(sourceRoot);
  const now = () => 1234;
  let runnerClosed = 0;
  let made;
  const runner = Object.assign(
    async () => {
      throw Error('No model call');
    },
    {
      close: () => {
        runnerClosed++;
      },
    },
  );
  const providers = {
    request: async (operation, input, options) => {
      assert.equal(operation, 'market.quote');
      assert.deepEqual(input, { symbol: 'TEST' });
      assert.equal(options.signal, undefined);
      return { fixture: 'injected provider' };
    },
    capabilities: () => ({ fixture: true }),
  };
  const app = createStandaloneApplication({
    sourceRoot,
    resolveConfig,
    computerPolicy,
    createRunner: () => {
      assert.fail('Supplied runner must be retained');
    },
    createService: (input) => {
      made = input;
      return new TradingService(input);
    },
  });
  const runtime = await app.createStandaloneRuntime({
    home: join(root, 'home'),
    runner,
    providers,
    now,
  });
  assert.equal(runtime.runner, runner);
  assert.equal(made.providers, providers);
  assert.deepEqual(runtime.service.providers.capabilities(), { fixture: true });
  assert.deepEqual(
    await runtime.service.providers.request('market.quote', { symbol: 'TEST' }, {}),
    { fixture: 'injected provider' },
  );
  runtime.service.brokerReadConnection.control.disconnect(
    { revision: 0, humanReviewed: true },
    { authority: 'HUMAN_UI', allowedScopes: ['broker'] },
  );
  await assert.rejects(runtime.service.providers.request('broker.accounts', {}, {}), {
    code: 'BROKER_READ_DISCONNECTED',
  });
  assert.equal(made.now, now);
  assert.equal(made.ledger, runtime.ledger);
  assert.equal(runtime.config.execution.mode, 'READ_ONLY');
  assert.equal(runtime.framework, FRAMEWORK);
  assert.ok(Object.isFrozen(FRAMEWORK));
  await Promise.all([runtime.close(), runtime.close()]);
  assert.equal(runnerClosed, 1);
});

test('real runtime reopens the same ledger/config/file bytes and CLI retains native plus ten trading inventory', async (t) => {
  const root = temporary(t);
  const home = join(root, 'home');
  mkdirSync(home);
  const raw = '{"pi":{"enabled":false},"execution":{"mode":"READ_ONLY"}}\n';
  writeFileSync(join(home, 'config.json'), raw);
  const first = await createStandaloneRuntime({ home });
  first.ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares: 100,
      nominalCost: 10000,
      openingNetPremium: 0,
      asOf: '2026-10-12',
    },
  });
  const file = first.service.files.import({
    name: 'source.md',
    content: 'Synthetic original source',
  });
  await first.close();
  const reopened = await createStandaloneRuntime({ home });
  try {
    assert.equal(reopened.ledger.read().revision, 1);
    assert.equal(reopened.ledger.view().rows[0].actualPerShare, 100);
    assert.equal(
      reopened.service.files.get(file.id).checksum,
      createHash('sha256').update('Synthetic original source').digest('hex'),
    );
    assert.equal(readFileSync(join(home, 'config.json'), 'utf8'), raw);
  } finally {
    await reopened.close();
  }
  const output = execFileSync(
    process.execPath,
    [
      'apps/trading-agent/cli.js',
      'tools',
      '--home',
      home,
      '--scopes',
      'compute,localRead,localWrite,shell',
    ],
    { encoding: 'utf8' },
  );
  const inventory = JSON.parse(output);
  assert.equal(inventory.tradingTaskCount, 10);
  assert.equal(inventory.total, 14);
  for (const name of ['read', 'write', 'edit', 'bash'])
    assert.ok(inventory.effectiveNames.includes(name));
  assert.equal(readFileSync(join(home, 'config.json'), 'utf8'), raw);
});
