import { assertTrading } from './trading-error.ts';
interface DepthLevel {
  price: number;
  quantity: number;
}
export interface PredictionMarket {
  id: string;
  platform: string;
  outcome: string;
  eventKey?: string;
  resolutionRules?: string;
  asOf: string;
  source: string;
  synthetic: boolean;
  priceUnit: 'USD_PER_CONTRACT';
  payoutPerContract: 1;
  orderbook: { bids: DepthLevel[]; asks: DepthLevel[] };
  fairProbability?: number;
  feePerContract: number;
}
export interface PredictionComparisonInput {
  asOf: string;
  maxAgeMs: number;
  quantity: number;
  markets: PredictionMarket[];
}
function ladder(levels: DepthLevel[], side: 'bids' | 'asks'): DepthLevel[] {
  const grouped = new Map<number, number>();
  for (const level of levels)
    grouped.set(level.price, (grouped.get(level.price) ?? 0) + level.quantity);
  return [...grouped]
    .sort(([a], [b]) => (side === 'bids' ? b - a : a - b))
    .map(([price, quantity]) => ({ price, quantity }));
}
function walk(
  levels: DepthLevel[],
  quantity: number,
):
  | {
      quantityRequested: number;
      quantityAvailable: number;
      complete: true;
      total: number;
      averagePrice: number;
    }
  | {
      quantityRequested: number;
      quantityAvailable: number;
      complete: false;
      total: null;
      averagePrice: null;
    } {
  let remaining = quantity;
  let total = 0;
  let filled = 0;
  for (const level of levels) {
    const take = Math.min(remaining, level.quantity);
    total += take * level.price;
    filled += take;
    remaining -= take;
    if (remaining === 0) break;
  }
  return remaining === 0
    ? {
        quantityRequested: quantity,
        quantityAvailable: filled,
        complete: true,
        total,
        averagePrice: total / quantity,
      }
    : {
        quantityRequested: quantity,
        quantityAvailable: filled,
        complete: false,
        total: null,
        averagePrice: null,
      };
}
export function comparePredictionMarketsDomain(
  input: PredictionComparisonInput,
): PredictionComparisonReport {
  const asOf = Date.parse(input.asOf);
  const qty = input.quantity;
  const seen = new Set<string>();
  const rows = input.markets.map((market) => {
    const identity = `${market.platform}:${market.id}`;
    assertTrading(!seen.has(identity), 'INVALID_INPUT', '同一平台市场ID重复。');
    seen.add(identity);
    const quoteTime = Date.parse(market.asOf);
    assertTrading(
      quoteTime <= asOf && asOf - quoteTime <= input.maxAgeMs,
      'STALE_MARKET_DATA',
      '订单簿时间未知、未来或过期。',
    );
    const bids = ladder(market.orderbook.bids, 'bids');
    const asks = ladder(market.orderbook.asks, 'asks');
    const bestBid = bids[0];
    const bestAsk = asks[0];
    assertTrading(
      !bestBid || !bestAsk || bestBid.price <= bestAsk.price,
      'CROSSED_ORDERBOOK',
      '订单簿买卖价格交叉，不能据此生成比较。',
    );
    const buy = walk(asks, qty);
    const sell = walk(bids, qty);
    const fee = market.feePerContract;
    return {
      id: market.id,
      platform: market.platform,
      outcome: market.outcome,
      eventKey: market.eventKey ?? null,
      resolutionRules: market.resolutionRules ?? null,
      asOf: market.asOf,
      source: market.source,
      synthetic: market.synthetic,
      bids,
      asks,
      spread: bestAsk && bestBid ? bestAsk.price - bestBid.price : null,
      depth: {
        bidQuantity: bids.reduce((n, x) => n + x.quantity, 0),
        askQuantity: asks.reduce((n, x) => n + x.quantity, 0),
      },
      buy: { ...buy, costIncludingExplicitFees: buy.complete ? buy.total + fee * qty : null },
      sell: { ...sell, proceedsAfterExplicitFees: sell.complete ? sell.total - fee * qty : null },
      subjectiveProbability: market.fairProbability ?? null,
      subjectiveBuyEdgePerContractAfterFee:
        market.fairProbability === undefined || !buy.complete
          ? null
          : market.fairProbability - buy.averagePrice - fee,
      feePerContract: fee,
    };
  });
  const first = rows[0];
  const equivalent =
    rows.length > 1 &&
    first !== undefined &&
    first.eventKey !== null &&
    first.resolutionRules !== null &&
    rows.every(
      (row) =>
        row.eventKey === first.eventKey &&
        row.outcome === first.outcome &&
        row.resolutionRules === first.resolutionRules,
    );
  const buys = rows.flatMap((row) =>
    row.buy.costIncludingExplicitFees === null
      ? []
      : [{ id: row.id, value: row.buy.costIncludingExplicitFees }],
  );
  const sells = rows.flatMap((row) =>
    row.sell.proceedsAfterExplicitFees === null
      ? []
      : [{ id: row.id, value: row.sell.proceedsAfterExplicitFees }],
  );
  return {
    asOf: input.asOf,
    quantity: qty,
    rows,
    comparisonBasis: 'USER_ATTESTED_RULES_NOT_INDEPENDENTLY_VERIFIED',
    sameEventAndRulesSupplied: equivalent,
    cheapestBuyMarketId: equivalent
      ? (buys.sort((a, b) => a.value - b.value)[0]?.id ?? null)
      : null,
    highestSellMarketId: equivalent
      ? (sells.sort((a, b) => b.value - a.value)[0]?.id ?? null)
      : null,
    arbitrageVerified: false,
    orderSubmissionEnabled: false,
    caveats: [
      '明确费用不是平台完整费用估计。',
      '主观概率差不是客观胜率或保证收益。',
      '结算规则、法律可用性、转移和执行风险未独立核验。',
    ],
    methodVersion: 'research-1.0.0',
    inputAuthority: 'USER_SUPPLIED_SCENARIO',
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type PredictionComparisonReport = {
  asOf: string;
  quantity: number;
  rows: {
    id: string;
    platform: string;
    outcome: string;
    eventKey: string | null;
    resolutionRules: string | null;
    asOf: string;
    source: string;
    synthetic: boolean;
    bids: DepthLevel[];
    asks: DepthLevel[];
    spread: number | null;
    depth: { bidQuantity: number; askQuantity: number };
    buy:
      | {
          costIncludingExplicitFees: number | null;
          quantityRequested: number;
          quantityAvailable: number;
          complete: true;
          total: number;
          averagePrice: number;
        }
      | {
          costIncludingExplicitFees: number | null;
          quantityRequested: number;
          quantityAvailable: number;
          complete: false;
          total: null;
          averagePrice: null;
        };
    sell:
      | {
          proceedsAfterExplicitFees: number | null;
          quantityRequested: number;
          quantityAvailable: number;
          complete: true;
          total: number;
          averagePrice: number;
        }
      | {
          proceedsAfterExplicitFees: number | null;
          quantityRequested: number;
          quantityAvailable: number;
          complete: false;
          total: null;
          averagePrice: null;
        };
    subjectiveProbability: number | null;
    subjectiveBuyEdgePerContractAfterFee: number | null;
    feePerContract: number;
  }[];
  comparisonBasis: string;
  sameEventAndRulesSupplied: boolean;
  cheapestBuyMarketId: string | null;
  highestSellMarketId: string | null;
  arbitrageVerified: boolean;
  orderSubmissionEnabled: boolean;
  caveats: string[];
  methodVersion: string;
  inputAuthority: string;
};
