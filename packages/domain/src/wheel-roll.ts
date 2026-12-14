import { orderState } from './order-state.ts';
import type { OrderFields, OrderRecord } from './order-state.ts';

export interface RollLegObservation {
  id: string;
  revision: number;
  fields: OrderFields;
  state: string;
  brokerStatus: string | null;
  filledQuantity: number | null;
  remainingQuantity: number | null;
  completeSnapshot: boolean;
  terminal: boolean;
}
function whole(value: unknown): number | null {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value)))
    return null;
  const result = Number(value);
  return Number.isSafeInteger(result) && result >= 0 ? result : null;
}
/** A request acknowledgement is not a complete execution observation. */
export function observeRollLeg(row: OrderRecord): RollLegObservation {
  const receipt = row.receipt;
  const filled = whole(receipt?.filledQuantity);
  const remaining = whole(receipt?.remainingQuantity);
  const quantity = row.fields.quantity;
  const brokerStatus = receipt?.status ?? null;
  const terminalStatus = ['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(
    brokerStatus ?? '',
  );
  const knownStatus =
    terminalStatus ||
    ['Submitted', 'PreSubmitted', 'PendingCancel', 'PartiallyFilled'].includes(brokerStatus ?? '');
  const complete = Boolean(
    row.brokerOrderId &&
    receipt?.snapshot === true &&
    String(receipt.orderId) === row.brokerOrderId &&
    knownStatus &&
    Number.isSafeInteger(quantity) &&
    filled !== null &&
    remaining !== null &&
    filled <= (quantity ?? -1) &&
    remaining <= (quantity ?? -1) &&
    (terminalStatus ? remaining === 0 : filled + remaining === quantity) &&
    (brokerStatus !== 'Filled' || filled === quantity),
  );
  const state = orderState(row).kind;
  return {
    id: row.id,
    revision: row.revision,
    fields: row.fields,
    state,
    brokerStatus,
    filledQuantity: complete ? filled : null,
    remainingQuantity: complete ? remaining : null,
    completeSnapshot: complete,
    terminal:
      complete &&
      terminalStatus &&
      !['UNKNOWN', 'SUBMITTING', 'CANCEL_PENDING', 'AWAITING_BROKER_REPLY'].includes(state),
  };
}

export function validRollPair(close: OrderFields, open: OrderFields, accountId: string): boolean {
  const complete = (fields: OrderFields): boolean =>
    fields.assetClass === 'OPTION' &&
    fields.right === 'CALL' &&
    fields.accountId === accountId &&
    fields.currency === 'USD' &&
    fields.type === 'LIMIT' &&
    Boolean(
      fields.symbol &&
      fields.expiration &&
      fields.strike &&
      fields.limitPrice &&
      fields.conid &&
      fields.multiplier &&
      fields.quantity,
    );
  return (
    complete(close) &&
    complete(open) &&
    close.side === 'BUY' &&
    close.positionEffect === 'CLOSE' &&
    open.side === 'SELL' &&
    open.positionEffect === 'OPEN' &&
    close.symbol === open.symbol &&
    close.conid !== open.conid &&
    close.quantity === open.quantity &&
    close.multiplier === open.multiplier
  );
}

/** Price edits may be reviewed; changing the linked contract or quantity requires a new plan. */
export function sameRollIdentity(before: OrderFields, after: OrderFields): boolean {
  return Object.keys({ ...before, ...after }).every(
    (key) => key === 'limitPrice' || Reflect.get(before, key) === Reflect.get(after, key),
  );
}

function limitCents(fields: OrderFields): bigint | null {
  if (!fields.limitPrice || !fields.quantity || !fields.multiplier) return null;
  const [wholePart, fraction = ''] = fields.limitPrice.split('.');
  const units = BigInt(wholePart ?? '0') * 10000n + BigInt(fraction.padEnd(4, '0'));
  const result = units * BigInt(fields.quantity) * BigInt(fields.multiplier);
  return result % 100n === 0n ? result / 100n : null;
}
export function estimateRoll(
  close: OrderFields,
  open: OrderFields,
  closeFees: string,
  openFees: string,
): {
  closeDebitCents: string | null;
  openCreditCents: string | null;
  feesCents: string;
  netCreditCents: string | null;
} {
  const debit = limitCents(close);
  const credit = limitCents(open);
  const fees = BigInt(closeFees) + BigInt(openFees);
  return {
    closeDebitCents: debit?.toString() ?? null,
    openCreditCents: credit?.toString() ?? null,
    feesCents: fees.toString(),
    netCreditCents: debit === null || credit === null ? null : (credit - debit - fees).toString(),
  };
}
export function rollProgress(
  close: RollLegObservation,
  open: RollLegObservation,
): 'UNRESOLVED' | 'BOTH_FILLED' | 'CLOSE_ONLY' | 'OPEN_ONLY' | 'PARTIAL' | 'NO_FILLS' {
  if (
    !close.completeSnapshot ||
    !open.completeSnapshot ||
    [close, open].some((leg) =>
      ['UNKNOWN', 'SUBMITTING', 'AWAITING_BROKER_REPLY'].includes(leg.state),
    )
  )
    return 'UNRESOLVED';
  const oldFilled = close.filledQuantity ?? 0;
  const newFilled = open.filledQuantity ?? 0;
  if (
    close.terminal &&
    open.terminal &&
    oldFilled === close.fields.quantity &&
    newFilled === open.fields.quantity
  )
    return 'BOTH_FILLED';
  if (oldFilled > 0 && newFilled === 0) return 'CLOSE_ONLY';
  if (newFilled > 0 && oldFilled === 0) return 'OPEN_ONLY';
  return oldFilled > 0 || newFilled > 0 ? 'PARTIAL' : 'NO_FILLS';
}
