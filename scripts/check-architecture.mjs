#!/usr/bin/env node

import { lstat, readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const DEFAULT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const BASELINE_PATH = 'scripts/architecture-baseline.json';
const LEGACY_DIRECTORY = 'packages/trading';
const SOURCE_EXTENSION = /\.(?:[cm]?ts|tsx)$/;
const JAVASCRIPT_EXTENSION = /\.(?:[cm]?js|jsx)$/;
const WEB_ASSETS = /\.(?:css|svg|png|jpe?g|gif|webp|ico)$/;

/** Explicit dependency policy; unlisted bare imports and aliases are rejected. */
export const LAYERS = Object.freeze([
  { name: 'contracts', directory: 'packages/contracts/src', allows: [], external: ['zod'] },
  { name: 'domain', directory: 'packages/domain/src', allows: [], external: [] },
  {
    name: 'application',
    directory: 'packages/application/src',
    allows: ['domain', 'contracts'],
    external: [],
  },
  {
    name: 'infrastructure',
    directory: 'packages/infrastructure/src',
    allows: ['application', 'domain', 'contracts'],
    external: [
      'node:crypto',
      'node:sqlite',
      'node:async_hooks',
      'node:fs',
      'node:fs/promises',
      'node:path',
      'node:os',
      'web-push',
      'zod',
    ],
  },
  {
    name: 'permissions',
    directory: 'packages/permissions/src',
    allows: ['domain', 'contracts'],
    external: [
      'node:crypto',
      'node:fs',
      'node:fs/promises',
      'node:path',
      'node:child_process',
      'node:dns/promises',
      'node:url',
      'pdfjs-dist/legacy/build/pdf.mjs',
      'node:http',
      'node:net',
      'zod',
    ],
  },
  {
    name: 'agent-runtime',
    directory: 'packages/agent-runtime/src',
    allows: ['application', 'contracts', 'permissions'],
    external: [
      '@earendil-works/pi-coding-agent',
      '@earendil-works/pi-agent-core',
      '@earendil-works/pi-ai',
      '@earendil-works/pi-ai/utils/event-stream',
      'zod',
    ],
  },
  {
    name: 'api',
    directory: 'apps/api/src',
    allows: ['application', 'contracts', 'permissions', 'agent-runtime'],
    external: ['hono', 'hono/streaming', 'hono/route', '@hono/node-server', 'node:crypto', 'zod'],
  },
  {
    name: 'web',
    directory: 'apps/web/src',
    allows: ['contracts'],
    external: [
      'react',
      'react/jsx-runtime',
      'qr',
      'qr/decode.js',
      'react-dom/client',
      'react-router-dom',
      '@tanstack/react-query',
      'zod',
    ],
  },
]);

// These files only assemble concrete implementations; ordinary API routes get no such access.
const COMPOSITION_FILES = new Set([
  'apps/api/src/bootstrap.ts',
  'apps/api/src/composition-root.ts',
  'apps/api/src/standalone-runtime.ts',
  'apps/api/src/cli.ts',
]);

export const ARCHITECTURE_NOTICE =
  'Checks only the listed new source trees and direct legacy new Constructor(this) arguments. ' +
  'Static imports, exports, import types, literal dynamic imports and require calls all form dependency edges, ' +
  'including type-only edges for cycle detection. Undeclared aliases, computed imports and indirect CommonJS loader references are refused. ' +
  'require/module are reserved loader names in expression positions; ordinary object property names are not loader references. ' +
  'Root, layer-ancestor and nested source tsconfig*.json files must not set extends, paths or baseUrl; configuration inheritance and aliases are not implemented. ' +
  'Domain value references to ambient I/O, timers, global namespaces, current time and random sources are refused; explicit Date values and deterministic Math members remain available. ' +
  'Passing does not prove whole-repository layering, semantic purity, runtime isolation, or migration completion.';

const relative = (root, file) => path.relative(root, file).split(path.sep).join('/');
const inside = (root, file) => {
  const rel = path.relative(root, file);
  return rel === '' || (!rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel));
};

function layerFor(file) {
  return LAYERS.find((layer) => file.startsWith(`${layer.directory}/`));
}

function parseSource(filename, content) {
  const kind = /\.(?:tsx|jsx)$/.test(filename) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(filename, content, ts.ScriptTarget.Latest, true, kind);
}

function location(source, node) {
  const point = source.getLineAndCharacterOfPosition(node.getStart(source));
  return { line: point.line + 1, column: point.character + 1 };
}

