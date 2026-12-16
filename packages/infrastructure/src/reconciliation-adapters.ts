import { readExecutionObservation } from './execution-observation-reader.ts';
import { createExecutionResolutionRepository } from './execution-resolution-repository.ts';
import { ExecutionResolutionService } from '../../application/src/execution-resolutions.ts';
import type { ExecutionResolutionContext } from '../../application/src/execution-resolutions.ts';
import type { ExecutionObservationPorts } from '../../domain/src/execution-observations.ts';
import {
  ExecutionResolutionPrepareSchema,
  ExecutionResolutionApplySchema,
} from '../../contracts/src/execution-resolutions.ts';
import { ExecutionObservationSchema } from '../../contracts/src/execution-observations.ts';
import {
  LedgerStateSchema,
  LedgerOpeningCoverageSchema,
} from '../../contracts/src/options-ledger.ts';
import { ledgerAccountBindingForSymbol } from '../../contracts/src/ledger-bindings.ts';
import { StatementObservationSchema } from '../../contracts/src/statement-observation.ts';
import { validStatementObservation } from '../../domain/src/statement-identity.ts';
import type { ReconciliationPorts } from '../../domain/src/reconciliation.ts';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ReconciliationService } from '../../application/src/reconciliation.ts';
import {
  ReconciliationReportSchema,
  reconciliationCreateSchema,
  reconciliationIdSchema,
  reconciliationReviewSchema,
} from '../../contracts/src/reconciliation.ts';
import type {
  LedgerComparisonView,
  ReconciliationErrorFactory,
  ReconciliationOrder,
  ReconciliationReport,
  ReconciliationReportBody,
  ReconciliationSnapshot,
} from '../../domain/src/reconciliation.ts';

export interface ReconciliationStore {
  get(kind: string, id: string): unknown;
  transaction<T>(work: () => T): T;
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, value: object, revision: number): unknown;
  db: { prepare(sql: string): { all(accountId: string): unknown[] } };
}
const scalar = z.union([z.string(), z.number().finite()]).nullable().optional();
const optionalText = z.string().nullable().optional();
const ledgerSchema = z.object({
  revision: z.number().int().nonnegative(),
  longOptionEvents: LedgerStateSchema.shape.longOptionEvents,
  trades: LedgerStateSchema.shape.trades.optional(),
  positions: z.record(
    z.string(),
    z.object({
      shares: z.union([z.string(), z.number().finite()]).nullable(),
      openingNetCents: z.number().int().optional(),
      openingCoverage: LedgerOpeningCoverageSchema.optional(),
    }),
  ),
});
const snapshotSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  immutable: z.boolean(),
  accountId: z.string(),
  mode: z.string().optional(),
  source: optionalText,
  asOf: optionalText,
  receivedAt: optionalText,
  missing: z.array(z.string()).optional(),
  inputAuthority: z.string().optional(),
  data: z.object({
    accountId: z.string(),
    cash: z
      .array(
        z.object({
          currency: optionalText,
          cash: scalar,
          settledCash: scalar,
          accountId: optionalText,
          asOf: optionalText,
          semantic: optionalText,
        }),
      )
      .max(1000)
      .nullable()
      .optional(),
    positions: z
      .array(
        z.object({
          instrumentId: optionalText,
          accountId: optionalText,
          symbol: optionalText,
          currency: optionalText,
          assetClass: optionalText,
          quantity: scalar,
        }),
      )
      .max(10_000),
    orders: z
      .array(
        z.object({
          account: optionalText,
          acct: optionalText,
          accountId: optionalText,
          orderId: scalar,
          clientOrderId: optionalText,
          order_ref: optionalText,
          instrumentId: scalar,
          conid: scalar,
          quantity: scalar,
          totalSize: scalar,
          filledQuantity: scalar,
          remainingQuantity: scalar,
          side: optionalText,
          currency: optionalText,
          status: optionalText,
        }),
      )
      .max(10000)
      .nullable()
      .optional(),
    executions: z
      .array(
        z.object({
          executionId: scalar,
          accountId: optionalText,
          orderRef: optionalText,
          instrumentId: optionalText,
          side: optionalText,
          quantity: scalar,
          price: scalar,
          commission: scalar,
          netAmount: scalar,
          currency: optionalText,
          asOf: optionalText,
        }),
      )
      .max(10_000)
      .nullable()
      .default(null),
    coverage: z
      .object({
        positionsComplete: z.boolean().optional(),
        ordersComplete: z.boolean().optional(),
        accountAtomic: z.boolean().optional(),
        executionsComplete: z.boolean().optional(),
      })
      .optional(),
  }),
});
const orderSchema = z.object({
  id: z.string(),
  revision: z.number().int().positive(),
  status: z.string(),
  fields: z.object({
    accountId: z.string().optional(),
    symbol: z.string().optional(),
    conid: scalar,
    currency: z.string().optional(),
    side: z.string().optional(),
    quantity: scalar,
  }),
  clientOrderId: z.string().optional(),
  brokerOrderId: scalar,
  receipt: z
    .object({
      filledQuantity: scalar,
      remainingQuantity: scalar,
      orderId: scalar,
      status: optionalText,
    })
    .nullable()
    .optional(),
});

