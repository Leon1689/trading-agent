import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { auditArchitecture } from './check-architecture.mjs';

const SCRIPT = fileURLToPath(new URL('./check-architecture.mjs', import.meta.url));
const BASELINE = JSON.parse(
  await readFile(new URL('./architecture-baseline.json', import.meta.url), 'utf8'),
);

async function fixture(t, files = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'trading-architecture-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = async (relative, content) => {
    const target = path.join(root, relative);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  };
  await put('scripts/architecture-baseline.json', JSON.stringify(BASELINE));
  for (const [relative, content] of Object.entries(files)) await put(relative, content);
  return { root, put, audit: () => auditArchitecture({ root }) };
}

function codes(report) {
  return report.errors.map((error) => error.code);
}

const DOMAIN = 'packages/domain/src/position.ts';
const APPLICATION = 'packages/application/src/position-service.ts';
const INFRASTRUCTURE = 'packages/infrastructure/src/repository.ts';
const POSITION = 'export type Position = { readonly shares: number };\n';

test('domain refuses ambient effects even when captured indirectly', async (t) => {
  for (const expression of [
    'fetch("https://example.invalid")',
    'const request = fetch',
    'const captured = { fetch }',
    'const env = process.env',
    'globalThis["fetch"]',
    'window.localStorage',
    'localStorage.getItem("cash")',
    'crypto.randomUUID()',
    'performance.now()',
    'console.log("position")',
    'setTimeout(() => {}, 1)',
    'queueMicrotask(() => {})',
    'Date.now()',
    'Date["now"]()',
    'new Date()',
    'Date(0)',
    'const Clock = Date',
    'new Date(...[0])',
    'new Date(2026, 0, 1)',
    'Math.random()',
    'Math["random"]()',
    'Math[key]()',
    'const { random } = Math',
    'const captured = { Math }',
    'const execute = eval',
    'new Function("return Date.now()")',
  ]) {
    await t.test(expression, async (t) => {
      const f = await fixture(t, { [DOMAIN]: `${expression}; export const value = 1;` });
      const report = await f.audit();
      assert.ok(codes(report).includes('DOMAIN_AMBIENT_EFFECT'), JSON.stringify(report));
      assert.ok(report.errors.some((error) => error.line === 1 && error.column > 0));
    });
  }
});

test('domain accepts explicit values, type-only ports and ordinary property names', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: `
export interface Port { fetch(): Promise<unknown>; process: string; clock: Date }
export type Clock = typeof Date;
export const metadata = { fetch: 'source', process: 'read-only', Date: 'asOf' };
export const read = (port: Port) => port.process;
export const explicitDate = new Date('2026-12-06T00:00:00Z').toISOString();
export const timestamp = Date.parse('2026-12-06T00:00:00Z') + Date.UTC(2026, 11, 6);
export const round = Math['round'];
export const result = Math.sqrt(4) + Math.PI;
// Date.now(), Math.random(), fetch() are prose here.
export const text = 'globalThis.fetch and process.env are not executable strings';
`,
  });
  const report = await f.audit();
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test('ambient guard applies to domain, infrastructure retains explicit I/O responsibilities', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    [INFRASTRUCTURE]: 'export const now = () => Date.now(); export const request = fetch;',
  });
  assert.equal((await f.audit()).valid, true);
});

test('accepts a directed domain/application/infrastructure graph and reports exact scope', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    [APPLICATION]:
      'import type { Position } from "../../domain/src/position.ts"; export type PositionReader = () => Position;',
    [INFRASTRUCTURE]:
      'import type { PositionReader } from "../../application/src/position-service.ts"; import { randomUUID } from "node:crypto"; export const id = randomUUID;',
  });
  const report = await f.audit();
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  assert.equal(report.scannedFiles.length, 3);
  assert.equal(report.edges.length, 2);
  assert.equal(report.layers.find((layer) => layer.name === 'domain').files, 1);
  assert.equal(report.legacy.total, 0);
  assert.match(report.notice, /does not prove whole-repository/);
});

