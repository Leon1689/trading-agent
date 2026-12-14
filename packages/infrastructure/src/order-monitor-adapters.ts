import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import { OrderMonitor } from '../../application/src/order-monitor.ts';
import { receiptFingerprintPayload } from '../../domain/src/order-monitor.ts';
import type {
  MonitorErrorFactory,
  MonitorSettings,
  MonitoredOrder,
  OrderReader,
  OrderReceipt,
  WatchData,
  WatchRecord,
  WatchRepository,
} from '../../domain/src/order-monitor.ts';

/** Narrow structural boundary around the existing JavaScript SQLite store. */
export interface MonitorStore {
  get(kind: string, id: string): unknown;
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, body: object, expectedRevision: number): unknown;
  append(event: object): void;
  transaction<T>(work: () => T): T;
  db: {
    prepare(sql: string): { all(...bindings: number[]): unknown[] };
  };
}

/** The bridge receives individual callbacks, never a TradeFlow or TradingService object. */
export interface LegacyOrderReader {
  require(id: string): unknown;
  ensureEnabled(): void;
  refresh(
    id: string,
    signal: AbortSignal,
    assertCurrent: () => void,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
}

export interface CreateOrderMonitorInput {
  store: MonitorStore;
  orders: LegacyOrderReader;
  settings: MonitorSettings;
  now(): number;
  createError: MonitorErrorFactory;
}

const receiptValue = z.union([z.string(), z.number().finite()]).nullable().optional();
const receiptSchema = z
  .object({
    orderId: receiptValue,
    status: z.string().nullable().optional(),
    filledQuantity: receiptValue,
    remainingQuantity: receiptValue,
    avgPrice: receiptValue,
    snapshot: z.boolean().nullable().optional(),
  })
  .passthrough();

const orderSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    fields: z
      .object({
        quantity: z.number().finite().optional(),
        assetClass: z.enum(['STOCK', 'OPTION']).optional(),
        accountId: z.string().min(1).max(160).optional(),
      })
      .passthrough(),
    receipt: receiptSchema.nullable().optional(),
    reconciliation: z.string().nullable().optional(),
  })
  .passthrough();

const watchSchema = z
  .object({
    id: z.string(),
    revision: z.number().int().positive(),
    enabled: z.boolean(),
    diagnostics: RunDiagnosticsSchema.optional(),
    intervalMs: z.number().finite(),
    nextRunAt: z.number().finite(),
    runId: z.string().nullable().optional(),
    leaseUntil: z.number().finite().optional(),
    failures: z.number().finite(),
    lastError: z.object({ code: z.string(), message: z.string() }).passthrough().nullable(),
    stoppedReason: z.string().nullable(),
    fingerprint: z.string(),
    lastCheckedAt: z.string().nullable(),
    updatedAt: z.string().optional(),
  })
  .passthrough();

const dueRowsSchema = z.array(z.object({ id: z.string() }).passthrough());

function parseOrder(value: unknown, fail: MonitorErrorFactory): MonitoredOrder {
  const result = orderSchema.safeParse(value);
  if (!result.success) {
    throw fail('MONITOR_RECORD_INVALID', '订单观察记录结构无效，请核对数据来源。', 500);
  }
  const order = result.data;
  // The database record is unchanged. Approval credentials and unrelated private fields
  // are deliberately omitted from this read-only capability's view.
  return {
    id: order.id,
    status: order.status,
    fields: {
      quantity: order.fields.quantity,
      ...(order.fields.assetClass ? { assetClass: order.fields.assetClass } : {}),
      ...(order.fields.accountId ? { accountId: order.fields.accountId } : {}),
    },
    receipt: order.receipt,
    reconciliation: order.reconciliation,
  };
}

function parseWatch(value: unknown, fail: MonitorErrorFactory): WatchRecord {
  const result = watchSchema.safeParse(value);
  if (!result.success) {
    throw fail('MONITOR_RECORD_INVALID', '订单跟踪记录结构无效，请核对持久数据。', 500);
  }
  // passthrough preserves metadata written by older versions. Missing lease fields
  // retain the old SQL COALESCE behavior rather than requiring a destructive migration.
  return {
    ...result.data,
    runId: result.data.runId ?? null,
    leaseUntil: result.data.leaseUntil ?? 0,
  };
}

export class SqliteOrderWatchRepository implements WatchRepository {
  private readonly store: MonitorStore;
  private readonly createError: MonitorErrorFactory;

  constructor(store: MonitorStore, createError: MonitorErrorFactory) {
    this.store = store;
    this.createError = createError;
  }

  get(id: string): WatchRecord | null {
    const row = this.store.get('tradeWatch', id);
    return row === null ? null : parseWatch(row, this.createError);
  }

  require(id: string): WatchRecord {
    return parseWatch(this.store.require('tradeWatch', id), this.createError);
  }

  list(limit: number): WatchRecord[] {
    return this.store.list('tradeWatch', { limit }).map((row) => parseWatch(row, this.createError));
  }

  save(id: string, data: WatchData, expectedRevision: number): WatchRecord {
    parseWatch({ ...data, id, revision: expectedRevision + 1 }, this.createError);
    return parseWatch(this.store.put('tradeWatch', id, data, expectedRevision), this.createError);
  }

  dueIds(now: number, limit: number): string[] {
    const rows = this.store.db
      .prepare(
        `
      SELECT id FROM records
      WHERE kind = 'tradeWatch'
        AND json_extract(body, '$.enabled') = 1
        AND json_extract(body, '$.nextRunAt') <= ?
        AND COALESCE(json_extract(body, '$.leaseUntil'), 0) <= ?
      ORDER BY json_extract(body, '$.nextRunAt'), id
      LIMIT ?
    `,
      )
      .all(now, now, limit);

    const result = dueRowsSchema.safeParse(rows);
    if (!result.success) {
      throw this.createError('MONITOR_RECORD_INVALID', '订单跟踪查询结果无效。', 500);
    }
    return result.data.map((row) => row.id);
  }

  transaction<T>(work: () => T): T {
    return this.store.transaction(work);
  }
}

export function receiptFingerprint(receipt: OrderReceipt | null | undefined): string {
  return createHash('sha256').update(receiptFingerprintPayload(receipt)).digest('hex');
}

/** Local composition: repository, notification and audit writes use the same SQLite transaction. */
export function createOrderMonitor(input: CreateOrderMonitorInput): OrderMonitor {
  const { store, orders, settings, now, createError } = input;
  const reader: OrderReader = {
    require: (id) => parseOrder(orders.require(id), createError),
    ensureEnabled: () => {
      orders.ensureEnabled();
    },
    refresh: async (id, signal, guard, diagnostics) =>
      parseOrder(
        await orders.refresh(
          id,
          signal,
          guard,
          diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
        ),
        createError,
      ),
  };

  return new OrderMonitor({
    orders: reader,
    watches: new SqliteOrderWatchRepository(store, createError),
    notifications: {
      publish: (notification) => {
        const { id, ...data } = notification;
        store.put('notification', id, data, 0);
      },
    },
    audit: {
      append: (event) => {
        store.append(event);
      },
    },
    now,
    createId: randomUUID,
    fingerprint: receiptFingerprint,
    createError,
    settings: { ...settings },
  });
}
