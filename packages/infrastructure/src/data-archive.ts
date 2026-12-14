import { parseWireJson } from '../../contracts/src/wire-json.ts';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { BackupInputSchema, DataArchiveManifestSchema } from '../../contracts/src/data-archive.ts';
import type { DataArchiveManifest } from '../../contracts/src/data-archive.ts';
import { FRAMEWORK } from '../../contracts/src/standalone-runtime.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { acquireHomeMaintenance, HOME_LOCK_DIRECTORY } from './home-maintenance.ts';

type FileEvidence = DataArchiveManifest['files'][number];
const digest = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
const inside = (root: string, path: string): boolean =>
  path === root || path.startsWith(root + sep);
const fail = (code: string, message: string): never => {
  throw new TradingError(code, message, 409);
};
function directory(path: string): string {
  const resolved = resolve(path);
  if (!lstatSync(resolved).isDirectory() || lstatSync(resolved).isSymbolicLink())
    fail('ARCHIVE_PATH', '目录须为真实路径，不能经符号链接读取。');
  return realpathSync(resolved);
}
function target(path: string, sources: readonly string[]): string {
  const requested = resolve(path);
  const resolved = join(directory(dirname(requested)), basename(requested));
  if (
    lstatSync(resolved, { throwIfNoEntry: false }) !== undefined ||
    sources.some((source) => inside(source, resolved) || inside(resolved, source))
  )
    fail('ARCHIVE_TARGET', '目标必须为源目录之外、尚不存在的新目录；不会覆盖已有文件。');
  return resolved;
}
function scan(root: string, skipLocks = false): ArchiveScan {
  const files: FileEvidence[] = [];
  const directories: string[] = [];
  let totalBytes = 0;
  const walk = (current: string): void => {
    for (const name of readdirSync(current).sort()) {
      if (current === root && skipLocks && name === HOME_LOCK_DIRECTORY) continue;
      const path = join(current, name);
      const stat = lstatSync(path);
      const key = relative(root, path).split(sep).join('/');
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))
        fail('ARCHIVE_SPECIAL_FILE', '发现符号链接或特殊文件；备份未发布。');
      if (stat.isDirectory()) {
        directories.push(key);
        walk(path);
        continue;
      }
      if (/(?:-wal|-shm|-journal)$/.test(name))
        fail(
          'ARCHIVE_NOT_OFFLINE',
          '发现数据库运行日志，请正常关闭所有应用后重试；不会删除日志或猜测恢复。',
        );
      totalBytes += stat.size;
      if (
        stat.size > 512 * 1024 * 1024 ||
        totalBytes > 4 * 1024 * 1024 * 1024 ||
        files.length >= 100000
      )
        fail('ARCHIVE_LIMIT', '数据超过本工具的显式容量上限；未截断或发布部分备份。');
      const bytes = readFileSync(path);
      const after = lstatSync(path);
      if (
        after.isSymbolicLink() ||
        after.ino !== stat.ino ||
        after.size !== stat.size ||
        after.mtimeMs !== stat.mtimeMs
      )
        fail('ARCHIVE_CHANGED', '读取期间数据发生变化；未发布备份。');
      files.push({
        path: key,
        size: bytes.length,
        sha256: digest(bytes),
        executable: (stat.mode & 0o100) !== 0,
      });
    }
  };
  walk(root);
  return { files, directories };
}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint'
      ? { integer: item.toString() }
      : item instanceof Uint8Array
        ? { bytes: Buffer.from(item).toString('hex') }
        : item,
  );
}
const quote = (name: string): string => '"' + name.replaceAll('"', '""') + '"';
export function inspectDatabase(path: string): NonNullable<FileEvidence['database']> {
  // SQLite may create WAL/SHM files even for a read-only connection. Inspect a disposable
  // copy so verification cannot alter either the archive or the user's original directory.
  const temporary = mkdtempSync(join(tmpdir(), 'trading-data-inspect-'));
  let db: DatabaseSync | undefined;
  try {
    const isolated = join(temporary, 'inspect.sqlite');
    copyFileSync(path, isolated);
    chmodSync(isolated, 0o600);
    db = new DatabaseSync(isolated, {
      readOnly: true,
      enableDoubleQuotedStringLiterals: false,
      allowExtension: false,
    });
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;');
    const integrity = db.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok')
      fail('ARCHIVE_DATABASE', 'SQLite完整性检查失败。');
    const schema = db
      .prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name')
      .all();
    const database = db;
    const names = schema.filter((row) => row.type === 'table').map((row) => String(row.name));
    const tables = names.map((name) => {
      const columns = database.prepare(`PRAGMA table_info(${quote(name)})`).all();
      const primary = columns
        .filter((row) => Number(row.pk) > 0)
        .sort((a, b) => Number(a.pk) - Number(b.pk))
        .map((row) => String(row.name));
      const statement = database.prepare(`SELECT * FROM ${quote(name)}`);
      statement.setReadBigInts(true);
      const rows: string[] = [];
      const keys: string[] = [];
      for (const row of statement.iterate()) {
        if (rows.length >= 1000000) fail('ARCHIVE_LIMIT', '单表超过100万行，未截断校验。');
        rows.push(canonical(row));
        keys.push(canonical(primary.map((key) => row[key])));
      }
      return {
        name,
        rows: rows.length,
        dataSha256: digest(rows.sort().join('\n')),
        primaryKeysSha256: digest(keys.sort().join('\n')),
        columnsSha256: digest(canonical(columns)),
      };
    });
    return {
      userVersion: String(Object.values(db.prepare('PRAGMA user_version').get() ?? {})[0]),
      schemaSha256: digest(canonical(schema)),
      tables,
    };
  } finally {
    db?.close();
    rmSync(temporary, { recursive: true, force: true });
  }
}
function enrich(payload: string, file: FileEvidence): FileEvidence {
  const path = join(payload, file.path);
  const bytes = readFileSync(path);
  const sqlite = bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'));
  if (/\.(?:sqlite|sqlite3|db)$/.test(file.path) && !sqlite)
    fail('ARCHIVE_DATABASE', '数据库文件缺少有效SQLite头；未使用空库替代。');
  return {
    ...file,
    ...(sqlite ? { database: inspectDatabase(path) } : {}),
    ...(file.path.endsWith('.jsonl')
      ? {
          jsonlLines: bytes
            .toString('utf8')
            .split('\n')
            .filter((line) => line.length > 0).length,
        }
      : {}),
  };
}
function equal(actual: unknown, expected: unknown, code = 'ARCHIVE_MISMATCH'): void {
  if (canonical(actual) !== canonical(expected))
    fail(code, '文件、行数、事件键、版本或内容校验不一致；未发布。');
}
function copyTree(source: string, destination: string, inventory: ReturnType<typeof scan>): void {
  mkdirSync(destination, { mode: 0o700 });
  for (const name of inventory.directories)
    mkdirSync(join(destination, name), { recursive: true, mode: 0o700 });
  for (const row of inventory.files) {
    if (
      !lstatSync(join(source, row.path)).isFile() ||
      lstatSync(join(source, row.path)).isSymbolicLink()
    )
      fail('ARCHIVE_CHANGED', '复制时源路径发生变化。');
    copyFileSync(join(source, row.path), join(destination, row.path));
    chmodSync(join(destination, row.path), row.executable ? 0o700 : 0o600);
  }
}
function withPublication<T>(destination: string, work: (staging: string) => T): T {
  const staging = mkdtempSync(join(dirname(destination), '.trading-data-'));
  chmodSync(staging, 0o700);
  let published = false;
  try {
    const result = work(staging);
    if (existsSync(destination)) fail('ARCHIVE_TARGET', '发布前目标已存在，未覆盖。');
    renameSync(staging, destination);
    published = true;
    return result;
  } finally {
    if (!published) rmSync(staging, { recursive: true, force: true });
  }
}

