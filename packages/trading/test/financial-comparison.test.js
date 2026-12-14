import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFinancialSources } from '../../application/src/financial-comparison.ts';
import { FinancialComparisonReportSchema } from '../../contracts/src/financial-comparison.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
const instant = '2026-12-08T10:00:00Z';
const source = (data) => ({
  source: 'fmp-synthetic-fixture',
  asOf: null,
  receivedAt: instant,
  mode: 'synthetic',
  complete: true,
  data,
});
const row = (symbol, values = {}) => ({
  symbol,
  date: '2025-12-31',
  period: 'FY',
  reportedCurrency: 'USD',
  fiscalYear: '2025',
  acceptedDate: '2026-02-02 08:30:00',
  filingDate: '2026-02-02',
  finalLink: 'https://example.com/filing',
  ...values,
});
const security = (symbol, statements) => ({ symbol, statements });
const cell = (report, id, index = 0, group = 0) =>
  report.groups[group].metrics.find((metric) => metric.id === id).cells[index];
function comparison(a, b = {}) {
  return compareFinancialSources([security('AAA', a), security('BBB', b)]);
}

test('comparison preserves reported decimals, units, provenance and independently grouped currencies for multiple stocks', () => {
  const input = [
    security('AAA', {
      income: source([row('AAA', { revenue: '9007199254740993.0001' })]),
      ratios: source([
        row('AAA', {
          priceToEarningsRatio: '-8.2500',
          netProfitMargin: '0.2500',
          currentRatio: 0,
          debtToAssetsRatio: '0.125',
        }),
      ]),
    }),
    security('BBB', { ratios: source([row('BBB', { priceToEarningsRatio: '15.0' })]) }),
    security('CCC', {
      ratios: source([row('CCC', { reportedCurrency: 'EUR', priceToEarningsRatio: '11' })]),
    }),
  ];
  const before = structuredClone(input);
  const report = compareFinancialSources(input);
  assert.deepEqual(input, before);
  assert.deepEqual(report.symbols, ['AAA', 'BBB', 'CCC']);
  const usd = report.groups.findIndex((group) => group.currency === 'USD');
  assert.equal(cell(report, 'revenue', 0, usd).value, '9007199254740993.0001');
  assert.equal(cell(report, 'priceToEarningsRatio', 0, usd).value, '-8.2500');
  assert.equal(cell(report, 'netProfitMargin', 0, usd).value, '0.2500');
  assert.equal(cell(report, 'currentRatio', 0, usd).value, '0');
  assert.equal(cell(report, 'priceToEarningsRatio', 2, usd).status, 'MISSING');
  assert.equal(report.groups[usd].metrics.find((m) => m.id === 'netProfitMargin').unit, 'FRACTION');
  const evidence = report.groups[usd].evidence[0].records[0];
  assert.equal(evidence.sourceAsOf, null);
  assert.equal(evidence.receivedAt, instant);
  assert.equal(evidence.acceptedAtRaw, '2026-02-02 08:30:00');
  assert.equal(evidence.sourceUrl, 'https://example.com/filing');
  assert(report.warnings.includes('VALUATION_PRICE_TIME_UNKNOWN'));
});

test('duplicate report revisions blank all metrics of that statement and preserve both original references', () => {
  const records = [
    row('AAA', { priceToEarningsRatio: '10' }),
    row('AAA', { priceToEarningsRatio: null, acceptedDate: '2026-03-01' }),
  ];
  for (const data of [records, [...records].reverse()]) {
    const report = comparison({
      ratios: source(data),
      income: source([row('AAA', { revenue: '5' })]),
    });
    assert.equal(cell(report, 'priceToEarningsRatio').status, 'CONFLICT');
    assert.equal(cell(report, 'netProfitMargin').value, null);
    assert.equal(cell(report, 'revenue').value, '5');
    assert.equal(report.groups[0].evidence[0].records.length, 3);
  }
});

