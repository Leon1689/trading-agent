import { TradingError } from './trading-error.ts';
export interface PredictionLevel {
  price: string;
  quantity: string;
}
const scale = 10n ** 28n;
function units(value: string): bigint {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole!) * scale + BigInt(fraction.padEnd(28, '0'));
}
function formatted(value: bigint): string {
  const fraction = (value % scale).toString().padStart(28, '0').replace(/0+$/, '');
  return (value / scale).toString() + (fraction ? '.' + fraction : '');
}
export function comparePredictionPrices(left: string, right: string): number {
  const a = units(left);
  const b = units(right);
  return a < b ? -1 : a > b ? 1 : 0;
}
export function predictionPriceDifference(high: string, low: string): string {
  const value = units(high) - units(low);
  if (value < 0n) throw new TradingError('UPSTREAM_SCHEMA', '预测市场深度交叉，不能使用。', 502);
  return formatted(value);
}
/** Input strings have passed the source decimal schema. No floating-point conversion. */
export function predictionLevels(
  values: readonly PredictionLevel[],
  ascending: boolean,
): PredictionLevel[] {
  const seen = new Set<bigint>();
  return values
    .map((row) => {
      const price = units(row.price);
      if (seen.has(price))
        throw new TradingError('UPSTREAM_SCHEMA', '预测市场深度含重复价格。', 502);
      seen.add(price);
      return { ...row };
    })
    .filter((row) => units(row.quantity) > 0n)
    .sort((a, b) => (ascending ? 1 : -1) * comparePredictionPrices(a.price, b.price));
}

export interface PredictionSideLiquidity {
  quantity: string;
  notional: string;
}
/** Sum the returned snapshot only. Price × quantity keeps all 56 fractional digits. */
export function predictionSideLiquidity(rows: readonly PredictionLevel[]): PredictionSideLiquidity {
  let quantity = 0n;
  let notional = 0n;
  for (const row of rows) {
    const size = units(row.quantity);
    quantity += size;
    notional += units(row.price) * size;
  }
  const factor = scale * scale;
  const fraction = (notional % factor).toString().padStart(56, '0').replace(/0+$/, '');
  return {
    quantity: formatted(quantity),
    notional: (notional / factor).toString() + (fraction ? '.' + fraction : ''),
  };
}
