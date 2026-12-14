import { QuantError } from './quant-errors.ts';
export interface BacktestPrice {
  date: string;
  adjustedClose: number;
}
export interface EquityPoint {
  date: string;
  equity: number;
  cash?: number;
}
export interface BacktestTrade {
  date: string;
  symbol: string;
  notional: number;
  adjustedUnits: number;
  fee: number;
  reason: string;
}
export interface PortfolioBacktestInput {
  seriesKind: 'ADJUSTED_TOTAL_RETURN';
  dataFrequency: 'DAILY' | 'ANNUAL';
  rebalance: 'MONTHLY' | 'ANNUAL' | 'NONE';
  initialCapital: number;
  costBps: number;
  annualRiskFreeRate: number;
  periodsPerYear: number;
  weights: Record<string, number>;
  series: Record<string, BacktestPrice[]>;
  benchmarkSymbol?: string | null;
  expectedDates?: string[];
}
const QUANT_VERSION = 'quant-1.0.0';
function fail(message: string, code?: string): never {
  throw new QuantError(message, code);
}
function at<T>(rows: readonly T[], index: number): T {
  const row = rows[index];
  if (row === undefined) fail('Missing backtest observation', 'INVALID_HISTORY');
  return row;
}
function entry<T>(rows: Record<string, T>, key: string): T {
  const row = rows[key];
  if (row === undefined) fail(`Missing backtest series or weight: ${key}`, 'INVALID_HISTORY');
  return row;
}

function curveMetrics(
  curve: EquityPoint[],
  initialCapital: number,
  periodsPerYear: number,
  annualRiskFreeRate: number,
): PortfolioCurveMetrics {
  const returns = curve.slice(1).map((row, index) => row.equity / at(curve, index).equity - 1);
  const n = returns.length;
  const mean = returns.reduce((sum, value) => sum + value, 0) / n;
  const variance =
    n > 1 ? returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (n - 1) : null;
  const dailyRf = (1 + annualRiskFreeRate) ** (1 / periodsPerYear) - 1;
  const years =
    (Date.parse(at(curve, curve.length - 1).date) - Date.parse(at(curve, 0).date)) /
    (365.25 * 86400000);
  let peak = initialCapital;
  let drawdown = 0;
  for (const row of curve) {
    peak = Math.max(peak, row.equity);
    drawdown = Math.min(drawdown, row.equity / peak - 1);
  }
  return {
    initialCapital,
    finalValue: at(curve, curve.length - 1).equity,
    totalReturn: at(curve, curve.length - 1).equity / initialCapital - 1,
    cagr:
      years > 0 ? (at(curve, curve.length - 1).equity / initialCapital) ** (1 / years) - 1 : null,
    maxDrawdown: drawdown,
    annualizedVolatility: variance === null ? null : Math.sqrt(variance * periodsPerYear),
    sharpe:
      variance !== null && variance > 1e-24
        ? ((mean - dailyRf) / Math.sqrt(variance)) * Math.sqrt(periodsPerYear)
        : null,
    observations: curve.length,
    elapsedYears: years,
  };
}

/** Backtest supplied aligned total-return price series; no downloads, forward-fill or hidden model costs.
 * @param {object} input Explicit weights, data frequency, cost/risk-free assumptions and aligned date/adjustedClose arrays.
 * @returns {object} Daily or annual equity, rebalancing trades, costs, benchmark and reproducible metrics.
 */
