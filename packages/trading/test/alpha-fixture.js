import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

// Authored, fictitious values for offline tests only.
export const defaults = {
  symbol: 'IBM',
  side: 'BOTH',
  sort: 'EXPIRY',
  page: 1,
  size: 5,
  twoSided: false,
};
export const query = (filters = {}) => ({
  question: 'Review the historical chain',
  alphaOptions: { ...defaults, ...filters },
});
export const op = 'market.alphaOptions';
export const ctx = { allowedScopes: ['market'] };
export const both = { allowedScopes: ['market', 'compute'] };
export const personalKey = 'TRADING_AGENT_ALPHA_OPTIONS_KEY';
export const demo = { alphavantage: { access: 'DEMO' }, limits: { minIntervalMs: 0 } };
export const personal = {
  alphavantage: { access: 'PERSONAL', apiKeyEnv: personalKey },
  limits: { minIntervalMs: 0 },
};
export function sample(symbol = 'IBM') {
  const data = [];
  for (let i = 0; i < 12; i++) {
    const near = i < 8;
    const call = i % 2 === 0;
    data.push({
      contractID:
        symbol +
        (near ? '240517' : '270115') +
        (call ? 'C' : 'P') +
        String((100 + i) * 1000).padStart(8, '0'),
      symbol,
      expiration: near ? '2024-05-17' : '2027-01-15',
      date: '2024-05-08',
      strike: String(100 + i) + '.00',
      type: call ? 'call' : 'put',
      last: '1.00',
      mark: '1.10',
      bid: i === 0 ? '0.00' : '0.10000000',
      ask: i === 2 ? '0.20000001' : '0.20',
      bid_size: String(i + 3),
      ask_size: String(i + 4),
      volume: i === 0 ? null : String(i),
      open_interest: i === 2 ? '9007199254740993' : i === 3 ? '9007199254740992' : String(i),
      implied_volatility: '0.50800',
      delta: call ? '0.12001' : '-0.30100',
      gamma: '0.01000',
      theta: '-0.08000',
      vega: '0.21423',
      rho: '-0.00000',
      untrusted_note: 'do-not-export',
    });
  }
  return { message: 'success', endpoint: 'Historical Options', data };
}
export function sources(value = sample(), config = demo, reply, env = {}) {
  const calls = [];
  const provider = createProviders(config, {
    env,
    fetchImpl: async (url, init) => {
      calls.push({ url: String(url), init });
      return reply ? reply(url, init, value) : Response.json(value);
    },
  });
  const { market } = createTaskProviderPorts(provider);
  const run = createTradingTasks({
    market,
    createId: () => 'example-alpha-01',
    now: Date.now,
  }).research_market;
  return {
    calls,
    provider,
    market,
    run,
    get: (filters = {}, signal) => provider.request(op, { ...defaults, ...filters }, { signal }),
  };
}
