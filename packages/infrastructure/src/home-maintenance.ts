import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { TradingError } from '../../domain/src/trading-error.ts';

export const HOME_LOCK_DIRECTORY = '.trading-agent-locks';
function lockPaths(home: string): { root: string; maintenance: string } {
  const root = join(home, HOME_LOCK_DIRECTORY);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink())
    throw new TradingError('HOME_LOCK_INVALID', '数据目录锁路径无效。', 409);
  return { root, maintenance: join(root, 'maintenance') };
}
/** Cooperative barrier: backup cannot run while any current application owns this home. */
export function acquireHomeRuntime(home: string): () => void {
  const paths = lockPaths(home);
  const check = (): void => {
    if (existsSync(paths.maintenance))
      throw new TradingError('HOME_MAINTENANCE', '数据目录正在备份；应用未启动。', 409);
  };
  check();
  const marker = join(paths.root, `runtime-${process.pid}-${randomUUID()}`);
  writeFileSync(marker, String(process.pid), { flag: 'wx', mode: 0o600 });
  try {
    check();
  } catch (error) {
    rmSync(marker, { force: true });
    throw error;
  }
  let released = false;
  return () => {
    if (!released) {
      rmSync(marker, { force: true });
      released = true;
    }
  };
}
export function acquireHomeMaintenance(home: string): () => void {
  const paths = lockPaths(home);
  try {
    mkdirSync(paths.maintenance, { mode: 0o700 });
  } catch {
    throw new TradingError('HOME_MAINTENANCE', '已有维护锁；未覆盖或自动删除旧锁。', 409);
  }
  const release = (): void => rmSync(paths.maintenance, { recursive: true });
  if (readdirSync(paths.root).some((name) => name !== 'maintenance')) {
    release();
    throw new TradingError(
      'HOME_BUSY',
      '仍有应用使用该目录，或崩溃后遗留运行锁；请先退出应用并核对锁的进程。',
      409,
    );
  }
  return release;
}
