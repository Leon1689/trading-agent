export function tradeInstant(value: string): bigint | null {
  const match = /^(.*:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return null;
  const seconds = Date.parse(match[1]! + match[3]!) / 1000;
  if (!Number.isSafeInteger(seconds)) return null;
  return BigInt(seconds) * 1_000_000_000n + BigInt((match[2] ?? '').padEnd(9, '0'));
}

export interface TradeObservation {
  id: string;
  at: string;
  quantity: string;
  yesPrice: string;
}
export function tradeWindowQuantity(
  observations: readonly TradeObservation[],
  startAt: string,
): string {
  const scale = 10n ** 28n;
  const total = observations
    .filter((point) => tradeInstant(point.at)! > tradeInstant(startAt)!)
    .reduce((sum, point) => {
      const [whole, fraction = ''] = point.quantity.split('.');
      return sum + BigInt(whole!) * scale + BigInt(fraction.padEnd(28, '0'));
    }, 0n);
  const fraction = String(total % scale)
    .padStart(28, '0')
    .replace(/0+$/, '');
  return String(total / scale) + (fraction ? '.' + fraction : '');
}
/** Equal timestamps with different prices have no verified ordering, so do not guess. */
export function tradeAsOf(
  observations: readonly TradeObservation[],
  boundaryAt: string,
): { at: string; price: number; resolutionSeconds: 0 } | null {
  const boundary = tradeInstant(boundaryAt);
  if (boundary === null) return null;
  const candidates = observations.filter((point) => {
    const at = tradeInstant(point.at);
    return at !== null && at <= boundary && at >= boundary - 300_000_000_000n;
  });
  const latest = candidates.reduce(
    (at, point) => (tradeInstant(point.at)! > at ? tradeInstant(point.at)! : at),
    -1n,
  );
  const points = candidates.filter((point) => tradeInstant(point.at) === latest);
  if (!points[0] || new Set(points.map((point) => point.yesPrice)).size !== 1) return null;
  return {
    at: points[0].at,
    price: Number(points[0].yesPrice),
    resolutionSeconds: 0,
  };
}
