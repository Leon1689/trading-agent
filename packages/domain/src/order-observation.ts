type Row = Record<string, unknown>;
export interface OrderIdentity {
  fields: {
    accountId?: string;
    symbol?: string;
    conid?: number;
    currency?: string;
    assetClass?: string;
    side?: string;
    type?: string;
  };
  brokerOrderId?: string;
  clientOrderId: string;
}
export function text(x: unknown): string | null {
  return typeof x === 'string' && x.length > 0
    ? x
    : typeof x === 'number' && Number.isSafeInteger(x)
      ? String(x)
      : null;
}
export function conflict(aliases: unknown[], expected: unknown): boolean {
  return aliases.some((x) => x != null && (text(x) === null || text(x) !== text(expected)));
}
export function refs(row: Row): unknown[] {
  return [row.orderRef, row.order_ref, row.clientOrderId, row.cOID, row.local_order_id];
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
    row.order_clearing_account,
  ];
}
export function contracts(row: Row): unknown[] {
  return [row.instrumentId, row.conid, row.conidEx, row.conidex];
}
function orderType(type: unknown): unknown {
  if (type === 'LMT' || type === 'Limit') return 'LIMIT';
  if (type === 'MKT' || type === 'Market') return 'MARKET';
  return type;
}
/** Explicit aliases must agree, including when the broker returns two names for one field. */
export function orderIdentityChanged(observation: Row, order: OrderIdentity): boolean {
  const f = order.fields;
  return (
    conflict(owners(observation), f.accountId) ||
    conflict([observation.orderId, observation.order_id], order.brokerOrderId) ||
    conflict(refs(observation), order.clientOrderId) ||
    conflict([observation.symbol, observation.ticker], f.symbol) ||
    conflict(contracts(observation), f.conid) ||
    (f.type !== undefined &&
      conflict([orderType(observation.orderType), orderType(observation.order_type)], f.type)) ||
    conflict(
      [observation.sec_type, observation.secType],
      f.assetClass === 'OPTION' ? 'OPT' : 'STK',
    ) ||
    conflict([observation.currency, observation.cashCcy], f.currency) ||
    (observation.side != null && observation.side !== f.side)
  );
}
/** Secondary keys can disclose a collision. They never replace the primary list keys. */
export function mentionsOrder(row: Row, client: string, id?: string): boolean {
  return (
    refs(row).includes(client) ||
    (id !== undefined && [row.orderId, row.order_id].some((x) => text(x) === id))
  );
}
export function canonicalOrderStatus(status: unknown): unknown {
  if (status === 'Canceled') return 'Cancelled';
  if (status === 'Partially Filled') return 'PartiallyFilled';
  return status;
}
function aliasesConflict(values: unknown[]): boolean {
  const present = values.filter((value) => value != null);
  return present.length > 1 && conflict(present, present[0]);
}
/** Order and FX observations use up to ten fractional digits. Executions and
 * stock/option receipts also enforce their own stricter precision limits. */
function decimal(v: unknown): bigint | null {
  if (typeof v !== 'number' && typeof v !== 'string') return null;
  const match = /^(\d{1,16})(?:\.(\d{1,10}))?$/.exec(String(v));
  if (!match) return null;
  return BigInt(match[1] + (match[2] ?? '').padEnd(10, '0'));
}
// A missing execution price gives no extra evidence. Any reported price
// must be positive and no worse than the approved limit, even for partial fills.
export function executionPriceConflict(
  side: 'BUY' | 'SELL',
  limit: unknown,
  ...prices: unknown[]
): boolean {
  const reported = prices.filter((v) => v != null);
  if (!reported.length) return false;
  const ceiling = decimal(limit);
  const fill = decimal(reported[0]);
  return (
    ceiling === null ||
    !fill ||
    decimalAliasesConflict(...reported) ||
    (side === 'BUY' ? fill > ceiling : fill < ceiling)
  );
}
export function decimalAliasesConflict(...values: unknown[]): boolean {
  const present = values.filter((v) => v != null);
  if (present.length < 2) return false;
  const first = decimal(present[0]);
  return first === null || present.slice(1).some((v) => decimal(v) !== first);
}
/** Compare only fields with the same meaning on this endpoint. Detail size
 * means remaining, trade size is one execution, and list size is not used. */
export function orderAliasesDisagree(row: Row, source: 'LIST' | 'DETAIL' = 'LIST'): boolean {
  return (
    aliasesConflict(owners(row)) ||
    aliasesConflict(refs(row)) ||
    aliasesConflict(contracts(row)) ||
    aliasesConflict([row.orderId, row.order_id]) ||
    aliasesConflict([row.symbol, row.ticker]) ||
    aliasesConflict([row.sec_type, row.secType]) ||
    aliasesConflict([row.currency, row.cashCcy]) ||
    aliasesConflict([row.timeInForce, row.tif]) ||
    aliasesConflict([orderType(row.orderType), orderType(row.order_type)]) ||
    aliasesConflict([canonicalOrderStatus(row.status), canonicalOrderStatus(row.order_status)]) ||
    decimalAliasesConflict(row.totalSize, row.total_size, row.quantity) ||
    decimalAliasesConflict(row.filledQuantity, row.filled, row.cum_fill) ||
    decimalAliasesConflict(
      row.remainingQuantity,
      row.remaining,
      source === 'DETAIL' ? row.size : undefined,
    ) ||
    decimalAliasesConflict(
      row.limitPrice,
      row.limit_price,
      source === 'LIST' && orderType(row.orderType ?? row.order_type ?? row.type) === 'LIMIT'
        ? row.price
        : undefined,
    )
  );
}
/** A terminal status alone cannot exclude a competing order from the book. */
export function hasTerminalQuantities(row: Row): boolean {
  const total = decimal(row.totalSize);
  const filled = decimal(row.filledQuantity);
  return (
    total !== null &&
    total > 0n &&
    filled !== null &&
    filled <= total &&
    decimal(row.remainingQuantity) === 0n &&
    (row.status !== 'Filled' || filled === total) &&
    (row.status !== 'Rejected' || filled === 0n)
  );
}
/** Bind a client reference to at most one broker id within this snapshot. */
export function reportedClients(rows: Iterable<Row>): Map<string, string | null> {
  const index = new Map<string, string | null>();
  for (const row of rows) {
    const id = text(row.orderId);
    for (const key of refs(row)) {
      const ref = text(key);
      if (ref) index.set(ref, index.has(ref) && index.get(ref) !== id ? null : id);
    }
  }
  return index;
}
