import type { BudgetOrder } from './execution-budget.ts';
import { executionFamily } from './recent-fills.ts';
import { quantity } from './order-receipt-quantities.ts';
import { sourceTime } from './value-account.ts';

type Row = Record<string, unknown>;
function fields(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
}
function text(x: unknown): string | null {
  return typeof x === 'string' && x.length > 0
    ? x
    : typeof x === 'number' && Number.isSafeInteger(x)
      ? String(x)
      : null;
}
function conflict(aliases: unknown[], expected: unknown): boolean {
  return aliases.some((x) => x != null && (text(x) === null || text(x) !== text(expected)));
}
function refs(row: Row): unknown[] {
  return [row.orderRef, row.order_ref, row.clientOrderId];
}
function owners(row: Row): unknown[] {
  return [
    row.accountId,
    row.account,
    row.acctId,
    row.acct,
    row.acctcode,
    row.account_id,
    row.accountCode,
  ];
}
/** Explicit aliases must agree, including when the broker returns two names for one field. */
export function orderIdentityChanged(observation: Row, order: BudgetOrder): boolean {
  const f = order.fields;
  return (
    conflict(owners(observation), f.accountId) ||
    conflict([observation.orderId, observation.order_id], order.brokerOrderId) ||
    conflict(refs(observation), order.clientOrderId) ||
    conflict([observation.symbol, observation.ticker], f.symbol) ||
    conflict([observation.instrumentId, observation.conid, observation.conidEx], f.conid) ||
    conflict(
      [observation.sec_type, observation.secType],
      f.assetClass === 'OPTION' ? 'OPT' : 'STK',
    ) ||
    conflict([observation.currency, observation.cashCcy], f.currency) ||
    (observation.side != null && observation.side !== f.side)
  );
}
function equalQuantity(value: unknown, amount: bigint): boolean {
  return (typeof value === 'string' || typeof value === 'number') && quantity(value) === amount;
}
export function quantityAliasesDisagree(o: Row): boolean {
  try {
    for (const [a, b] of [
      [o.totalSize, o.quantity],
      [o.remainingQuantity, o.remaining],
      [o.filledQuantity, o.filled],
    ]) {
      if (
        a != null &&
        b != null &&
        ((typeof a !== 'string' && typeof a !== 'number') || !equalQuantity(b, quantity(a)!))
      )
        return true;
    }
    return false;
  } catch {
    return true;
  }
}
interface Group {
  byId: Map<string, Row[]>;
  byClient: Map<string, Row[]>;
  families: Map<string, number>;
  unassigned: Set<string>;
}
function add(index: Map<string, Row[]>, key: unknown, row: Row): void {
  const id = text(key);
  if (!id) return;
  const group = index.get(id);
  if (group) group.push(row);
  else index.set(id, [row]);
}
/** One index per snapshot. The recent window cannot independently establish a terminal status. */
export function indexExecutions(executions: readonly unknown[]): Group {
  const byId = new Map<string, Row[]>();
  const byClient = new Map<string, Row[]>();
  const families = new Map<string, number>();
  const unassigned = new Set<string>();
  for (const v of executions) {
    const row = fields(v);
    const raw = fields(row.raw);
    const ids = new Set([row.orderId, row.order_id, raw.orderId, raw.order_id].map(text));
    const references = new Set([...refs(row), ...refs(raw)].map(text));
    ids.delete(null);
    references.delete(null);
    for (const id of ids) add(byId, id, row);
    for (const id of references) add(byClient, id, row);
    if (!ids.size && !references.size) {
      for (const id of [row.instrumentId, row.conid, raw.conid]) {
        const key = text(id);
        if (key) unassigned.add(key);
      }
    }
    const family = executionFamily(row.executionId ?? raw.execution_id);
    if (family) families.set(family, (families.get(family) ?? 0) + 1);
  }
  return { byId, byClient, families, unassigned };
}
/** Veto contradictory observations. No write, no receipt creation and no inference from an empty page. */
export function conflictingExecutions(index: Group, order: BudgetOrder, latest: number): boolean {
  const id = order.brokerOrderId;
  const f = order.fields;
  if (f.conid != null && index.unassigned.has(String(f.conid))) return true;
  const rows = new Set([
    ...(id ? (index.byId.get(id) ?? []) : []),
    ...(index.byClient.get(order.clientOrderId) ?? []),
  ]);
  if (!rows.size) return false;
  const start = sourceTime(order.budgetSubmittedAt ?? order.submissionStartedAt);
  if (!id || start === null || !Number.isFinite(latest) || !f.side || !f.conid || !f.assetClass)
    return true;
  const accepted = f.side === 'BUY' ? ['BOT', 'BUY', 'B'] : ['SLD', 'SELL', 'S'];
  try {
    const expected = quantity(order.receipt?.filledQuantity);
    if (!expected) return true;
    let total = 0n;
    for (const row of rows) {
      const raw = fields(row.raw);
      const observed = sourceTime(row.asOf);
      const family = executionFamily(row.executionId);
      if (
        !family ||
        index.families.get(family) !== 1 ||
        observed === null ||
        observed < start ||
        observed > latest ||
        row.accountId !== f.accountId ||
        text(row.instrumentId) !== text(f.conid) ||
        row.currency !== f.currency ||
        typeof row.side !== 'string' ||
        !accepted.includes(row.side) ||
        conflict([raw.execution_id], row.executionId) ||
        (raw.side != null && (typeof raw.side !== 'string' || !accepted.includes(raw.side)))
      )
        return true;
      for (const value of [row, raw]) {
        if (orderIdentityChanged({ ...value, side: f.side }, order)) return true;
      }
      if (typeof row.quantity !== 'number' && typeof row.quantity !== 'string') return true;
      const size = quantity(row.quantity);
      if (
        !size ||
        (raw.size != null && !equalQuantity(raw.size, size)) ||
        (f.assetClass === 'OPTION' && size % 1000000n !== 0n)
      )
        return true;
      total += size;
      if (total > expected) return true;
    }
    return total !== expected;
  } catch {
    return true;
  }
}