test('foreign or missing symbol, invalid dates and missing currency never populate a comparison', () => {
  const report = comparison({
    income: source([
      row('OTHER', { revenue: '99' }),
      row(undefined, { revenue: '99' }),
      row('AAA', { date: '2026-02-30', revenue: '99' }),
      row('AAA', { reportedCurrency: null, revenue: '99' }),
      row('AAA', { revenue: '1' }),
    ]),
  });
  assert.equal(cell(report, 'revenue').value, '1');
  assert.equal(report.issues.filter((item) => item.code === 'INVALID_IDENTITY').length, 3);
  assert.equal(report.issues.filter((item) => item.code === 'SYMBOL_MISMATCH').length, 1);
  assert.equal(report.groups[0].evidence[0].records.length, 1);
});

test('invalid numeric inputs stay unknown, finite numeric exponents expand without percentage conversion, and unsafe links are excluded', () => {
  const report = comparison({
    ratios: source([
      row('AAA', {
        priceToEarningsRatio: Number.MAX_SAFE_INTEGER + 1,
        priceToBookRatio: Infinity,
        priceToSalesRatio: '2e2',
        currentRatio: 1e-7,
        netProfitMargin: '0.123456789012345678901234',
        debtToEquityRatio: true,
        finalLink: 'javascript:alert(1)',
      }),
    ]),
  });
  for (const id of [
    'priceToEarningsRatio',
    'priceToBookRatio',
    'priceToSalesRatio',
    'debtToEquityRatio',
  ])
    assert.equal(cell(report, id).status, 'INVALID');
  assert.equal(cell(report, 'currentRatio').value, '0.0000001');
  assert.equal(cell(report, 'netProfitMargin').value, '0.123456789012345678901234');
  assert.equal(report.groups[0].evidence[0].records[0].sourceUrl, null);
  assert(report.issues.some((issue) => issue.code === 'UNSAFE_SOURCE_LINK'));
  for (const bad of [null, { data: [] }, source(Array.from({ length: 21 }, () => row('AAA')))]) {
    const result = comparison({ income: bad });
    assert.equal(result.groups.length, 0);
    assert.equal(result.issues.length, 1);
  }
});

test('strict comparison DTO rejects changed units, repeated metrics, swapped columns and fabricated available values', () => {
  const report = comparison({ income: source([row('AAA', { revenue: '1' })]) });
  for (const change of [
    (value) => {
      value.groups[0].metrics[0].unit = 'FRACTION';
    },
    (value) => {
      value.groups[0].metrics[1] = value.groups[0].metrics[0];
    },
    (value) => {
      value.groups[0].metrics[0].cells.reverse();
    },
    (value) => {
      value.groups[0].metrics[0].cells[0].status = 'MISSING';
    },
    (value) => {
      value.groups[0].evidence.reverse();
    },
    (value) => {
      value.groups.push(value.groups[0]);
    },
    (value) => {
      value.extra = 'untrusted';
    },
  ]) {
    const value = structuredClone(report);
    change(value);
    assert.equal(FinancialComparisonReportSchema.safeParse(value).success, false);
  }
});

test('research task produces fixed comparison from explicitly requested sources without compute, broker or order authority', async () => {
  const calls = [];
  const market = Object.fromEntries(
    ['quote', 'profile', 'news'].map((name) => [name, async () => source([])]),
  );
  market.financials = async (input) => {
    calls.push(input);
    return source([row(input.symbol, { priceToEarningsRatio: '10.500', netProfitMargin: '0.2' })]);
  };
  const tasks = createTradingTasks({
    market,
    now: () => Date.parse(instant),
    createId: () => 'financial-comparison-test',
  });
  const result = await tasks.research_market(
    {
      question: 'Compare period valuations and risk',
      symbols: ['AAA', 'BBB'],
      financialStatements: { statements: ['ratios'], period: 'annual', limit: 2 },
    },
    { allowedScopes: ['market'] },
  );
  assert.deepEqual(calls, [
    { symbol: 'AAA', statement: 'ratios', period: 'annual', limit: 2 },
    { symbol: 'BBB', statement: 'ratios', period: 'annual', limit: 2 },
  ]);
  const report = result.data.financialComparison;
  assert.equal(FinancialComparisonReportSchema.safeParse(report).success, true);
  assert.equal(cell(report, 'priceToEarningsRatio').value, '10.500');
  assert.deepEqual(result.effects, []);
  assert.equal(result.data.securities.length, 2);
  assert(result.missing.some((item) => item.field === 'financialComparison.coverage'));
});