export function backtestPortfolioDomain(input: PortfolioBacktestInput): PortfolioBacktestReport {
  const frequency = input.dataFrequency;
  const rebalance = input.rebalance;
  if (rebalance === 'MONTHLY' && frequency !== 'DAILY')
    fail(
      'Monthly rebalancing requires daily observations, not annual approximation',
      'INSUFFICIENT_HISTORY',
    );
  const initialCapital = input.initialCapital;
  const costBps = input.costBps;
  const annualRiskFreeRate = input.annualRiskFreeRate;
  const periodsPerYear = input.periodsPerYear;
  if (frequency === 'ANNUAL' && periodsPerYear !== 1)
    fail('Annual observations require periodsPerYear=1');
  const symbols = Object.keys(input.weights);
  if (!symbols.length || symbols.length > 50) fail('Provide 1–50 portfolio weights');
  const weights = { ...input.weights };
  const sumWeights = Object.values(weights).reduce((sum, value) => sum + value, 0);
  if (sumWeights <= 0 || sumWeights > 1 + 1e-12)
    fail('Long-only portfolio weights must sum to (0, 1]; the rest is explicit uninvested cash');
  const benchmark =
    input.benchmarkSymbol === undefined || input.benchmarkSymbol === null
      ? null
      : input.benchmarkSymbol;
  const required = [...new Set([...symbols, ...(benchmark ? [benchmark] : [])])];
  const data: Record<string, BacktestPrice[]> = {};
  for (const symbol of required) {
    data[symbol] = entry(input.series, symbol);
    if (entry(data, symbol).length < 2)
      fail('At least two observations are required', 'INSUFFICIENT_HISTORY');
    for (let index = 1; index < entry(data, symbol).length; index++)
      if (at(entry(data, symbol), index).date <= at(entry(data, symbol), index - 1).date)
        fail('Dates must be strictly increasing and unique', 'INVALID_HISTORY');
  }
  const dates = entry(data, at(required, 0)).map((row) => row.date);
  for (const symbol of required)
    if (
      entry(data, symbol).length !== dates.length ||
      entry(data, symbol).some((row, index) => row.date !== at(dates, index))
    )
      fail(
        `Missing or unaligned observations for ${symbol}; no forward-fill is performed`,
        'INVALID_HISTORY',
      );
  if (
    input.expectedDates !== undefined &&
    JSON.stringify(input.expectedDates) !== JSON.stringify(dates)
  )
    fail('Price dates do not match the supplied trading calendar', 'INVALID_HISTORY');
  if (frequency === 'DAILY') {
    for (let index = 1; index < dates.length; index++)
      if ((Date.parse(at(dates, index)) - Date.parse(at(dates, index - 1))) / 86400000 > 10)
        fail(
          'Daily data has a gap longer than ten calendar days; verify the trading calendar and history coverage',
          'INSUFFICIENT_HISTORY',
        );
  }
  const rate = costBps / 10000;
  const holdings = Object.fromEntries(symbols.map((symbol) => [symbol, 0]));
  let cash = initialCapital;
  let totalCosts = 0;
  const trades: BacktestTrade[] = [];
  const curve: EquityPoint[] = [];
  function rebalanceAt(index: number): void {
    const currentValues = Object.fromEntries(
      symbols.map((symbol) => [
        symbol,
        entry(holdings, symbol) * at(entry(data, symbol), index).adjustedClose,
      ]),
    );
    const equity = cash + Object.values(currentValues).reduce((sum, value) => sum + value, 0);
    let low = 0;
    let high = equity;
    for (let iteration = 0; iteration < 60; iteration++) {
      const after = (low + high) / 2;
      const costs = symbols.reduce(
        (sum, symbol) =>
          sum + Math.abs(after * entry(weights, symbol) - entry(currentValues, symbol)) * rate,
        0,
      );
      if (after + costs > equity) high = after;
      else low = after;
    }
    const investable = (low + high) / 2;
    let costs = 0;
    let invested = 0;
    for (const symbol of symbols) {
      const target = investable * entry(weights, symbol);
      const change = target - entry(currentValues, symbol);
      const price = at(entry(data, symbol), index).adjustedClose;
      const fee = Math.abs(change) * rate;
      holdings[symbol] = target / price;
      costs += fee;
      invested += target;
      if (Math.abs(change) > 1e-8)
        trades.push({
          date: at(dates, index),
          symbol,
          notional: change,
          adjustedUnits: change / price,
          fee,
          reason: index === 0 ? 'INITIAL_ALLOCATION' : rebalance,
        });
    }
    cash = equity - costs - invested;
    totalCosts += costs;
  }
  for (let index = 0; index < dates.length; index++) {
    const nextDate = dates[index + 1];
    const boundary =
      nextDate &&
      ((rebalance === 'MONTHLY' && at(dates, index).slice(0, 7) !== nextDate.slice(0, 7)) ||
        (rebalance === 'ANNUAL' && at(dates, index).slice(0, 4) !== nextDate.slice(0, 4)));
    if (index === 0 || boundary) rebalanceAt(index);
    const equity =
      cash +
      symbols.reduce(
        (sum, symbol) =>
          sum + entry(holdings, symbol) * at(entry(data, symbol), index).adjustedClose,
        0,
      );
    if (!Number.isFinite(equity) || equity <= 0)
      fail(
        'Backtest became non-finite or depleted; input magnitude exceeds the supported range',
        'MODEL_UNSTABLE',
      );
    curve.push({ date: at(dates, index), equity, cash });
  }
  let benchmarkResult: {
    symbol: string;
    equityCurve: EquityPoint[];
    metrics: ReturnType<typeof curveMetrics>;
    totalCosts: number;
  } | null = null;
  if (benchmark) {
    const invested = initialCapital / (1 + rate);
    const benchmarkCurve = dates.map((d, index) => ({
      date: d,
      equity:
        (invested * at(entry(data, benchmark), index).adjustedClose) /
        at(entry(data, benchmark), 0).adjustedClose,
    }));
    benchmarkResult = {
      symbol: benchmark,
      equityCurve: benchmarkCurve,
      metrics: curveMetrics(benchmarkCurve, initialCapital, periodsPerYear, annualRiskFreeRate),
      totalCosts: initialCapital - invested,
    };
  }
  return {
    calculationVersion: QUANT_VERSION,
    metrics: curveMetrics(curve, initialCapital, periodsPerYear, annualRiskFreeRate),
    equityCurve: curve,
    trades,
    totalCosts,
    benchmark: benchmarkResult,
    assumptions: {
      weights,
      rebalance,
      frequency,
      seriesKind: input.seriesKind,
      costBps,
      annualRiskFreeRate,
      periodsPerYear,
      cashAnnualYield: 0,
      executionTiming:
        'Initial allocation at first supplied close; rebalance at last supplied close before a month/year boundary, holdings apply only to subsequent returns',
      dividends: 'Already embedded in adjusted total-return prices; never paid twice',
      costs:
        'Proportional cost on absolute traded asset notional, including initial allocation; no forced terminal liquidation',
      sharpe:
        'Sample standard deviation of subsequent observation returns, geometric per-period risk-free rate; initial allocation cost affects total return, not a standalone Sharpe observation',
      cagr: 'Actual elapsed calendar days / 365.25',
      units: 'Adjusted synthetic units, not executable share quantities',
      calendarVerification: input.expectedDates
        ? 'Matched caller-supplied expected dates'
        : 'Cross-asset alignment only; full exchange-calendar coverage unverified',
      taxes: 'Not modelled',
      dataSource: 'Caller-supplied; no claim of independently verified historical prices',
    },
    warnings:
      frequency === 'ANNUAL'
        ? [
            'Annual approximation cannot establish intrayear drawdown or monthly-rebalanced performance',
          ]
        : [],
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type PortfolioCurveMetrics = {
  initialCapital: number;
  finalValue: number;
  totalReturn: number;
  cagr: number | null;
  maxDrawdown: number;
  annualizedVolatility: number | null;
  sharpe: number | null;
  observations: number;
  elapsedYears: number;
};

/** Exact calculation result; unknown values retain their nullable representation. */
export type PortfolioBacktestReport = {
  calculationVersion: string;
  metrics: {
    initialCapital: number;
    finalValue: number;
    totalReturn: number;
    cagr: number | null;
    maxDrawdown: number;
    annualizedVolatility: number | null;
    sharpe: number | null;
    observations: number;
    elapsedYears: number;
  };
  equityCurve: EquityPoint[];
  trades: BacktestTrade[];
  totalCosts: number;
  benchmark: {
    symbol: string;
    equityCurve: EquityPoint[];
    metrics: ReturnType<typeof curveMetrics>;
    totalCosts: number;
  } | null;
  assumptions: {
    weights: { [x: string]: number };
    rebalance: 'ANNUAL' | 'MONTHLY' | 'NONE';
    frequency: 'DAILY' | 'ANNUAL';
    seriesKind: 'ADJUSTED_TOTAL_RETURN';
    costBps: number;
    annualRiskFreeRate: number;
    periodsPerYear: number;
    cashAnnualYield: number;
    executionTiming: string;
    dividends: string;
    costs: string;
    sharpe: string;
    cagr: string;
    units: string;
    calendarVerification: string;
    taxes: string;
    dataSource: string;
  };
  warnings: string[];
};
