import { observeRollLeg } from './wheel-roll.ts';
import type { OrderRecord } from './order-state.ts';

export interface RollExecutionRow {
  executionId?: string | null;
  accountId?: string | null;
  orderRef?: string | null;
  instrumentId?: string | null;
  side?: string | null;
  currency?: string | null;
  quantity?: string | number | null;
  price?: string | number | null;
  commission?: string | number | null;
  netAmount?: string | number | null;
  asOf?: string | null;
}
export interface RollCashLeg {
  orderId: string;
  status: 'MATCHED_OBSERVED_FILLS' | 'UNRESOLVED';
  observedQuantity: number | null;
  matchedQuantity: number;
  grossCents: string | null;
  feesCents: string | null;
  netCashCents: string | null;
  issues: string[];
  rows: {
    executionId: string;
    rowIndexes: number[];
    quantity: string;
    price: string;
    commission: string;
    asOf: string;
    grossCents: string;
    feesCents: string;
    netCashCents: string;
    sourceNetAmount: string | number | null;
  }[];
}
function decimal(value: unknown, scale: number): bigint | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (
    typeof value === 'number' &&
    (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
  )
    return null;
  const s = String(value);
  if (!new RegExp(`^(?:0|[1-9]\\d{0,17})(?:\\.\\d{1,${Math.max(1, scale)}})?$`).test(s))
    return null;
  const [whole, fraction = ''] = s.split('.');
  if (fraction.length > scale) return null;
  return BigInt(whole!) * 10n ** BigInt(scale) + BigInt(fraction.padEnd(scale, '0') || '0');
}
function validTime(value: string | null | undefined): value is string {
  if (
    !value ||
    !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      value,
    )
  )
    return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day > 0 && day <= days && Number.isFinite(Date.parse(value));
}
/** Snapshot-scoped evidence only: absence is not zero fees or a settled balance. */
export function rollExecutionCash(
  order: OrderRecord,
  executions: readonly RollExecutionRow[] | null,
): RollCashLeg {
  const observation = observeRollLeg(order);
  const result: RollCashLeg = {
    orderId: order.id,
    status: 'UNRESOLVED',
    observedQuantity: observation.filledQuantity,
    matchedQuantity: 0,
    grossCents: null,
    feesCents: null,
    netCashCents: null,
    issues: [],
    rows: [],
  };
  if (
    !observation.completeSnapshot ||
    ['UNKNOWN', 'SUBMITTING', 'AWAITING_BROKER_REPLY'].includes(observation.state)
  )
    result.issues.push('ORDER_OBSERVATION_INCOMPLETE');
  if (executions === null) result.issues.push('EXECUTIONS_UNAVAILABLE');
  const references = [order.clientOrderId, order.brokerOrderId].filter(Boolean);
  const groups = new Map<string, { row: RollExecutionRow; indexes: number[]; conflict: boolean }>();
  for (const [index, row] of (executions ?? []).entries()) {
    if (!row.orderRef || !references.includes(row.orderRef)) {
      if (
        row.accountId === order.fields.accountId &&
        row.instrumentId === String(order.fields.conid)
      )
        result.issues.push('UNATTRIBUTED_CONTRACT_EXECUTION');
      continue;
    }
    if (!row.executionId || row.executionId.trim() !== row.executionId) {
      result.issues.push('EXECUTION_ID_MISSING');
      continue;
    }
    const previous = groups.get(row.executionId);
    if (previous) {
      previous.indexes.push(index);
      if (JSON.stringify(previous.row) !== JSON.stringify(row)) previous.conflict = true;
    } else groups.set(row.executionId, { row, indexes: [index], conflict: false });
  }
  let gross = 0n;
  let fees = 0n;
  for (const [executionId, item] of groups) {
    const { row } = item;
    if (
      item.conflict ||
      (executions ?? []).some(
        (other) =>
          other.executionId === executionId && JSON.stringify(other) !== JSON.stringify(row),
      )
    ) {
      result.issues.push('EXECUTION_ID_CONFLICT');
      continue;
    }
    if (
      row.accountId !== order.fields.accountId ||
      row.instrumentId !== String(order.fields.conid) ||
      row.side !== order.fields.side ||
      row.currency !== 'USD'
    ) {
      result.issues.push('EXECUTION_IDENTITY_MISMATCH');
      continue;
    }
    const quantity = decimal(row.quantity, 0);
    const price = decimal(row.price, 8);
    const commission = decimal(row.commission, 2);
    const multiplier = order.fields.multiplier;
    if (
      quantity === null ||
      quantity <= 0n ||
      quantity > BigInt(Number.MAX_SAFE_INTEGER) ||
      price === null ||
      commission === null ||
      !Number.isSafeInteger(multiplier) ||
      !multiplier ||
      multiplier < 1
    ) {
      result.issues.push('EXECUTION_VALUE_UNKNOWN');
      continue;
    }
    if (!validTime(row.asOf)) {
      result.issues.push('EXECUTION_TIME_UNKNOWN');
      continue;
    }
    const raw = quantity * price * BigInt(multiplier);
    if (raw % 1000000n !== 0n) {
      result.issues.push('SUBCENT_CASH');
      continue;
    }
    if (result.matchedQuantity + Number(quantity) > Number.MAX_SAFE_INTEGER) {
      result.issues.push('QUANTITY_OVERFLOW');
      continue;
    }
    const amount = raw / 1000000n;
    gross += amount;
    fees += commission;
    result.matchedQuantity += Number(quantity);
    result.rows.push({
      executionId,
      rowIndexes: item.indexes,
      quantity: String(row.quantity),
      price: String(row.price),
      commission: String(row.commission),
      asOf: row.asOf,
      grossCents: amount.toString(),
      feesCents: commission.toString(),
      netCashCents: ((order.fields.side === 'BUY' ? -amount : amount) - commission).toString(),
      sourceNetAmount: row.netAmount ?? null,
    });
  }
  if (result.matchedQuantity !== result.observedQuantity)
    result.issues.push('FILLED_QUANTITY_MISMATCH');
  if (result.rows.length === 0) result.issues.push('NO_CONFIRMED_EXECUTION_COSTS');
  result.issues = [...new Set(result.issues)];
  if (result.issues.length === 0) {
    result.status = 'MATCHED_OBSERVED_FILLS';
    result.grossCents = gross.toString();
    result.feesCents = fees.toString();
    result.netCashCents = ((order.fields.side === 'BUY' ? -gross : gross) - fees).toString();
  }
  return result;
}