function literal(node) {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : undefined;
}

function moduleMember(node) {
  if (
    ts.isPropertyAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'module'
  )
    return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'module'
  )
    return literal(node.argumentExpression);
  return undefined;
}

function isLoaderReference(node) {
  return (ts.isIdentifier(node) && node.text === 'require') || moduleMember(node) === 'require';
}

/** A property/declaration named require or module is not a reference to a loader value. */
function isValueIdentifier(node) {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isImportSpecifier(parent)) return false;
  if (ts.isExportSpecifier(parent))
    return parent.propertyName ? parent.propertyName === node : true;
  if ('name' in parent && parent.name === node && !ts.isPropertyAccessExpression(parent))
    return false;
  if (ts.isBindingElement(parent) && parent.propertyName === node) return false;
  if (ts.isQualifiedName(parent) && parent.right === node) return false;
  if (ts.isBreakOrContinueStatement(parent) || ts.isLabeledStatement(parent)) return false;
  return true;
}

// These names are reserved in domain value expressions, including aliases and shorthand
// captures. Ports named fetch/process/etc. remain ordinary object members or type declarations.
const DOMAIN_AMBIENT_VALUES = new Set([
  'fetch',
  'WebSocket',
  'EventSource',
  'XMLHttpRequest',
  'process',
  'globalThis',
  'global',
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'caches',
  'crypto',
  'performance',
  'console',
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
  'clearTimeout',
  'clearInterval',
  'clearImmediate',
  'eval',
  'Function',
  'Worker',
  'SharedWorker',
  'BroadcastChannel',
]);
const DOMAIN_MATH_MEMBERS = new Set([
  'E',
  'LN10',
  'LN2',
  'LOG10E',
  'LOG2E',
  'PI',
  'SQRT1_2',
  'SQRT2',
  'abs',
  'acos',
  'acosh',
  'asin',
  'asinh',
  'atan',
  'atan2',
  'atanh',
  'cbrt',
  'ceil',
  'clz32',
  'cos',
  'cosh',
  'exp',
  'expm1',
  'floor',
  'fround',
  'hypot',
  'imul',
  'log',
  'log10',
  'log1p',
  'log2',
  'max',
  'min',
  'pow',
  'round',
  'sign',
  'sin',
  'sinh',
  'sqrt',
  'tan',
  'tanh',
  'trunc',
]);

/** Guard common ambient effects without pretending to prove arbitrary JavaScript purity. */
function domainAmbientReferences(source) {
  const found = [];
  const walk = (node) => {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node) && isValueIdentifier(node)) {
      const name = node.text;
      const parent = node.parent;
      let forbidden = DOMAIN_AMBIENT_VALUES.has(name);
      if (name === 'Math' || name === 'Date') {
        const member =
          ts.isPropertyAccessExpression(parent) && parent.expression === node
            ? parent.name.text
            : ts.isElementAccessExpression(parent) && parent.expression === node
              ? literal(parent.argumentExpression)
              : undefined;
        const explicitDate =
          name === 'Date' &&
          ts.isNewExpression(parent) &&
          parent.expression === node &&
          parent.arguments?.length === 1 &&
          !ts.isSpreadElement(parent.arguments[0]);
        forbidden =
          name === 'Math'
            ? !DOMAIN_MATH_MEMBERS.has(member)
            : !(explicitDate || member === 'parse' || member === 'UTC');
      }
      if (forbidden) found.push({ name, ...location(source, node) });
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  return found;
}

