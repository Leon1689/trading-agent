import type { BudgetOrder } from './execution-budget.ts';
import { executionFamily } from './recent-fills.ts';
import { quantity } from './order-receipt-quantities.ts';
import {
  text,
  conflict,
  refs,
  contracts,
  orderIdentityChanged,
  decimalAliasesConflict,
  executionPriceConflict,
} from './order-observation.ts';
import { sourceTime } from './value-account.ts';

type Row = Record<string, unknown>;
function fields(value: unknown): Row {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {};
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
      for (const id of [...contracts(row), ...contracts(raw)]) {
        const key = text(id);
        if (key) unassigned.add(key);
      }
    }
    const keys = [row.executionId, row.execution_id, raw.executionId, raw.execution_id];
    for (const family of new Set(keys.map(executionFamily))) {
      if (family) families.set(family, (families.get(family) ?? 0) + 1);
    }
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
        executionPriceConflict(f.side, f.limitPrice, row.price, raw.price) ||
        conflict([raw.execution_id, raw.executionId, row.execution_id], row.executionId) ||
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
        decimalAliasesConflict(row.quantity, row.size, raw.size, raw.quantity) ||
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
