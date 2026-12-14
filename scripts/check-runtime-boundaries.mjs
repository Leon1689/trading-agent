import { readFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import { sourceDependencies } from './check-architecture.mjs';
const rootDefault = fileURLToPath(new URL('..', import.meta.url));
const within = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

/** Complete static closure of explicit runtime entries, including the small JS compatibility bindings. */
export async function auditRuntimeBoundaries({ root = rootDefault, manifest } = {}) {
  root = await realpath(root);
  manifest ??= JSON.parse(
    await readFile(path.join(root, 'scripts/runtime-boundaries.json'), 'utf8'),
  );
  const errors = [];
  const graph = new Map();
  const visited = new Set();
  const report = (code, file) => errors.push({ code, file });
  if (
    !Array.isArray(manifest.entries) ||
    !manifest.entries.length ||
    !manifest.javascript ||
    typeof manifest.javascript !== 'object'
  )
    return { valid: false, errors: [{ code: 'INVALID_MANIFEST' }], files: [], javascript: [] };
  async function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const absolute = path.resolve(root, key);
    if (!within(root, absolute)) {
      report('PATH_ESCAPE', key);
      return;
    }
    let body;
    try {
      if ((await realpath(absolute)) !== absolute || !(await lstat(absolute)).isFile()) {
        report('SYMLINK_SOURCE', key);
        return;
      }
      body = await readFile(absolute, 'utf8');
    } catch {
      report('MISSING_SOURCE', key);
      return;
    }
    if (/\.[cm]?js$/.test(key)) {
      const boundary = manifest.javascript[key];
      if (
        !boundary ||
        !['ENTRY', 'BINDING', 'LEGACY'].includes(boundary.role) ||
        typeof boundary.exitPlan !== 'string' ||
        boundary.exitPlan.length < 20
      )
        report('UNREVIEWED_JAVASCRIPT', key);
    } else if (!/\.(?:ts|tsx|mts|cts)$/.test(key)) {
      report('UNSUPPORTED_SOURCE', key);
      return;
    }
    const source = ts.createSourceFile(key, body, ts.ScriptTarget.Latest, true);
    const children = [];
    for (const dependency of sourceDependencies(source)) {
      if (dependency.unsupportedLoader || !dependency.specifier) {
        report('COMPUTED_LOADER', key);
        continue;
      }
      if (dependency.specifier.startsWith('.')) {
        const next = path
          .normalize(path.join(path.dirname(key), dependency.specifier))
          .split(path.sep)
          .join('/');
        children.push(next);
        await visit(next);
      } else if (dependency.specifier.startsWith('/') || dependency.specifier.startsWith('file:'))
        report('ABSOLUTE_IMPORT', key);
    }
    graph.set(key, children);
  }
  for (const entry of manifest.entries) {
    if (typeof entry !== 'string' || path.isAbsolute(entry)) report('INVALID_ENTRY', String(entry));
    else await visit(entry);
  }
  for (const key of Object.keys(manifest.javascript))
    if (!visited.has(key)) report('STALE_BOUNDARY', key);
  const active = new Set();
  const complete = new Set();
  function cycle(key) {
    if (active.has(key)) {
      report('DEPENDENCY_CYCLE', key);
      return;
    }
    if (complete.has(key)) return;
    active.add(key);
    for (const child of graph.get(key) ?? []) cycle(child);
    active.delete(key);
    complete.add(key);
  }
  for (const key of graph.keys()) cycle(key);
  return {
    valid: errors.length === 0,
    errors,
    files: [...visited].sort(),
    javascript: [...visited].filter((key) => /\.[cm]?js$/.test(key)).sort(),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = await auditRuntimeBoundaries();
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.valid ? 0 : 1;
}
