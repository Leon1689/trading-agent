export interface FinancialComparisonMetric {
  id: string;
  kind: 'income' | 'balance' | 'cashflow' | 'ratios';
  category: 'FINANCIAL' | 'VALUATION' | 'PROFITABILITY' | 'LIQUIDITY' | 'LEVERAGE';
  unit: 'REPORT_CURRENCY' | 'MULTIPLE' | 'FRACTION';
}
export interface FinancialComparisonRow<Evidence> {
  symbol: string;
  kind: FinancialComparisonMetric['kind'];
  date: string;
  period: 'FY' | 'Q1' | 'Q2' | 'Q3' | 'Q4';
  currency: string;
  values: Record<string, { status: 'AVAILABLE' | 'MISSING' | 'INVALID'; value: string | null }>;
  evidence: Evidence;
}
export interface FinancialComparisonGroup<Evidence> {
  date: string;
  period: FinancialComparisonRow<Evidence>['period'];
  currency: string;
  metrics: {
    id: string;
    kind: FinancialComparisonMetric['kind'];
    category: FinancialComparisonMetric['category'];
    unit: FinancialComparisonMetric['unit'];
    cells: {
      symbol: string;
      status: 'AVAILABLE' | 'MISSING' | 'INVALID' | 'CONFLICT';
      value: string | null;
    }[];
  }[];
  evidence: { symbol: string; records: Evidence[] }[];
}
/** A duplicate statement never wins by array order, even when only one revision contains a value. */
export function compareFinancialPeriods<Evidence>(
  symbols: readonly string[],
  rows: readonly FinancialComparisonRow<Evidence>[],
  metrics: readonly FinancialComparisonMetric[],
): FinancialComparisonGroup<Evidence>[] {
  const groups = new Map<string, FinancialComparisonRow<Evidence>[]>();
  for (const row of rows) {
    const key = `${row.date}|${row.period}|${row.currency}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups]
    .sort(([left], [right]) => right.localeCompare(left))
    .map(([, records]) => {
      const first = records[0]!;
      return {
        date: first.date,
        period: first.period,
        currency: first.currency,
        metrics: metrics.map((metric) => ({
          ...metric,
          cells: symbols.map((symbol) => {
            const candidates = records.filter(
              (row) => row.symbol === symbol && row.kind === metric.kind,
            );
            if (candidates.length > 1) return { symbol, status: 'CONFLICT' as const, value: null };
            const value = candidates[0]?.values[metric.id];
            return { symbol, status: value?.status ?? 'MISSING', value: value?.value ?? null };
          }),
        })),
        evidence: symbols.map((symbol) => ({
          symbol,
          records: records.filter((row) => row.symbol === symbol).map((row) => row.evidence),
        })),
      };
    });
}
