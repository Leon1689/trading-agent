import { createConversions } from './paper-conversion-adapter.ts';
import type { PaperConversionGateway } from './ibkr-conversion.ts';
import type { ConversionLimit } from '../../contracts/src/conversion-policy.ts';
import { createAmendments } from './paper-amendment-adapter.ts';
import { createAllocationFunding } from './allocation-funding-adapter.ts';
import { createCollateralSource } from './wheel-collateral-adapter.ts';
import type { HttpRequestDiagnostics } from '../../contracts/src/http-diagnostics.ts';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RequestCorrelationSchema } from '../../contracts/src/run-diagnostics.ts';
import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import type { ProtectionSource } from './execution-protection-adapter.ts';
import { createExecutionBudgets } from './execution-budget-adapters.ts';
import type { DatabaseSync } from 'node:sqlite';
import { createEventRepository } from './event-repository.ts';
import type { EventRepository } from '../../domain/src/events.ts';
import { orderState } from '../../domain/src/order-state.ts';
import { OrderApplication } from '../../application/src/orders.ts';
import {
  OrderRecordSchema,
  OrderReceiptSchema,
  MissingOrderObservationSchema,
} from '../../contracts/src/orders.ts';
import type {
  OrderBody,
  OrderDependencies,
  OrderFields,
  OrderGateway,
  OrderRecord,
  OrderRepository,
} from '../../domain/src/order-state.ts';

export interface OrderStoreBoundary {
  requestDiagnostics?(): HttpRequestDiagnostics | null;
  operationCorrelation?(): RequestCorrelation | null;
  require(kind: string, id: string): unknown;
  put(kind: string, id: string, body: object, revision: number): unknown;
  transaction<T>(work: () => T): T;
  db: DatabaseSync;
  append(value: object): unknown;
}
export interface LegacyOrderGateway {
  conversion?: PaperConversionGateway;
  inspectAmendment?(terms: unknown, signal?: AbortSignal): Promise<unknown>;
  estimateAmendment?(terms: unknown, previewId: string, signal?: AbortSignal): Promise<unknown>;
  modifyPrice?(terms: unknown, signal?: AbortSignal, guard?: () => void): Promise<unknown>;
  preview?(fields: OrderFields, clientOrderId: string, signal?: AbortSignal): Promise<unknown>;
  session?(accountId: string, signal?: AbortSignal): Promise<unknown>;
  positionEffect?(fields: OrderFields, signal?: AbortSignal): Promise<unknown>;
  submit?(fields: OrderFields, clientOrderId: string, signal?: AbortSignal): Promise<unknown>;
  cancel?(accountId: string, brokerOrderId: string, signal?: AbortSignal): Promise<unknown>;
  reply?(
    replyId: string,
    accept: boolean,
    signal?: AbortSignal,
    guard?: () => void,
  ): Promise<unknown>;
  find?(
    fields: OrderFields,
    clientOrderId: string,
    brokerOrderId: string | undefined,
    signal?: AbortSignal,
  ): Promise<unknown>;
}
export interface CreateOrdersInput {
  store: OrderStoreBoundary;
  gateway: LegacyOrderGateway;
  readAccounts?: () => readonly string[];
  guardBrokerRead?: <T>(
    signal: AbortSignal,
    work: (active: AbortSignal) => Promise<T>,
  ) => Promise<T>;
  fixtureSnapshot?: boolean;
  requireAccountSnapshot?: boolean;
  config: {
    providers?: {
      mode: string;
      ibkr?: { accountIds?: readonly string[]; baseUrl?: string } | null;
    };
    execution: {
      mode: string;
      ibkr?: {
        accountIds?: readonly string[];
        baseUrl?: string;
        environment?: string;
        amendmentAccountIds?: readonly string[];
        conversionLimits?: readonly ConversionLimit[];
      } | null;
    };
    limits: { orderPreviewTtlMs: number };
  };
  now(): number;
  analyzeWheel(input: Record<string, unknown>): Record<string, unknown>;
  createError: OrderDependencies['createError'];
}

