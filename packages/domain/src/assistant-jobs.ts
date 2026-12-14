import type { DailySchedule } from './daily-schedule.ts';
import type { HoldingsAnalysis, HoldingsSnapshot } from './investment-assistant.ts';
import type { RunDiagnostics } from './run-diagnostics.ts';

export type JobKind = 'HOLDINGS_BRIEF' | 'CONDITION';
export interface JobInput {
  id?: string;
  revision?: number;
  kind: JobKind;
  accountId?: string;
  conditionId?: string;
  intervalMs?: number;
  dailySchedule?: DailySchedule | null;
  enabled: boolean;
}
interface JobState {
  diagnostics?: RunDiagnostics;
  intervalMs: number;
  dailySchedule?: DailySchedule | null;
  lastScheduledFor?: string;
  enabled: boolean;
  nextRunAt: number;
  runId: string | null;
  leaseUntil: number;
  failures: number;
  lastError: { code: string; message: string } | null;
  requiredScopes: string[];
  orderSubmitted: false;
  lastRunAt?: string;
  reportId?: string | null;
  lastResult?: ConditionResult | null;
}
export type JobBody = JobState &
  (
    | { kind: 'HOLDINGS_BRIEF'; accountId: string; conditionId: null }
    | { kind: 'CONDITION'; accountId: null; conditionId: string }
  );
export type JobRecord = JobBody & { id: string; revision: number };
export type PublicJob = Omit<JobRecord, 'runId' | 'leaseUntil'>;
export interface OptionIdentity {
  underlying: string;
  expiration: string;
  right: 'CALL' | 'PUT';
  strike: string | number;
  [metadata: string]: unknown;
}
export type ConditionOrder = { symbol: string; side: 'BUY' | 'SELL' } & (
  { assetClass: 'STOCK' } | { assetClass: 'OPTION'; contract: OptionIdentity }
);
export interface ConditionRecord {
  id: string;
  revision: number;
  status: string;
  expiresAt: string;
  legs: Array<{ order: ConditionOrder; status: string; [metadata: string]: unknown }>;
  [metadata: string]: unknown;
}
export interface QuoteRows {
  data: Record<string, unknown>[];
  source: string;
  mode: string;
}
export interface ConditionQuote {
  symbol: string;
  assetClass: 'STOCK' | 'OPTION';
  currency: 'USD';
  priceUnit: 'USD_PER_UNDERLYING_UNIT' | 'USD_PER_SHARE';
  contract?: OptionIdentity;
  price: string;
  asOf: string;
  source: string;
  synthetic: boolean;
}
export interface ConditionResult {
  matched: boolean;
  expired?: boolean;
  draft?: Record<string, unknown>;
  [metadata: string]: unknown;
}
export type JobResult = PublicJob | { id: string; skipped: true } | { id: string; discarded: true };
export type JobErrorFactory = (code: string, message: string, status?: number) => Error;
export interface AssistantJobPorts {
  jobs: {
    require(id: string): JobRecord;
    list(limit: number): JobRecord[];
    due(now: number, limit: number): JobRecord[];
    save(id: string, value: JobBody, revision: number): JobRecord;
  };
  conditions: {
    get(id: string): ConditionRecord;
    expire(rule: ConditionRecord): void;
    evaluate(args: {
      id: string;
      revision: number;
      eventId: string;
      quote: ConditionQuote;
    }): ConditionResult;
  };
  snapshots: {
    read(
      accountId: string,
      signal: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<Omit<HoldingsSnapshot, 'id' | 'immutable'>>;
    save(value: HoldingsSnapshot): void;
  };
  reports: { create(value: Record<string, unknown>): { id: string } };
  notifications: { create(value: Record<string, unknown>): void };
  audit: {
    record(
      jobId: string,
      diagnostics: RunDiagnostics,
      status: 'STARTED' | 'OK' | 'FAILED' | 'ABORTED' | 'DISCARDED',
      code?: string,
    ): void;
  };
  quotes: {
    stock(symbol: string, signal?: AbortSignal, diagnostics?: RunDiagnostics): Promise<QuoteRows>;
    options(
      args: { symbol: string; from: string; to: string; right: 'CALL' | 'PUT'; limit: number },
      signal?: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<QuoteRows>;
  };
  holdings: {
    analyze(snapshot: HoldingsSnapshot): HoldingsAnalysis;
    research(
      analysis: HoldingsAnalysis,
      signal: AbortSignal,
      diagnostics?: RunDiagnostics,
    ): Promise<Record<string, unknown>>;
  };
  transaction<T>(work: () => T): T;
  allowedAccountIds(): readonly string[];
  now(): number;
  newId(): string;
  timeout(ms: number): AbortSignal;
  combine(signals: AbortSignal[]): AbortSignal;
  fail: JobErrorFactory;
  failureCode(error: unknown): string;
  settings: {
    minIntervalMs: number;
    backgroundEnabled: boolean;
    listLimit: number;
    accountIds: readonly string[];
  };
}
export function publicJob({
  runId: _runId,
  leaseUntil: _leaseUntil,
  ...value
}: JobRecord): PublicJob {
  return value;
}
export function jobFailureDelay(intervalMs: number, failures: number): number {
  return Math.min(86_400_000, intervalMs * 2 ** Math.min(failures, 10));
}

/** Identity and money-unit validation is deterministic; it never accepts an order. */
export function quoteForCondition(
  rule: ConditionRecord,
  envelope: QuoteRows,
  fail: JobErrorFactory,
): ConditionQuote {
  const order = rule.legs[0]?.order;
  if (!order) throw fail('QUOTE_IDENTITY', '规则缺少可核对的委托标的。');
  const rows = envelope.data.filter((row) =>
    order.assetClass === 'OPTION'
      ? row.contract === order.symbol &&
        row.underlying === order.contract.underlying &&
        row.expiration === order.contract.expiration &&
        row.right === order.contract.right &&
        Number(row.strike) === Number(order.contract.strike)
      : row.symbol === order.symbol && row.currency === 'USD',
  );
  const row = rows[0];
  if (rows.length !== 1 || !row) throw fail('QUOTE_IDENTITY', '行情标的或币种不能唯一核对。');
  const raw =
    order.assetClass === 'OPTION' ? (order.side === 'SELL' ? row.bid : row.ask) : row.price;
  if (
    (typeof raw !== 'string' && typeof raw !== 'number') ||
    String(raw).trim() === '' ||
    !Number.isFinite(Number(raw)) ||
    Number(raw) <= 0 ||
    Number(raw) > 1e9
  )
    throw fail('QUOTE_UNAVAILABLE', '报价缺失。');
  const cents = Number(raw) * 100;
  if (Math.abs(cents - Math.round(cents)) >= 1e-6)
    throw fail('QUOTE_PRECISION', '本地条件仅支持美分精度，不能静默舍入行情。');
  if (typeof row.asOf !== 'string' || !Number.isFinite(Date.parse(row.asOf)))
    throw fail('QUOTE_UNAVAILABLE', '报价时间缺失。');
  return {
    symbol: order.symbol,
    assetClass: order.assetClass,
    currency: 'USD',
    priceUnit: order.assetClass === 'OPTION' ? 'USD_PER_UNDERLYING_UNIT' : 'USD_PER_SHARE',
    ...(order.assetClass === 'OPTION' ? { contract: order.contract } : {}),
    price: Number(raw).toFixed(2),
    asOf: row.asOf,
    source: envelope.source,
    synthetic: envelope.mode === 'synthetic',
  };
}
