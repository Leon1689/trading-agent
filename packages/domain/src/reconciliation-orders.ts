import type { ReconciliationOrder } from './reconciliation.ts';
import {
  parseReconciliationDecimal as amount,
  formatReconciliationDecimal as format,
} from './reconciliation.ts';

import type { ObservedOrder, ComparisonStatus, OrderComparison } from './reconciliation-records.ts';
function id(value: unknown): string | null {
  if (typeof value === 'number')
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 160 &&
    value.trim() === value
    ? value
    : null;
}
function decimal(value: unknown): string | null {
  const n = amount(value);
  return n === null ? null : format(n);
}
function unique(parts: (string | null)[]): string | null {
  const ids = new Set(parts.filter((x) => x !== null));
  return ids.size === 1 ? ([...ids][0] ?? null) : null;
}
function inconsistent(parts: (string | null)[]): boolean {
  return new Set(parts.filter((x) => x !== null)).size > 1;
}
function normalize(row: ObservedOrder, accountId: string): BrokerRow {
  const accounts = [id(row.accountId), id(row.account), id(row.acct)];
  const clients = [id(row.clientOrderId), id(row.order_ref)];
  const contracts = [id(row.instrumentId), id(row.conid)];
  const sizes = [decimal(row.quantity), decimal(row.totalSize)];
  const conflict = [accounts, clients, contracts, sizes].some(inconsistent);
  const outside = [row.accountId, row.account, row.acct].some((a) => a != null && a !== accountId);
  const side = row.side === 'B' ? 'BUY' : row.side === 'S' ? 'SELL' : row.side;
  return {
    conflict,
    outside,
    orderId: id(row.orderId),
    clientOrderId: unique(clients),
    instrumentId: unique(contracts),
    quantity: unique(sizes),
    filled: decimal(row.filledQuantity),
    remaining: decimal(row.remainingQuantity),
    status: id(row.status),
    currency: id(row.currency),
    side: id(side),
  };
}
interface BrokerRow {
  conflict: boolean;
  outside: boolean;
  orderId: string | null;
  clientOrderId: string | null;
  instrumentId: string | null;
  quantity: string | null;
  filled: string | null;
  remaining: string | null;
  status: string | null;
  currency: string | null;
  side: string | null;
}
function add<T>(index: Map<string, T[]>, key: string | null, value: T): void {
  if (!key) return;
  const entries = index.get(key);
  if (entries) entries.push(value);
  else index.set(key, [value]);
}
const excluded = new Set(['READY', 'PREVIEWED', 'NEEDS_INPUT', 'DISCARDED', 'DRAFT']);
function statusGroup(value: string | null): string | null {
  const state = value?.toUpperCase().replaceAll('_', '');
  if (state === 'FILLED') return 'FILLED';
  if (state === 'CANCELLED' || state === 'CANCELED') return 'CANCELLED';
  if (state === 'INACTIVE' || state === 'REJECTED') return 'REJECTED';
  if (
    state &&
    [
      'SUBMITTED',
      'PRESUBMITTED',
      'PENDINGSUBMIT',
      'ACKNOWLEDGED',
      'PARTIALLYFILLED',
      'PENDINGCANCEL',
      'CANCELREQUESTED',
    ].includes(state)
  )
    return 'WORKING';
  return null;
}
function quantities(
  q: string | null,
  f: string | null,
  r: string | null,
  status: string | null,
): boolean {
  const size = amount(q);
  const filled = amount(f);
  const left = amount(r);
  if (
    size === null ||
    size <= 0n ||
    filled === null ||
    filled < 0n ||
    left === null ||
    left < 0n ||
    filled > size ||
    left > size
  )
    return false;
  if (status === 'FILLED') return filled === size && left === 0n;
  if (status === 'CANCELLED' || status === 'REJECTED') return left === 0n || filled + left === size;
  return status === 'WORKING' && filled + left === size && left > 0n;
}
function compare(
  row: BrokerRow | null,
  local: ReconciliationOrder | null,
  issues: string[],
  complete: boolean,
): OrderComparison {
  const q = decimal(local?.fields.quantity);
  const f = decimal(local?.receipt?.filledQuantity);
  const r = decimal(local?.receipt?.remainingQuantity);
  const observed = statusGroup(row?.status ?? null);
  const own = statusGroup(local?.receipt?.status ?? null) ?? statusGroup(local?.status ?? null);
  let status: ComparisonStatus = 'MATCH';
  if (row?.conflict) issues.push('ALIAS_CONFLICT');
  if (row?.outside) issues.push('ACCOUNT_CONFLICT');
  if (issues.length) status = 'CONFLICT';
  else if (!row) {
    status = 'LOCAL_ONLY';
    issues.push(complete ? 'MISSING_BROKER_ORDER' : 'ORDER_WINDOW_UNKNOWN');
  } else if (!row.orderId && !row.clientOrderId) {
    status = 'UNRESOLVED';
    issues.push('ORDER_ID_UNKNOWN');
  } else if (!local) {
    status = 'SNAPSHOT_ONLY';
    issues.push('NO_LOCAL_ORDER');
  } else {
    if (
      (row.clientOrderId && local.clientOrderId && local.clientOrderId !== row.clientOrderId) ||
      (row.orderId && id(local.brokerOrderId) && id(local.brokerOrderId) !== row.orderId) ||
      (row.orderId && id(local.receipt?.orderId) && id(local.receipt?.orderId) !== row.orderId)
    )
      issues.push('ORDER_ID_CONFLICT');
    if (
      !row.instrumentId ||
      !id(local.fields.conid) ||
      !row.side ||
      !['BUY', 'SELL'].includes(row.side) ||
      !row.currency ||
      !local.fields.currency ||
      !local.fields.side
    )
      issues.push('IDENTITY_UNKNOWN');
    else if (
      row.instrumentId !== id(local.fields.conid) ||
      row.side !== local.fields.side ||
      row.currency !== local.fields.currency
    )
      issues.push('IDENTITY_CONFLICT');
    if (!observed || !own) issues.push('STATUS_UNKNOWN');
    else if (observed !== own) issues.push('STATUS_DIFFERENCE');
    if (!quantities(row.quantity, row.filled, row.remaining, observed) || !quantities(q, f, r, own))
      issues.push('QUANTITY_UNVERIFIED');
    else if (q !== row.quantity || f !== row.filled || r !== row.remaining)
      issues.push('QUANTITY_DIFFERENCE');
    if (issues.some((x) => x.endsWith('_CONFLICT'))) status = 'CONFLICT';
    else if (issues.some((x) => x.endsWith('_DIFFERENCE'))) status = 'DIFFERENCE';
    else if (issues.length) status = 'UNRESOLVED';
  }
  return {
    intentId: local?.id ?? null,
    orderId: row?.orderId ?? null,
    clientOrderId: row?.clientOrderId ?? local?.clientOrderId ?? null,
    instrumentId: row?.instrumentId ?? id(local?.fields.conid),
    side: row?.side ?? local?.fields.side ?? null,
    currency: row?.currency ?? local?.fields.currency ?? null,
    brokerStatus: row?.status ?? null,
    localStatus: local?.receipt?.status ?? local?.status ?? null,
    brokerQuantity: row?.quantity ?? null,
    localQuantity: q,
    brokerFilled: row?.filled ?? null,
    localFilled: f,
    brokerRemaining: row?.remaining ?? null,
    localRemaining: r,
    status,
    issues,
  };
}
/** One-to-one, account-local correlation. A visible row never proves an absent order filled or cancelled. */
export function compareBrokerOrders(
  accountId: string,
  rows: readonly ObservedOrder[] | null | undefined,
  orders: readonly ReconciliationOrder[],
  complete: boolean,
): OrderComparison[] {
  const locals = orders.filter((o) => o.fields.accountId === accountId && !excluded.has(o.status));
  const byId = new Map<string, ReconciliationOrder[]>();
  const byClient = new Map<string, ReconciliationOrder[]>();
  for (const order of locals) {
    add(byId, id(order.brokerOrderId) ?? id(order.receipt?.orderId), order);
    add(byClient, id(order.clientOrderId), order);
  }
  const matched = new Map<string, number>();
  const used = new Set<string>();
  const ids = new Map<string, number>();
  const refs = new Map<string, number>();
  const pending: { row: BrokerRow; local: ReconciliationOrder | null; issues: string[] }[] = (
    rows ?? []
  ).map((item) => {
    const row = normalize(item, accountId);
    if (row.outside) return { row, local: null, issues: [] };
    if (row.orderId) ids.set(row.orderId, (ids.get(row.orderId) ?? 0) + 1);
    if (row.clientOrderId) refs.set(row.clientOrderId, (refs.get(row.clientOrderId) ?? 0) + 1);
    const first = row.orderId ? byId.get(row.orderId) : undefined;
    const second = row.clientOrderId ? byClient.get(row.clientOrderId) : undefined;
    if (
      (first?.length ?? 0) > 1 ||
      (second?.length ?? 0) > 1 ||
      (first?.[0] && second?.[0] && first[0].id !== second[0].id)
    )
      return { row, local: null, issues: ['AMBIGUOUS_ORDER'] };
    const local = first?.[0] ?? second?.[0] ?? null;
    if (local) matched.set(local.id, (matched.get(local.id) ?? 0) + 1);
    return { row, local, issues: [] };
  });
  const result: OrderComparison[] = [];
  for (const { row, local, issues } of pending) {
    if (row.outside) {
      result.push(compare(null, null, ['ACCOUNT_CONFLICT'], false));
      continue;
    }
    if (
      (row.orderId && (ids.get(row.orderId) ?? 0) > 1) ||
      (row.clientOrderId && (refs.get(row.clientOrderId) ?? 0) > 1) ||
      (local && (matched.get(local.id) ?? 0) > 1)
    )
      issues.push('DUPLICATE_ORDER');
    if (local) used.add(local.id);
    result.push(compare(row, local, issues, complete));
  }
  for (const order of locals)
    if (!used.has(order.id)) result.push(compare(null, order, [], !!rows && complete));
  return result;
}