/** Uses the TypeScript AST, so strings/comments cannot impersonate dependency declarations. */
export function sourceDependencies(source) {
  const found = [];
  const add = (node, argument, kind) => {
    found.push({ specifier: literal(argument), kind, ...location(source, node) });
  };
  const walk = (node) => {
    if (ts.isImportDeclaration(node)) {
      add(node, node.moduleSpecifier, node.importClause?.isTypeOnly ? 'import-type' : 'import');
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node, node.moduleSpecifier, node.isTypeOnly ? 'export-type' : 'export');
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node, node.moduleReference.expression, 'import-equals');
    } else if (ts.isImportTypeNode(node)) {
      const argument = ts.isLiteralTypeNode(node.argument) ? node.argument.literal : node.argument;
      add(node, argument, 'import-type-query');
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) {
        add(node, node.arguments[0], 'dynamic-import');
      } else if (isLoaderReference(callee)) {
        add(node, node.arguments[0], 'require');
      }
    }
    if (isLoaderReference(node) && (!ts.isIdentifier(node) || isValueIdentifier(node))) {
      // Only a direct, statically resolved call is supported. call/apply, binding an alias,
      // shorthand capture and passing the loader as a callback all leave this boundary.
      const direct = ts.isCallExpression(node.parent) && node.parent.expression === node;
      if (!direct)
        found.push({
          unsupportedLoader: true,
          kind: 'loader-reference',
          ...location(source, node),
        });
    } else if (ts.isIdentifier(node) && node.text === 'module' && isValueIdentifier(node)) {
      const member = moduleMember(node.parent);
      // module.exports is an ordinary CommonJS export destination. Taking module itself or
      // computing its property could recover an unchecked require function, so fail closed.
      if (member !== 'require' && member !== 'exports')
        found.push({
          unsupportedLoader: true,
          kind: 'module-reference',
          ...location(source, node),
        });
    }
    ts.forEachChild(node, walk);
  };
  walk(source);
  for (const ref of source.referencedFiles) {
    const point = source.getLineAndCharacterOfPosition(ref.pos);
    found.push({
      specifier: ref.fileName.startsWith('.') ? ref.fileName : `./${ref.fileName}`,
      kind: 'reference-path',
      line: point.line + 1,
      column: point.character + 1,
    });
  }
  for (const ref of source.typeReferenceDirectives) {
    const point = source.getLineAndCharacterOfPosition(ref.pos);
    found.push({
      specifier: ref.fileName,
      kind: 'reference-types',
      line: point.line + 1,
      column: point.character + 1,
    });
  }
  return found;
}

async function treeFiles(root, directory, addError, { legacy = false, configDirectories } = {}) {
  const files = [];
  const visit = async (current) => {
    let entries;
    try {
      const resolved = await realpath(current);
      if (!inside(root, resolved)) {
        addError(
          'PATH_ESCAPE',
          'Source directory resolves outside the repository.',
          relative(root, current),
        );
        return;
      }
      if (resolved !== current) {
        addError(
          'SYMLINK_SOURCE',
          'Source directory ancestors must not be symlinks.',
          relative(root, current),
        );
        return;
      }
      const metadata = await lstat(current);
      if (metadata.isSymbolicLink()) {
        addError(
          'SYMLINK_SOURCE',
          'Source directories must not be symlinks.',
          relative(root, current),
        );
        return;
      }
      if (!metadata.isDirectory()) return;
      configDirectories?.add(current);
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) {
        addError(
          'SYMLINK_SOURCE',
          'Source files and directories must not be symlinks.',
          relative(root, file),
        );
      } else if (entry.isDirectory()) {
        if (['node_modules', '.git'].includes(entry.name)) continue;
        await visit(file);
      } else if (entry.isFile()) {
        if (legacy ? JAVASCRIPT_EXTENSION.test(entry.name) : SOURCE_EXTENSION.test(entry.name)) {
          files.push(file);
        } else if (!legacy && JAVASCRIPT_EXTENSION.test(entry.name)) {
          addError(
            'NEW_JAVASCRIPT_SOURCE',
            'New layered source trees must contain TypeScript, not JavaScript implementation files.',
            relative(root, file),
          );
        }
      }
    }
  };
  await visit(path.join(root, directory));
  return files;
}

async function auditConfigurations(root, directories, addError) {
  const checked = [];
  for (const directory of [...directories].sort()) {
    let entries;
    try {
      const resolved = await realpath(directory);
      if (!inside(root, resolved) || resolved !== directory) {
        addError(
          'CONFIG_PATH_ESCAPE',
          'Configuration directories must stay inside the repository without symlink ancestors.',
          relative(root, directory),
        );
        continue;
      }
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue;
      throw error;
    }
    for (const entry of entries) {
      if (!/^tsconfig(?:\..+)?\.json$/.test(entry.name)) continue;
      const file = path.join(directory, entry.name);
      const key = relative(root, file);
      if (!entry.isFile()) {
        addError(
          'INVALID_TSCONFIG',
          'TypeScript configuration must be a regular file, not a symlink or directory.',
          key,
        );
        continue;
      }
      checked.push(key);
      const parsed = ts.parseConfigFileTextToJson(file, await readFile(file, 'utf8'));
      if (
        parsed.error ||
        !parsed.config ||
        typeof parsed.config !== 'object' ||
        Array.isArray(parsed.config)
      ) {
        addError('INVALID_TSCONFIG', 'Cannot parse the TypeScript configuration.', key);
        continue;
      }
      if (Object.hasOwn(parsed.config, 'extends'))
        addError(
          'UNSUPPORTED_TSCONFIG',
          'Configuration extends is not resolved by this checker and is refused.',
          key,
          { field: 'extends' },
        );
      const options = parsed.config.compilerOptions;
      if (
        options !== undefined &&
        (!options || typeof options !== 'object' || Array.isArray(options))
      ) {
        addError('INVALID_TSCONFIG', 'compilerOptions must be an object.', key);
        continue;
      }
      for (const field of ['paths', 'baseUrl']) {
        if (options && Object.hasOwn(options, field))
          addError(
            'UNSUPPORTED_TSCONFIG',
            `compilerOptions.${field} can redirect dependencies and is refused until configuration-aware resolution is implemented.`,
            key,
            { field },
          );
      }
    }
  }
  return checked.sort();
}

