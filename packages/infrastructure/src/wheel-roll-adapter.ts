import { readExecutionObservation } from './execution-observation-reader.ts';
import { createExecutionResolutionRepository } from './execution-resolution-repository.ts';
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { WheelRollService } from '../../application/src/wheel-roll.ts';
import type { WheelRollPorts } from '../../application/src/wheel-roll.ts';
import { WheelRollRecordSchema } from '../../contracts/src/wheel-roll.ts';
import { WheelRollCashSnapshotSchema } from '../../contracts/src/wheel-roll-cash.ts';
import type { WheelRollRecord } from '../../contracts/src/wheel-roll.ts';
import { OrderRecordSchema } from '../../contracts/src/orders.ts';
import { TaskLedgerViewSchema } from '../../contracts/src/task-runtime.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

interface RollStore {
  db: DatabaseSync;
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  append(event: object): unknown;
}
export function createWheelRollAdapter(input: {
  store: RollStore;
  readLedger(): unknown;
  now(): number;
  allowedAccountIds(): readonly string[];
  paperEnabled(): boolean;
}): WheelRollService {
  const hash = (value: object): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  function parse<T>(schema: z.ZodType<T>, value: unknown): T {
    const result = schema.safeParse(value);
    if (!result.success)
      throw new TradingError(
        'ROLL_RECORD_INVALID',
        '滚动跟踪来源格式无效，请保留记录并核对。',
        500,
      );
    return result.data;
  }
  function record(value: unknown): WheelRollRecord {
    const row = parse(WheelRollRecordSchema, value);
    if (
      row.reviewedHash !== hash(row.reviewed) ||
      row.closeOrderId !== row.reviewed.close.id ||
      row.openOrderId !== row.reviewed.open.id ||
      row.accountId !== row.originalClose.accountId ||
      row.accountId !== row.originalOpen.accountId ||
      row.accountId !== row.reviewed.close.fields.accountId ||
      row.accountId !== row.reviewed.open.fields.accountId ||
      row.symbol !== row.originalClose.symbol ||
      row.symbol !== row.originalOpen.symbol ||
      row.id !== `roll_${hash({ close: row.closeOrderId, open: row.openOrderId })}`
    )
      throw new TradingError('ROLL_RECORD_INVALID', '滚动跟踪的身份或观测指纹不匹配。', 500);
    return row;
  }
  const ports: WheelRollPorts = {
    snapshot: (id) => parse(WheelRollCashSnapshotSchema, input.store.require('snapshot', id)),
    executionHistory: (snapshot, orders) => {
      const ids = [
        ...new Set(
          (snapshot.data.executions ?? []).flatMap((row) =>
            row.executionId ? [row.executionId] : [],
          ),
        ),
      ];
      const refs = orders.flatMap((order) =>
        [order.clientOrderId, order.brokerOrderId].filter(Boolean),
      );
      const rows = z.array(z.object({ id: z.string() })).parse(
        input.store.db
          .prepare(
            `
        SELECT id FROM records WHERE kind='executionObservation'
        AND json_extract(body,'$.identity.accountId')=?
        AND json_extract(body,'$.identity.source')=?
        AND json_extract(body,'$.identity.sourceMode')=?
        AND json_extract(body,'$.identity.inputAuthority')=?
        AND (json_extract(body,'$.identity.executionId') IN (SELECT value FROM json_each(?))
          OR EXISTS (SELECT 1 FROM json_each(json_extract(body,'$.variants')) AS variant
            WHERE json_extract(variant.value,'$.facts.orderRef') IN (SELECT value FROM json_each(?))))
        ORDER BY id LIMIT 1001
      `,
          )
          .all(
            snapshot.accountId,
            snapshot.source,
            snapshot.mode,
            snapshot.inputAuthority,
            JSON.stringify(ids),
            JSON.stringify(refs),
          ),
      );
      if (rows.length > 1000)
        throw new TradingError('ROLL_HISTORY_LIMIT', '同源成交历史超过核对上限，未截断计算。', 409);
      const fail = (code: string, message: string, status = 409): Error =>
        new TradingError(code, message, status);
      const resolutions = createExecutionResolutionRepository(input.store, fail);
      let references = 0;
      let bytes = 0;
      return rows.map((row) => {
        const observation = readExecutionObservation(input.store, row.id, fail);
        if (!observation)
          throw new TradingError('EXECUTION_OBSERVATION_CORRUPT', '成交历史记录已缺失。', 409);
        references += observation.variants.reduce(
          (total, variant) => total + variant.references.length,
          0,
        );
        bytes += Buffer.byteLength(JSON.stringify(observation), 'utf8');
        if (references > 2000 || bytes > 2 * 1024 * 1024)
          throw new TradingError(
            'ROLL_HISTORY_LIMIT',
            '同源成交历史超过核对上限，未截断计算。',
            409,
          );
        const resolution = resolutions.current(row.id);
        return {
          ...observation,
          status: observation.variants.length > 1 ? ('CONFLICT' as const) : ('REPEAT' as const),
          ...(resolution ? { resolution } : {}),
        };
      });
    },
    order: (id) => parse(OrderRecordSchema, input.store.require('tradeIntent', id)),
    get: (id) => {
      const value = input.store.get('wheelRoll', id);
      return value == null ? null : record(value);
    },
    list: (accountId) => {
      const rows = z
        .array(z.object({ id: z.string() }))
        .parse(
          input.store.db
            .prepare(
              "SELECT id FROM records WHERE kind='wheelRoll' AND json_extract(body,'$.accountId')=? ORDER BY id LIMIT 501",
            )
            .all(accountId),
        );
      if (rows.length > 500)
        throw new TradingError('ROLL_LIMIT', '滚动跟踪超过读取上限，未截断核对。', 409);
      return rows.map((row) => record(input.store.require('wheelRoll', row.id)));
    },
    save: (row, revision) => record(input.store.put('wheelRoll', row.id, row, revision)),
    ledger: (symbol) => {
      const ledger = parse(TaskLedgerViewSchema, input.readLedger());
      const rawBinding = input.store.get('ledgerAccountBinding', symbol);
      const binding =
        rawBinding == null ? null : parse(ledgerAccountBindingForSymbol(symbol), rawBinding);
      return { revision: ledger.revision, hash: hash({ ledger, binding }) };
    },
    hash,
    transaction: (work) => input.store.transaction(work),
    audit: (event) => {
      input.store.append(event);
    },
    now: input.now,
    allowedAccountIds: input.allowedAccountIds,
    paperEnabled: input.paperEnabled,
    fail: (code, message, status) => new TradingError(code, message, status),
  };
  return new WheelRollService(ports);
}
