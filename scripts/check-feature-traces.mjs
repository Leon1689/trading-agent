import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { z } from 'zod';
import { responseContracts } from '../apps/api/src/response-contracts.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (file) => readFileSync(resolve(root, file), 'utf8');
const code = /^[A-Za-z0-9_./-]+$/;
const symbol = z.string().regex(/^[A-Za-z_$][\w$]*$/);
const declaration = z.strictObject({ path: z.string().regex(code), symbol });
const caseRef = z.strictObject({ path: z.string().regex(code), test: z.string().min(8) });
const trace = z.strictObject({
  sourceEvidence: z.array(z.enum(['T', 'E', 'D', 'H', 'G'])).min(1),
  entry: z.string().trim().min(6),
  ui: z.array(declaration).min(1),
  services: z.array(declaration).min(1),
  interfaces: z.array(z.string().regex(/^(GET|POST|PUT|PATCH|DELETE) \/api\//)).min(1),
  tests: z.array(caseRef).min(1),
  personalScope: z.string().trim().min(12),
});

function demand(condition, id, reason) {
  if (!condition) throw new Error(id + ' ' + reason);
}
function unique(items, id, key) {
  demand(new Set(items).size === items.length, id, 'duplicate ' + key);
}
function sourceFile(path) {
  demand(
    code.test(path) && !path.split('/').some((p) => !p || p === '.' || p === '..'),
    'path',
    'invalid source file',
  );
  const resolved = resolve(root, path);
  demand(realpathSync(resolved) === resolved, path, 'expected original regular file');
  return ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
}
function walk(node, fn) {
  fn(node);
  ts.forEachChild(node, (child) => walk(child, fn));
}
function inspect(path, source) {
  const symbols = new Set();
  const cases = new Set();
  const dependencies = new Set();
  const dependency = (node) => {
    if (path.endsWith('.test.js')) return;
    if (
      !node ||
      !ts.isStringLiteralLike(node) ||
      !node.text.startsWith('.') ||
      !/[.](js|mjs|ts|tsx)$/.test(node.text)
    )
      return;
    const target = relative(root, resolve(root, dirname(path), node.text))
      .split(sep)
      .join('/');
    demand(/^(apps|packages)\//.test(target), path, 'unexpected source dependency');
    dependencies.add(target);
  };
  walk(source, (n) => {
    if (ts.isImportDeclaration(n) && !n.importClause?.isTypeOnly) dependency(n.moduleSpecifier);
    if (ts.isExportDeclaration(n) && !n.isTypeOnly) dependency(n.moduleSpecifier);
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword)
      dependency(n.arguments[0]);
    if (
      (ts.isFunctionDeclaration(n) ||
        ts.isClassDeclaration(n) ||
        ts.isMethodDeclaration(n) ||
        ts.isVariableDeclaration(n)) &&
      n.name &&
      ts.isIdentifier(n.name)
    ) {
      if (ts.isClassDeclaration(n) || (ts.isVariableDeclaration(n) && n.initializer) || n.body)
        symbols.add(n.name.text);
    }
    if (!ts.isCallExpression(n) || !ts.isIdentifier(n.expression) || n.expression.text !== 'test')
      return;
    const [title, options, body] = n.arguments;
    if (!title || !ts.isStringLiteralLike(title)) return;
    if (
      body &&
      (!ts.isObjectLiteralExpression(options) ||
        options.properties.some(
          (p) =>
            !ts.isPropertyAssignment(p) ||
            ['skip', 'todo', 'only'].includes(p.name.getText(source).replace(/['"]/g, '')),
        ))
    )
      return;
    const callback = body || options;
    if (!callback || (!ts.isFunctionExpression(callback) && !ts.isArrowFunction(callback))) return;
    if (ts.isBlock(callback.body) && !callback.body.statements.length) return;
    cases.add(title.text);
  });
  return { symbols, cases, dependencies };
}
function sourceGraph(start, load) {
  const result = new Map();
  const pending = [start];
  while (pending.length) {
    const next = pending.pop();
    if (result.has(next)) continue;
    const info = load(next);
    result.set(next, info.symbols);
    pending.push(...info.dependencies);
  }
  return result;
}

export function loadFeatureContext() {
  const coverage = JSON.parse(read('docs/bobby-coverage.json'));
  const requirements = JSON.parse(read('docs/agent-requirements.json')).requirements;
  const inventory = read('docs/agent-design.md').split('## 7. BOBBY')[1]?.split('### 7.1')[0];
  demand(inventory, 'design', 'missing section 7');
  const rows = inventory
    .split('\n')
    .filter((s) => /^\| F\d\d /.test(s))
    .map((s) =>
      s
        .split('|')
        .slice(1, -1)
        .map((x) => x.trim()),
    );
  const current = read('docs/bobby-coverage.md')
    .split('## Historical')[0]
    .split('\n')
    .filter((s) => /^\| F\d\d /.test(s))
    .map((s) =>
      s
        .split('|')
        .slice(1, 5)
        .map((x) => x.trim()),
    );
  const cache = new Map();
  const load = (path) => {
    if (!cache.has(path)) cache.set(path, inspect(path, sourceFile(path)));
    return cache.get(path);
  };
  const tests = new Map();
  for (const feature of coverage.features)
    for (const item of feature.trace?.tests ?? []) {
      if (
        !/^(apps\/(api|web|trading-agent)|packages\/trading)\/test\/[A-Za-z0-9_-]+\.test\.js$/.test(
          item.path,
        )
      )
        continue;
      if (!tests.has(item.path)) tests.set(item.path, load(item.path).cases);
    }
  return {
    coverage,
    requirements,
    rows,
    current,
    tests,
    ui: sourceGraph('apps/web/src/main.tsx', load),
    services: sourceGraph('apps/api/server.js', load),
    routes: new Set(responseContracts.keys()),
  };
}

export function auditFeatureTraces({
  coverage,
  requirements,
  rows,
  current,
  ui,
  services,
  tests,
  routes,
}) {
  const items = coverage.features;
  const expected = requirements.filter((q) => /^F\d\d$/.test(q.id));
  demand(
    coverage.statusSource === 'agent-requirements.json' && coverage.fullParity === false,
    'inventory',
    'status must come from the original matrix',
  );
  for (const group of [items, expected, current, rows])
    demand(group.length === 70, 'inventory', 'expected 70 features in every source');
  const summary = {
    features: 0,
    entries: {},
    sourceLabels: {},
    status: {},
    namedTests: new Set(),
    routes: new Set(),
    uiSymbols: new Set(),
    serviceSymbols: new Set(),
  };
  function increment(values, key) {
    values[key] = (values[key] ?? 0) + 1;
  }
  for (let i = 0; i < 70; i++) {
    const id = 'F' + String(i + 1).padStart(2, '0');
    const [ref, title, evidence, primary, acceptance] = rows[i];
    const [currentId, caption, entry, state] = current[i];
    const item = items[i];
    const q = expected.find((r) => r.id === id);
    demand(
      ref === id && item.id === id && currentId === id && q,
      id,
      'incorrect inventory order or identity',
    );
    demand(
      item.capability === title &&
        q.title === title &&
        caption === title &&
        q.acceptance === acceptance,
      id,
      'original acceptance or capability changed',
    );
    demand(
      item.primaryEntry === primary &&
        entry === primary &&
        ['对话', '持仓简报', '收件箱'].includes(primary),
      id,
      'primary entry mismatch',
    );
    demand(
      item.implementationStateRef === 'agent-requirements.json#' + id &&
        state === q.status &&
        !Object.hasOwn(item, 'status') &&
        !Object.hasOwn(item, 'implementationStatus'),
      id,
      'status mismatch',
    );
    const match = trace.safeParse(item.trace);
    demand(match.success, id, 'incomplete trace ' + (match.success ? '' : match.error.message));
    const t = match.data;
    demand(t.sourceEvidence.join('/') === evidence, id, 'source evidence differs from design');
    demand(
      t.entry.startsWith(primary + ' › '),
      id,
      'entry does not start at its designated workspace',
    );
    for (const key of ['sourceEvidence', 'services', 'ui', 'interfaces', 'tests'])
      unique(
        t[key].map((x) => JSON.stringify(x)),
        id,
        key,
      );
    for (const [refs, prefix, graph, summaryKey] of [
      [t.ui, 'apps/web/src/', ui, 'uiSymbols'],
      [t.services, 'packages/application/src/', services, 'serviceSymbols'],
    ]) {
      for (const { path, symbol } of refs) {
        demand(
          path.startsWith(prefix) && graph.get(path)?.has(symbol),
          id,
          'unreachable or unknown symbol ' + path + '#' + symbol,
        );
        demand(item.implementationPaths.includes(path), id, 'unindexed implementation ' + path);
        summary[summaryKey].add(path + '#' + symbol);
      }
    }
    for (const api of t.interfaces) {
      demand(routes.has(api), id, 'unknown method or resource ' + api);
      summary.routes.add(api);
    }
    for (const { path, test } of t.tests) {
      demand(tests.get(path)?.has(test), id, 'missing named test ' + path + ' ' + test);
      demand(item.validationPaths.includes(path), id, 'unindexed test ' + path);
      summary.namedTests.add(path + '#' + test);
    }
    increment(summary.entries, primary);
    increment(summary.status, state);
    t.sourceEvidence.forEach((x) => increment(summary.sourceLabels, x));
    summary.features++;
  }
  return Object.fromEntries(
    Object.entries(summary).map(([key, val]) => [key, val instanceof Set ? val.size : val]),
  );
}

const link = ({ path, symbol }) => '[`' + symbol + '`](../' + path + ')';
export function renderFeatureTraces({ coverage, rows }) {
  const out = [
    '# 个人功能入口与验收路径',
    '',
    '从界面入口查到对应应用服务、HTTP 接口和具体测试。代码链接指向声明所在文件，按显示的函数或组件名称定位。每一项的当前状态以 [验收矩阵](agent-requirements.json) 为准，另见 [状态对照](bobby-coverage.md)。',
    '',
    '参考产品证据沿用 2026-12-04 的 S032 和 S033。T 表示当日实测，E 表示看到入口，D 表示官方声明，H 表示历史记录，G 表示缺口或未测。同一项可以有多个标签。这些标签不评价当前程序的完成度。个人范围保留全部 70 项，包括 Pro 候补与未测入口。',
    '',
    '本页由 `npm run docs:features` 从 [功能清单](bobby-coverage.json) 与 [原设计第 7 节](agent-design.md) 生成。修改组件、接口或测试时运行 `npm run check:features`。静态校验检查声明、依赖和具名测试，行为结论仍需依据相应版本的运行记录。',
    '',
    '| 入口 | 能力 | 参考证据 |',
    '| --- | --- | --- |',
  ];
  for (const item of coverage.features)
    out.push(
      '| ' +
        item.primaryEntry +
        ' | [' +
        item.id +
        ' ' +
        item.capability +
        '](#' +
        item.id.toLowerCase() +
        ') | ' +
        item.trace.sourceEvidence.join('/') +
        ' |',
    );
  for (const [i, item] of coverage.features.entries()) {
    const { trace: t } = item;
    out.push(
      '',
      '## ' + item.id,
      '',
      '**' + item.capability + '**　' + t.sourceEvidence.join('/'),
      '',
      t.entry,
      '',
      t.personalScope,
      '',
      '- 界面组件　' + t.ui.map(link).join('、'),
      '- 应用服务　' + t.services.map(link).join('、'),
      '- [接口](../apps/api/src/response-contracts.ts)　' +
        t.interfaces.map((x) => '`' + x + '`').join('、'),
      '- 原验收条件　' + rows[i][4],
      '- 关联行为测试',
    );
    for (const { path, test } of t.tests)
      out.push('  - [' + test.replaceAll('[', '\\[').replaceAll(']', '\\]') + '](../' + path + ')');
  }
  return out.join('\n') + '\n';
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const context = loadFeatureContext();
  const summary = auditFeatureTraces(context);
  const page = renderFeatureTraces(context);
  const file = 'docs/feature-paths.md';
  if (process.argv.includes('--write')) writeFileSync(resolve(root, file), page);
  else
    demand(
      read(file) === page,
      'documentation',
      'run npm run docs:features after reviewing the updated mapping',
    );
  console.log(JSON.stringify(summary));
}
