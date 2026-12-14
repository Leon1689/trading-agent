import type { OrderFields, OrderFieldName } from './order-state.ts';

/** A changed instrument cannot inherit its previous contract identification. */
export function mergeOrderFields(
  before: OrderFields,
  patch: OrderFields,
  clear: readonly OrderFieldName[] = [],
): OrderFields {
  const next = { ...before };
  for (const key of clear) delete next[key];
  Object.assign(next, patch);
  const identityChanged = (['symbol', 'assetClass', 'expiration', 'right', 'strike'] as const).some(
    (key) => next[key] !== before[key],
  );
  if (identityChanged && Object.keys(before).length > 0) {
    if (patch.conid === undefined || patch.conid === before.conid) {
      delete next.conid;
      delete next.multiplier;
    } else if (patch.multiplier === undefined) {
      delete next.multiplier;
    }
  }
  if (next.assetClass === 'STOCK') {
    delete next.expiration;
    delete next.right;
    delete next.strike;
    delete next.multiplier;
  }
  return next;
}
