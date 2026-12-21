import type { IbkrPaperTransport } from './ibkr-paper-transport.ts';
import {
  AmendmentOrdersSchema,
  AmendmentOpenOrderSchema,
  AmendmentDetailSchema,
} from '../../contracts/src/ibkr-amendment.ts';
import { AmendmentSnapshotSchema } from '../../contracts/src/paper-amendment.ts';
import type { AmendmentTerms, AmendmentSnapshot } from '../../contracts/src/paper-amendment.ts';
import { checkAmendment } from '../../domain/src/paper-amendment.ts';
import {
  orderAliasesDisagree,
  orderIdentityChanged,
  mentionsOrder,
  hasTerminalQuantities,
  decimalAliasesConflict,
} from '../../domain/src/order-observation.ts';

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
  const list = async (
    force: boolean,
  ): Promise<ReturnType<typeof AmendmentOrdersSchema.safeParse>> =>
    AmendmentOrdersSchema.safeParse(
      await gateway.request('GET', '/iserver/account/orders', {
        signal,
        query: { accountId: f.accountId, force },
      }),
    );
  let parsed = await list(true);
  consistent(parsed.success);
  // A forced read can empty the cache. Only a subsequent read may supply the missing snapshot.
  if (!parsed.data.orders.length) parsed = await list(false);
  consistent(parsed.success && parsed.data.snapshot);
  const matches = parsed.data.orders.filter((v) => mentionsOrder(v, clientOrderId, brokerOrderId));
  const unique = matches[0];
  consistent(
    matches.length === 1 &&
      unique &&
      unique.orderId === brokerOrderId &&
      unique.order_ref === clientOrderId,
  );
  for (const row of parsed.data.orders) {
    consistent(!orderAliasesDisagree(row));
    const accounts = [row.account, row.acct, row.accountId].filter((a) => a !== undefined);
    consistent(accounts.length && accounts.every((x) => x === accounts[0]));
    if (row === unique)
      consistent(accounts[0] === f.accountId && !orderIdentityChanged(row, terms));
    else if (accounts[0] === f.accountId && row.conid === f.conid)
      consistent(
        ['Filled', 'Cancelled', 'Canceled', 'Expired', 'Rejected'].includes(row.status) &&
          hasTerminalQuantities(row),
      );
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
  const full = AmendmentDetailSchema.safeParse(
    await gateway.request('GET', '/iserver/account/order/status/' + brokerOrderId, { signal }),
  );
  consistent(full.success);
  const info = full.data;
  consistent(
    !orderAliasesDisagree(info, 'DETAIL') &&
      !orderIdentityChanged({ ...info, side: f.side }, terms),
  );
  // Use only an explicit price on the matched limit order or its independently checked detail.
  const limit = v.limitPrice ?? v.price ?? info.limit_price;
  consistent(limit);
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
      !decimalAliasesConflict(limit, info.limit_price, info.limitPrice, unique.limit_price),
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
