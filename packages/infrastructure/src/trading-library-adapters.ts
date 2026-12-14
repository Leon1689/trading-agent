import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { createTradingLibrary } from '../../application/src/trading-library.ts';
import {
  ArchivedSeriesSchema,
  BacktestArchiveRecordSchema,
  StrategyHeadSchema,
  StrategyVersionSchema,
} from '../../contracts/src/trading-library.ts';
import type { StrategyHead, TradingLibraryRepository } from '../../domain/src/trading-library.ts';
import type {
  BacktestArchiveRecord,
  TaskStrategyVersion,
} from '../../domain/src/trading-task-ports.ts';

export interface TradingLibraryStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  db: { prepare(sql: string): { all(...bindings: string[]): unknown[] } };
}
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, child]) => `${JSON.stringify(key)}:${stable(child)}`)
      .join(',')}}`;
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new Error('Non-JSON value cannot be hashed.');
  return encoded;
}
export function archiveHash(value: unknown): string {
  return createHash('sha256').update(stable(value)).digest('hex');
}

export class SqliteTradingLibraryRepository implements TradingLibraryRepository {
  private readonly store: TradingLibraryStore;
  constructor(store: TradingLibraryStore) {
    this.store = store;
  }
  private ids(kind: string, strategyId?: string): string[] {
    const rows =
      strategyId === undefined
        ? this.store.db
            .prepare('SELECT id FROM records WHERE kind=? ORDER BY updated_at DESC,id')
            .all(kind)
        : this.store.db
            .prepare(
              "SELECT id FROM records WHERE kind=? AND json_extract(body,'$.strategyId')=? ORDER BY json_extract(body,'$.version') DESC",
            )
            .all(kind, strategyId);
    return rows.map((row) => {
      if (row === null || typeof row !== 'object' || !('id' in row) || typeof row.id !== 'string')
        throw new Error('Invalid library row identity.');
      return row.id;
    });
  }
  getHead(id: string): StrategyHead | null {
    const row = this.store.get('taskStrategyHead', id);
    return row == null ? null : StrategyHeadSchema.parse(row);
  }
  getVersion(id: string): TaskStrategyVersion | null {
    const row = this.store.get('taskStrategyVersion', id);
    return row == null ? null : StrategyVersionSchema.parse(row);
  }
  getArchive(strategyId: string): { archivedAt: string } | null {
    const row = this.store.get('taskStrategyArchive', strategyId);
    return row == null
      ? null
      : z.object({ archivedAt: z.string().datetime() }).passthrough().parse(row);
  }
  listHeads(): StrategyHead[] {
    return this.ids('taskStrategyHead').flatMap((id) => this.getHead(id) ?? []);
  }
  listVersions(strategyId: string): TaskStrategyVersion[] {
    return this.ids('taskStrategyVersion', strategyId).flatMap((id) => this.getVersion(id) ?? []);
  }
  getBacktest(id: string): BacktestArchiveRecord | null {
    const row = this.store.get('taskBacktestRun', id);
    if (row == null) return null;
    const parsed = BacktestArchiveRecordSchema.parse(row);
    if (
      archiveHash(parsed.input) !== parsed.manifest.inputHash ||
      archiveHash(parsed.output) !== parsed.manifest.outputHash
    )
      throw new Error('Backtest archive integrity check failed.');
    const series = ArchivedSeriesSchema.parse(parsed.input.series);
    const entries = Object.entries(series);
    if (
      entries.length !== parsed.manifest.series.length ||
      entries.some(([symbol, points]) => {
        const manifest = parsed.manifest.series.filter((item) => item.symbol === symbol);
        return (
          manifest.length !== 1 ||
          manifest[0]?.observations !== points.length ||
          manifest[0].from !== points[0]?.date ||
          manifest[0].to !== points[points.length - 1]?.date ||
          manifest[0].hash !== archiveHash(points)
        );
      })
    )
      throw new Error('Backtest series manifest does not match the archived data.');
    return parsed;
  }
  listBacktests(): BacktestArchiveRecord[] {
    return this.ids('taskBacktestRun').flatMap((id) => this.getBacktest(id) ?? []);
  }
  saveBacktest(record: BacktestArchiveRecord): BacktestArchiveRecord {
    const validated = BacktestArchiveRecordSchema.parse(record);
    return BacktestArchiveRecordSchema.parse(
      this.store.put('taskBacktestRun', validated.id, validated, 0),
    );
  }
}
export function createTradingLibraryAdapter(input: {
  store: TradingLibraryStore;
  now(): number;
  createError(code: string, message: string, status: number): Error;
}): ReturnType<typeof createTradingLibrary> {
  return createTradingLibrary({
    repository: new SqliteTradingLibraryRepository(input.store),
    now: input.now,
    createId: randomUUID,
    hash: archiveHash,
    createError: input.createError,
  });
}
