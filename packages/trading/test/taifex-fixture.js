import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

export const defaults = {
  product: 'TXO',
  side: 'BOTH',
  sort: 'EXPIRY',
  page: 1,
  size: 5,
  twoSided: false,
};
export const query = (filters = {}) => ({
  question: 'Daily options',
  taifex: { ...defaults, ...filters },
});
export const ctx = { allowedScopes: ['market'] };
export const op = 'market.taifexOptions';
export function sample() {
  const quotes = [];
  const metrics = [];
  for (let i = 0; i < 12; i++) {
    const key = {
      Contract: i === 11 ? 'CDO' : i === 10 ? 'CDA' : 'TXO',
      'ContractMonth(Week)': i < 7 ? '202405' : i === 7 ? '202405W1' : '202406',
      CallPut: i % 2 === 0 ? '買權' : '賣權',
      StrikePrice: String(100 + i),
    };
    quotes.push({
      ...key,
      Date: '20240508',
      TradingSession: '一般',
      TradingHalt: i === 6 ? 'Y' : '',
      Volume: i === 0 ? '0' : i === 1 ? '-' : String(i),
      OpenInterest: i === 2 ? '9007199254740993' : i === 3 ? '9007199254740992' : String(i),
      BestBid: i === 1 ? '-' : i === 0 ? '0' : i === 4 ? '0.10000001' : '0.1',
      BestAsk: i === 2 ? '-' : i === 5 ? '0.20000001' : '0.2',
      Close: i < 2 ? '-' : '0.1',
      note: 'never-copy',
    });
    if (i !== 7)
      metrics.push({
        ...key,
        StrikePrice: key.StrikePrice + '.00',
        Delta: i === 0 ? '0.0000' : i === 1 ? '-' : i % 2 === 0 ? '0.5100' : '-0.4900',
        ContractSettlementDay: i < 7 ? '20240515' : '20240619',
      });
  }
  metrics.push({ ...metrics[0], StrikePrice: '102.500' });
  quotes.push({ ...quotes[0], TradingSession: '盤後', OpenInterest: '-', Volume: '123456' });
  return { quotes, metrics };
}
export function runTask(market) {
  return createTradingTasks({ market, createId: () => 'example-taifex-01', now: Date.now })
    .research_market;
}
export function sources(input = sample(), config = { taifex: { enabled: true } }, reply) {
  const calls = [];
  const provider = createProviders(config, {
    env: {},
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      const value = url.pathname.endsWith('DailyOptionsDelta') ? input.metrics : input.quotes;
      return reply ? reply(url, init, value) : Response.json(value);
    },
  });
  const { market } = createTaskProviderPorts(provider);
  return {
    calls,
    provider,
    market,
    run: runTask(market),
    get: async (filters = {}) => provider.request(op, { ...defaults, ...filters }),
  };
}
