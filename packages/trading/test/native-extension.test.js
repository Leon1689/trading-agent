import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareNativeExtension } from '../../permissions/src/native-extension-config.ts';
import { registerTradingExtension } from '../../agent-runtime/src/native-extension.ts';
import { resolveConfig } from '../config.js';
import { computerPolicy } from '../computer-tools.js';
import { DefaultResourceLoader, SettingsManager } from '@earendil-works/pi-coding-agent';
import extension from '../../../.pi/extensions/trading.js';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'native-extension-config-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, 'extension.json');
  const dataDir = join(root, 'state');
  const prepare = (extra = {}) => {
    writeFileSync(file, JSON.stringify({ dataDir, ...extra }));
    return prepareNativeExtension(file, {
      resolveConfig,
      computerPolicy,
      sourceRoot: process.cwd(),
    });
  };
  return { root, file, dataDir, prepare };
}

test('explicit extension config strips only its own metadata and keeps strict deployment validation', (t) => {
  const f = fixture(t);
  const result = f.prepare({
    extension: { allowedScopes: ['compute', 'portfolio'], allowedComputerScopes: ['localRead'] },
  });
  assert.deepEqual(result.allowedScopes, ['compute', 'portfolio']);
  assert.deepEqual(result.computerScopes, ['localRead']);
  assert.equal(result.config.execution.mode, 'READ_ONLY');
  assert.equal(result.config.pi.enabled, false);
  assert.equal(result.config.scheduler.enabled, false);
  assert.equal(result.config.dataDir, undefined);
  assert.equal(result.config.extension, undefined);
  assert.equal(result.computer.files.read, true);
  assert.throws(() => f.prepare({ inventedSetting: true }), { code: 'INVALID_CONFIG' });
});

test('invalid execution, extra scopes, wrong types and malformed config fail before creating data directories', (t) => {
  const f = fixture(t);
  for (const input of [
    { execution: { mode: 'IBKR_PAPER' } },
    { execution: { mode: 'LOCAL_PAPER' } },
    { execution: { mode: 'LIVE' } },
    { extension: { allowedScopes: ['trade'] } },
    { extension: { allowedScopes: ['ledger'] } },
    { extension: { allowedComputerScopes: ['broker'] } },
    { extension: { allowedScopes: 'compute' } },
    { dataDir: 'relative-directory' },
  ]) {
    assert.throws(() => f.prepare(input));
    assert.equal(existsSync(f.dataDir), false);
  }
  assert.throws(() =>
    prepareNativeExtension('relative.json', { resolveConfig, computerPolicy, sourceRoot: f.root }),
  );
  writeFileSync(f.file, Buffer.from([255]));
  assert.throws(() =>
    prepareNativeExtension(f.file, { resolveConfig, computerPolicy, sourceRoot: f.root }),
  );
});

test('official extension loader starts with a configured read-only database, executes a task and closes it', async (t) => {
  const f = fixture(t);
  f.prepare({ extension: { allowedScopes: ['compute'], allowedComputerScopes: [] } });
  const previous = process.env.PI_TRADING_CONFIG;
  process.env.PI_TRADING_CONFIG = f.file;
  t.after(() => {
    if (previous === undefined) delete process.env.PI_TRADING_CONFIG;
    else process.env.PI_TRADING_CONFIG = previous;
  });
  const loader = new DefaultResourceLoader({
    cwd: f.root,
    agentDir: f.root,
    settingsManager: SettingsManager.inMemory({ packages: [], extensions: [] }),
    extensionFactories: [extension],
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
    noContextFiles: true,
    disabledBuiltinExtensions: ['mcp', 'codemode'],
  });
  await loader.reload();
  const loaded = loader.getExtensions();
  assert.deepEqual(loaded.errors, []);
  const found = loaded.extensions.find((item) => item.tools.has('assess_position'));
  assert.ok(found);
  assert.equal(found.tools.size, 14);
  const tool = found.tools.get('assess_position').definition;
  const result = await tool.execute(
    'compute',
    {
      symbol: 'TEST',
      valuation: {
        model: 'BLACK_SCHOLES',
        right: 'CALL',
        spot: 100,
        strike: 100,
        timeYears: 1,
        rate: 0.05,
        dividendYield: 0,
        volatility: 0.2,
      },
    },
    new AbortController().signal,
  );
  assert.equal(result.details.submitted, false);
  assert.ok(Math.abs(result.details.data.valuation.price - 10.450584) < 0.00001);
  await assert.rejects(
    () =>
      found.tools
        .get('bash')
        .definition.execute('denied', { command: 'true' }, new AbortController().signal),
    { code: 'COMPUTER_SCOPE_REQUIRED' },
  );
  for (const handler of found.handlers.get('session_shutdown') ?? []) await handler({}, {});
  assert.ok(existsSync(join(f.dataDir, 'extension.sqlite')));
  const closed = await tool.execute('closed', { symbol: 'TEST' }, new AbortController().signal);
  assert.equal(closed.isError, true);
});

test('typed extension awaits shutdown, cleans failed registration and refuses malformed or ungranted private history', async () => {
  const handlers = new Map();
  const notifications = [];
  let appends = 0;
  let closes = 0;
  let released = 0;
  const pi = {
    registerTool() {},
    on(event, handler) {
      handlers.set(event, handler);
      return () => {
        released++;
      };
    },
    appendEntry() {
      appends++;
    },
  };
  const prepared = {
    allowedScopes: ['compute'],
    computerScopes: [],
    computer: {},
    path: '/unused',
    config: {},
  };
  const bindings = {
    prepare: () => prepared,
    defaultComputer: {},
    createService: () => ({
      modelTools: () => [],
      close: async () => {
        await Promise.resolve();
        closes++;
      },
    }),
    calculationTools: () => [],
    computerTools: () => [],
  };
  await registerTradingExtension(pi, bindings);
  const context = (data) => ({
    sessionManager: { getBranch: () => [{ type: 'custom', customType: 'trading.scope.v1', data }] },
    ui: { notify: (message) => notifications.push(message) },
  });
  assert.equal(handlers.get('input')({}, context({ privateScopes: ['broker'] })).action, 'handled');
  assert.equal(handlers.get('input')({}, context({ privateScopes: 'broker' })).action, 'handled');
  assert.equal(appends, 0);
  assert.equal(notifications.length, 2);
  assert.equal(handlers.get('input')({}, context({ privateScopes: [] })).action, 'continue');
  await Promise.all([handlers.get('session_shutdown')(), handlers.get('session_shutdown')()]);
  assert.equal(closes, 1);
  assert.equal(released, 3);
  await assert.rejects(
    () =>
      registerTradingExtension(
        {
          ...pi,
          registerTool: () => {
            throw Error('registration failed');
          },
        },
        {
          ...bindings,
          createService: () => ({
            modelTools: () => [{}],
            close: async () => {
              closes++;
            },
          }),
        },
      ),
    /registration failed/,
  );
  assert.equal(closes, 2);
});

test('the standalone extension accepts explicit research storage without any order or shell permission', (t) => {
  const f = fixture(t);
  assert.deepEqual(f.prepare({}).allowedScopes, ['compute']);
  const configured = f.prepare({ extension: { allowedScopes: ['researchWrite', 'portfolio'] } });
  assert.deepEqual(configured.allowedScopes, ['researchWrite', 'portfolio']);
  assert.deepEqual(configured.computerScopes, []);
  assert.equal(configured.config.execution.mode, 'READ_ONLY');
  assert.throws(() => f.prepare({ extension: { allowedScopes: ['trade', 'researchWrite'] } }));
});
