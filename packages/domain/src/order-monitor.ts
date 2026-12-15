import { orderReceiptQuantities } from './order-receipt-quantities.ts';
import type { RunDiagnostics } from './run-diagnostics.ts';

/** Contracts used by the read-only order monitor. No transport or storage implementation. */
type ReportedTif = 'DAY' | 'GTC' | 'CLOSE' | null;
export type InactiveOrderDetail =
  | {
      kind: 'MATCHED';
      notSubmitted: boolean;
      cannotCancel: boolean | null;
      listTif: ReportedTif;
      detailTif: ReportedTif;
    }
  | { kind: 'MISMATCH' | 'UNAVAILABLE' };
export interface OrderReceipt {
  inactiveDetail?: InactiveOrderDetail;
  orderId?: string | number | null;
  status?: string | null;
  filledQuantity?: string | number | null;
  remainingQuantity?: string | number | null;
  avgPrice?: string | number | null;
  snapshot?: boolean | null;
}

export interface MonitoredOrder {
  id: string;
  status: string;
  fields: { quantity?: number; accountId?: string; assetClass?: 'STOCK' | 'OPTION' };
  receipt?: OrderReceipt | null;
  reconciliation?: string | null;
}

export interface WatchData {
  diagnostics?: RunDiagnostics;
  enabled: boolean;
  intervalMs: number;
  nextRunAt: number;
  runId: string | null;
  leaseUntil: number;
  failures: number;
  lastError: { code: string; message: string } | null;
  stoppedReason: string | null;
  fingerprint: string;
  lastCheckedAt: string | null;
}

export interface WatchRecord extends WatchData {
  id: string;
  revision: number;
  updatedAt?: string;
}

export type WatchView = Omit<WatchRecord, 'runId' | 'leaseUntil'>;
export interface UnwatchedOrder {
  id: string;
  revision: 0;
  enabled: false;
  lastCheckedAt: null;
}

export interface WatchInput {
  id: string;
  revision: number;
  enabled: boolean;
  intervalMs?: number;
}

export type PollResult = WatchView | { id: string; discarded: true };

/** This capability deliberately has no submit, cancel, reply, or approval methods. */
export interface OrderReader {
  require(id: string): MonitoredOrder;
  ensureEnabled(): void;
  refresh(
    id: string,
    signal: AbortSignal,
    assertCurrent: () => void,
    diagnostics?: RunDiagnostics,
  ): Promise<MonitoredOrder>;
}

export interface WatchRepository {
  get(id: string): WatchRecord | null;
  require(id: string): WatchRecord;
  list(limit: number): WatchRecord[];
  save(id: string, data: WatchData, expectedRevision: number): WatchRecord;
  dueIds(now: number, limit: number): string[];
  /** All monitor writes, notification writes and audit writes share this local transaction. */
  transaction<T>(work: () => T): T;
}

export interface MonitorNotification {
  id: string;
  kind: 'ORDER_MONITOR';
  diagnostics?: RunDiagnostics;
  intentId: string;
  event: 'STATUS_CHANGED' | 'MONITOR_ERROR' | 'MONITOR_PAUSED';
  details: Record<string, unknown>;
  requiredScopes: ['trade'];
  read: false;
  createdAt: string;
}

export type MonitorAudit = { diagnostics: RunDiagnostics } & (
  | {
      operation: 'trade.monitor';
      actor: 'scheduler';
      status: 'OK';
      intentId: string;
      changed: boolean;
      terminal: boolean;
    }
  | {
      operation: 'trade.monitor';
      actor: 'scheduler';
      status: 'ERROR' | 'STARTED' | 'ABORTED' | 'DISCARDED';
      intentId: string;
      code?: string;
    }
);

export interface MonitorSettings {
  enabled: boolean;
  intervalMs: number;
  maxFailures: number;
  listLimit: number;
  executionMode: 'READ_ONLY' | 'LOCAL_PAPER' | 'IBKR_PAPER';
}

export interface MonitorError extends Error {
  code: string;
  status: number;
}

export type MonitorErrorFactory = (code: string, message: string, status: number) => MonitorError;

export interface OrderMonitorDependencies {
  orders: OrderReader;
  watches: WatchRepository;
  notifications: { publish(notification: MonitorNotification): void };
  audit: { append(event: MonitorAudit): void };
  now(): number;
  createId(): string;
  fingerprint(receipt: OrderReceipt | null | undefined): string;
  createError: MonitorErrorFactory;
  settings: MonitorSettings;
}

/** Only broker snapshots establish a terminal observation. Acceptance is not a fill. */
export function terminalReceipt(
  receipt: OrderReceipt | null | undefined,
  quantity: number | undefined,
  assetClass?: 'STOCK' | 'OPTION',
): boolean {
  return orderReceiptQuantities({ fields: { quantity, assetClass }, receipt }).terminal;
}

/** Preserve the existing fingerprint fields and ordering during the migration. */
export function receiptFingerprintPayload(receipt: OrderReceipt | null | undefined): string {
  const detail = receipt?.inactiveDetail;
  return JSON.stringify([
    receipt?.orderId ?? null,
    receipt?.status ?? null,
    receipt?.filledQuantity ?? null,
    receipt?.remainingQuantity ?? null,
    receipt?.avgPrice ?? null,
    receipt?.snapshot ?? null,
    ...(detail ? [detail.kind] : []),
    ...(detail?.kind === 'MATCHED'
      ? [detail.notSubmitted, detail.cannotCancel, detail.listTif, detail.detailTif]
      : []),
  ]);
}

export function publicWatch(row: WatchRecord): WatchView {
  const { runId: _runId, leaseUntil: _leaseUntil, ...view } = row;
  return view;
}