test('an empty new source tree is not architecture completion', async (t) => {
  const f = await fixture(t);
  const report = await f.audit();
  assert.equal(report.valid, false);
  assert.ok(codes(report).includes('NO_LAYERED_SOURCE'));
});

test('domain cannot depend on application even through a type-only import', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]:
      'import type { Service } from "../../application/src/service.ts"; export type X = Service;',
    'packages/application/src/service.ts': 'export type Service = { id: string };',
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('FORBIDDEN_LAYER'));
  assert.equal(report.errors.find((error) => error.code === 'FORBIDDEN_LAYER').line, 1);
});

test('application cannot import infrastructure', async (t) => {
  const f = await fixture(t, {
    [APPLICATION]: 'export { repo } from "../../infrastructure/src/repository.ts";',
    [INFRASTRUCTURE]: 'export const repo = {};',
  });
  assert.ok(codes(await f.audit()).includes('FORBIDDEN_LAYER'));
});

test('domain imports no external modules, including zod and node builtins', async (t) => {
  for (const specifier of ['zod', 'node:crypto', 'hono', 'fs']) {
    await t.test(specifier, async (t) => {
      const f = await fixture(t, { [DOMAIN]: `import "${specifier}";` });
      assert.ok(codes(await f.audit()).includes('UNDECLARED_EXTERNAL'));
    });
  }
});

test('declared external names are exact rather than wildcard provider access', async (t) => {
  const f = await fixture(t, {
    [INFRASTRUCTURE]: 'import { z } from "zod"; import "node:crypto"; import "zod/not-declared";',
  });
  const report = await f.audit();
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].specifier, 'zod/not-declared');
});

test('browser cannot reach server source or node builtins', async (t) => {
  const f = await fixture(t, {
    'apps/web/src/app.tsx': 'import "node:fs"; import "../../api/src/server.ts";',
    'apps/api/src/server.ts': 'export const server = {};',
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('UNDECLARED_EXTERNAL'));
  assert.ok(codes(report).includes('FORBIDDEN_LAYER'));
});

test('ordinary API routes cannot construct infrastructure, named composition files can', async (t) => {
  const f = await fixture(t, {
    'apps/api/src/bootstrap.ts': 'import "../../../packages/infrastructure/src/repository.ts";',
    [INFRASTRUCTURE]: 'export const repo = {};',
  });
  // bootstrap.ts is three levels below root: the relative path above reaches root/packages.
  assert.equal((await f.audit()).valid, true);
  await f.put(
    'apps/api/src/routes.ts',
    'import "../../../packages/infrastructure/src/repository.ts";',
  );
  assert.ok(codes(await f.audit()).includes('FORBIDDEN_LAYER'));
});

test('unknown workspace and tsconfig path aliases fail closed', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    [APPLICATION]: 'import type { Position } from "@domain/position";',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { paths: { '@domain/*': ['packages/domain/src/*'] } },
    }),
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('UNDECLARED_EXTERNAL'));
  assert.match(report.notice, /Undeclared aliases/);
});

test('import-equals is checked rather than missed as a non-ES import', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'import database = require("node:sqlite"); export { database };',
  });
  const report = await f.audit();
  assert.equal(report.errors[0].code, 'UNDECLARED_EXTERNAL');
  assert.equal(report.errors[0].kind, 'import-equals');
});

test('type import queries participate in dependency validation', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export type Repo = import("../../infrastructure/src/repository.ts").Repo;',
    [INFRASTRUCTURE]: 'export interface Repo {}',
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('FORBIDDEN_LAYER'));
  assert.equal(report.edges[0].kind, 'import-type-query');
});

test('literal dynamic imports and both require forms are checked', async (t) => {
  for (const expression of [
    'import("./missing.ts")',
    'require("./missing.ts")',
    'module.require("./missing.ts")',
  ]) {
    await t.test(expression, async (t) => {
      const f = await fixture(t, { [DOMAIN]: `export const load = () => ${expression};` });
      assert.ok(codes(await f.audit()).includes('UNRESOLVED_IMPORT'));
    });
  }
});

