import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createStrategyControls } from '../../application/src/strategy-controls.ts';
import {
  StrategyArchiveSchema,
  StrategyDataSnapshotSchema,
  StrategyMonitorSchema,
} from '../../contracts/src/strategy-controls.ts';
import { StrategyHeadSchema, StrategyVersionSchema } from '../../contracts/src/trading-library.ts';
import { archiveHash } from './trading-library-adapters.ts';
import type {
  StrategyArchive,
  StrategyControlRepository,
  StrategyControlsDependencies,
  StrategyDataSnapshot,
  StrategyMonitor,
} from '../../domain/src/strategy-controls.ts';

export interface StrategyControlStore {
  get(kind: string, id: string): unknown;
  put(kind: string, id: string, value: object, expectedRevision: number): unknown;
  transaction<T>(work: () => T): T;
  append(value: object): void;
  db: { prepare(sql: string): { all(...bindings: string[]): unknown[] } };
}
function persistedBody(value: unknown, keepId: boolean): Record<string, unknown> {
  const parsed = z.record(z.string(), z.unknown()).parse(value);
  const result = { ...parsed };
  delete result.revision;
  delete result.updatedAt;
  if (!keepId) delete result.id;
  return result;
}
class SqliteStrategyControlRepository implements StrategyControlRepository {
  private readonly store: StrategyControlStore;
  constructor(store: StrategyControlStore) {
    this.store = store;
  }
  transaction<T>(work: () => T): T {
    return this.store.transaction(work);
  }
  listMonitors(): StrategyMonitor[] {
    return z
      .array(z.object({ id: z.string() }))
      .parse(
        this.store.db
          .prepare('SELECT id FROM records WHERE kind=? ORDER BY updated_at,id')
          .all('taskStrategyMonitor'),
      )
      .flatMap((row) => this.getMonitor(row.id) ?? []);
  }
  getMonitor(id: string): StrategyMonitor | null {
    const row = this.store.get('taskStrategyMonitor', id);
    return row == null ? null : StrategyMonitorSchema.parse(row);
  }
  saveMonitor(input: Omit<StrategyMonitor, 'revision'>, expectedRevision: number): StrategyMonitor {
    StrategyMonitorSchema.parse({ ...input, revision: expectedRevision + 1 });
    return StrategyMonitorSchema.parse(
      this.store.put('taskStrategyMonitor', input.id, input, expectedRevision),
    );
  }
  getSnapshot(id: string): StrategyDataSnapshot | null {
    const row = this.store.get('taskStrategyDataSnapshot', id);
    return row == null ? null : StrategyDataSnapshotSchema.parse(persistedBody(row, true));
  }
  saveSnapshot(input: StrategyDataSnapshot): StrategyDataSnapshot {
    const parsed = StrategyDataSnapshotSchema.parse(input);
    this.store.put('taskStrategyDataSnapshot', parsed.id, parsed, 0);
    return parsed;
  }
  getArchive(strategyId: string): StrategyArchive | null {
    const row = this.store.get('taskStrategyArchive', strategyId);
    return row == null ? null : StrategyArchiveSchema.parse(persistedBody(row, false));
  }
  saveArchive(input: StrategyArchive): StrategyArchive {
    const parsed = StrategyArchiveSchema.parse(input);
    this.store.put('taskStrategyArchive', parsed.strategyId, parsed, 0);
    return parsed;
  }
  getHead(id: string): ReturnType<typeof StrategyHeadSchema.parse> | null {
    const row = this.store.get('taskStrategyHead', id);
    return row == null ? null : StrategyHeadSchema.parse(row);
  }
  getVersion(id: string): ReturnType<typeof StrategyVersionSchema.parse> | null {
    const row = this.store.get('taskStrategyVersion', id);
    return row == null ? null : StrategyVersionSchema.parse(row);
  }
  signalSeen(key: string): boolean {
    return this.store.get('taskStrategySignal', key) != null;
  }
  saveSignal(input: Parameters<StrategyControlRepository['saveSignal']>[0]): void {
    this.store.put('taskStrategySignal', input.id, input, 0);
  }
  audit(input: Parameters<StrategyControlRepository['audit']>[0]): void {
    this.store.append(input);
  }
  notify(input: Parameters<StrategyControlRepository['notify']>[0]): void {
    this.store.put(
      'notification',
      input.id,
      {
        ...input,
        type: 'STRATEGY_MONITOR',
        read: false,
        status: 'UNREAD',
        source: 'LOCAL_RULE_MONITOR',
        liveMarketData: false,
      },
      0,
    );
  }
}
export function createStrategyControlsAdapter(
  input: Omit<StrategyControlsDependencies, 'repository' | 'createId' | 'hash'> & {
    store: StrategyControlStore;
  },
): ReturnType<typeof createStrategyControls> {
  return createStrategyControls({
    ...input,
    repository: new SqliteStrategyControlRepository(input.store),
    createId: randomUUID,
    hash: archiveHash,
  });
}