const idsSchema = z.array(z.object({ id: z.string() }).passthrough());
const previewSchema = z.record(z.string(), z.unknown());

/** Only validated order records and fixed queries cross the SQL boundary. */
export class SqliteOrderRepository implements OrderRepository {
  private readonly store: OrderStoreBoundary;
  private readonly fail: OrderDependencies['createError'];
  private readonly events: EventRepository;
  constructor(
    store: OrderStoreBoundary,
    fail: OrderDependencies['createError'],
    events?: EventRepository,
  ) {
    this.store = store;
    this.fail = fail;
    this.events = events ?? createEventRepository({ database: store.db });
  }
  private record(value: unknown): OrderRecord {
    const parsed = OrderRecordSchema.safeParse(value);
    if (!parsed.success)
      throw this.fail('ORDER_RECORD_INVALID', '持久订单记录结构无效；未修补或覆盖未知数据。', 500);
    const row = parsed.data;
    if (
      row.lastEdit &&
      (row.lastEdit.fromRevision >= row.revision ||
        Object.keys({ ...row.fields, ...row.lastEdit.after }).some(
          (key) => Reflect.get(row.fields, key) !== Reflect.get(row.lastEdit!.after, key),
        ))
    )
      throw this.fail('ORDER_RECORD_INVALID', '草案差异版本或字段与当前订单不一致。', 500);
    return row;
  }
  require(id: string): OrderRecord {
    return this.record(this.store.require('tradeIntent', id));
  }
  accountOrders(accountId: string): OrderRecord[] {
    const rows = idsSchema.parse(
      this.store.db
        .prepare(
          "SELECT id FROM records WHERE kind='tradeIntent' AND json_extract(body,'$.fields.accountId')=? ORDER BY id LIMIT 20001",
        )
        .all(accountId),
    );
    if (rows.length > 20000)
      throw this.fail('ACCOUNT_RESOURCE_LIMIT', '账户订单超出核对上限，不能截断后提交。', 409);
    return rows.map(({ id }) => this.require(id));
  }
  save(
    id: string,
    body: OrderBody,
    revision: number,
    correlation?: RequestCorrelation,
    reason?: 'RELEASE_REVIEW',
  ): OrderRecord {
    const explicit = RequestCorrelationSchema.parse(correlation ?? {});
    const request = this.store.requestDiagnostics?.();
    const operation = this.store.operationCorrelation?.();
    const fallback = operation ?? request?.diagnostics;
    const diagnostics = RequestCorrelationSchema.parse({
      traceId: explicit.traceId ?? fallback?.traceId,
      taskId:
        explicit.taskId ??
        (explicit.traceId === undefined || explicit.traceId === fallback?.traceId
          ? fallback?.taskId
          : undefined),
    });
    this.record({ ...body, id, revision: revision + 1 });
    return this.events.transaction(() => {
      const previous = revision > 0 ? this.require(id) : null;
      const saved = this.record(this.store.put('tradeIntent', id, body, revision));
      const state = orderState(saved);
      const event = {
        taskId: diagnostics.taskId ?? null,
        chatId: saved.chatId ?? null,
        entityId: saved.id,
        entityVersion: saved.revision,
        correlationId: saved.clientOrderId,
        causationId: null,
        payload: {
          ...(diagnostics.traceId ? { traceId: diagnostics.traceId } : {}),
          ...(request
            ? {
                requestTraceId: request.diagnostics.traceId,
                requestTaskId: request.diagnostics.taskId,
              }
            : {}),
          draftId: saved.id,
          revision: saved.revision,
          state: state.kind,
          accountId: saved.fields.accountId ?? null,
          environment: 'IBKR_PAPER',
          action: saved.pendingAction ?? null,
          brokerOrderId: saved.brokerOrderId ?? null,
          requiresRefresh: true,
        },
        requiredScopes: ['trade'],
      };
      this.events.append({ ...event, type: 'order.state.changed' });
      if (reason === 'RELEASE_REVIEW') {
        if (
          !previous?.approval ||
          saved.approval ||
          previous.status !== saved.status ||
          previous.previewHash !== saved.previewHash
        )
          throw this.fail('INVALID_REVIEW_RELEASE', '退出确认不能改变订单。', 409);
        this.events.append({
          ...event,
          type: 'order.review.released',
          payload: { ...event.payload, action: previous.approval.action },
        });
      }
      if (state.kind === 'SUBMITTING' && previous?.approval && !saved.approval)
        this.events.append({ ...event, type: 'order.approval.consumed' });
      if (
        state.kind === 'AWAITING_BROKER_REPLY' &&
        (previous?.replyId !== saved.replyId || previous?.status !== saved.status)
      )
        this.events.append({ ...event, type: 'order.warning.received' });
      return saved;
    });
  }
  listIds(chatId?: string): string[] {
    return idsSchema
      .parse(
        this.store.db
          .prepare(
            "SELECT id FROM records WHERE kind='tradeIntent' AND (? IS NULL OR json_extract(body,'$.chatId')=?) ORDER BY updated_at DESC LIMIT 200",
          )
          .all(chatId ?? null, chatId ?? null),
      )
      .map((row) => row.id);
  }
  pendingExcept(id: string): string[] {
    return idsSchema
      .parse(
        this.store.db
          .prepare(
            `WITH fx AS (
             SELECT json_extract(body,'$.accountId') AS account, MAX(id) AS lastId, COUNT(*) AS total
             FROM records WHERE kind='paperConversionEvent' GROUP BY account
            )
            SELECT id FROM records WHERE kind='tradeIntent' AND
             (json_extract(body,'$.status') IN ('SUBMITTING','UNKNOWN','AWAITING_BROKER_REPLY')
               OR json_extract(body,'$.amendment.stage') IN ('SUBMITTING','UNKNOWN','ACKNOWLEDGED','AWAITING_REPLY')) AND id<>?
            UNION ALL
            SELECT 'fx:'||coalesce(fx.account,heads.id,'invalid') AS id
             FROM fx FULL OUTER JOIN (SELECT * FROM records WHERE kind='paperConversionHead') heads ON heads.id=fx.account
             LEFT JOIN records latest ON latest.kind='paperConversionEvent' AND latest.id=fx.lastId
             WHERE 'fx:'||coalesce(fx.account,heads.id,'invalid')<>? AND
              (heads.id IS NULL OR fx.account IS NULL OR fx.total<>heads.revision OR
               json_extract(latest.body,'$.entry.hash') IS NOT json_extract(heads.body,'$.hash') OR
               json_extract(latest.body,'$.entry.record.stage') IS NOT json_extract(heads.body,'$.stage') OR
               COALESCE(json_extract(heads.body,'$.stage'),'') NOT IN ('FILLED','REJECTED','ABORTED','CANCELLED','EXPIRED','DECLINED'))`,
          )
          .all(id, id),
      )
      .map((row) => row.id);
  }
  transaction<T>(work: () => T): T {
    return this.store.transaction(work);
  }
}