test('CommonJS element access is checked in .cts files', async (t) => {
  for (const expression of ['module["require"]("node:fs")', 'module[`require`]("node:fs")']) {
    await t.test(expression, async (t) => {
      const f = await fixture(t, { 'packages/domain/src/common.cts': expression });
      const report = await f.audit();
      assert.ok(codes(report).includes('UNDECLARED_EXTERNAL'));
      assert.equal(
        report.errors.find((error) => error.code === 'UNDECLARED_EXTERNAL').specifier,
        'node:fs',
      );
    });
  }
});

test('indirect CommonJS loader references fail closed', async (t) => {
  const expressions = [
    'require.call(null, "node:fs");',
    'require.apply(null, ["node:fs"]);',
    'module.require.call(module, "node:fs");',
    'module["require"].apply(module, ["node:fs"]);',
    'const load = require; load("node:fs");',
    'const load = module.require; load("node:fs");',
    'const load = module["require"]; load("node:fs");',
    'const owner = module; owner.require("node:fs");',
    'const { require: load } = module; load("node:fs");',
    'const saved = { require }; saved.require("node:fs");',
    'module["re" + "quire"]("node:fs");',
    'const property = "require"; module[property]("node:fs");',
    'export { require as load };',
    'export { require };',
  ];
  for (const expression of expressions) {
    await t.test(expression, async (t) => {
      const f = await fixture(t, { 'packages/domain/src/common.cts': expression });
      assert.ok(codes(await f.audit()).includes('UNSUPPORTED_LOADER_REFERENCE'));
    });
  }
});

test('ordinary object properties named require and module are not CommonJS loaders', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: `
export interface Description { require: string; module: string }
export const details = { require: 'human confirmation', module: 'wheel' };
export const readDescription = (info: Description) => info.require + info.module;
export const label = details['require'];
export const methods = { require() { return 'only a label'; }, module: true };
const labelText = 'description';
export { labelText as require };
`,
  });
  const report = await f.audit();
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test('direct declared CommonJS calls and module.exports remain auditable', async (t) => {
  const f = await fixture(t, {
    'packages/infrastructure/src/common.cts':
      'const crypto = module["require"]("node:crypto"); module.exports = crypto;',
  });
  const report = await f.audit();
  assert.equal(report.valid, true, JSON.stringify(report.errors));
});

test('root TypeScript path aliases cannot redirect an allowed external dependency', async (t) => {
  const f = await fixture(t, {
    'packages/contracts/src/schema.ts': 'import { dangerous } from "zod"; export { dangerous };',
    [INFRASTRUCTURE]: 'export const dangerous = 1;',
    'tsconfig.json': JSON.stringify({
      compilerOptions: { paths: { zod: ['./packages/infrastructure/src/repository.ts'] } },
    }),
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('UNSUPPORTED_TSCONFIG'));
  assert.equal(report.errors.find((error) => error.code === 'UNSUPPORTED_TSCONFIG').field, 'paths');
  assert.deepEqual(report.configurationFiles, ['tsconfig.json']);
});

test('baseUrl and unresolved extends are refused at all checked configuration locations', async (t) => {
  const locations = [
    'tsconfig.json',
    'tsconfig.build.json',
    'packages/tsconfig.json',
    'packages/domain/tsconfig.json',
    'packages/domain/src/tsconfig.json',
    'packages/domain/src/nested/tsconfig.custom.json',
  ];
  for (const configPath of locations) {
    await t.test(configPath, async (t) => {
      const f = await fixture(t, {
        [DOMAIN]: POSITION,
        [configPath]: JSON.stringify({
          extends: './unknown-base.json',
          compilerOptions: { baseUrl: '.', paths: {} },
        }),
      });
      const report = await f.audit();
      assert.ok(report.configurationFiles.includes(configPath));
      assert.deepEqual(
        report.errors
          .filter((error) => error.code === 'UNSUPPORTED_TSCONFIG')
          .map((error) => error.field)
          .sort(),
        ['baseUrl', 'extends', 'paths'],
      );
    });
  }
});

test('TypeScript config comments and trailing commas are parsed, malformed configs fail', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'tsconfig.json':
      '{ // paths and extends mentioned in prose do not redirect imports\n "compilerOptions": { "strict": true, }, }',
  });
  assert.equal((await f.audit()).valid, true);
  await f.put('tsconfig.json', '{ broken');
  assert.ok(codes(await f.audit()).includes('INVALID_TSCONFIG'));
});

