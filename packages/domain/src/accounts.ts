/** Read-only account evidence; source authority never implies a complete account ledger. */
import type { BrokerProbe } from './broker-probe.ts';
import type { RequestCorrelation } from './run-diagnostics.ts';
export type AccountJson =
  string | number | boolean | null | AccountJson[] | { [key: string]: AccountJson };
export type AccountDocument = { [key: string]: AccountJson };
export interface AccountReadContext {
  traceId?: string;
  taskId?: string;
  actor?: string;
  allowedScopes?: readonly string[];
  signal?: AbortSignal;
  assertCurrent?(): void;
}
export interface BrokerAccount {
  accountId: string;
  currency: string | null;
  accountType: string | null;
}
export interface AccountListEnvelope {
  checks?: BrokerProbe[];
  source: string;
  mode: 'live' | 'synthetic';
  asOf: string | null;
  receivedAt: string;
  data: BrokerAccount[];
  missing: string[];
  accessMode: 'READ_ONLY';
}
export interface SnapshotPayload {
  [key: string]: AccountJson | undefined;
  accountId: string;
  positions: AccountDocument[];
  cash?: AccountDocument[] | null;
}
export interface BrokerSnapshotEnvelope {
  source: string;
  mode: 'live' | 'synthetic';
  asOf: string | null;
  receivedAt: string;
  data: SnapshotPayload;
  missing: string[];
  [metadata: string]: unknown;
}
export interface AccountSnapshot {
  id: string;
  revision: number;
  updatedAt?: string;
  immutable: true;
  accountId: string;
  source: string | null;
  mode: 'live' | 'synthetic' | 'unknown';
  asOf: string | null;
  receivedAt: string | null;
  data: SnapshotPayload;
  missing: string[];
  inputAuthority: 'BROKER_REPORTED' | 'SYNTHETIC_FIXTURE' | 'UNKNOWN';
  strategyLedgerUpdated: false;
  quality: { complete: false; reason: string };
  [metadata: string]: unknown;
}
export interface HoldingsReportRecord extends AccountDocument {
  id: string;
  revision: number;
  requiredScopes: string[];
}
export interface AccountPage {
  limit: number;
  offset: number;
}
export interface AccountReadPorts {
  broker: {
    accounts(signal?: AbortSignal): Promise<AccountListEnvelope>;
    snapshot(
      accountId: string,
      signal?: AbortSignal,
      correlation?: RequestCorrelation,
    ): Promise<BrokerSnapshotEnvelope>;
  };
  snapshots: {
    require(id: string): AccountSnapshot;
    list(page: AccountPage): AccountSnapshot[];
    create(value: Omit<AccountSnapshot, 'id' | 'revision'>): AccountSnapshot;
  };
  reports: {
    require(id: string): HoldingsReportRecord;
    list(page: AccountPage): HoldingsReportRecord[];
  };
  allowedAccountIds(): readonly string[];
  fail(code: string, message: string, status?: number): Error;
}
export function accountReadAllowed(
  context: AccountReadContext,
  scopes: readonly string[],
): boolean {
  return (
    context.actor === 'human' ||
    (context.actor !== 'model' && context.allowedScopes === undefined) ||
    scopes.every((scope) => context.allowedScopes?.includes(scope))
  );
}
export function assertSnapshotIdentity(
  accountId: string,
  payload: SnapshotPayload,
  fail: AccountReadPorts['fail'],
): void {
  if (payload.accountId !== accountId)
    throw fail('ACCOUNT_MISMATCH', '券商返回的账户不匹配。', 502);
  if (!snapshotDetailsMatch(accountId, payload))
    throw fail('ACCOUNT_MISMATCH', '快照明细包含其他账户，未保存。', 502);
}
export function snapshotDetailsMatch(accountId: string, payload: Record<string, unknown>): boolean {
  const daily = payload.dailyPnl;
  const fields = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value))
      : {};
  const ibkr = fields(payload.brokerSession).source === 'IBKR_ISERVER_ACCOUNTS';
  const details = fields(daily);
  const extra = fields(details.dailyDetails);
  const summary = fields(payload.summary);
  const sections: unknown[] = [
    [fields(payload.brokerSession), fields(summary.availablefunds), fields(summary.buyingpower)],
    payload.positions,
    payload.cash,
    payload.orders,
    payload.executions,
    [details, extra],
    details.rows,
    details.totals,
    extra.positions,
    extra.cash,
  ];
  if (fields(summary.accountcode).value != null && fields(summary.accountcode).value !== accountId)
    return false;
  if (Array.isArray(extra.positions))
    for (const item of extra.positions) sections.push(fields(item).fills);
  for (const section of sections) {
    if (!Array.isArray(section)) continue;
    for (const row of section) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      const original = ibkr ? fields(row.raw) : {};
      if (
        ibkr &&
        [row.order_clearing_account, original.order_clearing_account].some(
          (value) => value != null && value !== accountId,
        )
      )
        return false;
      for (const key of [
        'accountId',
        'account',
        'acctId',
        'acct',
        'acctcode',
        'accountCode',
        'account_id',
      ]) {
        const supplied = row[key];
        if (supplied != null && supplied !== accountId) return false;
        if (original[key] != null && original[key] !== accountId) return false;
      }
    }
  }

  return true;
}
export function snapshotQuality(mode: 'live' | 'synthetic' | 'unknown'): {
  complete: false;
  reason: string;
} {
  return {
    complete: false as const,
    reason:
      mode === 'synthetic'
        ? '仅合成输入，非实际账户证据。'
        : mode === 'live'
          ? '账户、持仓、挂单来自独立读取；未建立原子快照或完整历史。'
          : '历史快照来源或模式未核实；不能视为券商账户事实。',
  };
}

/** Legacy reports may carry identity inside holdings; absent/conflicting identity is not guessed. */
export function reportAccountId(record: HoldingsReportRecord): string | null {
  const holdings = record.holdings;
  const nested =
    holdings && typeof holdings === 'object' && !Array.isArray(holdings)
      ? holdings.accountId
      : undefined;
  const direct = record.accountId;
  if (direct !== undefined && typeof direct !== 'string') return null;
  if (nested !== undefined && nested !== null && typeof nested !== 'string') return null;
  if (typeof direct === 'string' && typeof nested === 'string' && direct !== nested) return null;
  const id = direct ?? nested;
  return typeof id === 'string' && id.length > 0 ? id : null;
}
