// Authored synthetic HTTP inputs, never a real account or credential.
import { createProviders } from '../../infrastructure/src/read-providers.ts';
export const webullId = 'SYNTHETIC-ACCOUNT-1';
export const webullAccount = 'WEBULL-S-' + webullId;
export const webullEnvironment = {
  SYNTHETIC_WEBULL_KEY: 'synthetic-webull-app-key',
  SYNTHETIC_WEBULL_SECRET: 'synthetic-webull-local-secret',
  SYNTHETIC_WEBULL_TOKEN: 'synthetic-webull-2fa-token',
};
export function webullFixture(options = {}) {
  const calls = [];
  const config = {
    mode: 'live',
    limits: { minIntervalMs: 0, timeoutMs: 2000, maxItems: 100 },
    webull: {
      appKeyEnv: 'SYNTHETIC_WEBULL_KEY',
      appSecretEnv: 'SYNTHETIC_WEBULL_SECRET',
      accessTokenEnv: 'SYNTHETIC_WEBULL_TOKEN',
      environment: 'SANDBOX',
      accountIds: [webullId],
    },
    ...options.config,
  };
  const state = {
    accounts: [
      {
        account_id: webullId,
        account_type: 'CASH',
        account_class: 'EQUITY',
        account_number: 'private-not-retained',
      },
    ],
    positions: [
      {
        position_id: 'source-position-1',
        currency: 'USD',
        quantity: '10.50',
        symbol: 'AAPL',
        instrument_type: 'EQUITY',
        option_strategy: 'SINGLE',
        last_price: '201.05',
        cost_price: '180.125',
        unrealized_profit_loss: '219.7125',
      },
    ],
    balance: {
      total_asset_currency: 'USD',
      total_cash_balance: '1.05E3',
      total_market_value: '2111.025',
      total_net_liquidation_value: '3161.025',
      account_currency_assets: [
        {
          currency: 'USD',
          cash_balance: '1.05E3',
          settled_cash: '1000',
          unsettled_cash: '50',
          buying_power: '99999',
        },
        { currency: 'HKD', cash_balance: '1560.00', settled_cash: '' },
      ],
    },
    status: 200,
  };
  const fetchImpl = async (url, init) => {
    calls.push({
      host: url.hostname,
      path: url.pathname,
      method: init.method,
      redirect: init.redirect,
      accountId: url.searchParams.get('account_id'),
    });
    if (options.onFetch) await options.onFetch(url, init);
    if (!['api.webull.com', 'api.sandbox.webull.com'].includes(url.hostname))
      throw new Error('External host not allowed in fixture');
    if (state.status !== 200)
      return new Response('synthetic-webull-local-secret', { status: state.status });
    if (url.pathname === '/trading/accounts/list') return Response.json(state.accounts);
    if (url.pathname === '/trading/assets/positions/list') return Response.json(state.positions);
    if (url.pathname === '/trading/assets/balances/get') return Response.json(state.balance);
    throw new Error('Unexpected Webull request');
  };
  const provider = createProviders(config, { fetchImpl, env: webullEnvironment });
  return { config, state, calls, fetchImpl, provider };
}