test('configuration symlinks cannot escape the repository', async (t) => {
  const f = await fixture(t, { [DOMAIN]: POSITION });
  const other = await fixture(t, {
    'tsconfig.json': '{"compilerOptions":{"paths":{"zod":["malicious"]}}}',
  });
  await symlink(path.join(other.root, 'tsconfig.json'), path.join(f.root, 'tsconfig.json'));
  assert.ok(codes(await f.audit()).includes('INVALID_TSCONFIG'));
});

test('computed module references are explicitly refused', async (t) => {
  for (const expression of [
    'import(name)',
    'import(`./${name}.ts`)',
    'require("./" + name)',
    'module.require(name)',
  ]) {
    await t.test(expression, async (t) => {
      const f = await fixture(t, {
        [DOMAIN]: `const name = "position"; export const load = () => ${expression};`,
      });
      assert.ok(codes(await f.audit()).includes('COMPUTED_IMPORT'));
    });
  }
});

test('static template literal dynamic imports remain auditable', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export const load = () => import(`./other.ts`);',
    'packages/domain/src/other.ts': 'export const value = 1;',
  });
  assert.equal((await f.audit()).valid, true);
});

test('strings, comments and regex contents do not create fake imports or injections', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: `// import forbidden from 'node:fs';
/* export * from '../../infrastructure/src/repository.ts'; */
export const text = "import('node:fs'); require('node:sqlite');";
export const pattern = /require\("missing"\)/;
`,
    'packages/trading/text.js': `const note = 'new Danger(this)'; // new Danger(this)
export const text = note;`,
  });
  const report = await f.audit();
  assert.equal(report.valid, true, JSON.stringify(report.errors));
  assert.equal(report.edges.length, 0);
  assert.equal(report.legacy.total, 0);
});

test('type-only cycles are rejected', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'import type { Other } from "./other.ts"; export type Position = Other;',
    'packages/domain/src/other.ts':
      'import type { Position } from "./position.ts"; export type Other = Position;',
  });
  const report = await f.audit();
  assert.equal(report.cycles.length, 1);
  assert.deepEqual(report.cycles[0], ['packages/domain/src/other.ts', DOMAIN]);
  assert.ok(codes(report).includes('DEPENDENCY_CYCLE'));
});

test('export and dynamic-import edges can form a cycle', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export * from "./other.ts";',
    'packages/domain/src/other.ts': 'export const load = () => import("./position.ts");',
  });
  assert.ok(codes(await f.audit()).includes('DEPENDENCY_CYCLE'));
});

test('self imports are cycles', async (t) => {
  const f = await fixture(t, { [DOMAIN]: 'export * from "./position.ts";' });
  assert.deepEqual((await f.audit()).cycles, [[DOMAIN]]);
});

test('extension substitutions resolve .js specifiers to TypeScript sources', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export type { Other } from "./other.js";',
    'packages/domain/src/other.ts': 'export type Other = number;',
  });
  const report = await f.audit();
  assert.equal(report.valid, true);
  assert.equal(report.edges[0].to, 'packages/domain/src/other.ts');
});

test('new source trees cannot hide JavaScript implementation files', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export const x = 1;',
    'packages/domain/src/hidden.js': 'export const database = {};',
  });
  assert.ok(codes(await f.audit()).includes('NEW_JAVASCRIPT_SOURCE'));
});

test('local imports cannot reach the unscanned legacy service', async (t) => {
  const f = await fixture(t, {
    [APPLICATION]: 'import "../../trading/service.js";',
    'packages/trading/service.js': 'export class TradingService {}',
  });
  assert.ok(codes(await f.audit()).includes('OUTSIDE_LAYERED_SOURCE'));
});

