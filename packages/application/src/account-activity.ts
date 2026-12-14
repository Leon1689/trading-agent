import {
  AccountActivitySchema,
  AccountSessionEvidenceSchema,
  ActivityInputSchema,
} from '../../contracts/src/account-activity.ts';
import type {
  AccountActivity,
  AccountPolicy,
  ActivityInput,
} from '../../contracts/src/account-activity.ts';
import type { DeploymentConfiguration } from '../../contracts/src/deployment-config.ts';
import type { AccountReadContext, AccountSnapshot } from '../../domain/src/accounts.ts';
import { assertSnapshotIdentity } from '../../domain/src/accounts.ts';
import { TradingError } from '../../domain/src/trading-error.ts';
import { sourceTime } from '../../domain/src/value-account.ts';

type Mode = AccountSnapshot['mode'];
type Policy = {
  configuredIBKR: boolean;
  executionPolicy: AccountPolicy;
};
type Doc = Record<string, unknown>;
function obj(value: unknown): Doc {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}
const money = (value: unknown): string | null => {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const raw = String(value);
  return /^-?\d{1,32}(?:\.\d{1,30})?$/.test(raw) ? raw : null;
};
const label = (value: unknown): string | null => {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  return typeof value === 'string' && value.trim() && value.length <= 320 ? value : null;
};
const currency = (value: unknown): string | null =>
  typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : null;
const timestamp = (value: unknown): string | null =>
  typeof value === 'string' && sourceTime(value) !== null ? value : null;
