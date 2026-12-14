export const instant = '2026-11-12T21:45:00.000Z';
export function query(symbol = 'AAA') {
  return {
    symbol,
    frequency: 'annual',
    from: '2026-09-01',
    to: '2026-11-12',
    limit: 4,
    now: Date.parse(instant),
  };
}
export function request(symbol = 'AAA') {
  const q = query(symbol);
  return {
    question: 'F08 research ' + symbol,
    symbols: [symbol],
    history: { from: q.from, to: q.to },
    financialStatements: {
      period: q.frequency,
      limit: q.limit,
      statements: ['income', 'balance', 'cashflow', 'ratios'],
    },
    securityReview: true,
  };
}
export const envelope = (data, props = {}) => ({
  source: 'SYNTHETIC_F08',
  receivedAt: instant,
  asOf: '2026-11-12T21:30:00Z',
  mode: 'synthetic',
  complete: true,
  missing: [],
  data,
  ...props,
});
export function sample(symbol = 'AAA') {
  const annual = {
    symbol,
    date: '2025-12-31',
    period: 'FY',
    reportedCurrency: 'USD',
    fiscalYear: '2025',
    filingDate: '2026-02-13',
    acceptedDate: '2026-02-13 10:30:00',
    finalLink: 'https://example.com/filing/' + symbol,
  };
  const prior = { ...annual, date: '2024-12-31', fiscalYear: '2024' };
  const dates = [];
  for (let ms = Date.parse('2026-09-01'); dates.length < 40; ms += 86400000) {
    const day = new Date(ms);
    if (day.getUTCDay() % 6) dates.push(day.toISOString().slice(0, 10));
  }
  const base = symbol === 'AAA' ? 100 : 50;
  return {
    symbol,
    quote: envelope([{ symbol, currency: 'USD', price: base + '.20' }]),
    profile: envelope([
      {
        symbol,
        companyName: 'Synthetic ' + symbol,
        sector: 'Example',
        industry: 'Offline',
        country: 'US',
      },
    ]),
    history: envelope(
      dates.map((date, i) => ({
        date,
        symbol,
        adjustedClose: String(i === 20 ? base * 0.8 : base + i),
      })),
      { priceBasis: 'split_and_dividend_adjusted_eod' },
    ),
    news: envelope([
      {
        symbol,
        title: symbol + ' synthetic launch',
        publisher: 'Example',
        url: 'https://example.com/event/' + symbol,
        publishedAt: '2026-10-03T15:00:00Z',
        happenedAt: '2026-10-02T15:00:00Z',
        revisedAt: '2026-10-05T18:00:00Z',
      },
    ]),
    statements: {
      income: envelope([
        { ...annual, revenue: '5000.00', netIncome: '500.00', eps: '5.00' },
        { ...prior, revenue: '4700', netIncome: '450' },
      ]),
      balance: envelope([{ ...annual, totalAssets: '5000', totalLiabilities: '1300' }]),
      cashflow: envelope([{ ...annual, operatingCashFlow: '400', freeCashFlow: '250' }]),
      ratios: envelope([
        {
          ...annual,
          priceToEarningsRatio: '15.8700',
          priceToBookRatio: '2',
          priceToSalesRatio: '3',
          enterpriseValueMultiple: '12',
          grossProfitMargin: '0.425',
          operatingProfitMargin: '0.18',
          netProfitMargin: '0.100',
          currentRatio: '1.1',
          quickRatio: '1',
          cashRatio: '0.90',
          interestCoverageRatio: '5',
          debtToAssetsRatio: '0.26',
          debtToEquityRatio: '0.85',
          financialLeverageRatio: '1.4',
        },
      ]),
    },
  };
}
export function read(operation, args) {
  const row = sample(args.symbol);
  const part = operation.split('.').pop();
  if (args.symbol === 'EMPTY') return envelope([]);
  if (part === 'financials') {
    const source = row.statements[args.statement];
    return {
      ...source,
      data: source.data
        .slice(0, args.limit)
        .map((item) => ({ ...item, period: args.period === 'quarter' ? 'Q4' : 'FY' })),
    };
  }
  if (!row[part]) throw Error('No fixture');
  return row[part];
}
