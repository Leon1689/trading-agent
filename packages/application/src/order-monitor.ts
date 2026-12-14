import { orderReceiptQuantities } from '../../domain/src/order-receipt-quantities.ts';
import { createRunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import type { RunDiagnostics } from '../../domain/src/run-diagnostics.ts';
import { publicWatch, terminalReceipt } from '../../domain/src/order-monitor.ts';
import type {
  MonitorNotification,
  OrderMonitorDependencies,
  PollResult,
  UnwatchedOrder,
  WatchInput,
  WatchRecord,
  WatchView,
} from '../../domain/src/order-monitor.ts';

const ELIGIBLE_ORDER_STATES = new Set(['ACKNOWLEDGED', 'CANCEL_PENDING', 'UNKNOWN', 'SUBMITTING']);
const KNOWN_QUERY_ERRORS = new Set([
  'ORDER_NOT_VISIBLE',
  'ORDER_OBSERVATION_INVALID',
  'ORDER_RECEIPT_IDENTITY',
  'ORDER_FILL_REGRESSION',
  'IBKR_PAPER_SESSION_REQUIRED',
  'IBKR_RECONCILIATION',
  'IBKR_SCHEMA',
  'VERSION_CONFLICT',
  'EXECUTION_DISABLED',
  'BROKER_BUSY',
  'INTENT_STATE',
]);

function errorCode(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return null;
  }
  return typeof error.code === 'string' ? error.code : null;
}

/** Per-order monitoring uses only read capabilities. It can never retry submission. */
export class OrderMonitor {
  private readonly dependencies: OrderMonitorDependencies;

  constructor(dependencies: OrderMonitorDependencies) {
    this.dependencies = dependencies;
  }

  status(input: { id: string }): WatchView | UnwatchedOrder;
  status(input?: { id?: undefined }): WatchView[];
  status({ id }: { id?: string } = {}): WatchView | UnwatchedOrder | WatchView[] {
    const { orders, watches, settings } = this.dependencies;
    if (id) {
      orders.require(id);
      const watch = watches.get(id);
      return watch ? publicWatch(watch) : { id, revision: 0, enabled: false, lastCheckedAt: null };
    }
    return watches.list(settings.listLimit).map(publicWatch);
  }

  watch({ id, revision, enabled, intervalMs }: WatchInput): WatchView {
    const { orders, watches, settings, now, fingerprint } = this.dependencies;
    const order = orders.require(id);
    const previous = watches.get(id);

    if (enabled) {
      orders.ensureEnabled();
      this.require(settings.enabled, 'MONITOR_DISABLED', '部署配置尚未启用后台订单跟踪。', 403);
      this.require(
        ELIGIBLE_ORDER_STATES.has(order.status) &&
          !terminalReceipt(order.receipt, order.fields.quantity, order.fields.assetClass),
        'INTENT_STATE',
        '只能跟踪已提交且未终结的订单。',
        409,
      );
    }

    const interval = intervalMs ?? previous?.intervalMs ?? settings.intervalMs;
    this.require(
      Number.isSafeInteger(interval) && interval >= 15_000 && interval <= 3_600_000,
      'INVALID_INTERVAL',
      '跟踪间隔为15000至3600000毫秒。',
    );

    return publicWatch(
      watches.save(
        id,
        {
          ...previous,
          enabled,
          intervalMs: interval,
          nextRunAt: now(),
          runId: null,
          leaseUntil: 0,
          failures: 0,
          lastError: null,
          stoppedReason: enabled ? null : 'HUMAN_PAUSED',
          fingerprint: previous?.fingerprint ?? fingerprint(order.receipt),
          lastCheckedAt: previous?.lastCheckedAt ?? null,
        },
        revision,
      ),
    );
  }

  claim(id: string): WatchRecord | null {
    const { watches, now, createId, orders, audit } = this.dependencies;
    return watches.transaction(() => {
      const row = watches.require(id);
      if (!row.enabled || row.nextRunAt > now() || row.leaseUntil > now()) {
        return null;
      }
      const runId = createId();
      const diagnostics = createRunDiagnostics({
        taskId: runId,
        now: now(),
        manual: false,
        accountId: orders.require(id).fields.accountId,
      });
      const claim = watches.save(
        id,
        {
          ...row,
          runId,
          diagnostics,
          leaseUntil: now() + 120_000,
        },
        row.revision,
      );
      audit.append({
        operation: 'trade.monitor',
        actor: 'scheduler',
        intentId: id,
        status: 'STARTED',
        diagnostics,
      });
      return claim;
    });
  }

  current(claim: WatchRecord): WatchRecord {
    const { watches, now } = this.dependencies;
    const row = watches.require(claim.id);
    this.require(
      row.enabled &&
        row.runId === claim.runId &&
        row.revision === claim.revision &&
        row.leaseUntil > now(),
      'MONITOR_SUPERSEDED',
      '跟踪已暂停或本次查询已失效。',
      409,
    );
    return row;
  }

