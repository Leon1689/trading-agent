import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

export const env = {
  US_SAMPLE_FEED: 'synthetic-prices',
  US_SAMPLE_SECRET: 'sample-a-private',
  US_SAMPLE_TERMS: 'synthetic-terms',
  US_SAMPLE_RECORDS: 'sample-b-private',
};
export const settings = (feed = 'opra', maxPages = 3) => ({
  limits: { maxPages, minIntervalMs: 0, timeoutMs: 5000, maxBytes: 1000000 },
  alpaca: {
    keyEnv: 'US_SAMPLE_FEED',
    secretEnv: 'US_SAMPLE_SECRET',
    feed,
    contractMetadata: { keyEnv: 'US_SAMPLE_TERMS', secretEnv: 'US_SAMPLE_RECORDS' },
  },
});
export const op = 'market.options';
export const nowDay = () => new Date(Date.now() - 86400000).toISOString().slice(0, 10);
export const ctx = { allowedScopes: ['market', 'compute'] };
export const request = (symbol = 'TEST') => ({
  symbol,
  right: 'CALL',
  from: '2031-01-01',
  to: '2031-01-31',
  limit: 2,
});
export const rules = () => ({
  maxPages: 3,
  maxResults: 4,
  maxQuoteAgeSeconds: 1800,
  maxRelativeSpread: '0.1',
  minOpenInterest: '1',
  openInterestOnOrAfter: nowDay(),
});
export const study = (symbol = 'TEST', strict = false) => ({
  question: 'Study a simulated option feed',
  options: request(symbol),
  optionScreening: { ...rules(), ...(strict ? { requireReportedEquity: true } : {}) },
});
export const symbolAt = (symbol, i) =>
  symbol + '310117C' + String(100000 + i * 500).padStart(8, '0');
export const idAt = (i) => 'aa222222-2222-4000-8000-' + String(i + 1).padStart(12, '0');
export function metadata(symbol = 'TEST', i = 0) {
  return {
    symbol: symbolAt(symbol, i),
    root_symbol: symbol,
    underlying_symbol: symbol,
    id: idAt(i),
    status: 'active',
    tradable: true,
    style: 'american',
    type: 'call',
    expiration_date: '2031-01-17',
    strike_price: (100 + i * 0.5).toFixed(3),
    size: '100.0',
    multiplier: i === 1 ? '10' : '100',
    open_interest: i === 0 ? '900719925474099301' : String(100 - i),
    open_interest_date: nowDay(),
    deliverables:
      i === 2
        ? [{ type: 'cash', amount: '101.12' }]
        : [
            {
              type: 'equity',
              symbol,
              amount: '100.00',
              allocation_percentage: '100.00',
              delayed_settlement: false,
              settlement_type: 'T+1',
              settlement_method: 'CCC',
            },
          ],
    apiKey: 'must-be-omitted',
    other: 'opaque contract property',
  };
}
export function snapshot(i = 0) {
  return {
    latestQuote: {
      bp: '1.0000000000000000001',
      ap: i === 0 ? '1.01' : i === 1 ? '1.02' : '1.05',
      t: new Date(Date.now() - 10000).toISOString().replace('Z', '456789Z'),
    },
    latestTrade: { p: '1.001', t: new Date(Date.now() - 30000).toISOString() },
    impliedVolatility: '0.32123456789123456789',
    greeks: {
      delta: '0.499999999999999999',
      gamma: '0.0000012300',
      theta: '-0.15000',
      vega: '0.047',
      rho: '0',
    },
    password: 'must-be-omitted',
  };
}
export function reply(url, feed = 'opra') {
  const p = url.searchParams;
  const token = p.get('page_token');
  const terms = url.hostname === 'paper-api.alpaca.markets';
  const symbol = terms ? p.get('underlying_symbols') : url.pathname.split('/').at(-1);
  if (!terms) {
    if (symbol === 'DENIED') return new Response('denied', { status: 403 });
    const snapshots = Object.fromEntries(
      (token ? [2] : [0, 1]).map((i) => [symbolAt(symbol, i), snapshot(i)]),
    );
    return Response.json({
      snapshots,
      next_page_token: token ? null : 'NEXT-SNAPSHOT',
      ...(symbol === 'CONFLICT'
        ? { feed: feed === 'opra' ? 'indicative' : 'opra' }
        : symbol === 'NOFEED'
          ? {}
          : { feed }),
    });
  }
  const first = metadata(symbol);
  const later = metadata(symbol, 1);
  if (symbol === 'STRIKE') later.strike_price = '100.500000000000000001';
  if (symbol === 'LATE' && token) return new Response('denied', { status: 403 });
  return Response.json(
    !token
      ? { option_contracts: [first], next_page_token: 'NEXT-CONTRACT' }
      : {
          option_contracts: [later, metadata(symbol, 2), ...(symbol === 'DUP' ? [first] : [])],
          next_page_token: symbol === 'REPEAT' ? 'NEXT-CONTRACT' : null,
        },
  );
}
export function sources({ config = settings(), respond = reply, bindings = env } = {}) {
  const calls = [];
  const provider = createProviders(config, {
    env: bindings,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return await respond(url, config.alpaca.feed, init);
    },
  });
  const { market } = createTaskProviderPorts(provider);
  const tasks = createTradingTasks({ market, now: Date.now, createId: () => 'sample-us-opt-01' });
  return {
    calls,
    provider,
    market,
    run: tasks.research_market,
    get: (q = request()) => provider.request(op, q),
  };
}
