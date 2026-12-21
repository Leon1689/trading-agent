import { PaperSeparateStatusSchema, type PaperOrder } from '../../contracts/src/ibkr-paper.ts';
import { orderReceiptQuantities } from '../../domain/src/order-receipt-quantities.ts';
import { orderAliasesDisagree, orderIdentityChanged } from '../../domain/src/order-observation.ts';

/** Validate a second, narrow read without constructing a working order or a settlement. */
export function verifiedDetail(
  response: unknown,
  f: PaperOrder,
  clientOrderId: string,
  id: string,
): ReturnType<typeof PaperSeparateStatusSchema.parse> | null {
  const d = PaperSeparateStatusSchema.safeParse(response).data;
  if (
    !d ||
    orderAliasesDisagree(d, 'DETAIL') ||
    orderIdentityChanged({ ...d, side: f.side }, { fields: f, clientOrderId, brokerOrderId: id }) ||
    d.order_id !== id ||
    d.account !== f.accountId ||
    [d.accountId, d.acctId, d.acct].some((a) => a != null && a !== f.accountId) ||
    (d.order_ref != null && d.order_ref !== clientOrderId) ||
    Number(d.conid) !== f.conid ||
    d.symbol !== f.symbol ||
    d.sec_type !== (f.assetClass === 'STOCK' ? 'STK' : 'OPT') ||
    (d.side !== f.side && d.side !== f.side[0]) ||
    !/^\d+(?:\.0+)?$/.test(d.total_size) ||
    Number(d.total_size) !== f.quantity ||
    !orderReceiptQuantities({
      fields: f,
      receipt: {
        status: d.order_status,
        snapshot: true,
        filledQuantity: d.cum_fill,
        remainingQuantity: d.size,
      },
    }).consistent
  )
    return null;
  return d;
}