  async poll(claim: WatchRecord, signal?: AbortSignal): Promise<PollResult> {
    const { orders, watches, now, fingerprint, audit, settings } = this.dependencies;
    const diagnostics = claim.diagnostics;
    if (!diagnostics || diagnostics.taskId !== claim.runId)
      throw this.dependencies.createError('MONITOR_RECORD_INVALID', '本次跟踪缺少运行关联。', 500);
    const timeout = AbortSignal.timeout(45_000);
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

    try {
      combined.throwIfAborted();
      this.current(claim);
      const order = await orders.refresh(
        claim.id,
        combined,
        () => {
          this.current(claim);
        },
        diagnostics,
      );
      combined.throwIfAborted();
      this.current(claim);

      if (order.reconciliation) {
        throw this.dependencies.createError('ORDER_NOT_VISIBLE', '订单尚未在券商快照中找到。', 409);
      }

      this.require(
        orderReceiptQuantities(order).consistent,
        'ORDER_OBSERVATION_INVALID',
        '订单回执数量缺失或矛盾；不能据此结束跟踪。',
        502,
      );
      const nextFingerprint = fingerprint(order.receipt);
      const terminal = terminalReceipt(
        order.receipt,
        order.fields.quantity,
        order.fields.assetClass,
      );
      return watches.transaction(() => {
        const row = this.current(claim);
        const changed = nextFingerprint !== row.fingerprint;
        if (changed && !order.receipt) {
          throw this.dependencies.createError(
            'MONITOR_RECORD_INVALID',
            '查询未返回订单观察记录。',
            500,
          );
        }
        const next = watches.save(
          claim.id,
          {
            ...row,
            enabled: !terminal,
            nextRunAt: now() + row.intervalMs,
            runId: null,
            leaseUntil: 0,
            failures: 0,
            lastError: null,
            lastCheckedAt: new Date(now()).toISOString(),
            fingerprint: nextFingerprint,
            stoppedReason: terminal ? 'BROKER_TERMINAL' : null,
          },
          row.revision,
        );

        if (changed) {
          this.notify(
            claim.id,
            'STATUS_CHANGED',
            {
              status: order.receipt?.status,
              filledQuantity: order.receipt?.filledQuantity ?? null,
              remainingQuantity: order.receipt?.remainingQuantity ?? null,
            },
            diagnostics,
          );
        }
        audit.append({
          operation: 'trade.monitor',
          actor: 'scheduler',
          status: 'OK',
          diagnostics,
          intentId: claim.id,
          changed,
          terminal,
        });
        return publicWatch(next);
      });
    } catch (error) {
      if (signal?.aborted) {
        audit.append({
          operation: 'trade.monitor',
          actor: 'scheduler',
          intentId: claim.id,
          status: 'ABORTED',
          code: 'MONITOR_ABORTED',
          diagnostics,
        });
        throw error;
      }
      // A pause or replacement invalidates the response before any subsequent writes.
      try {
        this.current(claim);
      } catch {
        audit.append({
          operation: 'trade.monitor',
          actor: 'scheduler',
          intentId: claim.id,
          status: 'DISCARDED',
          code: 'MONITOR_SUPERSEDED',
          diagnostics,
        });
        return { id: claim.id, discarded: true };
      }

      const receivedCode = errorCode(error);
      const code =
        receivedCode && KNOWN_QUERY_ERRORS.has(receivedCode)
          ? receivedCode
          : timeout.aborted
            ? 'MONITOR_TIMEOUT'
            : 'MONITOR_UNAVAILABLE';

      return watches.transaction(() => {
        const row = this.current(claim);
        const failures = row.failures + 1;
        const paused = failures >= settings.maxFailures;
        const next = watches.save(
          claim.id,
          {
            ...row,
            failures,
            enabled: !paused,
            runId: null,
            leaseUntil: 0,
            lastCheckedAt: new Date(now()).toISOString(),
            lastError: { code, message: '查询未确认最新状态；不会重新提交订单。' },
            nextRunAt: now() + Math.min(3_600_000, row.intervalMs * 2 ** Math.min(failures, 10)),
            stoppedReason: paused ? 'FAILURE_LIMIT' : null,
          },
          row.revision,
        );

        if (failures === 1 || paused) {
          this.notify(
            claim.id,
            paused ? 'MONITOR_PAUSED' : 'MONITOR_ERROR',
            { code, failures },
            diagnostics,
          );
        }
        audit.append({
          operation: 'trade.monitor',
          actor: 'scheduler',
          status: 'ERROR',
          diagnostics,
          intentId: claim.id,
          code,
        });
        return publicWatch(next);
      });
    }
  }

  async tick(signal?: AbortSignal): Promise<PollResult[]> {
    const { settings, watches, now } = this.dependencies;
    if (!settings.enabled || settings.executionMode !== 'IBKR_PAPER') {
      return [];
    }
    const ids = watches.dueIds(now(), 10);
    const results: PollResult[] = [];
    for (const id of ids) {
      signal?.throwIfAborted();
      const claim = this.claim(id);
      if (claim) {
        results.push(await this.poll(claim, signal));
      }
    }
    return results;
  }

  private notify(
    id: string,
    event: MonitorNotification['event'],
    details: Record<string, unknown>,
    diagnostics: RunDiagnostics,
  ): void {
    const { notifications, createId, now } = this.dependencies;
    notifications.publish({
      id: createId(),
      kind: 'ORDER_MONITOR',
      diagnostics,
      intentId: id,
      event,
      details,
      requiredScopes: ['trade'],
      read: false,
      createdAt: new Date(now()).toISOString(),
    });
  }

  private require(condition: boolean, code: string, message: string, status = 400): void {
    if (!condition) {
      throw this.dependencies.createError(code, message, status);
    }
  }
}
