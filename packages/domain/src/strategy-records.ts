import { strategyFlowIssue } from './strategy-flow-adjustment.ts';
import type { StrategyFlowAdjustment } from './strategy-flow-adjustment.ts';
interface ObservedSeries {
  cashFlows?: string;
  cashFlowAdjustment?: StrategyFlowAdjustment;
  asOf: string;
  points: readonly {
    date: string;
    valueCents: number;
    cashCents: number;
    positions: readonly { symbol: string; quantity: number; marketValueCents: number }[];
  }[];
  trades: readonly { executionId: string; date: string }[];
}

/** Input cents are already safe integers. Never sum monetary values with floating arithmetic. */
export function observedSeriesIssue(input: ObservedSeries): string | null {
  const first = input.points[0]?.date;
  const last = input.points.at(-1)?.date;
  if (!first || !last || first >= last) return '记录至少需要两个递增的收盘日期。';
  if (input.asOf.slice(0, 10) <= last) return '来源时点必须晚于最后一个完整UTC收盘日。';
  for (let i = 0; i < input.points.length; i++) {
    const point = input.points[i];
    if (!point || (i > 0 && point.date <= (input.points[i - 1]?.date ?? '')))
      return '估值日期必须严格递增且不重复。';
    const seen = new Set<string>();
    let total = BigInt(point.cashCents);
    for (const position of point.positions) {
      if (seen.has(position.symbol)) return '同一收盘持仓不能重复标的。';
      seen.add(position.symbol);
      if (position.marketValueCents * Math.sign(position.quantity) < 0)
        return '持仓数量与市值方向不一致。';
      total += BigInt(position.marketValueCents);
    }
    if (total !== BigInt(point.valueCents)) return '收盘净值必须精确等于现金与持仓市值之和。';
  }
  const executions = new Set<string>();
  for (let i = 0; i < input.trades.length; i++) {
    const trade = input.trades[i];
    if (
      !trade ||
      trade.date < first ||
      trade.date > last ||
      (i > 0 && trade.date < (input.trades[i - 1]?.date ?? ''))
    )
      return '交易日期必须有序且处于记录范围内。';
    if (executions.has(trade.executionId)) return '同一记录不能重复成交编号。';
    executions.add(trade.executionId);
  }
  if (input.cashFlowAdjustment) {
    if (input.cashFlows !== 'PRESENT') return '现金流调整需要明确声明存在外部现金流。';
    return strategyFlowIssue({ adjustment: input.cashFlowAdjustment, points: input.points });
  }
  return null;
}
