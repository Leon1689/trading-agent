import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { BookBindingSchema } from '../../contracts/src/public-alerts.ts';
import type { PublicAlertOperation } from '../../domain/src/public-alerts.ts';
import { AlertService } from '../../application/src/alerts.ts';
import { alertIdSchema, alertInputSchema, alertUpdateSchema } from '../../contracts/src/alerts.ts';
import type { AlertDependencies, AlertRecord, AlertSourceData } from '../../domain/src/alerts.ts';
import { RunDiagnosticsSchema } from '../../contracts/src/run-diagnostics.ts';
import { DiagnosticIdSchema } from '../../contracts/src/task-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';

export interface AlertStore {
  require(kind: string, id: string): unknown;
  list(kind: string, options: { limit: number }): unknown[];
  put(kind: string, id: string, body: object, revision: number): unknown;
  dueAlerts(now: number, limit: number): unknown[];
  transaction<T>(work: () => T): T;
  append(value: object): unknown;
}
const recordSchema = alertInputSchema
  .safeExtend({
    id: z.string(),
    revision: z.number().int().positive(),
    enabled: z.boolean(),
    nextRunAt: z.number().finite(),
    previousMatched: z.boolean(),
    lastCheckedAt: z.string().nullable(),
    lastValue: z.number().finite().optional(),
    lastExactValue: z
      .string()
      .regex(/^(?:0|[1-9]\d{0,17})(?:\.\d{1,28})?$/)
      .optional(),
    bookBinding: BookBindingSchema.optional(),
    lastTradingDay: z.iso.date().optional(),
    lastRosterDay: z.iso.date().optional(),
    lastWindowFrom: z.iso.datetime().optional(),
    lastPageSize: z.number().int().min(0).max(500).optional(),
    lastSourceAsOf: z
      .string()
      .refine((value) => Number.isFinite(Date.parse(value)))
      .optional(),
    lastEventKeys: z.array(z.string().max(2048)).max(10000).optional(),
    lastSourceReceivedAt: z.string().datetime({ offset: true }).optional(),
    lastError: z.object({ code: z.string(), message: z.string() }).nullable(),
    diagnostics: RunDiagnosticsSchema.optional(),
  })
  .passthrough()
  .refine((r) => {
    const target = r.publicTarget;
    if (!target) return true;
    if (
      target.kind === 'EVENTS' &&
      (!r.lastEventKeys || new Set(r.lastEventKeys).size !== r.lastEventKeys.length)
    )
      return false;
    if (r.lastCheckedAt === null)
      return (
        !r.previousMatched &&
        r.lastValue === undefined &&
        r.lastExactValue === undefined &&
        !r.bookBinding &&
        !r.lastSourceReceivedAt &&
        !r.lastTradingDay &&
        !r.lastSourceAsOf
      );
    if (
      !z.iso.datetime().safeParse(r.lastCheckedAt).success ||
      !r.lastSourceReceivedAt ||
      r.lastExactValue === undefined ||
      Number(r.lastExactValue) !== r.lastValue ||
      Date.parse(r.lastSourceReceivedAt) > Date.parse(r.lastCheckedAt)
    )
      return false;
    if (target.kind === 'TWSE_CLOSE')
      return (
        !!r.lastTradingDay &&
        !!r.lastRosterDay &&
        !r.lastSourceAsOf &&
        !r.bookBinding &&
        r.lastValue > 0
      );
    if (target.kind === 'EVENTS')
      return (
        !!r.lastWindowFrom &&
        r.lastPageSize !== undefined &&
        Number.isInteger(r.lastValue) &&
        r.lastValue <= r.lastPageSize &&
        !r.bookBinding &&
        !r.lastSourceAsOf
      );
    return (
      !!r.bookBinding &&
      !!r.lastSourceAsOf &&
      z.iso.datetime({ offset: true }).safeParse(r.lastSourceAsOf).success &&
      Date.parse(r.lastSourceAsOf) <= Date.parse(r.lastSourceReceivedAt) &&
      r.lastValue <= 1
    );
  });
const sourceSchema = z
  .object({
    source: z.string().optional(),
    asOf: z.string().nullable().optional(),
    receivedAt: z.string().datetime({ offset: true }).nullable().optional(),
    mode: z.string().optional(),
  })
  .passthrough();