function instrument(
  row: Doc,
): Pick<AccountActivity['positions'][number], 'instrumentId' | 'currency' | 'symbol' | 'asOf'> {
  return {
    instrumentId: label(row.instrumentId ?? row.conid),
    currency: currency(row.currency),
    symbol: label(row.symbol ?? row.ticker),
    asOf: timestamp(row.asOf),
  };
}
function funds(snapshot: AccountSnapshot, ibkr: boolean): AccountActivity['funds'] {
  const result: AccountActivity['funds'] = [];
  const summary = obj(snapshot.data.summary);
  const add = (
    field: AccountActivity['funds'][number]['field'],
    value: unknown,
    code: unknown,
    at: unknown,
  ): void => {
    const unit = currency(code);
    result.push({
      field,
      kind: ['availablefunds', 'available_funds', 'availableFunds'].includes(field)
        ? 'AVAILABLE_FUNDS'
        : 'BUYING_POWER',
      currency: unit,
      value: unit ? money(value) : null,
      asOf: timestamp(at),
    });
  };
  if (ibkr || snapshot.mode === 'synthetic') {
    for (const field of ['availablefunds', 'buyingpower'] as const) {
      const entry = obj(summary[field]);
      if (!Object.keys(entry).length) continue;
      add(
        field,
        entry.isNull === true || entry.isNone === true ? null : entry.amount,
        entry.currency,
        obj(snapshot.data.fundTimes)[field] ?? entry.asOf,
      );
    }
  } else if (snapshot.source === 'moomoo' && snapshot.mode === 'live') {
    for (const field of ['available_funds', 'power'] as const) {
      if (Object.hasOwn(summary, field)) add(field, summary[field], summary.currency, null);
    }
  }
  return result;
}
/** The application's execution configuration is separate from the read gateway's observation. */
export function accountPolicy(
  config: Pick<DeploymentConfiguration, 'execution' | 'providers'>,
  accountId: string,
  mode: Mode,
): Policy {
  const configuredIBKR =
    mode === 'live' &&
    config.providers.mode === 'live' &&
    config.providers.ibkr?.accountIds.includes(accountId) === true;
  const executionPolicy =
    config.execution.mode === 'LOCAL_PAPER'
      ? 'LOCAL_SIM_SEPARATE'
      : configuredIBKR &&
          config.execution.mode === 'IBKR_PAPER' &&
          config.execution.ibkr?.accountIds.includes(accountId)
        ? 'IBKR_PAPER_CONFIGURED'
        : 'READ_ONLY';
  return { configuredIBKR, executionPolicy };
}
function failure(code: string, message: string, status?: number): TradingError {
  return new TradingError(code, message, status);
}
export function accountActivity(
  snapshot: AccountSnapshot,
  input: ActivityInput,
  policy: Policy,
  now: number,
): AccountActivity {
  if (
    !snapshot.immutable ||
    snapshot.accountId !== input.accountId ||
    (input.snapshotId !== undefined && input.snapshotId !== snapshot.id)
  )
    throw failure('ACCOUNT_MISMATCH', '快照和账户不匹配。', 403);
  const { data, accountId, mode, source } = snapshot;
  assertSnapshotIdentity(accountId, data, failure);
  const ibkr = mode === 'live' && source === 'ibkr';
  const receivedAt = timestamp(snapshot.receivedAt);
  const warnings: string[] = [];
  const sessionResult = AccountSessionEvidenceSchema.safeParse(data.brokerSession);
  const observation =
    ibkr &&
    policy.configuredIBKR &&
    sessionResult.success &&
    sessionResult.data.accountId === accountId &&
    receivedAt &&
    Date.parse(sessionResult.data.observedAt) <= Date.parse(receivedAt) &&
    Date.parse(receivedAt) <= now
      ? sessionResult.data
      : null;
  const observedEnvironment = observation?.selected
    ? observation.isPaper
      ? 'PAPER'
      : 'LIVE'
    : 'UNKNOWN';
  // Legacy snapshots can lack the environment label. A conflicting label or
  // failed session read cannot corroborate PAPER or LIVE on a historical replay.
  const conflictingSession =
    (snapshot.environment !== undefined && snapshot.environment !== observedEnvironment) ||
    snapshot.missing.some(
      (why) =>
        why === 'ibkr_session_unverified' ||
        why.startsWith('ibkr_session_unavailable:') ||
        (why === 'ibkr_session_account_not_selected' && observation?.selected),
    );
  const session = conflictingSession ? null : observation;
  const local = mode === 'synthetic' && snapshot.environment === 'LOCAL_SIM';
  const environment = session ? observedEnvironment : local ? 'LOCAL_SIM' : 'UNKNOWN';
  const coverage = obj(data.coverage);
  const sections: AccountActivity['coverage'] = {
    cash: 'UNAVAILABLE',
    positions: 'UNAVAILABLE',
    orders: 'UNAVAILABLE',
    executions: 'UNAVAILABLE',
    atomic: coverage.accountAtomic === true && !ibkr && !!timestamp(snapshot.asOf),
  };
  const rows = (key: 'cash' | 'positions' | 'orders' | 'executions'): Doc[] => {
    const raw = data[key];
    const values: Doc[] = [];
    const capped = key === 'cash' ? 1000 : 10000;
    if (!Array.isArray(raw)) {
      sections[key] = 'UNAVAILABLE';
      return [];
    }
    for (const item of raw.slice(0, capped)) {
      const row = obj(item);
      const scoped =
        (key !== 'orders' && key !== 'executions') ||
        !ibkr ||
        [
          row.accountId,
          row.account,
          row.acct,
          row.acctId,
          row.accountCode,
          row.acctcode,
          row.account_id,
        ].includes(accountId);
      if (!Object.keys(row).length || !scoped) continue;
      values.push(row);
    }
    const truncated = values.length !== raw.length;
    if (truncated) warnings.push(key + '_rows_excluded');
    const restricted = ibkr && (key === 'orders' || key === 'executions');
    const conflicting = snapshot.missing.some(
      (why) =>
        why.toLowerCase().includes(key) &&
        /(unavailable|missing|truncat|exclude|incomplete|limited|unknown)/i.test(why),
    );
    sections[key] =
      !truncated && !restricted && !conflicting && coverage[key + 'Complete'] === true
        ? 'REPORTED_COMPLETE'
        : 'LIMITED';
    return values;
  };
  const cash = rows('cash').map((row) => ({
    currency: currency(row.currency),
    cash: money(row.cash),
    settledCash: money(row.settledCash),
    availableCash: money(row.availableCash),
    buyingPower: money(
      row.buyingPower ?? (source === 'webull' ? obj(row.sourceObservation).buying_power : null),
    ),
    asOf: timestamp(row.asOf),
  }));
  const positions = rows('positions').map((row) => ({
    ...instrument(row),
    assetClass: label(row.assetClass),
    quantity: money(row.quantity),
    marketPrice: money(row.marketPrice),
    marketValue: money(row.marketValue),
  }));
  const orders = rows('orders').map((row) => ({
    ...instrument(row),
    orderId: label(row.orderId),
    side: label(row.side),
    status: label(row.status),
    orderType: label(row.orderType),
    quantity: money(row.totalSize ?? row.quantity),
    filled: money(row.filledQuantity ?? row.filled),
    remaining: money(row.remainingQuantity ?? row.remaining),
    price: money(row.price),
  }));
  const executions = rows('executions').map((row) => ({
    ...instrument(row),
    executionId: label(row.executionId),
    orderRef: label(row.orderRef),
    side: label(row.side),
    quantity: money(row.quantity),
    price: money(row.price),
    commission: money(row.commission),
    netAmount: money(row.netAmount),
  }));
  const balances = funds(snapshot, ibkr);
  if (!balances.some((row) => row.kind === 'AVAILABLE_FUNDS' && row.value !== null))
    warnings.push('available_funds_unreported');
  if (!session && ibkr) warnings.push('ibkr_session_unverified');
  const limits = [
    ...new Set([
      ...warnings,
      ...snapshot.missing.filter((code) => /^[A-Za-z0-9_.:-]{1,150}$/.test(code)),
    ]),
  ];
  if (limits.length > 150) limits.splice(149, limits.length - 149, 'additional_warnings_omitted');
  return AccountActivitySchema.parse({
    accountId,
    selectionRevision: input.selectionRevision,
    snapshotId: snapshot.id,
    snapshotRevision: snapshot.revision,
    readKind: input.snapshotId ? 'FIXED_SNAPSHOT' : 'NEW_SNAPSHOT',
    source: label(source),
    mode,
    environment,
    receivedAt,
    asOf: timestamp(snapshot.asOf),
    accessMode: 'READ_ONLY',
    executionPolicy:
      policy.executionPolicy === 'IBKR_PAPER_CONFIGURED' && (!ibkr || !policy.configuredIBKR)
        ? 'READ_ONLY'
        : policy.executionPolicy,
    tradingAuthority: false,
    liveWritesAllowed: false,
    session,
    explicitLocalSimulation: local,
    coverage: sections,
    warnings: limits,
    funds: balances,
    cash,
    positions,
    orders,
    executions,
  });
}
export async function readAccountActivity(
  raw: ActivityInput,
  ports: {
    snapshot: (
      request: { accountId: string; snapshotId?: string },
      context: AccountReadContext,
    ) => Promise<AccountSnapshot>;
    policy: (accountId: string, mode: Mode) => Policy;
    now: () => number;
  },
  context: AccountReadContext,
): Promise<AccountActivity> {
  const input = ActivityInputSchema.parse(raw);
  if (
    context.actor !== 'human' ||
    !input.allowedScopes.every((scope) => context.allowedScopes?.includes(scope))
  )
    throw failure('SCOPE_DENIED', '本次需指定持仓和券商读取范围。', 403);
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
  const snapshot = await ports.snapshot(
    { accountId: input.accountId, snapshotId: input.snapshotId },
    context,
  );
  context.signal?.throwIfAborted();
  context.assertCurrent?.();
  return accountActivity(
    snapshot,
    input,
    ports.policy(input.accountId, snapshot.mode),
    ports.now(),
  );
}
