import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBacktestSeries } from '../src/features/chat/backtest-series-input.ts';
import { buildTaskInput } from '../src/features/chat/task-input.ts';
import { backtestTradesCsv } from '../src/features/chat/research/backtest-export.ts';
import { backtestPortfolio } from '../../../packages/trading/quant.js';
import { TASK_INPUT_SCHEMAS } from '../../../packages/contracts/src/trading-tasks.ts';
import { PortfolioBacktestReportSchema } from '../../../packages/contracts/src/portfolio-backtest-report.ts';

const text =
  'date,symbol,adjustedClose\n2025-01-30,A,100\n2025-01-30,B,100\n2025-01-31,A,200\n2025-01-31,B,100\n2025-02-03,A,100\n2025-02-03,B,100\n2025-02-04,A,110\n2025-02-04,B,100';
const request = {
  from: '2025-01-30',
  to: '2025-02-04',
  capital: '10000',
  weights: 'A 0.6\nB 0.4',
  costBps: '0',
  annualRiskFreeRate: '0',
  periodsPerYear: '252',
  rebalance: 'MONTHLY',
  seriesSource: 'PASTE',
  seriesDescription: '本地显式合成输入',
  seriesCurrency: 'usd',
  seriesText: text,
  seriesAcknowledged: 'on',
};
function form(patch = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({ ...request, ...patch })) data.set(key, value);
  return data;
}
function calculation() {
  return backtestPortfolio({
    initialCapital: 10000,
    weights: { A: 0.6, B: 0.4 },
    costBps: 0,
    annualRiskFreeRate: 0,
    periodsPerYear: 252,
    rebalance: 'MONTHLY',
    seriesKind: 'ADJUSTED_TOTAL_RETURN',
    dataFrequency: 'DAILY',
    series: parseBacktestSeries(text),
  });
}

test('explicit pasted daily data preserves dates, weights, units and declared provenance in the existing task', () => {
  const task = buildTaskInput('backtest', form());
  const parsed = TASK_INPUT_SCHEMAS.backtest_strategy.parse(task.input);
  assert.equal(task.name, 'backtest_strategy');
  assert.equal(parsed.rebalance, 'MONTHLY');
  assert.equal(parsed.capital, 10000);
  assert.equal(parsed.costs.costBps, 0);
  assert.deepEqual(
    parsed.series.A.map((row) => row.date),
    ['2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04'],
  );
  assert.deepEqual(parsed.seriesDeclaration, {
    source: '本地显式合成输入',
    currency: 'USD',
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED',
  });
  assert.equal(parsed.saveRun, false);
});

test('pasted data requires explicit basis, source and currency; provider choice ignores stale paste fields', () => {
  for (const key of ['seriesAcknowledged', 'seriesDescription', 'seriesCurrency', 'seriesText']) {
    assert.throws(() => buildTaskInput('backtest', form({ [key]: '' })));
  }
  const task = buildTaskInput('backtest', form({ seriesSource: 'PROVIDER' }));
  assert.equal('series' in task.input, false);
  assert.equal('seriesDeclaration' in task.input, false);
});

test('series parsing refuses duplicate/unsorted rows, invalid dates, formulas, quotes, empty and oversized input', () => {
  for (const bad of [
    'date,symbol,adjustedClose\n2025-02-30,A,100',
    'date,symbol,adjustedClose\n2025-01-30,A,',
    'date,symbol,adjustedClose\n2025-01-30,A,=1+1',
    'date,symbol,adjustedClose\n2025-01-30,"A",100',
    'date,symbol,adjustedClose\n2025-01-30,A,0',
    'date,symbol,adjustedClose\n2025-01-30,A,1e999',
    'date,symbol,adjustedClose\n2025-01-30,A,100\n2025-01-30,A,101',
    'date,symbol,adjustedClose\n2025-01-31,A,100\n2025-01-30,A,101',
    'date,symbol,close\n2025-01-30,A,100',
    'x'.repeat(128 * 1024 + 1),
    '',
  ])
    assert.throws(() => parseBacktestSeries(bad));
});

test('all-trade CSV includes monthly sells and buys, exact calculation values and unverified provenance', () => {
  const report = calculation();
  PortfolioBacktestReportSchema.parse(report);
  const requested = {
    range: { from: request.from, to: request.to },
    seriesDeclaration: { currency: 'USD', source: '=unsafe, quoted "source"' },
  };
  const csv = backtestTradesCsv(report, requested, 'USER_SUPPLIED_SERIES');
  assert.equal(csv.trim().split('\r\n').length, report.trades.length + 1);
  assert.match(csv, /MONTHLY/);
  assert.match(csv, /INITIAL_ALLOCATION/);
  assert.match(csv, /adjusted_synthetic_units/);
  assert.ok(csv.includes('"\'=unsafe, quoted ""source"""'));
  for (const row of report.trades)
    assert.ok(csv.includes(`"${row.notional}","${row.adjustedUnits}","${row.fee}"`));
  assert.ok(report.trades.some((row) => row.reason === 'MONTHLY' && row.notional < 0));
  assert.ok(Math.abs(report.metrics.finalValue - 11680) < 1e-8);
  assert.match(backtestTradesCsv(report, {}, 'PROVIDER_HISTORY'), /UNKNOWN/);
});

test('invalid trade details cannot be exported as a complete report', () => {
  const report = calculation();
  report.trades[0].fee = NaN;
  assert.throws(() => backtestTradesCsv(report, {}, 'USER_SUPPLIED_SERIES'));
});
