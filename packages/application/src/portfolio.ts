import { canReadPortfolio } from '../../domain/src/portfolio.ts';
import type {
  BacktestCalculationInput,
  LiveBacktestInput,
  PortfolioPorts,
  PortfolioReadContext,
  PortfolioRecord,
  SavePortfolioInput,
} from '../../domain/src/portfolio.ts';

/** A research portfolio is persisted separately from brokerage positions and strategy authority. */
export class PortfolioService {
  private readonly ports: PortfolioPorts;
  constructor(ports: PortfolioPorts) {
    this.ports = ports;
  }

  save(input: SavePortfolioInput): PortfolioRecord {
    const weights = Object.values(input.weights);
    if (
      weights.length < 1 ||
      weights.length > 30 ||
      weights.some((weight) => weight <= 0 || weight > 1) ||
      Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 1) > 1e-9
    ) {
      throw this.ports.fail('INVALID_WEIGHTS', '权重必须为正，包含1到30个标的且合计为1。');
    }
    return this.ports.portfolios.save(
      input.id ?? this.ports.newId(),
      {
        name: input.name,
        weights: input.weights,
        note: input.note ?? '',
        type: 'RESEARCH_ONLY',
      },
      input.id ? (input.revision ?? 0) : 0,
    );
  }
  list(context: PortfolioReadContext): PortfolioRecord[] {
    return this.ports.portfolios
      .list(this.ports.listLimit)
      .filter((record) => canReadPortfolio(record, context));
  }
  get(id: string, context: PortfolioReadContext): PortfolioRecord {
    const record = this.ports.portfolios.require(id);
    if (!canReadPortfolio(record, context))
      throw this.ports.fail('SCOPE_DENIED', '组合包含本轮未授权的私人资料。', 403);
    return record;
  }
  async backtestLive(
    input: LiveBacktestInput,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (input.dataFrequency !== undefined && input.dataFrequency !== 'DAILY') {
      throw this.ports.fail(
        'UNSUPPORTED_FREQUENCY',
        '联网回测只支持日频历史；不会把年频请求静默改成日频。',
      );
    }
    if (input.series !== undefined) {
      throw this.ports.fail(
        'HISTORY_SOURCE_CONFLICT',
        '联网回测不能覆盖调用者提供的序列；请使用上传序列回测或移除series。',
      );
    }
    const symbols = [
      ...new Set([
        ...Object.keys(input.weights),
        ...(input.benchmarkSymbol ? [input.benchmarkSymbol] : []),
      ]),
    ];
    if (symbols.length < 1 || symbols.length > 30)
      throw this.ports.fail('INVALID_WEIGHTS', '回测标的数量无效。');
    const series: BacktestCalculationInput['series'] = {};
    const sources: Record<string, unknown>[] = [];
    for (const symbol of symbols) {
      signal?.throwIfAborted();
      const response = await this.ports.history.read(
        { symbol, from: input.from, to: input.to, limit: this.ports.historyLimit },
        signal,
      );
      signal?.throwIfAborted();
      if (response.mode === 'synthetic' || response.data.length < 2)
        throw this.ports.fail('INSUFFICIENT_HISTORY', '缺少实际历史数据；不使用演示数据代替。');
      if (response.priceBasis !== 'split_and_dividend_adjusted_eod')
        throw this.ports.fail('UNKNOWN_RETURN_BASIS', '历史价格的复权总回报口径无法确认。');
      if (response.complete !== true)
        throw this.ports.fail(
          'INCOMPLETE_HISTORY',
          '历史数据已截断或覆盖未确认；请调整日期或请求上限后重新获取。',
        );
      series[symbol] = response.data.map((row) => ({
        date: row.date,
        adjustedClose: row.adjustedClose,
      }));
      sources.push({
        symbol,
        source: response.source,
        asOf: response.asOf,
        receivedAt: response.receivedAt,
        missing: response.missing,
        priceBasis: response.priceBasis,
      });
    }
    // The requested date range belongs to the history query and saved provenance.
    // The deterministic engine receives only explicit calculation assumptions.
    const { from: _from, to: _to, ...calculation } = input;
    const result = this.ports.calculate({
      ...calculation,
      series,
      seriesKind: 'ADJUSTED_TOTAL_RETURN',
      dataFrequency: 'DAILY',
    });
    signal?.throwIfAborted();
    return this.ports.backtests.save(this.ports.newId(), {
      ...result,
      sources,
      inputHash: this.ports.fingerprint(input),
      requestedRange: { from: input.from, to: input.to },
      executed: true,
      orderSubmissionEnabled: false,
    });
  }
}