export function createOrderApplication(input: CreateOrdersInput): OrderApplication {
  const fail = input.createError;
  const requireMethod = <T>(method: T | undefined): T => {
    if (!method) throw fail('EXECUTION_DISABLED', '当前入口未配置此券商能力。', 403);
    return method;
  };
  const gateway: OrderGateway = {
    async preview(fields, clientOrderId, signal) {
      const value = await requireMethod(input.gateway.preview).call(
        input.gateway,
        fields,
        clientOrderId,
        signal,
      );
      const parsed = previewSchema.safeParse(value);
      if (!parsed.success) throw fail('IBKR_SCHEMA', '券商预览结构无效。', 502);
      return parsed.data;
    },
    session: (accountId, signal) =>
      requireMethod(input.gateway.session).call(input.gateway, accountId, signal),
    positionEffect: (fields, signal) =>
      requireMethod(input.gateway.positionEffect).call(input.gateway, fields, signal),
    submit: (fields, clientOrderId, signal) =>
      requireMethod(input.gateway.submit).call(input.gateway, fields, clientOrderId, signal),
    cancel: (accountId, brokerOrderId, signal) =>
      requireMethod(input.gateway.cancel).call(input.gateway, accountId, brokerOrderId, signal),
    reply: (replyId, accept, signal, guard) =>
      requireMethod(input.gateway.reply).call(input.gateway, replyId, accept, signal, guard),
    async find(fields, clientOrderId, brokerOrderId, signal) {
      const value = await requireMethod(input.gateway.find).call(
        input.gateway,
        fields,
        clientOrderId,
        brokerOrderId,
        signal,
      );
      if (value === null || value === undefined) return null;
      if (typeof value === 'object' && 'lookupMiss' in value) {
        const gap = MissingOrderObservationSchema.safeParse(value);
        if (!gap.success) throw fail('IBKR_RECONCILIATION', '单笔回查结果格式无效。', 502);
        return gap.data;
      }
      const parsed = OrderReceiptSchema.safeParse(value);
      if (!parsed.success) throw fail('IBKR_RECONCILIATION', '券商查询回执结构无效。', 502);
      return parsed.data;
    },
  };
  const trackingSource: ProtectionSource = {
    readAccounts: input.readAccounts ?? (() => []),
    liveAccounts: () =>
      input.config.providers?.mode === 'live'
        ? (input.config.providers.ibkr?.accountIds ?? [])
        : [],
    allowFixture: input.fixtureSnapshot === true,
    connectionIdentity: () => [
      input.config.providers?.ibkr?.baseUrl ?? '',
      input.config.execution.ibkr?.baseUrl ?? '',
    ],
  };
  const budget = createExecutionBudgets({
    source: trackingSource,
    store: input.store,
    allowedAccounts: () =>
      input.config.execution.mode === 'IBKR_PAPER'
        ? (input.config.execution.ibkr?.accountIds ?? [])
        : [],
    now: input.now,
  });
  const allocation = createAllocationFunding({
    reviewedProtection: budget.reviewedProtection.bind(budget),
    trackingSource,
    store: input.store,
    now: input.now,
    readAccounts: input.readAccounts ?? (() => []),
    liveAccounts: () =>
      input.config.providers?.mode === 'live'
        ? (input.config.providers.ibkr?.accountIds ?? [])
        : [],
    executionAccounts: () =>
      input.config.execution.mode === 'IBKR_PAPER'
        ? (input.config.execution.ibkr?.accountIds ?? [])
        : [],
    fixture: input.fixtureSnapshot === true,
  });
  const deps: OrderDependencies = {
    allocationVersion: allocation.require,
    budget,
    collateralSource: createCollateralSource({
      database: input.store.db,
      read: (id) => input.store.require('snapshot', id),
      allowed: input.readAccounts ?? (() => []),
      fixture: input.fixtureSnapshot === true,
      required: input.requireAccountSnapshot === true,
    }),
    repository: new SqliteOrderRepository(
      input.store,
      fail,
      createEventRepository({ database: input.store.db, now: input.now }),
    ),
    gateway,
    fixtureSnapshot: input.fixtureSnapshot === true,
    ensureEnabled() {
      if (input.config.execution.mode !== 'IBKR_PAPER' || !input.config.execution.ibkr) {
        throw fail('EXECUTION_DISABLED', 'IBKR模拟执行尚未配置启用；需求可先保存，尚未下单。', 403);
      }
    },
    previewTtlMs: () => input.config.limits.orderPreviewTtlMs,
    now: input.now,
    createId: randomUUID,
    createClientId: () => `pi${randomBytes(10).toString('hex')}`,
    createToken: () => randomBytes(32).toString('hex'),
    hash: (value) =>
      createHash('sha256')
        .update(typeof value === 'string' ? value : JSON.stringify(value))
        .digest('hex'),
    analyzeWheel: input.analyzeWheel,
    createError: fail,
  };
  return new OrderApplication(deps, createAmendments(input, deps), createConversions(input, deps));
}
