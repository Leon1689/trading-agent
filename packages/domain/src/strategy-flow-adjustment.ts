import type { ArenaPerformance } from './strategy-arena.ts';

export interface StrategyFlowAdjustment {
  timing: 'BEFORE_END_VALUATION';
  complete: true;
  sourceRef: string;
  flows: readonly { id: string; date: string; amountCents: number }[];
}
export interface AdjustedValuations {
  adjustment: StrategyFlowAdjustment;
  points: readonly { date: string; valueCents: number }[];
}

export function strategyFlowIssue(input: AdjustedValuations): string | null {
  const first = input.points[0]?.date;
  const dates = new Set(input.points.map((point) => point.date));
  const ids = new Set<string>();
  const sums = new Map<string, bigint>();
  let prior = '';
  for (const flow of input.adjustment.flows) {
    if (ids.has(flow.id)) return '外部现金流编号重复；不自动去重。';
    ids.add(flow.id);
    if (!first || flow.date <= first || !dates.has(flow.date) || flow.date < prior)
      return '外部现金流必须按日期有序且落在起日之后的精确估值边界。';
    prior = flow.date;
    sums.set(flow.date, (sums.get(flow.date) ?? 0n) + BigInt(flow.amountCents));
  }
  for (const point of input.points)
    if (BigInt(point.valueCents) - (sums.get(point.date) ?? 0n) < 0n)
      return '扣除区间末外部现金流后的估值不能为负；请核对金额与时点。';
  return null;
}

/** Linked subperiod returns under an explicitly attested end-boundary flow convention. */
export function adjustedStrategyPerformance(
  input: AdjustedValuations,
  requested: { from: string; to: string } | null,
): ArenaPerformance {
  if (strategyFlowIssue(input)) return null;
  const first = input.points[0];
  const last = input.points.at(-1);
  if (!first || !last) return null;
  const range = requested ?? { from: first.date, to: last.date };
  const points = input.points.filter((point) => point.date >= range.from && point.date <= range.to);
  const start = points[0];
  const end = points.at(-1);
  if (
    !start ||
    !end ||
    start.date !== range.from ||
    end.date !== range.to ||
    start.date >= end.date ||
    start.valueCents <= 0
  )
    return null;
  const flows = input.adjustment.flows.filter(
    (flow) => flow.date > range.from && flow.date <= range.to,
  );
  const sums = new Map<string, bigint>();
  let net = 0n;
  for (const flow of flows) {
    const amount = BigInt(flow.amountCents);
    net += amount;
    sums.set(flow.date, (sums.get(flow.date) ?? 0n) + amount);
  }
  let growth = 1;
  let peak = 1;
  let maxDrawdown = 0;
  for (let i = 1; i < points.length; i++) {
    const point = points[i];
    const previous = points[i - 1];
    if (!point || !previous || previous.valueCents <= 0) return null;
    const beforeFlow = BigInt(point.valueCents) - (sums.get(point.date) ?? 0n);
    if (beforeFlow < 0n) return null;
    const factor = Number(beforeFlow) / previous.valueCents;
    const next = growth * factor;
    if (!Number.isFinite(next) || (growth > 0 && factor > 0 && next === 0)) return null;
    growth = next;
    peak = Math.max(peak, growth);
    maxDrawdown = Math.max(maxDrawdown, 1 - growth / peak);
  }
  return {
    range,
    basis: 'CASH_FLOW_ADJUSTED',
    totalReturn: growth - 1,
    maxDrawdown,
    initialValue: start.valueCents / 100,
    finalValue: end.valueCents / 100,
    cashFlowAdjustment: {
      timing: input.adjustment.timing,
      sourceRef: input.adjustment.sourceRef,
      count: flows.length,
      netCents: net.toString(),
    },
  };
}