export function createAlertService(input: {
  store: AlertStore;
  active: AlertDependencies['active'];
  settings: AlertDependencies['settings'];
  publicRead?(
    operation: PublicAlertOperation,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
  stockQuote(
    args: Record<string, unknown>,
    signal?: AbortSignal,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
  marketNews?(
    args: Record<string, unknown>,
    signal?: AbortSignal,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
  predictionDetail(
    args: Record<string, unknown>,
    signal?: AbortSignal,
    diagnostics?: RunDiagnostics,
  ): Promise<unknown>;
  now(): number;
  fail: AlertDependencies['fail'];
  failure: AlertDependencies['failure'];
}): Readonly<AlertAdapter> {
  const parse = <T>(schema: z.ZodType<T>, value: unknown, code: string): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw input.fail(code, '提醒参数、持久记录或数据源格式无效。');
    return parsed.data;
  };
  const record = (value: unknown): AlertRecord =>
    parse(recordSchema, value, 'ALERT_RECORD_INVALID');
  const source = (value: unknown): AlertSourceData =>
    parse(sourceSchema, value, 'ALERT_SOURCE_INVALID');
  const readNews = input.marketNews;
  const readPublic = input.publicRead;
  const service = new AlertService({
    records: {
      require: (id) => record(input.store.require('alert', id)),
      save: (id, value, revision) => record(input.store.put('alert', id, value, revision)),
      list: (limit) => input.store.list('alert', { limit }).map(record),
      due: (now, limit) => input.store.dueAlerts(now, limit).map(record),
      transaction: (work) => input.store.transaction(work),
    },
    sources: {
      ...(readPublic
        ? {
            publicRead: async (
              operation: PublicAlertOperation,
              args: Record<string, unknown>,
              signal?: AbortSignal,
              diagnostics?: RunDiagnostics,
            ) =>
              source(
                await readPublic(
                  operation,
                  args,
                  signal,
                  diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
                ),
              ),
          }
        : {}),
      ...(readNews
        ? {
            marketNews: async (
              args: Record<string, unknown>,
              signal?: AbortSignal,
              diagnostics?: RunDiagnostics,
            ) =>
              source(
                await readNews(
                  args,
                  signal,
                  diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
                ),
              ),
          }
        : {}),
      stockQuote: async (args, signal, diagnostics) =>
        source(
          await input.stockQuote(
            args,
            signal,
            diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
          ),
        ),
      predictionDetail: async (args, signal, diagnostics) =>
        source(
          await input.predictionDetail(
            args,
            signal,
            diagnostics ? RunDiagnosticsSchema.parse(diagnostics) : undefined,
          ),
        ),
    },
    notifications: {
      save: (value) =>
        parse(
          z.record(z.string(), z.unknown()),
          input.store.put('notification', randomUUID(), value, 0),
          'NOTIFICATION_RECORD_INVALID',
        ),
    },
    audit: ({ alertId, diagnostics, status, code }) => {
      const parsed = RunDiagnosticsSchema.parse(diagnostics);
      input.store.append({
        operation: 'alert.run',
        alertId,
        ...parsed,
        status,
        ...(code ? { code } : {}),
      });
    },
    active: input.active,
    settings: input.settings,
    now: input.now,
    newId: randomUUID,
    fail: input.fail,
    failure: input.failure,
  });
  return Object.freeze({
    create: (args: unknown) => service.create(parse(alertInputSchema, args, 'INVALID_ALERT')),
    list: () => service.list(),
    update: (args: unknown) => service.update(parse(alertUpdateSchema, args, 'INVALID_ALERT')),
    evaluate: (id: unknown, signal?: AbortSignal, traceId?: string) =>
      service.evaluate(
        parse(alertIdSchema, id, 'INVALID_ALERT'),
        signal,
        DiagnosticIdSchema.optional().parse(traceId),
      ),
    tick: (signal?: AbortSignal) => service.tick(signal),
  });
}

/** Validated adapter inputs; output types stay owned by the application service. */
export interface AlertAdapter {
  create(args: unknown): ReturnType<AlertService['create']>;
  list(): ReturnType<AlertService['list']>;
  update(args: unknown): ReturnType<AlertService['update']>;
  evaluate(
    id: unknown,
    signal?: AbortSignal,
    traceId?: string,
  ): ReturnType<AlertService['evaluate']>;
  tick(signal?: AbortSignal): ReturnType<AlertService['tick']>;
}
