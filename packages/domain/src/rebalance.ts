import { assertTrading as requireThat, TradingError } from './trading-error.ts';
import { localMoneyCents } from './local-paper.ts';
const moneyCents = (value: string | number): number =>
  localMoneyCents(value, (...args) => new TradingError(...args));
const money = (value: number): string => (value / 100).toFixed(2);
const symbolPattern = /^[A-Z0-9.-]{1,40}$/;
const METHOD_VERSION = 'research-1.0.0';
export interface RebalanceInput {
  currency: string;
  asOf?: string;
  inputSource?: string;
  cash: string | number;
  positions: { symbol: string; quantity: number; price: string | number }[];
  targetWeights: Record<string, number>;
  estimatedFeePerOrder: string | number;
  minimumTradeValue: string | number;
}
interface RebalanceOrder {
  symbol: string;
  assetClass: 'STOCK';
  side: 'BUY' | 'SELL';
  positionEffect: 'OPEN' | 'CLOSE';
  quantity: number;
  limitPrice: string;
  notional: string;
  estimatedFees: string;
  currency: string;
  status: 'RESEARCH_PREVIEW';
  executed: false;
}
export function planRebalanceDomain(input: RebalanceInput): RebalanceCalculation {
  const cashCents = moneyCents(input.cash);
  const fee = moneyCents(input.estimatedFeePerOrder);
  const minimum = moneyCents(input.minimumTradeValue);
  const seen = new Set<string>();
  const assets = input.positions.map((p) => {
    requireThat(!seen.has(p.symbol), 'INVALID_POSITIONS', '证券代码重复。');
    seen.add(p.symbol);
    const priceCents = moneyCents(p.price);
    requireThat(
      priceCents > 0 && Number.isSafeInteger(priceCents * p.quantity),
      'INVALID_POSITIONS',
      '价格必须为正且持仓金额在精确范围内。',
    );
    return { symbol: p.symbol, quantity: p.quantity, priceCents };
  });
  let weightSum = 0;
  for (const [symbol, weight] of Object.entries(input.targetWeights)) {
    requireThat(
      symbolPattern.test(symbol) && seen.has(symbol),
      'MISSING_PRICE',
      '每个目标标的必须有明确价格，零持仓也须提供。',
    );
    weightSum += weight;
  }
  requireThat(
    Object.keys(input.targetWeights).length > 0 && weightSum > 0 && weightSum <= 1 + 1e-9,
    'INVALID_WEIGHTS',
    '股票目标权重合计须大于0且不超过1，余量视为现金。',
  );
  const nav = assets.reduce((n, p) => n + p.quantity * p.priceCents, cashCents);
  requireThat(
    Number.isSafeInteger(nav) && nav > 0,
    'INVALID_NAV',
    '组合净值须为正且在精确整数范围内。',
  );
  // Reserve a fee for every asset conservatively before sizing. Unused fees remain cash.
  const feeReserve = assets.length * fee;
  const investable = nav - feeReserve;
  requireThat(
    Number.isSafeInteger(feeReserve) && investable >= 0,
    'FEE_COVERAGE',
    '组合不足以覆盖保守预留费用。',
  );
  const candidates = assets.map((asset) => {
    const weight = input.targetWeights[asset.symbol] ?? 0;
    const targetQuantity = Math.floor((investable * weight) / asset.priceCents);
    return { ...asset, weight, targetQuantity, difference: targetQuantity - asset.quantity };
  });
  let available = cashCents;
  const orders: RebalanceOrder[] = [];
  const skipped: { symbol: string; side: string; reason: string }[] = [];
  const append = (
    asset: { symbol: string; priceCents: number },
    side: 'BUY' | 'SELL',
    quantity: number,
  ): void => {
    const notionalCents = quantity * asset.priceCents;
    requireThat(Number.isSafeInteger(notionalCents), 'OVERFLOW', '计划金额超出精确范围。');
    available += (side === 'SELL' ? notionalCents : -notionalCents) - fee;
    orders.push({
      symbol: asset.symbol,
      assetClass: 'STOCK',
      side,
      positionEffect: side === 'SELL' ? 'CLOSE' : 'OPEN',
      quantity,
      limitPrice: money(asset.priceCents),
      notional: money(notionalCents),
      estimatedFees: money(fee),
      currency: input.currency,
      status: 'RESEARCH_PREVIEW',
      executed: false,
    });
  };
  for (const asset of candidates
    .filter((p) => p.difference < 0)
    .sort((a, b) => a.symbol.localeCompare(b.symbol))) {
    const qty = -asset.difference;
    const notional = qty * asset.priceCents;
    if (notional < minimum || notional < fee)
      skipped.push({
        symbol: asset.symbol,
        side: 'SELL',
        reason: notional < minimum ? 'BELOW_MINIMUM' : 'FEE_EXCEEDS_PROCEEDS',
      });
    else append(asset, 'SELL', qty);
  }
  // Larger deficits first; skipped sales cannot finance buys. Floor to whole shares and available cash.
  for (const asset of candidates
    .filter((p) => p.difference > 0)
    .sort(
      (a, b) =>
        b.difference * b.priceCents - a.difference * a.priceCents ||
        a.symbol.localeCompare(b.symbol),
    )) {
    const qty = Math.min(
      asset.difference,
      Math.max(0, Math.floor((available - fee) / asset.priceCents)),
    );
    if (qty === 0 || qty * asset.priceCents < minimum)
      skipped.push({
        symbol: asset.symbol,
        side: 'BUY',
        reason: qty === 0 ? 'CASH_COVERAGE' : 'BELOW_MINIMUM',
      });
    else append(asset, 'BUY', qty);
  }
  requireThat(
    Number.isSafeInteger(available) && available >= 0,
    'CASH_COVERAGE',
    '计划出现负现金，未生成可执行结果。',
  );
  const fees = orders.length * fee;
  const endingNav = nav - fees;
  const projected = assets.map((asset) => {
    const change = orders
      .filter((o) => o.symbol === asset.symbol)
      .reduce((n, o) => n + (o.side === 'BUY' ? o.quantity : -o.quantity), 0);
    const quantity = asset.quantity + change;
    const value = quantity * asset.priceCents;
    return {
      symbol: asset.symbol,
      initialQuantity: asset.quantity,
      initialValue: money(asset.quantity * asset.priceCents),
      initialWeight: (asset.quantity * asset.priceCents) / nav,
      quantity,
      price: money(asset.priceCents),
      value: money(value),
      targetWeight: input.targetWeights[asset.symbol] ?? 0,
      projectedWeight: endingNav ? value / endingNav : 0,
    };
  });
  return {
    currency: input.currency,
    asOf: input.asOf ?? null,
    inputSource: input.inputSource ?? null,
    initialNav: money(nav),
    initialCash: money(cashCents),
    estimatedFees: money(fees),
    projectedCash: money(available),
    projectedNav: money(endingNav),
    targetCashWeight: Math.max(0, 1 - weightSum),
    orders,
    projected,
    skipped,
    methodology: 'LONG_ONLY_WHOLE_SHARES_FEE_BUFFER_SELLS_BEFORE_BUYS',
    requiresConfirmedPricesAndHoldings: true,
    inputAuthority: 'USER_SUPPLIED_SCENARIO',
    methodVersion: METHOD_VERSION,
    orderSubmissionEnabled: false,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type RebalanceCalculation = {
  currency: string;
  asOf: string | null;
  inputSource: string | null;
  initialNav: string;
  initialCash: string;
  estimatedFees: string;
  projectedCash: string;
  projectedNav: string;
  targetCashWeight: number;
  orders: RebalanceOrder[];
  projected: {
    symbol: string;
    initialQuantity: number;
    initialValue: string;
    initialWeight: number;
    quantity: number;
    price: string;
    value: string;
    targetWeight: number;
    projectedWeight: number;
  }[];
  skipped: { symbol: string; side: string; reason: string }[];
  methodology: string;
  requiresConfirmedPricesAndHoldings: boolean;
  inputAuthority: string;
  methodVersion: string;
  orderSubmissionEnabled: boolean;
};
