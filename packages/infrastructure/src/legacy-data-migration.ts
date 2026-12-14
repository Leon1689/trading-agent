/** Copy legacy databases into a new home as one directory publication; never change source data. */
import { DatabaseSync, backup } from 'node:sqlite';
import {
  mkdirSync,
  existsSync,
  mkdtempSync,
  chmodSync,
  renameSync,
  rmSync,
  copyFileSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { TradingError } from '../../domain/src/trading-error.ts';
import { backupData, verifyDataArchive, inspectDatabase } from './data-archive.ts';
function requireThat(
  condition: unknown,
  code: string,
  message: string,
  status: number,
): asserts condition {
  if (!condition) throw new TradingError(code, message, status);
}
export async function migrateLegacy({
  sourceHome,
  home,
  backupFn = backup,
}: {
  sourceHome: string;
  home: string;
  backupFn?: typeof backup;
}): Promise<LegacyMigration> {
  const source = resolve(sourceHome);
  const destination = resolve(home);
  requireThat(
    !existsSync(destination),
    'TARGET_NOT_EMPTY',
    '迁移目标必须为尚不存在的新目录，不覆盖已有数据。',
    409,
  );
  const pairs = [
    ['data/options-ledger/ledger.sqlite', 'ledger.sqlite'],
    ['data/trading-workbench/workbench.sqlite', 'workbench.sqlite'],
  ] as const;
  for (const [from] of pairs)
    requireThat(
      existsSync(join(source, from)),
      'SOURCE_MISSING',
      '缺少源数据库，未开始迁移。',
      404,
    );
  mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
  const archive = backupData({
    home: source,
    destination: destination + '.pre-migration-backup',
    layout: 'LEGACY',
    offlineConfirmed: true,
  });
  const snapshotSource = join(archive.archive, 'payload', 'home');
  const manifest = verifyDataArchive(archive.archive);
  const staging = mkdtempSync(join(dirname(destination), '.pi-migrate-'));
  chmodSync(staging, 0o700);
  let published = false;
  try {
    for (const pair of pairs) {
      const from = pair[0]!;
      const to = pair[1]!;
      const isolated = join(staging, '.input-' + to);
      copyFileSync(join(snapshotSource, from), isolated);
      const db = new DatabaseSync(isolated, { readOnly: true });
      try {
        await backupFn(db, join(staging, to));
      } finally {
        db.close();
        for (const suffix of ['', '-wal', '-shm']) rmSync(isolated + suffix, { force: true });
      }
      chmodSync(join(staging, to), 0o600);
      const expected = manifest.files.find((row) => row.path === 'home/' + from)?.database;
      requireThat(
        expected && JSON.stringify(inspectDatabase(join(staging, to))) === JSON.stringify(expected),
        'MIGRATION_CHECK',
        '数据库行数、事件键、金额内容或版本校验失败。',
        409,
      );
    }
    requireThat(
      !existsSync(destination),
      'TARGET_NOT_EMPTY',
      '目标在迁移期间已创建；未覆盖。',
      409,
    );
    renameSync(staging, destination);
    published = true;
    return {
      home: destination,
      backup: archive.archive,
      nativeAndConfigurationPreservedInBackup: true,
      copied: pairs.map(([, to]) => to),
      sourceChanged: false,
      credentialsCopied: false,
    };
  } finally {
    if (!published) rmSync(staging, { recursive: true, force: true });
  }
}

export type LegacyMigration = {
  home: string;
  backup: string;
  nativeAndConfigurationPreservedInBackup: boolean;
  copied: ('ledger.sqlite' | 'workbench.sqlite')[];
  sourceChanged: boolean;
  credentialsCopied: boolean;
};
