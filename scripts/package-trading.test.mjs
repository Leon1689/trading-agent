import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pdfFixture } from '../packages/trading/test/pdf-fixture.js';
import { packTradingPackage, packLedgerPackage } from './package-trading.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sources = [
  'packages/trading/order-monitor.js',
  'packages/domain/src/order-monitor.ts',
  'packages/application/src/order-monitor.ts',
  'packages/infrastructure/src/order-monitor-adapters.ts',
];
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function workspace(t) {
  const path = mkdtempSync(join(tmpdir(), 'trading-package-test-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

test('trading tarball imports its compiled runtime without workspace sources or TypeScript stripping', (t) => {
  const work = workspace(t);
  const originalHashes = sources.map((file) => sha(join(root, file)));
  const packed = packTradingPackage({ root, destination: join(work, 'tarballs') });
  const sourceManifest = JSON.parse(
    readFileSync(join(root, 'packages/trading/package.json'), 'utf8'),
  );
  assert.equal(packed.filename, `local-trading-workbench-${sourceManifest.version}.tgz`);
  const contents = new Set(packed.files.map((file) => file.path));
  for (const file of [
    'runtime/domain/src/order-monitor.js',
    'runtime/application/src/order-monitor.js',
    'runtime/infrastructure/src/order-monitor-adapters.js',
  ])
    assert.ok(contents.has(file), `${file} must be in the archive`);
  assert.equal(
    [...contents].some((file) => /\.tsx?$/.test(file)),
    false,
  );

  const isolated = join(work, 'isolated');
  mkdirSync(isolated);
  execFileSync('tar', ['-xzf', packed.path, '-C', isolated]);
  const installed = join(isolated, 'node_modules/@local/trading-workbench');
  mkdirSync(dirname(installed), { recursive: true });
  renameSync(join(isolated, 'package'), installed);
  // Only the required runtime dependency is supplied; no compiler or sibling sources.
  symlinkSync(join(root, 'node_modules/zod'), join(isolated, 'node_modules/zod'), 'dir');
  const manifest = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.exports, sourceManifest.exports);
  assert.equal(manifest.dependencies.zod, '4.6.7');
  assert.equal(manifest.dependencies['pdfjs-dist'], '6.5.438');
  assert.equal(existsSync(join(dirname(installed), 'application')), false);

  const smoke = join(isolated, 'smoke.mjs');
  writeFileSync(
    smoke,
    `
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const installed = process.argv[2];
const monitor = await import(pathToFileURL(join(installed, 'order-monitor.js')));
assert.equal(typeof monitor.createOrderMonitor, 'function');
assert.equal(typeof monitor.OrderMonitor, 'function');
const receipt = { orderId: '101', status: 'Filled', filledQuantity: 2, remainingQuantity: 0, avgPrice: 4, snapshot: true };
assert.equal(monitor.terminalReceipt(receipt, 2), true);
assert.equal(monitor.receiptFingerprint(receipt), createHash('sha256').update(JSON.stringify(['101', 'Filled', 2, 0, 4, true])).digest('hex'));
const { createNativeNetworkProxy } = await import(pathToFileURL(join(installed, 'pi-network-proxy.js')));
const proxy = await createNativeNetworkProxy([]);
assert.ok(proxy.port > 0);
await proxy.close();
await proxy.close();
const { createNativeToolDispatcher } = await import(pathToFileURL(join(installed, 'runtime/agent-runtime/src/native-tool-dispatcher.js')));
const replies = [];
const dispatcher = createNativeToolDispatcher({
  tools: [{ name: 'read_fixture', label: 'Read', description: 'Compiled IPC fixture',
    parameters: { type: 'object' }, execute: async () => ({ content: [{ type: 'text', text: 'compiled IPC' }] }) }],
  configuration: { scopes: ['localRead'], policy: 'UI confirmation only', modelAuth: null, maxToolCalls: 1 },
  signal: new AbortController().signal, send: reply => replies.push(reply)
});
await dispatcher.receive({ bridge: 'pi-trading-v1', type: 'ready' });
await dispatcher.receive({ bridge: 'pi-trading-v1', type: 'tool', id: 'compiled', name: 'read_fixture', args: {} });
assert.equal(replies[0].type, 'init');
assert.equal(replies[1].result.content[0].text, 'compiled IPC');
dispatcher.close();
const { registerNativeChildBridge } = await import(pathToFileURL(join(installed, 'runtime/agent-runtime/src/native-child-bridge.js')));
let receive;
let registered;
const hooks = new Map();
const child = await registerNativeChildBridge({
  on(name, hook) { hooks.set(name, hook); return () => hooks.delete(name); },
  registerTool(tool) { registered = tool; }, appendEntry() {},
}, {
  onMessage(callback) { receive = callback; return () => {}; },
  onDisconnect() { return () => {}; }, newId() { return 'compiled-child'; }, hasCredential() { return false; },
  send(message) {
    if (message.type === 'ready') receive(replies[0]);
    if (message.type === 'tool') receive({ ...replies[1], id: message.id });
  },
});
assert.equal((await registered.execute('call', {})).content[0].text, 'compiled IPC');
child.close();
assert.equal(hooks.size, 0);
console.log('isolated-monitor-import-ok');
`,
  );
  const options = {
    cwd: isolated,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  };
  const minimalOutput = execFileSync(
    process.execPath,
    ['--no-experimental-strip-types', smoke, installed],
    options,
  );
  assert.match(minimalOutput, /isolated-monitor-import-ok/);

  // Then supply exactly the declared direct dependencies to exercise the old exports.
  for (const dependency of Object.keys(manifest.dependencies)) {
    if (dependency === 'zod') continue;
    const target = join(isolated, 'node_modules', dependency);
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(join(root, 'node_modules', dependency), target, 'dir');
  }
  writeFileSync(
    smoke,
    `
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const installed = process.argv[2];
const main = await import('@local/trading-workbench');
const host = await import('@local/trading-workbench/host');
const agent = await import('@local/trading-workbench/agent');
assert.equal(typeof main.apply, 'function');
assert.equal(host.apply, main.apply);
assert.equal(typeof agent.apply, 'function');
const { TradingService } = await import(pathToFileURL(join(installed, 'service.js')));
const service = new TradingService({ path: join(process.cwd(), 'synthetic.sqlite') });
try {
  assert.deepEqual(service.orderMonitor.status(), []);
  assert.deepEqual(await service.orderMonitor.tick(), []);
  const legacyHttp = main.createHttpHandler(service);
  const pricing = await legacyHttp(new Request('http://localhost/api/trading-workbench', {
    method: 'POST', body: JSON.stringify({ operation: 'quant.price', args: {
      model: 'BLACK_SCHOLES', right: 'CALL', spot: 100, strike: 100, timeYears: 1,
      rate: 0.05, dividendYield: 0, volatility: 0.2,
    } }),
  }));
  assert.equal(pricing.status, 200);
  assert.ok(Math.abs((await pricing.json()).data.price - 10.450583572185565) < 1e-9);
  const registered = [];
  agent.registerCompatibilityTaskTools({ effect: setup => setup(), tools: { register: tool => registered.push(tool) } },
    service.modelTools(['compute']), { active: new Set(), shutdown: new AbortController() });
  assert.equal(registered.length, 10);
  assert.equal(registered.some(tool => /confirm|submit/.test(tool.name)), false);

  assert.equal(service.capabilities().liveTrading, false);
} finally {
  service.close();
}
const { computerPolicy, createComputerTools } = await import(pathToFileURL(join(installed, 'computer-tools.js')));
const policy = computerPolicy({}, { workspace: join(process.cwd(), 'computer-workspace') });
const tools = createComputerTools(policy, { scopes: ['localRead', 'localWrite', 'shell'] });
const run = (name, args) => tools.find(tool => tool.name === name).execute('compiled-worker', args);
await run('write', { path: 'compiled.txt', content: 'compiled worker 中文' });
const read = await run('read', { path: 'compiled.txt' });
assert.equal(read.content[0].text, 'compiled worker 中文');
const shell = await run('bash', { command: 'cat compiled.txt' });
assert.match(JSON.stringify(shell), /compiled worker 中文/);
const {readPdfText}=await import(pathToFileURL(join(installed, 'runtime/permissions/src/pdf-text-reader.js')));
const pdf=await readPdfText({dataBase64:'${pdfFixture(['compiled PDF 42']).toString('base64')}'});
assert.equal(pdf.pages[0].text, 'compiled PDF 42');
console.log('isolated-package-import-ok');
`,
  );
  const output = execFileSync(
    process.execPath,
    ['--no-experimental-strip-types', smoke, installed],
    options,
  );
  assert.match(output, /isolated-package-import-ok/);
  assert.deepEqual(
    sources.map((file) => sha(join(root, file))),
    originalHashes,
  );
  assert.equal(existsSync(join(root, 'packages/trading/runtime')), false);
});

test('a compiler error prevents an archive and leaves the source workspace untouched', (t) => {
  const work = workspace(t);
  const fixture = join(work, 'source');
  mkdirSync(fixture);
  for (const file of [
    'package.json',
    'tsconfig.json',
    'packages/trading/package.json',
    ...sources,
  ]) {
    const target = join(fixture, file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(root, file), target);
  }
  symlinkSync(join(root, 'node_modules'), join(fixture, 'node_modules'), 'dir');
  const domain = join(fixture, 'packages/domain/src/order-monitor.ts');
  writeFileSync(domain, `${readFileSync(domain, 'utf8')}\nexport const intentionallyBroken = ;\n`);
  const before = sha(domain);
  const destination = join(work, 'tarballs');
  assert.throws(() => packTradingPackage({ root: fixture, destination }));
  assert.ok(!existsSync(destination) || readdirSync(destination).length === 0);
  assert.equal(sha(domain), before);
  assert.equal(existsSync(join(fixture, 'packages/trading/runtime')), false);
});

test('ledger tarball runs independent typed accounting with no sibling sources or TS loader', (t) => {
  const work = workspace(t);
  const packed = packLedgerPackage({ root, destination: join(work, 'tarballs') });
  const files = new Set(packed.files.map((file) => file.path));
  for (const file of [
    'runtime/domain/src/options-ledger.js',
    'runtime/application/src/options-ledger.js',
    'runtime/contracts/src/options-ledger.js',
    'runtime/infrastructure/src/options-ledger-host.js',
    'runtime/infrastructure/src/options-ledger-sqlite.js',
  ])
    assert.ok(files.has(file), file);
  assert.equal(
    [...files].some((file) => /\.tsx?$/.test(file)),
    false,
  );
  assert.equal(
    [...files].some((file) => file.includes('trading-host')),
    false,
    'only ledger transitive modules are packaged',
  );
  execFileSync('tar', ['-xzf', packed.path, '-C', work]);
  const isolated = join(work, 'package');
  mkdirSync(join(isolated, 'node_modules'));
  symlinkSync(join(root, 'node_modules/zod'), join(isolated, 'node_modules/zod'), 'dir');
  const script = join(isolated, 'smoke.mjs');
  writeFileSync(
    script,
    `
 import assert from 'node:assert/strict';
 import { Ledger } from './ledger.js';
 import { ledgerTools } from './integration.js';
 import { apply } from './agent.js';
 const ledger=new Ledger('./accounting.sqlite');
 try {
  ledger.change({action:'savePosition',revision:0,data:{symbol:'TEST',shares:100,nominalCost:10000,openingNetPremium:0,asOf:'2026-10-12'}});
  ledger.change({action:'saveTrade',revision:1,data:{id:'synthetic',symbol:'TEST',strategy:'CC',status:'closed',contracts:1,openPremium:1200,buybackCost:190,fees:10,date:'2026-10-12'}});
  assert.equal(ledger.view().rows[0].actualPerShare,90);
  assert.equal(ledger.readEvents().length,2);
  assert.equal(ledgerTools(ledger).length,2);
  assert.equal(typeof apply,'function');
 }finally{ledger.close();}
 console.log('isolated-ledger-ok');
 `,
  );
  const output = execFileSync(process.execPath, ['--no-experimental-strip-types', script], {
    cwd: isolated,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1' },
  });
  assert.match(output, /isolated-ledger-ok/);
  assert.equal(existsSync(join(root, 'packages/ledger/runtime')), false);
});
