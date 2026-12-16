import { LedgerStateSchema } from '../../contracts/src/options-ledger.ts';
import { ledgerSourceAccountMismatch } from '../../domain/src/ledger-source.ts';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { createTaskStrategies } from '../../application/src/task-strategies.ts';
import { safeDocument } from '../../application/src/tasks/common.ts';
import { StrategyVersionSchema } from '../../contracts/src/trading-library.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import {
  TaskLedgerViewSchema,
  TaskStrategyHeadSchema,
  TaskTextFileSchema,
  TaskParsedFileSchema,
} from '../../contracts/src/task-runtime.ts';
import { assertTrading, TradingError } from '../../domain/src/trading-error.ts';
import { inspectEvents } from '../../domain/src/files.ts';
import type { TaskStrategyRepository } from '../../domain/src/task-strategies.ts';
import type { TradingTaskDependencies } from '../../domain/src/trading-task-ports.ts';
import { createFileService } from './file-adapters.ts';
import type { FileLimits, FileStore } from './file-adapters.ts';

export interface TaskRecordStore extends FileStore {
  get(kind: string, id: string): unknown;
  transaction<T>(work: () => T): T;
}
const fail = (code: string, message: string, status?: number): TradingError =>
  new TradingError(code, message, status);
const identity = (actual: string, expected: string): void => {
  assertTrading(actual === expected, 'RECORD_IDENTITY', '持久记录身份与查询不一致。', 500);
};
export function createTaskStrategyAdapter(
  store: Pick<TaskRecordStore, 'get' | 'put' | 'transaction'>,
): ReturnType<typeof createTaskStrategies> {
  const repository: TaskStrategyRepository = {
    transaction: (work) => store.transaction(work),
    getHead(id) {
      const value = store.get('taskStrategyHead', id);
      if (value == null) return null;
      const row = TaskStrategyHeadSchema.parse(value);
      identity(row.id, id);
      identity(row.versionId, `${id}:v${row.version}`);
      return row;
    },
    getVersion(id) {
      const value = store.get('taskStrategyVersion', id);
      if (value == null) return null;
      const row = StrategyVersionSchema.parse(value);
      identity(row.id, id);
      identity(row.id, `${row.strategyId}:v${row.version}`);
      return row;
    },
    isArchived: (id) => store.get('taskStrategyArchive', id) != null,
    saveVersion(value) {
      const row = StrategyVersionSchema.parse(value);
      const { id, ...body } = row;
      return StrategyVersionSchema.parse(store.put('taskStrategyVersion', id, body, 0));
    },
    saveHead(value, expectedRevision) {
      const { id, ...body } = value;
      TaskStrategyHeadSchema.parse(store.put('taskStrategyHead', id, body, expectedRevision));
    },
  };
  return createTaskStrategies({ repository, createId: randomUUID });
}
export function createTaskLedgerReader(input: {
  view(): unknown;
  getBinding?: (symbol: string) => unknown;
}): NonNullable<TradingTaskDependencies['ledger']> {
  return {
    read() {
      const raw = input.view();
      const view = TaskLedgerViewSchema.parse(raw);
      const state =
        raw && typeof raw === 'object' && ('longOptionEvents' in raw || 'trades' in raw)
          ? LedgerStateSchema.parse(raw)
          : null;
      return {
        revision: view.revision,
        positions: view.rows
          .filter((row) => row.positionKnown)
          .map((row) => {
            const value = input.getBinding?.(row.symbol);
            const record =
              value == null
                ? null
                : { symbol: row.symbol, ...z.record(z.string(), z.unknown()).parse(value) };
            if (record) identity(z.string().parse(record.symbol), row.symbol);
            const binding =
              record === null ? null : ledgerAccountBindingForSymbol(row.symbol).parse(record);
            const confirmed =
              binding?.status === 'BOUND' &&
              binding.ledgerRevision === view.revision &&
              binding.currency !== null &&
              binding.accountId !== null &&
              (!state || !ledgerSourceAccountMismatch(state, row.symbol, binding.accountId)) &&
              (!state?.longOptionEvents?.some((entry) => entry.symbol === row.symbol) ||
                binding.currency === 'USD');
            return {
              symbol: row.symbol,
              shares: String(row.shares),
              nominalCost: String(row.nominalTotal),
              netPremium: String(row.netPremium),
              currency: confirmed && binding.currency !== null ? binding.currency : 'UNKNOWN',
              accountId: confirmed ? binding.accountId : null,
              accountScopeConfirmed: confirmed,
            };
          }),
      };
    },
  };
}
export function createTaskDocuments(
  store: FileStore,
  limits?: FileLimits,
): NonNullable<TradingTaskDependencies['documents']> {
  return {
    async read(id) {
      const value = store.require('file', id);
      const file = TaskTextFileSchema.safeParse(value);
      assertTrading(file.success, 'TEXT_REQUIRED', '此资料不是可读取的文本。');
      identity(file.data.id, id);
      return file.data;
    },
    inspectEvents(id) {
      const file = TaskParsedFileSchema.parse(store.require('file', id));
      identity(file.id, id);
      return safeDocument(inspectEvents(file.parsed, fail));
    },
    saveReport(input) {
      assertTrading(limits, 'FILES_DISABLED', '当前入口未启用文件保存。', 403);
      const file = createFileService({ store, limits, fail }).import({
        ...input,
        mimeType: 'text/markdown',
      });
      return { id: file.id, name: file.name };
    },
  };
}
