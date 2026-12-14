import { assertTrading } from './trading-error.ts';
export interface TechnicalInput {
  symbol?: string;
  asOf: string;
  priceBasis: string;
  series: { date: string; close: number }[];
  smaPeriods: number[];
  emaPeriods: number[];
  rsiPeriod: number;
  macd: { fast: number; slow: number; signal: number };
}
function at(rows: number[], index: number): number {
  const value = rows[index];
  assertTrading(value !== undefined, 'INVALID_HISTORY', '缺失指标观测。');
  return value;
}
function sma(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += at(values, i);
    if (i >= period) sum -= at(values, i - period);
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}
function ema(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(values.length).fill(null);
  if (values.length < period) return result;
  let previous = values.slice(0, period).reduce((sum, v) => sum + v, 0) / period;
  result[period - 1] = previous;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    previous += alpha * (at(values, i) - previous);
    result[i] = previous;
  }
  return result;
}
function rsi(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = Array(values.length).fill(null);
  if (values.length <= period) return result;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = at(values, i) - at(values, i - 1);
    gain += Math.max(0, change) / period;
    loss += Math.max(0, -change) / period;
  }
  const value = (): number =>
    gain === 0 && loss === 0 ? 50 : loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  result[period] = value();
  for (let i = period + 1; i < values.length; i++) {
    const change = at(values, i) - at(values, i - 1);
    gain = (gain * (period - 1) + Math.max(0, change)) / period;
    loss = (loss * (period - 1) + Math.max(0, -change)) / period;
    result[i] = value();
  }
  return result;
}
export function technicalIndicatorsDomain(input: TechnicalInput): TechnicalIndicatorReport {
  const { fast, slow, signal } = input.macd;
  assertTrading(fast < slow, 'INVALID_INPUT', 'MACD快线周期须小于慢线。');
  let previous = '';
  for (const row of input.series) {
    assertTrading(
      row.date > previous && Date.parse(row.date) <= Date.parse(input.asOf),
      'INVALID_HISTORY',
      '历史必须严格按日期递增，不能重复或晚于分析截至时间。',
    );
    previous = row.date;
  }
  const values = input.series.map((row) => row.close);
  const columns: Record<string, (number | null)[]> = {};
  for (const period of input.smaPeriods) columns[`sma${period}`] = sma(values, period);
  for (const period of input.emaPeriods) columns[`ema${period}`] = ema(values, period);
  columns.rsi = rsi(values, input.rsiPeriod);
  const fastValues = ema(values, fast);
  const slowValues = ema(values, slow);
  const macd = values.map((_, i) => {
    const a = fastValues[i] ?? null;
    const b = slowValues[i] ?? null;
    return a === null || b === null ? null : a - b;
  });
  const signals = ema(
    macd.filter((v): v is number => v !== null),
    signal,
  );
  const macdSignal: (number | null)[] = [
    ...Array(Math.min(slow - 1, values.length)).fill(null),
    ...signals,
  ];
  columns.macd = macd;
  columns.macdSignal = macdSignal;
  columns.macdHistogram = values.map((_, i) => {
    const a = macd[i] ?? null;
    const b = macdSignal[i] ?? null;
    return a === null || b === null ? null : a - b;
  });
  const rows = input.series.map((row, i) => ({
    ...row,
    ...Object.fromEntries(Object.entries(columns).map(([key, list]) => [key, list[i] ?? null])),
  }));
  return {
    symbol: input.symbol ?? null,
    asOf: input.asOf,
    priceBasis: input.priceBasis,
    rows,
    latest: rows.at(-1),
    parameters: {
      smaPeriods: input.smaPeriods,
      emaPeriods: input.emaPeriods,
      rsiPeriod: input.rsiPeriod,
      macd: { fast, slow, signal },
    },
    methodology: {
      emaSeed: 'SMA_FIRST_FULL_WINDOW',
      emaAlpha: '2/(period+1)',
      rsiSmoothing: 'WILDER',
      flatRsi: 50,
      warmup: 'NULL_UNTIL_SUFFICIENT_OBSERVATIONS',
      calendar: 'OBSERVED_SESSIONS_NO_FILL',
      lookahead: false,
    },
    methodVersion: 'research-1.0.0',
    inputAuthority: 'USER_SUPPLIED_SCENARIO',
    orderSubmissionEnabled: false,
  };
}

/** Exact calculation result; unknown values retain their nullable representation. */
export type TechnicalIndicatorReport = {
  symbol: string | null;
  asOf: string;
  priceBasis: string;
  rows: { date: string; close: number }[];
  latest: { date: string; close: number } | undefined;
  parameters: {
    smaPeriods: number[];
    emaPeriods: number[];
    rsiPeriod: number;
    macd: { fast: number; slow: number; signal: number };
  };
  methodology: {
    emaSeed: string;
    emaAlpha: string;
    rsiSmoothing: string;
    flatRsi: number;
    warmup: string;
    calendar: string;
    lookahead: boolean;
  };
  methodVersion: string;
  inputAuthority: string;
  orderSubmissionEnabled: boolean;
};
