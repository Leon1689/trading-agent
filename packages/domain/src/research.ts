import type { RequestCorrelation } from './run-diagnostics.ts';
/** Research owns source-backed read models; it has no brokerage execution capability. */
export type ResearchSection = 'quote' | 'profile' | 'financials' | 'analysts' | 'news';

export interface ResearchEnvelope {
  data: unknown;
  source?: string;
  asOf?: string | null;
  receivedAt?: string;
  mode?: string;
  missing?: string[];
  [metadata: string]: unknown;
}

export interface ResearchUnavailable {
  unavailable: true;
  code: string;
  message: string;
}

export interface ResearchComparison {
  results: Array<{
    symbol: string;
    sections: Partial<Record<ResearchSection, ResearchEnvelope | ResearchUnavailable>>;
  }>;
  generatedAt: string;
  interpretation: string;
  recommendation: null;
}

export interface CompareResearchInput {
  symbols: string[];
  sections: ResearchSection[];
}

export interface StockResearchInput {
  symbol: string;
  from: string;
  to: string;
}

export interface ResearchHistory extends ResearchEnvelope {
  data: Array<{ date: string; adjustedClose: string | number }>;
  priceBasis: 'split_and_dividend_adjusted_eod';
  complete?: boolean;
}

export interface ResearchMarketReader {
  quote(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope>;
  profile(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope>;
  financials(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope>;
  analysts(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope>;
  news(
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope>;
  history(
    input: StockResearchInput,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchHistory>;
}

export interface TechnicalAnalysisInput {
  symbol: string;
  series: Array<{ date: string; close: number }>;
  priceBasis: 'ADJUSTED_TOTAL_RETURN';
  asOf: string;
}

export interface ResearchDependencies {
  market: ResearchMarketReader;
  technicals(input: TechnicalAnalysisInput): Record<string, unknown>;
  now(): number;
}

export function safeResearchErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    if (typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(code)) return code;
  }
  return 'DATA_UNAVAILABLE';
}
