import {
  predictionLevels,
  predictionSideLiquidity,
  predictionPriceDifference,
  comparePredictionPrices,
} from '../../domain/src/prediction-depth.ts';
import { KalshiBookSchema, PolymarketBookSchema } from '../../contracts/src/prediction-depth.ts';
import { TradingError } from '../../domain/src/trading-error.ts';

type Level = { price: string; quantity: string };
export interface PredictionDepth {
  bids: Level[];
  asks: Level[];
  bestBid: string | null;
  bestAsk: string | null;
  spread: string | null;
  asOf: string | null;
  askBasis: 'BINARY_COMPLEMENT_OF_OPPOSITE_BID' | 'EXPLICIT_SELL_BOOK';
  missing: string[];
  liquidity: {
    bids: { quantity: string; notional: string };
    asks: { quantity: string; notional: string };
  };
  requestedDepth: number | null;
  minOrderSize?: string | number | null;
  tickSize?: string | number | null;
}
function invalid(message: string): never {
  throw new TradingError('UPSTREAM_SCHEMA', message, 502);
}

function shape(
  bids: Level[],
  asks: Level[],
): Pick<PredictionDepth, 'bids' | 'asks' | 'bestBid' | 'bestAsk' | 'spread' | 'liquidity'> {
  const firstBid = bids[0];
  const firstAsk = asks[0];
  if (firstBid && firstAsk && comparePredictionPrices(firstBid.price, firstAsk.price) > 0)
    invalid('预测市场深度交叉，不能使用。');
  return {
    bids,
    asks,
    liquidity: { bids: predictionSideLiquidity(bids), asks: predictionSideLiquidity(asks) },
    bestBid: firstBid?.price ?? null,
    bestAsk: firstAsk?.price ?? null,
    spread: firstBid && firstAsk ? predictionPriceDifference(firstAsk.price, firstBid.price) : null,
  };
}
export function kalshiDepth(
  raw: unknown,
  outcomeIndex: number,
  requestedDepth: number | null = null,
): PredictionDepth {
  const parsed = KalshiBookSchema.safeParse(raw);
  if (!parsed.success || ![0, 1].includes(outcomeIndex)) invalid('缺少有效固定小数美元盘口。');
  const pair = parsed.data.orderbook_fp;
  if (
    requestedDepth !== null &&
    (!Number.isInteger(requestedDepth) ||
      requestedDepth < 1 ||
      requestedDepth > 100 ||
      pair.yes_dollars.length > requestedDepth ||
      pair.no_dollars.length > requestedDepth)
  )
    invalid('盘口返回档位超过明确请求范围。');
  const yes = pair.yes_dollars.map(([price, quantity]) => ({ price, quantity }));
  const no = pair.no_dollars.map(([price, quantity]) => ({ price, quantity }));
  const own = predictionLevels(outcomeIndex === 0 ? yes : no, false);
  const opposite = predictionLevels(outcomeIndex === 0 ? no : yes, false);
  const asks = predictionLevels(
    opposite.map((row) => ({
      price: predictionPriceDifference('1', row.price),
      quantity: row.quantity,
    })),
    true,
  );
  return {
    ...shape(own, asks),
    requestedDepth,
    asOf: null,
    askBasis: 'BINARY_COMPLEMENT_OF_OPPOSITE_BID',
    missing: ['source_timestamp_not_supplied', 'fees_not_included'],
  };
}
export function polymarketDepth(
  raw: unknown,
  tokenId: string,
  conditionId: unknown,
): PredictionDepth {
  const parsed = PolymarketBookSchema.safeParse(raw);
  if (
    !parsed.success ||
    String(parsed.data.asset_id) !== tokenId ||
    typeof conditionId !== 'string' ||
    parsed.data.market !== conditionId
  )
    invalid('盘口标的或格式与查询市场不匹配。');
  const data = parsed.data;
  const ms =
    typeof data.timestamp === 'string' && /^\d{13}$/.test(data.timestamp)
      ? Number(data.timestamp)
      : null;
  return {
    ...shape(
      predictionLevels(
        data.bids.map((row) => ({ price: row.price, quantity: row.size })),
        false,
      ),
      predictionLevels(
        data.asks.map((row) => ({ price: row.price, quantity: row.size })),
        true,
      ),
    ),
    requestedDepth: null,
    asOf: ms !== null && Number.isFinite(ms) ? new Date(ms).toISOString() : null,
    askBasis: 'EXPLICIT_SELL_BOOK',
    missing: [...(ms === null ? ['source_timestamp_unknown_units'] : []), 'fees_not_included'],
    minOrderSize: data.min_order_size ?? null,
    tickSize: data.tick_size ?? null,
  };
}
