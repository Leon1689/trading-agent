import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

export const board = (extra = {}) => ({
  kind: 'RANK',
  order: 'TRADES',
  page: 1,
  size: 5,
  ...extra,
});
export const overview = (year = 2024) => ({ kind: 'OVERVIEW', index: true, treasury: { year } });
export const query = (daily = board()) => ({ question: 'Daily source check', daily });
export const ctx = { allowedScopes: ['market'] };
export const codes = [
  '1101',
  '1102',
  '1103',
  '1104',
  '1105',
  '1122',
  '1123',
  '1200',
  '1201',
  '9123',
  '9101',
  '0999A',
  '3456',
];
export function sample() {
  const companies = codes.map((code, i) => ({
    公司代號: code,
    出表日期: '1130509',
    產業別: code === '9123' ? '91' : i < 4 ? '01' : '24',
    上市日期: code === '3456' ? '20240509' : '20200508',
    電子郵件: 'never-copy@example.invalid',
  }));
  const tape = [...codes, '0050'].map((code, i) => ({
    Date: '1130508',
    Code: code,
    Name: code === '9101' ? 'Example-DR' : 'Entry ' + code,
    Transaction: String(i === 2 ? 260 : 240 - i),
    TradeVolume: String(i === 0 ? 100000 : 200 + i),
    TradeValue: i === 1 ? '9007199254740993' : i === 0 ? '9007199254740992' : String(13452 + i),
    ClosingPrice: ['100.23', '104', '88.50', '89.0', '100.1', '80', '100', '99', '20'][i] ?? '1',
    Change: ['0.23', '4', '-11.50', '-1.0', '0.1', '0', '-9', '9', '-1'][i] ?? '0',
  }));
  const series = ['1130508', '1130507'].map((Date, i) => ({
    Date,
    TAIEX: i ? '19345.12' : '19000.10',
    Change: '-345.02',
    Transaction: '2222',
    TradeVolume: '20000000',
    TradeValue: '12345678900',
  }));
  const csv =
    'Date,"3 Mo","2 Yr","5 Yr","10 Yr","30 Yr"\r\n05/08/2024,5.22,4.4,4.5,4.6,4.7\r\n05/07/2024,5.33,4.41,4.51,4.61,4.71\r\n';
  return { companies, tape, series, csv };
}
export function runTask(market) {
  return createTradingTasks({ market, createId: () => 'example-daily-01', now: () => Date.now() })
    .research_market;
}
export function sources(
  input = sample(),
  config = { twse: { enabled: true }, treasury: { enabled: true } },
) {
  const calls = [];
  const provider = createProviders(
    { ...config, limits: { timeoutMs: 2500, minIntervalMs: 0, maxBytes: 500000 } },
    {
      fetchImpl: async (url, init) => {
        calls.push({ url: String(url), init });
        if (url.hostname === 'home.treasury.gov')
          return new Response(input.csv, { headers: { 'content-type': 'text/csv' } });
        if (url.pathname.endsWith('t187ap03_L')) return Response.json(input.companies);
        if (url.pathname.endsWith('FMTQIK')) return Response.json(input.series);
        if (url.pathname.endsWith('STOCK_DAY_ALL')) return Response.json(input.tape);
        throw Error('Unknown source');
      },
    },
  );
  const { market } = createTaskProviderPorts(provider);
  return { calls, provider, market, run: runTask(market) };
}
