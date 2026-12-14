/** Numbers are strings validated at the boundary. Compare exact fractions
 * before rounding. The denominator is implied by the two source columns,
 * not an independently verified prior close or a total-return adjustment. */
interface Quote {
  code: string;
  name: string;
  industry: string | null;
  close: string | null;
  change: string | null;
  amount: string | null;
  trades: string | null;
  shares: string | null;
}
interface Filters {
  order: 'TRADES' | 'SHARES' | 'AMOUNT' | 'GAIN' | 'LOSS' | 'GAIN_PCT' | 'LOSS_PCT';
  page: number;
  size: number;
  minShares?: string;
  minTrades?: string;
  minAmount?: string;
  search?: string;
  industry?: string;
}
interface Ratio {
  n: bigint;
  d: bigint;
}
function scaled(s: string): bigint {
  const [units = '', fraction = ''] = s.replace(/^-/, '').split('.');
  return (s.startsWith('-') ? -1n : 1n) * BigInt(units + fraction.padEnd(8, '0'));
}
function movement(row: Quote): Ratio | null {
  if (row.close === null || row.change === null) return null;
  const n = scaled(row.change);
  const d = scaled(row.close) - n;
  return d <= 0n ? null : { n, d };
}
function percent(ratio: Ratio | null): string | null {
  if (!ratio) return null;
  const { n, d } = ratio;
  const units = ((n < 0n ? -n : n) * 1000000n + d / 2n) / d;
  return (
    (n < 0n && units ? '-' : '') +
    String(units / 10000n) +
    '.' +
    String(units % 10000n).padStart(4, '0')
  );
}
function key(row: Quote, order: Filters['order']): Ratio | null {
  switch (order) {
    case 'TRADES':
      return row.trades ? { n: BigInt(row.trades), d: 1n } : null;
    case 'SHARES':
      return row.shares ? { n: BigInt(row.shares), d: 1n } : null;
    case 'AMOUNT':
      return row.amount ? { n: BigInt(row.amount), d: 1n } : null;
    default: {
      if (row.change === null) return null;
      const n = scaled(row.change);
      if (order.startsWith('GAIN') ? n <= 0n : n >= 0n) return null;
      return order.endsWith('_PCT') ? movement(row) : { n, d: 1n };
    }
  }
}

export function rankListed<T extends Quote>(
  quotes: readonly T[],
  q: Filters,
): { filtered: number; rows: (T & { rank: number; estimatedChangePercent: string | null })[] } {
  const search = q.search?.toUpperCase();
  const candidates: { quote: T; value: Ratio }[] = [];
  for (const row of quotes) {
    if (!row.shares || row.shares === '0' || !row.trades || row.trades === '0') continue;
    if (search && !row.code.includes(search) && !row.name.toUpperCase().includes(search)) continue;
    if (q.industry && q.industry !== row.industry) continue;
    if (q.minAmount && (row.amount === null || BigInt(row.amount) < BigInt(q.minAmount))) continue;
    if (q.minShares && BigInt(row.shares) < BigInt(q.minShares)) continue;
    if (q.minTrades && BigInt(row.trades) < BigInt(q.minTrades)) continue;
    const value = key(row, q.order);
    if (value) candidates.push({ quote: row, value });
  }
  const ascending = q.order.startsWith('LOSS');
  candidates.sort((a, b) => {
    const delta = a.value.n * b.value.d - b.value.n * a.value.d;
    if (!delta) return a.quote.code === b.quote.code ? 0 : a.quote.code < b.quote.code ? -1 : 1;
    return delta > 0n === ascending ? 1 : -1;
  });
  const start = (q.page - 1) * q.size;
  return {
    filtered: candidates.length,
    rows: candidates.slice(start, start + q.size).map(({ quote }, i) => ({
      ...quote,
      rank: start + i + 1,
      estimatedChangePercent: percent(movement(quote)),
    })),
  };
}
