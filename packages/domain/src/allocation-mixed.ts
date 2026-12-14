import { TradingError } from './trading-error.ts';
export type AllocationAsset = 'STOCK' | 'ETF' | 'OPTION';
export type Security = {
  symbol: string;
  quantity: number;
  priceMinor: string;
  assetClass?: 'STOCK' | 'ETF';
};
export interface AllocationContract {
  underlyingSymbol: string;
  expiration: string;
  right: 'CALL' | 'PUT';
  strikeMinor: string;
  multiplier: 100;
}
type Option = AllocationContract & { symbol: string; quantity: number; priceMinor: string };
export interface MixedCoverage {
  cashBasis: 'GROSS_BEFORE_RESERVES';
  delivery: 'STANDARD_PHYSICAL_FULL_COVER';
  completePositionsAndOrders: true;
  feesIncluded: true;
  noOtherObligations: true;
  options: Option[];
  orders: {
    orderId: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    positionEffect: 'OPEN' | 'CLOSE';
    remainingQuantity: number;
    limitPriceMinor: string;
    cashReservedMinor: string;
  }[];
}
type Shares = {
  symbol: string;
  held: number;
  orders: number;
  delivery: number;
  plannedDelivery: number;
  plannedSales: number;
  free: number;
};
export interface MixedReservations {
  optionValueMinor: string;
  orderCashMinor: string;
  deliveryCashMinor: string;
  plannedDeliveryCashMinor: string;
  availableBeforeBuysMinor: string;
  availableAfterBuysMinor: string;
  blockedSymbols: string[];
  shares: Shares[];
  options: {
    symbol: string;
    held: number;
    pendingOpen: number;
    pendingClose: number;
    deliveryCashMinor: string;
    deliveryShares: number;
  }[];
}
export type Instrument = {
  symbol: string;
  quantity: number;
  priceMinor: string;
  assetClass?: AllocationAsset;
  option?: AllocationContract;
};
function reject(code: string): never {
  throw new TradingError(
    code,
    code === 'ALLOCATION_MIXED_COVER'
      ? '未完成订单与全部交割义务不能由现有持仓和现金覆盖。'
      : '混合资产身份、到期日、订单方向或数量不一致。',
    409,
  );
}
export interface CoverageState {
  instruments: Instrument[];
  shares: Map<string, Shares>;
  orderCash: bigint;
  deliveryCash: bigint;
  optionValue: bigint;
  summary: MixedReservations;
}
function contractId(contract: AllocationContract): string {
  const date = contract.expiration.replaceAll('-', '').slice(2);
  return (
    contract.underlyingSymbol +
    date +
    contract.right[0] +
    (BigInt(contract.strikeMinor) * 10n).toString().padStart(8, '0')
  );
}
/** Reserve every physical delivery independently. Unfilled closes release no collateral. */
export function mixedCoverage(
  positions: Security[],
  mixed: MixedCoverage,
  evaluatedAt: string,
): CoverageState {
  const shares = new Map<string, Shares>();
  for (const row of positions) {
    if (!row.assetClass || shares.has(row.symbol)) reject('ALLOCATION_MIXED_IDENTITY');
    shares.set(row.symbol, {
      symbol: row.symbol,
      held: row.quantity,
      orders: 0,
      delivery: 0,
      plannedDelivery: 0,
      plannedSales: 0,
      free: row.quantity,
    });
  }
  const instruments: Instrument[] = [...positions];
  const options = new Map<string, Option>();
  const day = new Date(evaluatedAt).toISOString().slice(0, 10);
  let optionValue = 0n;
  for (const row of mixed.options) {
    const { symbol, quantity, priceMinor, ...option } = row;
    if (
      !shares.has(row.underlyingSymbol) ||
      shares.has(symbol) ||
      options.has(symbol) ||
      symbol !== contractId(row)
    )
      reject('ALLOCATION_MIXED_IDENTITY');
    if (row.expiration <= day) reject('ALLOCATION_OPTION_EXPIRY');
    options.set(symbol, row);
    instruments.push({ symbol, quantity, priceMinor, option, assetClass: 'OPTION' });
    optionValue += BigInt(quantity) * BigInt(priceMinor) * BigInt(row.multiplier);
  }
  const blocked = new Set<string>();
  const opened = new Map<string, number>();
  const closed = new Map<string, number>();
  const ids = new Set<string>();
  let orderCash = 0n;
  for (const order of mixed.orders) {
    const { symbol, remainingQuantity: size, positionEffect, side } = order;
    const holding = shares.get(symbol);
    const contract = options.get(symbol);
    if (ids.has(order.orderId) || (!holding && !contract)) reject('ALLOCATION_ORDER_IDENTITY');
    ids.add(order.orderId);
    blocked.add(symbol);
    const hold = BigInt(order.cashReservedMinor);
    if (
      side === 'BUY' &&
      hold < BigInt(order.limitPriceMinor) * BigInt(size) * BigInt(contract?.multiplier ?? 1)
    )
      reject('ALLOCATION_ORDER_CASH');
    orderCash += hold;
    if (holding) {
      if ((side === 'BUY') !== (positionEffect === 'OPEN')) reject('ALLOCATION_MIXED_IDENTITY');
      if (side === 'SELL') holding.orders += size;
    } else if (contract) {
      if (positionEffect === 'CLOSE') {
        const count = (closed.get(symbol) ?? 0) + size;
        if (count > Math.abs(contract.quantity) || (side === 'BUY') !== contract.quantity < 0)
          reject('ALLOCATION_OPTION_ORDER');
        closed.set(symbol, count);
      } else {
        const sign = side === 'BUY' ? 1 : -1;
        const prior = opened.get(symbol) ?? 0;
        if (
          contract.quantity * sign < 0 ||
          prior * sign < 0 ||
          Math.abs(prior) + size + Math.abs(contract.quantity) > 1_000_000
        )
          reject('ALLOCATION_OPTION_ORDER');
        opened.set(symbol, prior + sign * size);
      }
    }
  }
  let deliveryCash = 0n;
  const contracts: MixedReservations['options'] = [];
  for (const row of options.values()) {
    const pendingOpen = opened.get(row.symbol) ?? 0;
    const held = row.quantity + pendingOpen;
    const units = Math.abs(held) * row.multiplier;
    const receivesShares = held < 0 === (row.right === 'PUT');
    const deliveryShares = receivesShares ? 0 : units;
    const cash = receivesShares ? BigInt(units) * BigInt(row.strikeMinor) : 0n;
    deliveryCash += cash;
    shares.get(row.underlyingSymbol)!.delivery += deliveryShares;
    contracts.push({
      symbol: row.symbol,
      held: row.quantity,
      pendingOpen,
      pendingClose: closed.get(row.symbol) ?? 0,
      deliveryCashMinor: String(cash),
      deliveryShares,
    });
  }
  for (const row of shares.values()) {
    row.free = row.held - row.delivery - row.orders;
    if (row.free < 0) reject('ALLOCATION_MIXED_COVER');
  }
  const summary: MixedReservations = {
    optionValueMinor: String(optionValue),
    orderCashMinor: String(orderCash),
    deliveryCashMinor: String(deliveryCash),
    plannedDeliveryCashMinor: '0',
    availableBeforeBuysMinor: '0',
    availableAfterBuysMinor: '0',
    blockedSymbols: [...blocked].sort(),
    shares: [...shares.values()].sort((a, b) => a.symbol.localeCompare(b.symbol)),
    options: contracts.sort((a, b) => a.symbol.localeCompare(b.symbol)),
  };
  return { instruments, shares, orderCash, deliveryCash, optionValue, summary };
}