/** All SQL and unknown legacy data are contained in adapters; application sees no write-ledger port. */
export function createReconciliationService(input: {
  store: ReconciliationStore;
  readLedger(): unknown;
  now(): number;
  listLimit: number;
  createError: ReconciliationErrorFactory;
}): Readonly<ReconciliationAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const result = schema.safeParse(value);
    if (!result.success)
      throw input.createError(code, '对账输入或源记录结构无效；请核对固定快照。');
    return result.data;
  };
  const report = (value: unknown): ReconciliationReport =>
    parse(ReconciliationReportSchema, value, 'REPORT_INVALID');
  const orders = (accountId: string): ReconciliationOrder[] => {
    // Scan account history independently of UI pagination. One sentinel row detects overflow.
    const rows = input.store.db
      .prepare(
        `
      SELECT id FROM records
      WHERE kind='tradeIntent' AND json_extract(body,'$.fields.accountId')=?
      ORDER BY id LIMIT 10001
    `,
      )
      .all(accountId);
    const ids = parse(z.array(z.object({ id: z.string() })), rows, 'ORDER_RECORD_INVALID');
    return ids.map(({ id }) => {
      const order = parse(
        orderSchema,
        input.store.require('tradeIntent', id),
        'ORDER_RECORD_INVALID',
      );
      if (order.id !== id || order.fields.accountId !== accountId)
        throw input.createError('ORDER_RECORD_INVALID', '订单标识或所属账户不一致。', 409);
      return order;
    });
  };
  const fingerprint = (value: unknown): string =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const observations: ExecutionObservationPorts = {
    get: (key) => readExecutionObservation(input.store, key, input.createError),
    save: (value, revision) => {
      const entry = parse(ExecutionObservationSchema, value, 'EXECUTION_OBSERVATION_INVALID');
      input.store.put('executionObservation', value.key, entry, revision);
      return { ...entry, revision: revision + 1 };
    },
    fingerprint,
    fail: input.createError,
  };
  const resolutions = createExecutionResolutionRepository(input.store, input.createError);
  const statements: ReconciliationPorts['statements'] = {
    get(key) {
      const raw = input.store.get('statementObservation', key);
      if (raw == null) return null;
      const envelope = parse(
        StatementObservationSchema.extend({ id: z.string() }).strip(),
        raw,
        'STATEMENT_CORRUPT',
      );
      const { id, ...value } = envelope;
      if (id !== key || value.key !== key || !validStatementObservation(value, fingerprint))
        throw input.createError(
          'STATEMENT_CORRUPT',
          '现金流水身份或历史版本不一致，请保留记录。',
          409,
        );
      return value;
    },
    save(value, revision) {
      const entry = parse(StatementObservationSchema, value, 'STATEMENT_INVALID');
      if (entry.revision !== revision + 1 || !validStatementObservation(entry, fingerprint))
        throw input.createError('STATEMENT_INVALID', '现金登记内容与标识不一致。', 409);
      input.store.put('statementObservation', entry.key, entry, revision);
      return entry;
    },
  };
  const service = new ReconciliationService({
    statements,
    binding(symbol) {
      const value = input.store.get('ledgerAccountBinding', symbol);
      if (value == null) return null;
      if (typeof value !== 'object' || Array.isArray(value))
        throw input.createError('BINDING_INVALID', '账本绑定记录无效。', 409);
      return parse(ledgerAccountBindingForSymbol(symbol), { symbol, ...value }, 'BINDING_INVALID');
    },
    notifyDifferences(key, reportId, count, createdAt) {
      const id = 'reconciliation-' + key;
      if (input.store.get('notification', id)) return;
      input.store.put(
        'notification',
        id,
        {
          kind: 'RECONCILIATION_CONFLICT',
          reportId,
          title: '固定快照对账有差异',
          message: count + ' 条差异需要核对，请查看对账报告中的原始版本。账本和订单均未更改。',
          requiredScopes: ['broker', 'ledger'],
          read: false,
          createdAt,
        },
        0,
      );
    },
    transaction: (work) => input.store.transaction(work),
    observations,
    resolutions,
    notifyConflict: (reportId, count, createdAt) => {
      input.store.put(
        'notification',
        randomUUID(),
        {
          kind: 'RECONCILIATION_CONFLICT',
          reportId,
          title: '跨快照成交记录有冲突',
          message: `${count}个稳定键出现新内容；请在账户对账报告中核对所有原版本。未改账、未下单。`,
          requiredScopes: ['broker', 'ledger'],
          read: false,
          createdAt,
        },
        0,
      );
    },
    snapshots: {
      require: (id) => {
        const snapshot: ReconciliationSnapshot = parse(
          snapshotSchema,
          input.store.require('snapshot', id),
          'SNAPSHOT_INVALID',
        );
        if (snapshot.id !== id)
          throw input.createError('SNAPSHOT_INVALID', '固定快照身份不一致。', 409);
        return snapshot;
      },
    },
    ledger: {
      read: () => {
        const ledger: LedgerComparisonView = parse(
          ledgerSchema,
          input.readLedger(),
          'LEDGER_RECORD_INVALID',
        );
        return ledger;
      },
    },
    orders: { listAccount: orders },
    reports: {
      require: (id) => {
        const result = report(input.store.require('reconciliation', id));
        if (result.id !== id)
          throw input.createError('REPORT_INVALID', '对账报告编号不一致。', 409);
        return result;
      },
      list: (limit) => input.store.list('reconciliation', { limit }).map(report),
      save: (id: string, value: ReconciliationReportBody, revision: number) => {
        if (
          value.executionObservations &&
          Buffer.byteLength(JSON.stringify(value.executionObservations), 'utf8') > 2 * 1024 * 1024
        )
          throw input.createError(
            'EXECUTION_OBSERVATION_LIMIT',
            '成交证据超过2 MiB，请分批核对；本次登记全部回滚。',
          );
        if (Buffer.byteLength(JSON.stringify(value), 'utf8') > 8 * 1024 * 1024)
          throw input.createError(
            'RECONCILIATION_LIMIT',
            '报告超过 8 MiB，请分批核对，登记已回滚。',
          );
        report({ ...value, id, revision: revision + 1 });
        return report(input.store.put('reconciliation', id, value, revision));
      },
    },
    now: input.now,
    newId: randomUUID,
    fingerprint,
    fail: input.createError,
    listLimit: input.listLimit,
  });
  const resolutionService = new ExecutionResolutionService({
    records: resolutions,
    observation: (key) => observations.get(key) ?? statements.get(key),
    report: (id) => service.get(id),
    now: input.now,
    newId: randomUUID,
    fingerprint,
  });
  return Object.freeze({
    humanResolution: {
      prepare: (value: unknown, context: ExecutionResolutionContext) =>
        resolutionService.prepare(
          parse(ExecutionResolutionPrepareSchema, value, 'INVALID_INPUT'),
          context,
        ),
      apply: (value: unknown, context: ExecutionResolutionContext) =>
        resolutionService.apply(
          parse(ExecutionResolutionApplySchema, value, 'INVALID_INPUT'),
          context,
        ),
    },
    create: (value: unknown) =>
      service.create(parse(reconciliationCreateSchema, value, 'INVALID_INPUT')),
    get: (id: unknown) => service.get(parse(reconciliationIdSchema, id, 'INVALID_INPUT')),
    list: () => service.list(),
    review: (value: unknown) =>
      service.review(parse(reconciliationReviewSchema, value, 'INVALID_INPUT')),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface ReconciliationAdapter {
  humanResolution: {
    prepare(
      value: unknown,
      context: ExecutionResolutionContext,
    ): ReturnType<ExecutionResolutionService['prepare']>;
    apply(
      value: unknown,
      context: ExecutionResolutionContext,
    ): ReturnType<ExecutionResolutionService['apply']>;
  };

  create(value: unknown): ReturnType<ReconciliationService['create']>;
  get(id: unknown): ReturnType<ReconciliationService['get']>;
  list(): ReturnType<ReconciliationService['list']>;
  review(value: unknown): ReturnType<ReconciliationService['review']>;
}
