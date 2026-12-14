import { mkdirSync, chmodSync, realpathSync } from 'node:fs';
import { join, resolve, dirname, basename, sep } from 'node:path';
import { StandaloneHomeSchema } from '../../contracts/src/standalone-runtime.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

/** Resolve the existing home before deriving any databases or computer workspace. */
export function prepareStandaloneHome(input: unknown, source: string): StandalonePaths {
  if (input === undefined || input === null || input === '')
    throw new TradingError('HOME_REQUIRED', '独立应用需要明确数据目录。');
  const parsed = StandaloneHomeSchema.safeParse(input);
  const root = StandaloneHomeSchema.safeParse(source);
  if (!parsed.success || !root.success)
    throw new TradingError('INVALID_HOME', '应用目录必须是有效路径。');
  const requested = resolve(parsed.data);
  const sourceRoot = realpathSync(resolve(root.data));
  mkdirSync(requested, { recursive: true, mode: 0o700 });
  chmodSync(requested, 0o700);
  const home = realpathSync(requested);
  const workspace =
    home === sourceRoot || home.startsWith(sourceRoot + sep)
      ? sourceRoot + '-workspace'
      : join(dirname(home), basename(home) + '-workspace');
  return {
    home,
    ledgerPath: join(home, 'ledger.sqlite'),
    storePath: join(home, 'workbench.sqlite'),
    sessionDirectory: join(home, 'sessions'),
    computerContext: { workspace, protectedPaths: [home], sourceRoot },
  };
}

export type StandalonePaths = {
  home: string;
  ledgerPath: string;
  storePath: string;
  sessionDirectory: string;
  computerContext: { workspace: string; protectedPaths: string[]; sourceRoot: string };
};