/** Full local data snapshot; the app is never started and no configuration is interpreted as authority. */
export function backupData(input: unknown): {
  archive: string;
  files: number;
  databases: number;
  manifestSha256: string;
  sourceDataChanged: boolean;
} {
  const request = BackupInputSchema.parse(input);
  const home = directory(request.home);
  const roots = [
    { name: 'home', source: home },
    ...request.extraRoots.map((row) => ({ name: row.name, source: directory(row.path) })),
  ];
  // The isolated official CLI keeps its default resources beside the main home, while
  // Web AgentSession uses sessions-resources inside it. Retain both historical locations.
  const nativeCliHome = home + '-pi';
  if (existsSync(nativeCliHome)) {
    const nativeRoot = directory(nativeCliHome);
    if (!roots.some((root) => inside(root.source, nativeRoot)))
      roots.push({ name: 'native-cli', source: nativeRoot });
  }
  if (
    new Set(roots.map((row) => row.name)).size !== roots.length ||
    roots.some((row, index) =>
      roots.some((other, j) => j !== index && inside(row.source, other.source)),
    )
  )
    fail('ARCHIVE_ROOTS', '根目录名称或路径重复/重叠。');
  const destination = target(
    request.destination,
    roots.map((row) => row.source),
  );
  const databases =
    request.layout === 'STANDALONE'
      ? ['ledger.sqlite', 'workbench.sqlite']
      : ['data/options-ledger/ledger.sqlite', 'data/trading-workbench/workbench.sqlite'];
  for (const name of databases)
    if (!existsSync(join(home, name)))
      fail('ARCHIVE_SOURCE_MISSING', '缺少账本或业务数据库，未创建空库。');
  // Custom native agent resources must be deliberately included, never silently dropped.
  if (request.layout === 'STANDALONE' && existsSync(join(home, 'config.json'))) {
    const config: unknown = parseWireJson(readFileSync(join(home, 'config.json'), 'utf8'));
    if (config && typeof config === 'object' && 'pi' in config) {
      const pi = config.pi;
      if (pi && typeof pi === 'object' && 'native' in pi) {
        const native = pi.native;
        if (
          native &&
          typeof native === 'object' &&
          'agentDir' in native &&
          typeof native.agentDir === 'string'
        ) {
          const agentDir = resolve(native.agentDir);
          if (!roots.some((root) => inside(root.source, agentDir)))
            fail('ARCHIVE_EXTERNAL_ROOT', '配置使用外部原生资源目录，请用--extra显式包含它。');
        }
      }
    }
  }
  const release = acquireHomeMaintenance(home);
  try {
    const before = roots.map((root) => scan(root.source, root.name === 'home'));
    return withPublication(destination, (staging) => {
      const payload = join(staging, 'payload');
      mkdirSync(payload, { mode: 0o700 });
      roots.forEach((root, index) =>
        copyTree(root.source, join(payload, root.name), before[index]!),
      );
      const inventory = scan(payload);
      const files = inventory.files.map((file) => enrich(payload, file));
      const manifest = DataArchiveManifestSchema.parse({
        format: 'trading-agent-data-v1',
        createdAt: new Date().toISOString(),
        applicationVersion: FRAMEWORK.applicationVersion,
        layout: request.layout,
        roots,
        directories: inventory.directories,
        files,
      });
      roots.forEach((root, index) => {
        equal(scan(root.source, root.name === 'home'), before[index], 'ARCHIVE_CHANGED');
        const copied = scan(join(payload, root.name));
        equal(copied, before[index]);
      });
      writeFileSync(join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {
        flag: 'wx',
        mode: 0o600,
      });
      return {
        archive: destination,
        files: files.length,
        databases: files.filter((row) => row.database).length,
        manifestSha256: digest(readFileSync(join(staging, 'manifest.json'))),
        sourceDataChanged: false,
      };
    });
  } finally {
    release();
  }
}
export function verifyDataArchive(input: string): DataArchiveManifest {
  const archive = directory(input);
  const manifestPath = join(archive, 'manifest.json');
  if (lstatSync(manifestPath).isSymbolicLink()) fail('ARCHIVE_PATH', '清单不能是符号链接。');
  const manifest = DataArchiveManifestSchema.parse(
    parseWireJson(readFileSync(manifestPath, 'utf8')),
  );
  const payload = directory(join(archive, 'payload'));
  if (
    new Set(manifest.files.map((row) => row.path)).size !== manifest.files.length ||
    new Set(manifest.roots.map((row) => row.name)).size !== manifest.roots.length
  )
    fail('ARCHIVE_MANIFEST', '清单身份重复。');
  if (
    !manifest.roots.some((root) => root.name === 'home') ||
    manifest.files.some(
      (file) => !manifest.roots.some((root) => file.path.startsWith(root.name + '/')),
    ) ||
    readdirSync(payload).sort().join('\n') !==
      manifest.roots
        .map((root) => root.name)
        .sort()
        .join('\n')
  )
    fail('ARCHIVE_MANIFEST', '根目录与有效载荷不一致。');
  const inventory = scan(payload);
  equal(inventory.directories, manifest.directories);
  equal(
    inventory.files.map((row) => enrich(payload, row)),
    manifest.files,
  );
  return manifest;
}
/** Restore to a NEW bundle only; rollback means discarding it and using the untouched original home. */
export function restoreDataArchive(input: string, output: string): ArchiveRestore {
  const archive = directory(input);
  const manifest = verifyDataArchive(archive);
  const destination = target(output, [
    archive,
    ...manifest.roots.map((root) => resolve(root.source)),
  ]);
  const sourcePayload = join(archive, 'payload');
  return withPublication(destination, (staging) => {
    const inventory = scan(sourcePayload);
    const data = join(staging, 'data');
    copyTree(sourcePayload, data, inventory);
    equal(
      scan(data).files.map((row) => enrich(data, row)),
      manifest.files,
    );
    equal(scan(data).directories, manifest.directories);
    equal(verifyDataArchive(archive), manifest);
    writeFileSync(
      join(staging, 'restore-manifest.json'),
      JSON.stringify(manifest, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    return {
      directory: destination,
      home: join(destination, 'data', 'home'),
      layout: manifest.layout,
      extraRoots: manifest.roots
        .filter((root) => root.name !== 'home')
        .map((root) => ({ name: root.name, path: join(destination, 'data', root.name) })),
      configurationRewritten: false,
      applicationStarted: false,
      sourceDataChanged: false,
      requiresReview:
        '配置与凭据原样保留；启动前核对绝对资源路径和权限。旧布局仍须执行已有migrate命令。',
    };
  });
}

export type ArchiveScan = {
  files: {
    path: string;
    size: number;
    sha256: string;
    executable: boolean;
    database?:
      | {
          userVersion: string;
          schemaSha256: string;
          tables: {
            name: string;
            rows: number;
            dataSha256: string;
            primaryKeysSha256: string;
            columnsSha256: string;
          }[];
        }
      | undefined;
    jsonlLines?: number | undefined;
  }[];
  directories: string[];
};

export type ArchiveRestore = {
  directory: string;
  home: string;
  layout: 'STANDALONE' | 'LEGACY';
  extraRoots: { name: string; path: string }[];
  configurationRewritten: boolean;
  applicationStarted: boolean;
  sourceDataChanged: boolean;
  requiresReview: string;
};