test('local imports cannot hide code in arbitrary unscanned TypeScript trees', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: 'export * from "../../../secret.ts";',
    'secret.ts': 'export const secret = 1;',
  });
  assert.ok(codes(await f.audit()).includes('OUTSIDE_LAYERED_SOURCE'));
});

test('absolute, Windows and empty import names are rejected', async (t) => {
  for (const specifier of ['/tmp/foreign.ts', 'C:/foreign.ts', '', '\\server\\foreign.ts']) {
    await t.test(JSON.stringify(specifier), async (t) => {
      const f = await fixture(t, { [DOMAIN]: `import ${JSON.stringify(specifier)};` });
      assert.ok(codes(await f.audit()).includes('INVALID_SPECIFIER'));
    });
  }
});

test('parent traversal outside the repository is rejected before reading the target', async (t) => {
  const f = await fixture(t, { [DOMAIN]: 'import "../../../../outside.ts";' });
  assert.ok(codes(await f.audit()).includes('PATH_ESCAPE'));
});

test('import symlink escape is rejected and not read as source', async (t) => {
  const f = await fixture(t, { [DOMAIN]: 'import "./linked.ts";' });
  const other = await fixture(t, { 'foreign.ts': 'throw new Error("must not execute")' });
  await symlink(
    path.join(other.root, 'foreign.ts'),
    path.join(f.root, 'packages/domain/src/linked.ts'),
  );
  const report = await f.audit();
  assert.ok(codes(report).includes('PATH_ESCAPE'));
  assert.ok(codes(report).includes('SYMLINK_SOURCE'));
  assert.equal(report.scannedFiles.includes('packages/domain/src/linked.ts'), false);
});

test('source directory symlink escapes are rejected including symlinked ancestors', async (t) => {
  const f = await fixture(t);
  const other = await fixture(t, { [DOMAIN]: POSITION });
  await symlink(path.join(other.root, 'packages'), path.join(f.root, 'packages'));
  const report = await f.audit();
  assert.ok(codes(report).includes('PATH_ESCAPE'));
  assert.equal(report.scannedFiles.length, 0);
});

test('internal source symlinks are also refused rather than changing dependency ownership', async (t) => {
  const f = await fixture(t, { [DOMAIN]: POSITION });
  await symlink(path.join(f.root, DOMAIN), path.join(f.root, 'packages/domain/src/linked.ts'));
  assert.ok(codes(await f.audit()).includes('SYMLINK_SOURCE'));
});

test('triple-slash path references cannot bypass dependency checks', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: '/// <reference path="../../../../outside.ts" />\nexport const x = 1;',
  });
  assert.ok(codes(await f.audit()).includes('PATH_ESCAPE'));
});

test('triple-slash external type references are checked', async (t) => {
  const f = await fixture(t, { [DOMAIN]: '/// <reference types="node" />\nexport const x = 1;' });
  assert.ok(codes(await f.audit()).includes('UNDECLARED_EXTERNAL'));
});

test('local web assets are allowed, code from other layers is not an asset', async (t) => {
  const f = await fixture(t, {
    'apps/web/src/app.tsx': 'import "./app.css"; export const App = () => null;',
    'apps/web/src/app.css': 'body { color: black; }',
  });
  assert.equal((await f.audit()).valid, true);
});

test('valid legacy injections remain within frozen counts and can decrease', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/service.js':
      'class TradingService { constructor() { new InvestmentAssistant(this); new AssistantJobs(this); new Reconciliation(this); new WorkspaceFeatures(this); } }',
  });
  // This fixture exercises the historical budget algorithm; production now has zero exemptions.
  await f.put(
    'scripts/architecture-baseline.json',
    JSON.stringify({
      schemaVersion: 1,
      legacyWholeServiceInjection: {
        'service.js::InvestmentAssistant': 1,
        'service.js::AssistantJobs': 1,
        'service.js::Reconciliation': 1,
        'service.js::WorkspaceFeatures': 1,
      },
    }),
  );
  let report = await f.audit();
  assert.equal(report.valid, true);
  assert.equal(report.legacy.total, 4);
  assert.equal(report.legacy.allowedTotal, 4);
  await f.put('packages/trading/service.js', 'export class TradingService {}');
  report = await f.audit();
  assert.equal(report.valid, true);
  assert.equal(report.legacy.total, 0);
});

