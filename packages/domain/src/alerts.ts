import type { PublicAlertOperation, PublicAlertTarget } from './public-alerts.ts';
import type { RunDiagnostics } from './run-diagnostics.ts';

export interface AlertInput {
  name: string;
  sourceOperation: 'market.quote' | 'predict.detail' | 'market.news' | PublicAlertOperation;
  publicTarget?: PublicAlertTarget;
  sourceArgs: Record<string, unknown>;
  field: string;
  comparator: 'gte' | 'lte';
  threshold: number;
  intervalMs: number;
  maxAgeMs: number;
  once: boolean;
  timezone?: string;
  stock?: { symbol: string; currency: string; quote: 'price' };
  event?: {
    kind: 'NEWS';
    symbol: string;
    keyword: string | null;
    since: string;
    lookbackHours: number;
  };
  prediction?: {
    platform: 'kalshi' | 'polymarket';
    marketId: string;
    outcomeIndex: number;
    outcomeLabel: string;
    quote: 'price' | 'bid' | 'ask';
  };
}
export interface AlertRecord extends AlertInput {
  id: string;
  revision: number;
  enabled: boolean;
  nextRunAt: number;
  previousMatched: boolean;
  lastCheckedAt: string | null;
  lastError: { code: string; message: string } | null;
  diagnostics?: RunDiagnostics;
  [metadata: string]: unknown;
}
export interface AlertSourceData {
  source?: string;
  asOf?: string | null;
  mode?: string;
  [key: string]: unknown;
}
export interface AlertDependencies {
  records: {
    require(id: string): AlertRecord;
    save(id: string, data: AlertInput & Record<string, unknown>, revision: number): AlertRecord;
    list(limit: number): AlertRecord[];
    due(now: number, limit: number): AlertRecord[];
    transaction<T>(work: () => T): T;
  };
  sources: {
    publicRead?(
      operation: PublicAlertOperation,
      args: Record<string, unknown>,
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<AlertSourceData>;
    stockQuote(
      args: Record<string, unknown>,
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<AlertSourceData>;
    marketNews?(
      args: Record<string, unknown>,
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<AlertSourceData>;
    predictionDetail(
      args: Record<string, unknown>,
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<AlertSourceData>;
  };
  notifications: { save(value: Record<string, unknown>): Record<string, unknown> };
  audit(input: {
    alertId: string;
    diagnostics: RunDiagnostics;
    status: 'STARTED' | 'OK' | 'FAILED' | 'ABORTED' | 'DISCARDED';
    code?: string;
  }): void;
  active: { has(id: string): boolean; add(id: string): void; delete(id: string): void };
  settings: { minIntervalMs: number; listLimit: number; enabled: boolean };
  now(): number;
  newId(): string;
  fail(code: string, message: string, status?: number): Error;
  failure(error: unknown): { code: string; message: string; details?: unknown };
}

/** Only data properties are traversed; prototype names never form a usable alert field. */
export function readAlertNumber(source: AlertSourceData, path: string): number | null {
  let current: unknown = source;
  for (const key of path.split('.')) {
    if (
      ['__proto__', 'prototype', 'constructor'].includes(key) ||
      typeof current !== 'object' ||
      current === null ||
      !Object.hasOwn(current, key)
    )
      return null;
    current = Reflect.get(current, key);
  }
  if ((typeof current !== 'string' && typeof current !== 'number') || String(current).trim() === '')
    return null;
  const numeric = Number(current);
  return Number.isFinite(numeric) ? numeric : null;
}

export function readPredictionAlertPrice(
  source: AlertSourceData,
  target: NonNullable<AlertInput['prediction']>,
): { price: number | null; failure: string | null } {
  const rows = source.data;
  if (!Array.isArray(rows) || rows.length !== 1)
    return { price: null, failure: 'ALERT_TARGET_MISMATCH' };
  const row: unknown = rows[0];
  if (
    typeof row !== 'object' ||
    row === null ||
    !('id' in row) ||
    row.id !== target.marketId ||
    !('platform' in row) ||
    row.platform !== target.platform ||
    !('outcomes' in row) ||
    !Array.isArray(row.outcomes) ||
    !('asOf' in row) ||
    typeof row.asOf !== 'string' ||
    Date.parse(row.asOf) !== Date.parse(source.asOf ?? '')
  )
    return { price: null, failure: 'ALERT_TARGET_MISMATCH' };
  const outcome: unknown = row.outcomes[target.outcomeIndex];
  if (
    typeof outcome !== 'object' ||
    outcome === null ||
    !('label' in outcome) ||
    outcome.label !== target.outcomeLabel
  )
    return { price: null, failure: 'ALERT_OUTCOME_MISMATCH' };
  const value: unknown = Reflect.get(outcome, target.quote);
  if (
    typeof value !== 'number' &&
    (typeof value !== 'string' ||
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))
  )
    return { price: null, failure: 'ALERT_DATA_MISSING' };
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 && price <= 1
    ? { price, failure: null }
    : { price: null, failure: 'ALERT_PRICE_UNIT_INVALID' };
}
