import { type IbkrPaperTransport, readPaperOrderBook } from './ibkr-paper-transport.ts';
import {
  AmendmentOrdersSchema,
  AmendmentOpenOrderSchema,
  AmendmentDetailSchema,
} from '../../contracts/src/ibkr-amendment.ts';
import { paperOrderAccount, paperOwnerMatches } from '../../contracts/src/ibkr-paper.ts';
import { AmendmentSnapshotSchema } from '../../contracts/src/paper-amendment.ts';
import type { AmendmentTerms, AmendmentSnapshot } from '../../contracts/src/paper-amendment.ts';
import { checkAmendment } from '../../domain/src/paper-amendment.ts';

function consistent(value: unknown): asserts value {
  checkAmendment(value, 'AMENDMENT_OBSERVATION');
}
/** Never derive a limit from a localized description, last trade, bid, ask or fill. */
export async function inspectPaperOrder(
  gateway: IbkrPaperTransport,
  terms: AmendmentTerms,
  signal?: AbortSignal,
): Promise<AmendmentSnapshot> {
  const { fields: f, brokerOrderId, clientOrderId } = terms;
  const parsed = AmendmentOrdersSchema.safeParse(
    await readPaperOrderBook(gateway, f.accountId, signal),
  );
  consistent(parsed.success && paperOwnerMatches(parsed.data, f.accountId));
  const matches = parsed.data.orders.filter(
    (v) => v.orderId === brokerOrderId || v.order_ref === clientOrderId,
  );
  const unique = matches[0];
  consistent(
    matches.length === 1 &&
      unique &&
      unique.orderId === brokerOrderId &&
      unique.order_ref === clientOrderId,
  );
  for (const row of parsed.data.orders) {
    const account = paperOrderAccount(row);
    consistent(account);
    if (row === unique) consistent(account === f.accountId);
    else if (account === f.accountId && row.conid === f.conid)
      consistent(['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(row.status));
  }
  const order = AmendmentOpenOrderSchema.safeParse(unique);
  consistent(order.success);
  const v = order.data;
  consistent(
    v.conid === f.conid &&
      v.side === f.side &&
      v.timeInForce === f.timeInForce &&
      v.ticker === f.symbol &&
      v.totalSize === f.quantity &&
      v.filledQuantity <= f.quantity &&
      v.remainingQuantity <= f.quantity,
  );
  const limit = v.limitPrice ?? v.price;
  consistent(limit);
  const full = AmendmentDetailSchema.safeParse(
    await gateway.request('GET', '/iserver/account/order/status/' + brokerOrderId, { signal }),
  );
  consistent(full.success);
  const info = full.data;
  consistent(
    info.account === f.accountId &&
      info.order_id === brokerOrderId &&
      info.conid === f.conid &&
      info.symbol === f.symbol &&
      info.tif === f.timeInForce &&
      (info.side === f.side || info.side === f.side[0]) &&
      info.total_size === f.quantity &&
      info.cum_fill === v.filledQuantity &&
      info.size === v.remainingQuantity &&
      info.order_status === v.status &&
      (!info.limit_price || Number(info.limit_price) === Number(limit)),
  );
  const frozen = AmendmentSnapshotSchema.safeParse({
    accountId: f.accountId,
    clientOrderId,
    brokerOrderId,
    isPaper: true,
    observedAt: new Date(gateway.now()).toISOString(),
    limitPrice: limit,
    filledQuantity: v.filledQuantity,
    remainingQuantity: v.remainingQuantity,
    status: v.status,
    editable:
      !info.order_not_editable &&
      !info.deactivate_order &&
      (!info.editable_fields ||
        /(?:^|[,\s|])(?:price|limit_price|lmtprice)(?:$|[,\s|])/i.test(info.editable_fields)),
  });
  consistent(frozen.success);
  return frozen.data;
}
