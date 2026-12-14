// All inputs are authored HTTP fixtures. Nothing is sent to the brokers.
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { moomooFixture } from './moomoo-fixture.js';
import { rockflowFixture } from './rockflow-fixture.js';
import { webullFixture, webullEnvironment } from './webull-fixture.js';
export function checksFixture(options = {}) {
  const rf = rockflowFixture();
  const mo = moomooFixture();
  const wb = webullFixture();
  const config = {
    ...rf.config,
    moomoo: mo.config.moomoo,
    webull: wb.config.webull,
    ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
    limits: { timeoutMs: 16000, minIntervalMs: 0 },
  };
  const env = { ...rf.env, ...webullEnvironment, SYNTHETIC_MOOMOO_TOKEN: 'synthetic-secret-token' };
  const calls = [];
  const state = { mode: 'partial' };
  const moAccounts = mo.state.accounts;
  const fetchImpl = async (value, init) => {
    const url = new URL(value);
    const mode = options.mode?.() ?? state.mode;
    calls.push({ host: url.hostname, method: init.method, mode });
    if (mode === 'offline') return new Response('private-diagnostic', { status: 403 });
    if (url.hostname === 'mcp.rockflow.ai') {
      rf.state.get_profile.owner.environment = mode === 'partial' ? 'LIVE' : 'PAPER';
      return rf.fetchImpl(value, init);
    }
    if (url.hostname === '127.0.0.1' && url.pathname === '/v1/api/portfolio/accounts') {
      return Response.json(
        (mode === 'partial' ? ['DU1'] : ['DU1', 'DU2']).map((accountId) => ({
          accountId,
          type: 'CASH',
          currency: 'USD',
        })),
      );
    }
    if (url.hostname === 'webapi.moomoo.com') {
      mo.state.accounts = mode === 'partial' ? [] : moAccounts;
      return mo.fetchImpl(url, init);
    }
    if (url.hostname === 'api.sandbox.webull.com') {
      wb.state.status = mode === 'without-webull' ? 401 : 200;
      return wb.fetchImpl(url, init);
    }
    throw Error('Unknown fixture host');
  };
  const provider = createProviders(config, { env, fetchImpl });
  return { config, state, provider, calls };
}
