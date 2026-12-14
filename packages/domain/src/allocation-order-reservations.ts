import { TradingError } from './trading-error.ts';

export interface AllocationStockOrder {
  orderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  remainingQuantity: number;
  limitPriceMinor: string;
  cashReservedMinor: string;
}
export interface AllocationOpenStockOrders {
  cashBasis: 'TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS';
  coverageConfirmed: true;
  noOtherObligations: true;
  cashIncludesFees: true;
  orders: AllocationStockOrder[];
}
export interface AllocationReservationSummary {
  cashReservedMinor: string;
  availableAfterReservationsMinor: string;
  blockedSymbols: string[];
  reservedShares: { symbol: string; quantity: number }[];
}

/** One explicitly confirmed account snapshot; reservations never reduce reported NAV. */
export function allocationOrderReservations(
  cash: bigint,
  positions: readonly { symbol: string; quantity: number }[],
  input: AllocationOpenStockOrders,
): AllocationReservationSummary {
  const holdings = new Map(positions.map((row) => [row.symbol, BigInt(row.quantity)]));
  const shares = new Map<string, bigint>();
  const ids = new Set<string>();
  const symbols = new Set<string>();
  let reserved = 0n;
  for (const order of input.orders) {
    if (ids.has(order.orderId) || !holdings.has(order.symbol))
      throw new TradingError(
        'ALLOCATION_ORDER_IDENTITY',
        '挂单身份重复或未在完整股票清单中找到标的，不能核算占用。',
        409,
      );
    ids.add(order.orderId);
    symbols.add(order.symbol);
    const quantity = BigInt(order.remainingQuantity);
    const hold = BigInt(order.cashReservedMinor);
    if (order.side === 'BUY' && hold < quantity * BigInt(order.limitPriceMinor))
      throw new TradingError(
        'ALLOCATION_ORDER_CASH',
        '买入挂单现金占用不能小于剩余股数乘限价；费用须另行计入该占用。',
        409,
      );
    reserved += hold;
    if (order.side === 'SELL') {
      const total = (shares.get(order.symbol) ?? 0n) + quantity;
      if (total > holdings.get(order.symbol)!)
        throw new TradingError(
          'ALLOCATION_ORDER_SHARES',
          '卖出挂单剩余股数超过当前持仓，不能依赖未成交买单覆盖。',
          409,
        );
      shares.set(order.symbol, total);
    }
  }
  if (reserved > cash)
    throw new TradingError('ALLOCATION_ORDER_CASH', '挂单现金占用超过快照总现金。', 409);
  return {
    cashReservedMinor: reserved.toString(),
    availableAfterReservationsMinor: (cash - reserved).toString(),
    blockedSymbols: [...symbols].sort(),
    reservedShares: [...shares]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([symbol, quantity]) => ({
        symbol,
        quantity: Number(quantity),
      })),
  };
}