function candidatePaths(base) {
  if (/\.js$/.test(base))
    return [
      base.slice(0, -3) + '.ts',
      base.slice(0, -3) + '.tsx',
      base.slice(0, -3) + '.d.ts',
      base,
    ];
  if (/\.mjs$/.test(base)) return [base.slice(0, -4) + '.mts', base];
  if (/\.cjs$/.test(base)) return [base.slice(0, -4) + '.cts', base];
  if (path.extname(base)) return [base];
  return [
    base + '.ts',
    base + '.tsx',
    base + '.mts',
    base + '.cts',
    base + '.d.ts',
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
}

async function resolveLocal(root, from, specifier) {
  const base = path.resolve(path.dirname(from), specifier);
  if (!inside(root, base))
    return { error: 'PATH_ESCAPE', message: 'Import leaves the repository root.' };
  for (const candidate of candidatePaths(base)) {
    try {
      const actual = await realpath(candidate);
      if (!inside(root, actual))
        return {
          error: 'PATH_ESCAPE',
          message: 'Resolved import leaves the repository through a symlink.',
        };
      const metadata = await lstat(candidate);
      if (metadata.isSymbolicLink())
        return {
          error: 'SYMLINK_SOURCE',
          message: 'Imports through source symlinks are not supported.',
        };
      const fileMetadata = await lstat(actual);
      if (fileMetadata.isFile()) return { file: actual };
    } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes(error.code)) continue;
      throw error;
    }
  }
  return { error: 'UNRESOLVED_IMPORT', message: 'Cannot resolve local import to a file.' };
}

function cyclesOf(graph) {
  let index = 0;
  const indices = new Map();
  const low = new Map();
  const stack = [];
  const stacked = new Set();
  const cycles = [];
  const visit = (node) => {
    indices.set(node, index);
    low.set(node, index);
    index += 1;
    stack.push(node);
    stacked.add(node);
    for (const target of graph.get(node) ?? []) {
      if (!indices.has(target)) {
        visit(target);
        low.set(node, Math.min(low.get(node), low.get(target)));
      } else if (stacked.has(target)) {
        low.set(node, Math.min(low.get(node), indices.get(target)));
      }
    }
    if (low.get(node) !== indices.get(node)) return;
    const component = [];
    let member;
    do {
      member = stack.pop();
      stacked.delete(member);
      component.push(member);
    } while (member !== node);
    if (component.length > 1 || graph.get(node)?.has(node)) cycles.push(component.sort());
  };
  for (const node of [...graph.keys()].sort()) {
    if (!indices.has(node)) visit(node);
  }
  return cycles;
}

