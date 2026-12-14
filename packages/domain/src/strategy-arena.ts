export interface ArenaPoint {
  date: string;
  value: number;
  cash: number | null;
  positions: {
    symbol: string;
    quantity: number;
    unit: 'SHARES' | 'ADJUSTED_UNITS' | 'CONTRACTS';
  }[];
}
export function arenaPerformance(
  points: readonly ArenaPoint[],
  initialCapital: number,
  requested: { from: string; to: string } | null,
): ArenaPerformance {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return null;
  const range = requested ?? { from: first.date, to: last.date };
  const start = points.find((p) => p.date === range.from);
  const end = points.find((p) => p.date === range.to);
  if (!start || !end || start.date >= end.date) return null;
  const initialValue = requested ? start.value : initialCapital;
  if (initialValue <= 0) return null;
  let peak = initialValue;
  let maxDrawdown = 0;
  for (const point of points.filter((p) => p.date >= range.from && p.date <= range.to)) {
    peak = Math.max(peak, point.value);
    maxDrawdown = Math.max(maxDrawdown, 1 - point.value / peak);
  }
  const totalReturn = end.value / initialValue - 1;
  if (!Number.isFinite(totalReturn)) return null;
  return {
    range,
    basis: requested ? ('CLOSE_TO_CLOSE' as const) : ('INITIAL_CAPITAL' as const),
    totalReturn,
    maxDrawdown,
    initialValue,
    finalValue: end.value,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type ArenaPerformance = {
  range: { from: string; to: string };
  basis: 'INITIAL_CAPITAL' | 'CLOSE_TO_CLOSE' | 'CASH_FLOW_ADJUSTED';
  cashFlowAdjustment?: {
    timing: 'BEFORE_END_VALUATION';
    sourceRef: string;
    count: number;
    netCents: string;
  };
  totalReturn: number;
  maxDrawdown: number;
  initialValue: number;
  finalValue: number;
} | null;
