import { technicalIndicatorsDomain } from './technical-indicators.ts';
export interface ObservedPrices {
  from: string;
  to: string;
  observations: number;
  lastClose: number;
  sma5: number | null;
  sma20: number | null;
  ema12: number | null;
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  totalChange: number | null;
  worstChange: number | null;
  worstDay: string | null;
  returnStdDev: number | null;
  maxDrawdown: number | null;
  peak: string | null;
  trough: string | null;
}
/** Observed closes only. Return dispersion is the sample standard deviation of adjacent returns. */
export function analyzeObservedPrices(
  symbol: string,
  series: { date: string; close: number }[],
): ObservedPrices | null {
  const start = series[0];
  const end = series.at(-1);
  if (!start || !end) return null;
  const result = technicalIndicatorsDomain({
    symbol,
    series,
    asOf: end.date,
    priceBasis: 'split_and_dividend_adjusted_eod',
    smaPeriods: [5, 20],
    emaPeriods: [12],
    rsiPeriod: 14,
    macd: { fast: 12, slow: 26, signal: 9 },
  });
  const indicators: Record<string, unknown> = { ...result.latest };
  const value = (key: string): number | null =>
    typeof indicators[key] === 'number' ? indicators[key] : null;
  let high = start;
  let previous = start;
  let peak: string | null = null;
  let trough: string | null = null;
  let maxDrawdown = 0;
  let worstChange: number | null = null;
  let worstDay: string | null = null;
  let mean = 0;
  let sum = 0;
  let count = 0;
  for (const row of series.slice(1)) {
    if (row.close > high.close) high = row;
    const slide = row.close / high.close - 1;
    if (slide < maxDrawdown) {
      maxDrawdown = slide;
      peak = high.date;
      trough = row.date;
    }
    const change = row.close / previous.close - 1;
    if (worstChange === null || change < worstChange) {
      worstChange = change;
      worstDay = row.date;
    }
    count++;
    const diff = change - mean;
    mean += diff / count;
    sum += diff * (change - mean);
    previous = row;
  }
  return {
    from: start.date,
    to: end.date,
    observations: series.length,
    lastClose: end.close,
    sma5: value('sma5'),
    sma20: value('sma20'),
    ema12: value('ema12'),
    rsi14: value('rsi'),
    macd: value('macd'),
    macdSignal: value('macdSignal'),
    totalChange: count ? end.close / start.close - 1 : null,
    worstChange,
    worstDay,
    returnStdDev: count > 1 ? Math.sqrt(Math.max(0, sum) / (count - 1)) : null,
    maxDrawdown: count ? maxDrawdown : null,
    peak,
    trough,
  };
}
