interface ObservedOrderQuantities {
  fields: { quantity?: number; assetClass?: 'STOCK' | 'OPTION' };
  receipt?: {
    status?: string | null;
    filledQuantity?: string | number | null;
    remainingQuantity?: string | number | null;
    snapshot?: boolean | null;
  } | null;
}
interface OrderReceiptQuantities {
  consistent: boolean;
  terminal: boolean;
  releasesAllocation: boolean;
}
const invalid: OrderReceiptQuantities = Object.freeze({
  consistent: false,
  terminal: false,
  releasesAllocation: false,
});
export function quantity(value: string | number | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  if (!/^\d{1,16}(?:\.\d{1,6})?$/.test(text)) throw new Error('Invalid observed quantity');
  const [whole = '', fraction = ''] = text.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
}
/** A status word cannot erase missing, contradictory or partially filled quantity evidence. */
export function orderReceiptQuantities(order: ObservedOrderQuantities): OrderReceiptQuantities {
  const receipt = order.receipt;
  if (!receipt) return { consistent: true, terminal: false, releasesAllocation: false };
  const totalNumber = order.fields.quantity;
  if (totalNumber === undefined || !Number.isSafeInteger(totalNumber) || totalNumber <= 0)
    return invalid;
  try {
    const total = BigInt(totalNumber) * 1000000n;
    const filled = quantity(receipt.filledQuantity);
    const remaining = quantity(receipt.remainingQuantity);
    if (
      [filled, remaining].some(
        (value) =>
          value !== null &&
          (value > total || (order.fields.assetClass === 'OPTION' && value % 1000000n !== 0n)),
      )
    )
      return invalid;
    const zeroFillTermination = ['Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(
      receipt.status ?? '',
    );
    const terminal =
      receipt.snapshot === true && (zeroFillTermination || receipt.status === 'Filled');
    if (terminal) {
      if (filled === null || remaining !== 0n || (receipt.status === 'Filled' && filled !== total))
        return invalid;
    } else if (
      (filled !== null || remaining !== null) &&
      (receipt.snapshot === true || (filled !== null && remaining !== null))
    ) {
      if (filled === null || remaining === null || filled + remaining !== total) return invalid;
    }
    return {
      consistent: true,
      terminal,
      releasesAllocation: terminal && zeroFillTermination && filled === 0n,
    };
  } catch {
    return invalid;
  }
}

/** Preserve known cumulative fills. Broker corrections require explicit reconciliation. */
export function preservesObservedFill(
  previous: ObservedOrderQuantities,
  receipt: ObservedOrderQuantities['receipt'],
): boolean {
  // Invalid historical quantities are not evidence from which to invent a lower bound.
  if (!orderReceiptQuantities(previous).consistent) return true;
  try {
    const before = quantity(previous.receipt?.filledQuantity);
    if (before === null || before === 0n) return true;
    const after = quantity(receipt?.filledQuantity);
    return after !== null && after >= before;
  } catch {
    return false;
  }
}
