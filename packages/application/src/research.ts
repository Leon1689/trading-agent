import type { RequestCorrelation } from '../../domain/src/run-diagnostics.ts';
import { safeResearchErrorCode } from '../../domain/src/research.ts';
import type {
  CompareResearchInput,
  ResearchComparison,
  ResearchDependencies,
  ResearchEnvelope,
  ResearchSection,
  StockResearchInput,
} from '../../domain/src/research.ts';

/** Explicit research use cases. Provider failures stay section-local; cancellation does not. */
export class ResearchService {
  private readonly dependencies: ResearchDependencies;

  constructor(dependencies: ResearchDependencies) {
    this.dependencies = dependencies;
  }

  private readSection(
    section: ResearchSection,
    symbol: string,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchEnvelope> {
    const market = this.dependencies.market;
    switch (section) {
      case 'quote':
        return market.quote(symbol, signal, correlation);
      case 'profile':
        return market.profile(symbol, signal, correlation);
      case 'financials':
        return market.financials(symbol, signal, correlation);
      case 'analysts':
        return market.analysts(symbol, signal, correlation);
      case 'news':
        return market.news(symbol, signal, correlation);
    }
  }

  async compare(
    input: CompareResearchInput,
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchComparison> {
    const results: ResearchComparison['results'] = [];
    for (const symbol of new Set(input.symbols)) {
      const sections: ResearchComparison['results'][number]['sections'] = {};
      for (const section of new Set(input.sections)) {
        signal?.throwIfAborted();
        try {
          sections[section] = await this.readSection(section, symbol, signal, correlation);
          signal?.throwIfAborted();
        } catch (error) {
          signal?.throwIfAborted();
          sections[section] = {
            unavailable: true,
            code: safeResearchErrorCode(error),
            message: '此项数据不可用；请检查数据订阅和服务配置。',
          };
        }
      }
      results.push({ symbol, sections });
    }
    return {
      results,
      generatedAt: new Date(this.dependencies.now()).toISOString(),
      interpretation: '结构化研究资料，包含来源和缺失项；可在Pi会话中解释。',
      recommendation: null,
    };
  }

  brief(
    input: { symbols: string[] },
    signal?: AbortSignal,
    correlation?: RequestCorrelation,
  ): Promise<ResearchComparison> {
    return this.compare(
      { symbols: input.symbols, sections: ['quote', 'news'] },
      signal,
      correlation,
    );
  }

  async stock(input: StockResearchInput, signal?: AbortSignal): Promise<Record<string, unknown>> {
    const comparison = await this.compare(
      {
        symbols: [input.symbol],
        sections: ['quote', 'profile', 'financials', 'analysts', 'news'],
      },
      signal,
    );
    let technical: Record<string, unknown>;
    try {
      const history = await this.dependencies.market.history(input, signal);
      signal?.throwIfAborted();
      technical = {
        ...this.dependencies.technicals({
          symbol: input.symbol,
          series: history.data.map((row) => ({ date: row.date, close: Number(row.adjustedClose) })),
          priceBasis: 'ADJUSTED_TOTAL_RETURN',
          asOf: new Date(this.dependencies.now()).toISOString(),
        }),
        source: history.source,
        complete: history.complete,
      };
    } catch (error) {
      signal?.throwIfAborted();
      technical = { unavailable: true, code: safeResearchErrorCode(error) };
    }
    return {
      symbol: input.symbol,
      research: comparison.results[0],
      technical,
      generatedAt: new Date(this.dependencies.now()).toISOString(),
      orderSubmissionEnabled: false,
    };
  }
}
