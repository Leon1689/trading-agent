import { filingMetrics } from '../../contracts/src/filings.ts';
import { readSecFilings } from '../../infrastructure/src/sec-filings.ts';
import { createTaskRuntime } from '../task-composition.js';
export const period = { from: '2024-01-01', to: '2024-12-31', period: 'FY', currency: 'USD' };
export const seller = { symbol: 'AAA', cik: '0000000001' };
export const second = { symbol: 'BBB', cik: '0000000002' };
export const price = { currency: 'USD', marketCap: '1000.5005', asOf: '2025-02-14T16:05:01Z' };
export const query = (companies = [seller, second]) => ({ ...period, companies });
export const request = (companies) => ({
  question: 'Compare filings',
  filingResearch: query(companies),
});
export const primary = '0000000001-25-000001';
export const amended = '0000000001-25-000002';
export const accepted = '2025-02-14T16:05:00.000Z';
export function filingSample(q = { ...period, ...seller }) {
  const form = q.period === 'FY' ? '10-K' : '10-Q';
  const recent = {
    form: [form],
    filingDate: ['2025-02-14'],
    reportDate: [q.to],
    acceptanceDateTime: [accepted],
    accessionNumber: [primary],
    primaryDocument: ['report-2024.htm'],
  };
  const index = {
    cik: q.cik,
    tickers: [q.symbol],
    name: 'Synthetic ' + q.symbol,
    filings: { recent },
  };
  const gaap = {};
  const values = {
    revenue: '200',
    netIncome: '20',
    operatingIncome: '24',
    eps: '1.200',
    cash: '0',
    currentAssets: '30',
    currentLiabilities: '20',
    totalAssets: '300',
    totalLiabilities: '250',
    equity: '50',
    operatingCashFlow: '30',
    investingCashFlow: '-100',
    financingCashFlow: '80',
    capex: '12',
  };
  for (const m of filingMetrics) {
    const unit = 'USD' + (m.id === 'eps' ? '/shares' : '');
    const row = {
      accn: primary,
      form,
      fp: q.period,
      filed: recent.filingDate[0],
      end: q.to,
      val: values[m.id],
      ...(m.statement === 'balance' ? {} : { start: q.from }),
    };
    gaap[m.tags[0]] = { units: { [unit]: [row] } };
  }
  const facts = { cik: Number(q.cik), entityName: index.name, facts: { 'us-gaap': gaap } };
  return { index, recent, gaap, facts };
}
export async function packet(q, edit = () => {}) {
  const sample = filingSample(q);
  edit(sample);
  const p = await readSecFilings(
    { get: async (source, path) => (path.includes('submissions') ? sample.index : sample.facts) },
    q,
  );
  return { ...p, source: 'synthetic-filings', mode: 'synthetic' };
}
export function run(input = request(), source = packet, allowedScopes = ['market', 'compute']) {
  const runtime = createTaskRuntime({
    providers: {
      request: async (op, args) => {
        if (op !== 'market.filings') throw Error('unexpected read');
        return source(args);
      },
    },
  });
  return runtime.tasks.research_market(input, { allowedScopes });
}
