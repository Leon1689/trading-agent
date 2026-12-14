export interface PortfolioRecord {
  id: string;
  revision: number;
  name: string;
  weights: Record<string, number>;
  note: string;
  type: 'RESEARCH_ONLY';
  requiredScopes?: string[];
  [metadata: string]: unknown;
}
export interface SavePortfolioInput {
  id?: string;
  revision?: number;
  name: string;
  weights: Record<string, number>;
  note?: string;
}
export interface LiveBacktestInput {
  initialCapital: number;
  weights: Record<string, number>;
  from: string;
  to: string;
  rebalance: 'MONTHLY' | 'ANNUAL' | 'NONE';
  costBps: number;
  annualRiskFreeRate: number;
  periodsPerYear: number;
  benchmarkSymbol?: string;
  series?: Record<string, unknown>;
  seriesKind?: 'ADJUSTED_TOTAL_RETURN';
  dataFrequency?: 'DAILY' | 'ANNUAL';
}
export interface AdjustedHistory {
  data: Array<{ date: string; adjustedClose: string | number }>;
  source?: string;
  asOf?: string | null;
  receivedAt?: string;
  missing?: string[];
  mode?: string;
  priceBasis?: string | null;
  complete?: boolean;
}
export interface BacktestCalculationInput extends Omit<
  LiveBacktestInput,
  'series' | 'seriesKind' | 'dataFrequency' | 'from' | 'to'
> {
  series: Record<string, Array<{ date: string; adjustedClose: string | number }>>;
  seriesKind: 'ADJUSTED_TOTAL_RETURN';
  dataFrequency: 'DAILY';
}
export interface PortfolioPorts {
  portfolios: {
    require(id: string): PortfolioRecord;
    list(limit: number): PortfolioRecord[];
    save(
      id: string,
      value: { name: string; weights: Record<string, number>; note: string; type: 'RESEARCH_ONLY' },
      revision: number,
    ): PortfolioRecord;
  };
  backtests: { save(id: string, value: Record<string, unknown>): Record<string, unknown> };
  history: {
    read(
      input: { symbol: string; from: string; to: string; limit: number },
      signal?: AbortSignal,
    ): Promise<AdjustedHistory>;
  };
  calculate(input: BacktestCalculationInput): Record<string, unknown>;
  fingerprint(value: unknown): string;
  newId(): string;
  fail(code: string, message: string, status?: number): Error;
  listLimit: number;
  historyLimit: number;
}
export interface PortfolioReadContext {
  actor: string;
  allowedScopes?: readonly string[];
}

export function canReadPortfolio(record: PortfolioRecord, context: PortfolioReadContext): boolean {
  return (
    context.actor !== 'model' ||
    (record.requiredScopes ?? ['portfolio']).every((scope) =>
      context.allowedScopes?.includes(scope),
    )
  );
}