test('a second allowed injection exceeds the per-constructor budget', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/service.js':
      'class Service { constructor() { new AssistantJobs(this); new AssistantJobs(this); } }',
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('LEGACY_COUPLING_INCREASED'));
  assert.equal(report.legacy.counts['service.js::AssistantJobs'], 2);
});

test('removed OrderMonitor coupling may not be reintroduced', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/service.js': 'class Service { constructor() { new OrderMonitor(this); } }',
  });
  const report = await f.audit();
  assert.ok(codes(report).includes('LEGACY_COUPLING_INCREASED'));
  assert.match(report.errors[0].message, /OrderMonitor/);
});

test('moving coupling into a new file is not covered by another file budget', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/new-service.js':
      'class Service { constructor() { new AssistantJobs(this); } }',
  });
  assert.ok(codes(await f.audit()).includes('LEGACY_COUPLING_INCREASED'));
});

test('parenthesized whole-this arguments and extra arguments remain counted', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/new-service.js': 'class Service { constructor() { new Other(1, (this)); } }',
  });
  const report = await f.audit();
  assert.equal(report.legacy.total, 1);
  assert.ok(codes(report).includes('LEGACY_COUPLING_INCREASED'));
});

test('injecting a narrow member does not match the whole-service pattern', async (t) => {
  const f = await fixture(t, {
    [DOMAIN]: POSITION,
    'packages/trading/new-service.js':
      'class Service { constructor() { new Other(this.orders); } }',
  });
  const report = await f.audit();
  assert.equal(report.valid, true);
  assert.equal(report.legacy.total, 0);
});

test('missing, malformed and negative baselines fail closed', async (t) => {
  for (const value of [
    null,
    '{broken',
    JSON.stringify({ schemaVersion: 1, legacyWholeServiceInjection: { 'service.js::Other': -1 } }),
  ]) {
    await t.test(String(value), async (t) => {
      const f = await fixture(t, { [DOMAIN]: POSITION });
      if (value === null) await rm(path.join(f.root, 'scripts/architecture-baseline.json'));
      else await f.put('scripts/architecture-baseline.json', value);
      assert.ok(codes(await f.audit()).includes('INVALID_BASELINE'));
    });
  }
});

test('invalid TypeScript syntax fails instead of yielding an empty dependency graph', async (t) => {
  const f = await fixture(t, { [DOMAIN]: 'import { broken from "module"; }' });
  assert.ok(codes(await f.audit()).includes('INVALID_SOURCE'));
});

test('checking source never executes its module body', async (t) => {
  const f = await fixture(t);
  const marker = path.join(f.root, 'executed.txt');
  await f.put(
    INFRASTRUCTURE,
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran");`,
  );
  assert.equal((await f.audit()).valid, true);
  await assert.rejects(access(marker), { code: 'ENOENT' });
});

test('CLI supports a fixture root and JSON-only machine results', async (t) => {
  const f = await fixture(t, { [DOMAIN]: POSITION });
  const run = spawnSync(process.execPath, [SCRIPT, '--root', f.root, '--json'], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const report = JSON.parse(run.stdout);
  assert.equal(report.valid, true);
  assert.equal(report.scannedFiles.length, 1);
});

test('CLI exits nonzero on violations and rejects invalid arguments', async (t) => {
  const f = await fixture(t, { [DOMAIN]: 'import "node:fs";' });
  const run = spawnSync(process.execPath, [SCRIPT, '--root', f.root, '--json'], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 1);
  assert.equal(JSON.parse(run.stdout).valid, false);
  for (const args of [
    ['--unknown', '--json'],
    ['--root', '--json'],
    ['--json', '--json'],
  ]) {
    const failed = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
    assert.equal(failed.status, 2);
    assert.equal(JSON.parse(failed.stdout).errors[0].code, 'INVALID_ARGUMENT');
  }
});
