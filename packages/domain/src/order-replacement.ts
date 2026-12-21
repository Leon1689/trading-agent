import { orderReceiptQuantities } from './order-receipt-quantities.ts';
import type { OrderRecord, OrderFields } from './order-state.ts';

function wholeQuantity(value: unknown): number | null {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+(?:\.0+)?$/.test(value)))
    return null;
  const quantity = Number(value);
  return Number.isSafeInteger(quantity) && quantity >= 0 ? quantity : null;
}

/** A cancellation request acknowledgement or missing order is not a final snapshot. */
export function cancelledFilledQuantity(row: OrderRecord): number | null {
  const receipt = row.receipt;
  const filled = wholeQuantity(receipt?.filledQuantity);
  if (
    row.status !== 'ACKNOWLEDGED' ||
    row.lookupGap ||
    !orderReceiptQuantities(row).terminal ||
    !row.brokerOrderId ||
    receipt?.snapshot !== true ||
    String(receipt.orderId) !== row.brokerOrderId ||
    !['Cancelled', 'Canceled'].includes(receipt.status ?? '') ||
    !Number.isSafeInteger(row.fields.quantity) ||
    filled === null ||
    filled > (row.fields.quantity ?? -1) ||
    wholeQuantity(receipt.remainingQuantity) !== 0
  )
    return null;
  return filled;
}

/** Replacement retains contract, account, side, opening/closing effect and all execution terms. */
export function sameReplacementInstrument(before: OrderFields, after: OrderFields): boolean {
  return Object.keys({ ...before, ...after }).every(
    (key) =>
      key === 'quantity' ||
      key === 'limitPrice' ||
      Reflect.get(before, key) === Reflect.get(after, key),
  );
}
