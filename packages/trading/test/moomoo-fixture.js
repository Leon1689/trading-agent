// Authored synthetic HTTP data. These identifiers and funds are not a real user's account.
import { createProviders } from '../../infrastructure/src/read-providers.ts';
export const moomooId = '281756476993717634';
export const moomooAccount = 'MOOMOO-' + moomooId;
export function moomooFixture(options = {}) {
  const calls = [];
  const config = {
    mode: 'live',
    limits: { minIntervalMs: 0, timeoutMs: 2000, maxItems: 100 },
    moomoo: {
      accessTokenEnv: 'SYNTHETIC_MOOMOO_TOKEN',
      accountIds: [moomooId],
      fundsCurrency: 'USD',
    },
    ...options.config,
  };
  const state = {
    accounts: [
      { account_id: moomooId, security_firm: 'FUTUINC', acc_type: 'cash', enable_market: [2] },
    ],
    positions: [
      {
        code: 'US.AAPL',
        position_side: 'LONG',
        security_type: 'STOCK',
        qty: '10.5',
        currency: 'USD',
        nominal_price: '200.00',
        market_val: '2100.00',
        cost_price: '180.125',
        cost_price_valid: true,
        open_time: 1791538873,
      },
    ],
    funds: {
      currency: 'USD',
      cash: '700.00',
      available_funds: '99999',
      us_cash: '500.00',
      hk_cash: '1560.00',
      my_cash: '',
    },
    status: 200,
    custom: null,
    ibkrFail: false,
  };
  const fetchImpl = async (url, init) => {
    calls.push({
      path: url.pathname,
      host: url.hostname,
      method: init.method,
      redirect: init.redirect,
      currency: url.searchParams.get('currency'),
    });
    if (options.onFetch) await options.onFetch(url, init);
    if (url.hostname === '127.0.0.1') {
      if (state.ibkrFail) return new Response('fixture failure', { status: 401 });
      if (url.pathname === '/v1/api/portfolio/accounts')
        return Response.json([{ accountId: 'DU1', currency: 'USD', type: 'INDIVIDUAL' }]);
      throw new Error('Unexpected IBKR request in fixture');
    }
    if (url.hostname !== 'webapi.moomoo.com')
      throw new Error('External host is not allowed in fixture');
    if (state.status !== 200)
      return new Response('synthetic-secret-token', { status: state.status });
    if (state.custom) return new Response(state.custom);
    if (url.pathname.endsWith('/authorized_trd_accs')) {
      // Literal uint64 on the wire deliberately exceeds Number.MAX_SAFE_INTEGER.
      const body = JSON.stringify({ s: 'ok', d: { accounts: state.accounts } }).replaceAll(
        '"account_id":"' + moomooId + '"',
        '"account_id":' + moomooId,
      );
      return new Response(body);
    }
    if (url.pathname.endsWith('/positions')) return Response.json({ s: 'ok', d: state.positions });
    if (url.pathname.endsWith('/funds')) return Response.json({ s: 'ok', d: state.funds });
    throw new Error('Unexpected moomoo request in fixture');
  };
  const provider = createProviders(config, {
    fetchImpl,
    env: { SYNTHETIC_MOOMOO_TOKEN: 'synthetic-secret-token' },
  });
  return { config, state, calls, provider, fetchImpl };
}
