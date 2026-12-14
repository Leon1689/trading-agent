import type {
  BacktestArchiveInput,
  BacktestArchiveRecord,
  TaskStrategyVersion,
} from './trading-task-ports.ts';

export interface StrategyHead {
  id: string;
  version: number;
  versionId: string;
  requiredScopes: string[];
}
export interface TradingLibraryRepository {
  getHead(id: string): StrategyHead | null;
  getVersion(id: string): TaskStrategyVersion | null;
  listHeads(): StrategyHead[];
  getArchive?(strategyId: string): { archivedAt: string } | null;
  listVersions(strategyId: string): TaskStrategyVersion[];
  getBacktest(id: string): BacktestArchiveRecord | null;
  listBacktests(): BacktestArchiveRecord[];
  saveBacktest(record: BacktestArchiveRecord): BacktestArchiveRecord;
}
export interface TradingLibraryDependencies {
  repository: TradingLibraryRepository;
  now(): number;
  createId(): string;
  hash(value: unknown): string;
  createError(code: string, message: string, status: number): Error;
}
export interface BacktestArchiveWriter {
  saveRun(
    input: BacktestArchiveInput,
    context: { allowedScopes: readonly string[]; signal?: AbortSignal; assertCurrent?(): void },
  ): BacktestArchiveRecord;
}