function unwrap(expression) {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isTypeAssertionExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

export function wholeServiceInjections(source) {
  const found = [];
  const visit = (node) => {
    if (
      ts.isNewExpression(node) &&
      node.arguments?.some((arg) => unwrap(arg).kind === ts.SyntaxKind.ThisKeyword)
    ) {
      found.push({ constructor: node.expression.getText(source), ...location(source, node) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

async function auditLegacy(root, addError) {
  const result = {
    directory: LEGACY_DIRECTORY,
    pattern: 'new Constructor(..., this, ...)',
    files: 0,
    total: 0,
    allowedTotal: 0,
    counts: {},
    limits: {},
  };
  try {
    const target = path.join(root, BASELINE_PATH);
    const resolved = await realpath(target);
    if (!inside(root, resolved)) throw new Error('Baseline resolves outside the repository.');
    const baseline = JSON.parse(await readFile(resolved, 'utf8'));
    if (
      baseline.schemaVersion !== 1 ||
      !baseline.legacyWholeServiceInjection ||
      typeof baseline.legacyWholeServiceInjection !== 'object' ||
      Array.isArray(baseline.legacyWholeServiceInjection)
    )
      throw new Error('Invalid baseline schema.');
    for (const [key, count] of Object.entries(baseline.legacyWholeServiceInjection)) {
      const [file, constructor, ...extra] = key.split('::');
      if (
        !file ||
        !constructor ||
        extra.length ||
        path.isAbsolute(file) ||
        file.includes('\\') ||
        file.split('/').includes('..') ||
        !JAVASCRIPT_EXTENSION.test(file) ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        throw new Error(`Invalid baseline entry: ${key}`);
      result.limits[key] = count;
      result.allowedTotal += count;
    }
  } catch (error) {
    addError('INVALID_BASELINE', error.message, BASELINE_PATH);
  }
  const files = await treeFiles(root, LEGACY_DIRECTORY, addError, { legacy: true });
  result.files = files.length;
  for (const file of files) {
    const source = parseSource(file, await readFile(file, 'utf8'));
    for (const injection of wholeServiceInjections(source)) {
      const fileKey = relative(path.join(root, LEGACY_DIRECTORY), file);
      const key = `${fileKey}::${injection.constructor}`;
      result.counts[key] = (result.counts[key] ?? 0) + 1;
      result.total += 1;
      if (result.counts[key] > (result.limits[key] ?? 0)) {
        addError(
          'LEGACY_COUPLING_INCREASED',
          `Whole-service injection ${key} exceeds its allowed count ${result.limits[key] ?? 0}.`,
          relative(root, file),
          injection,
        );
      }
    }
  }
  return result;
}

export async function auditArchitecture({ root = DEFAULT_ROOT } = {}) {
  const errors = [];
  const report = {
    schemaVersion: 1,
    root: path.resolve(root),
    notice: ARCHITECTURE_NOTICE,
    valid: false,
    scannedFiles: [],
    configurationFiles: [],
    layers: [],
    edges: [],
    cycles: [],
    legacy: null,
    errors,
    exitCode: 1,
  };
  const addError = (code, message, file, details = {}) =>
    errors.push({ code, message, ...(file ? { file } : {}), ...details });
  try {
    const canonicalRoot = await realpath(root);
    report.root = canonicalRoot;
    const files = [];
    const configDirectories = new Set([canonicalRoot]);
    for (const layer of LAYERS) {
      let ancestor = path.dirname(path.join(canonicalRoot, layer.directory));
      while (inside(canonicalRoot, ancestor)) {
        configDirectories.add(ancestor);
        if (ancestor === canonicalRoot) break;
        ancestor = path.dirname(ancestor);
      }
      const layerFiles = await treeFiles(canonicalRoot, layer.directory, addError, {
        configDirectories,
      });
      report.layers.push({ ...layer, files: layerFiles.length });
      files.push(...layerFiles);
    }
    files.sort();
    report.scannedFiles = files.map((file) => relative(canonicalRoot, file));
    report.configurationFiles = await auditConfigurations(
      canonicalRoot,
      configDirectories,
      addError,
    );
    if (!files.length)
      addError(
        'NO_LAYERED_SOURCE',
        'No TypeScript files exist in the configured new source trees; an empty migration is not architecture completion.',
      );
    const graph = new Map(report.scannedFiles.map((file) => [file, new Set()]));
    const fileSet = new Set(files);
    for (const file of files) {
      const key = relative(canonicalRoot, file);
      const fromLayer = layerFor(key);
      const source = parseSource(file, await readFile(file, 'utf8'));
      for (const diagnostic of source.parseDiagnostics) {
        addError(
          'INVALID_SOURCE',
          ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
          key,
        );
      }
      if (fromLayer.name === 'domain') {
        for (const reference of domainAmbientReferences(source)) {
          addError(
            'DOMAIN_AMBIENT_EFFECT',
            `Domain rules cannot capture ambient ${reference.name}; supply explicit values or define a narrow port implemented outside domain.`,
            key,
            reference,
          );
        }
      }
      for (const dependency of sourceDependencies(source)) {
        const specifier = dependency.specifier;
        const details = { ...dependency };
        if (dependency.unsupportedLoader) {
          addError(
            'UNSUPPORTED_LOADER_REFERENCE',
            'CommonJS loaders may only appear as direct calls with a statically checked module argument; aliases, call/apply and computed module access are refused.',
            key,
            details,
          );
          continue;
        }
        if (specifier === undefined) {
          addError(
            'COMPUTED_IMPORT',
            'Computed module references cannot be verified; use a literal dependency.',
            key,
            details,
          );
          continue;
        }
        if (
          !specifier ||
          specifier.includes('\0') ||
          specifier.includes('\\') ||
          path.isAbsolute(specifier) ||
          path.win32.isAbsolute(specifier) ||
          /^[A-Za-z]:/.test(specifier)
        ) {
          addError(
            'INVALID_SPECIFIER',
            'Use a nonempty relative specifier or an explicitly allowed bare dependency.',
            key,
            details,
          );
          continue;
        }
        if (!specifier.startsWith('.')) {
          if (!fromLayer.external.includes(specifier))
            addError(
              'UNDECLARED_EXTERNAL',
              `Layer ${fromLayer.name} cannot import undeclared external module or alias ${specifier}.`,
              key,
              details,
            );
          continue;
        }
        const resolved = await resolveLocal(canonicalRoot, file, specifier);
        if (resolved.error) {
          addError(resolved.error, resolved.message, key, details);
          continue;
        }
        const target = relative(canonicalRoot, resolved.file);
        const toLayer = layerFor(target);
        if (fromLayer.name === 'web' && WEB_ASSETS.test(target) && toLayer?.name === 'web')
          continue;
        if (!toLayer || !fileSet.has(resolved.file)) {
          addError(
            'OUTSIDE_LAYERED_SOURCE',
            'Local imports must resolve to a scanned TypeScript source, not an old service, JavaScript wrapper, or unscanned path.',
            key,
            { ...details, target },
          );
          continue;
        }
        report.edges.push({ from: key, to: target, ...dependency });
        graph.get(key).add(target);
        const composition =
          COMPOSITION_FILES.has(key) && ['domain', 'infrastructure'].includes(toLayer.name);
        if (
          fromLayer.name !== toLayer.name &&
          !fromLayer.allows.includes(toLayer.name) &&
          !composition
        ) {
          addError('FORBIDDEN_LAYER', `${fromLayer.name} cannot depend on ${toLayer.name}.`, key, {
            ...details,
            target,
          });
        }
      }
    }
    report.cycles = cyclesOf(graph);
    for (const cycle of report.cycles)
      addError('DEPENDENCY_CYCLE', 'Dependency cycle (including type-only imports).', cycle[0], {
        members: cycle,
      });
    report.legacy = await auditLegacy(canonicalRoot, addError);
    report.valid = errors.length === 0;
    report.exitCode = report.valid ? 0 : 1;
  } catch (error) {
    addError('CHECK_FAILED', error.message);
    report.exitCode = 2;
  }
  return report;
}

async function main(args) {
  let root = DEFAULT_ROOT;
  const json = args.includes('--json');
  const seen = new Set();
  try {
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (seen.has(arg)) throw new Error(`Repeated argument: ${arg}`);
      seen.add(arg);
      if (arg === '--json') continue;
      if (arg === '--root' && args[index + 1] && !args[index + 1].startsWith('--')) {
        root = path.resolve(args[++index]);
      } else {
        throw new Error(`Unsupported or incomplete argument: ${arg}`);
      }
    }
    const report = await auditArchitecture({ root });
    if (json) {
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    } else {
      process.stdout.write(
        `Architecture scope: ${report.scannedFiles.length} new TypeScript files.\n`,
      );
      process.stdout.write(
        `TypeScript configurations checked: ${report.configurationFiles.length}.\n`,
      );
      for (const layer of report.layers)
        process.stdout.write(`  ${layer.name}: ${layer.directory} (${layer.files})\n`);
      process.stdout.write(
        `Legacy direct whole-service injections: ${report.legacy?.total ?? 'unknown'}; budget: ${report.legacy?.allowedTotal ?? 'unknown'}.\n`,
      );
      for (const error of report.errors)
        process.stdout.write(
          `${error.code} ${error.file ?? ''}${error.line ? `:${error.line}` : ''}: ${error.message}\n`,
        );
      process.stdout.write(
        `${report.valid ? 'Scoped architecture checks passed.' : 'Architecture checks failed.'}\n${report.notice}\n`,
      );
    }
    process.exitCode = report.exitCode;
  } catch (error) {
    const report = {
      valid: false,
      errors: [{ code: 'INVALID_ARGUMENT', message: error.message }],
      exitCode: 2,
    };
    process.stdout.write(json ? JSON.stringify(report) + '\n' : error.message + '\n');
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await main(process.argv.slice(2));
}
