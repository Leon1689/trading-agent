import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME_LAYERS = [
  'domain',
  'contracts',
  'application',
  'infrastructure',
  'agent-runtime',
  'permissions',
];

function compileRuntime(root, work, output, entries) {
  const require = createRequire(join(root, 'package.json'));
  const compilerPackage = require.resolve('typescript/package.json');
  const compiler = join(dirname(compilerPackage), 'bin', 'tsc');
  const config = join(work, 'tsconfig.package.json');

  writeFileSync(
    config,
    JSON.stringify(
      {
        extends: join(root, 'tsconfig.json'),
        compilerOptions: {
          rootDir: join(root, 'packages'),
          outDir: output,
          typeRoots: [join(root, 'node_modules', '@types')],
          noEmit: false,
          noEmitOnError: true,
          declaration: false,
          declarationMap: false,
          sourceMap: false,
          incremental: false,
          rewriteRelativeImportExtensions: true,
        },
        include:
          entries ??
          RUNTIME_LAYERS.map((layer) => join(root, 'packages', layer, 'src', '**', '*.ts')),
        exclude: [],
      },
      null,
      2,
    ),
  );

  // Compile with the project's strict settings before creating any archive.
  execFileSync(process.execPath, [compiler, '--project', config], {
    cwd: root,
    stdio: 'pipe',
  });
}

/** Pack a self-contained runtime without writing generated files into the workspace. */
function packRuntimePackage({
  root = DEFAULT_ROOT,
  destination = join(root, 'dist'),
  packageName,
  entries,
}) {
  root = resolve(root);
  destination = resolve(destination);
  const source = join(root, 'packages', packageName);
  const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
  if (manifest.dependencies?.zod !== '4.6.7') {
    throw new Error('The runtime package must declare its zod 4.6.7 runtime dependency.');
  }
  if (!manifest.files?.includes('runtime')) {
    throw new Error('The runtime package must include its compiled runtime directory.');
  }

  const work = mkdtempSync(join(tmpdir(), 'trading-package-'));
  try {
    const prepared = join(work, 'package');
    cpSync(source, prepared, {
      recursive: true,
      filter: (file) => !['node_modules', '.git', 'runtime'].includes(basename(file)),
    });
    compileRuntime(root, work, join(prepared, 'runtime'), entries);
    // Legacy export files are retained, but every strict module import becomes package-local JS.
    for (const name of readdirSync(prepared).filter((name) => name.endsWith('.js'))) {
      const path = join(prepared, name);
      const original = readFileSync(path, 'utf8');
      const compiled = original.replace(
        /(['"])\.\.\/(domain|contracts|application|infrastructure|agent-runtime|permissions)\/src\/([^'"]+)\.ts\1/g,
        (_match, quote, layer, module) => `${quote}./runtime/${layer}/src/${module}.js${quote}`,
      );
      if (compiled !== original) writeFileSync(path, compiled);
    }
    mkdirSync(destination, { recursive: true });

    // npm pack only creates the archive; never run package lifecycle scripts or fetch.
    const output = execFileSync(
      'npm',
      ['pack', '--ignore-scripts', '--json', '--pack-destination', destination],
      {
        cwd: prepared,
        encoding: 'utf8',
        env: {
          ...process.env,
          npm_config_cache: join(work, 'npm-cache'),
          npm_config_offline: 'true',
          npm_config_update_notifier: 'false',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    const archives = JSON.parse(output);
    const packed = archives[0];
    if (
      archives.length !== 1 ||
      !packed?.filename ||
      basename(packed.filename) !== packed.filename
    ) {
      throw new Error('npm pack did not return a single package archive.');
    }
    return {
      filename: packed.filename,
      path: join(destination, packed.filename),
      files: packed.files,
    };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export function packTradingPackage(options = {}) {
  return packRuntimePackage({ ...options, packageName: 'trading' });
}

export function packLedgerPackage(options = {}) {
  const root = resolve(options.root ?? DEFAULT_ROOT);
  return packRuntimePackage({
    ...options,
    root,
    packageName: 'ledger',
    entries: [join(root, 'packages/infrastructure/src/options-ledger-host.ts')],
  });
}
