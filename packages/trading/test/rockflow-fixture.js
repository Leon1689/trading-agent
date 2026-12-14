// Invented data and mappings for isolated, credential-free protocol tests. Never broker samples.
import { rockflowCatalogDigest } from '../../infrastructure/src/rockflow-mcp.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
export const syntheticKey = 'TRADING_AGENT_ROCKFLOW_PAPER_TOKEN';
export const syntheticToken = 'synthetic-rockflow-standin-123456';
export const rockflowId = 'DEMO-RF-1';
export const rockflowAccount = 'ROCKFLOW-S-' + rockflowId;
const identity = { account: ['owner', 'reference'], environment: ['owner', 'environment'] };
export const bindings = {
  profile: identity,
  positions: { ...identity, rows: ['items'] },
  assets: { ...identity, rows: ['balances'] },
  position: {
    id: ['identifier'],
    symbol: ['ticker'],
    currency: ['ccy'],
    assetClass: ['kind'],
    quantity: ['units'],
  },
  cash: { currency: ['currency'], amount: ['cash'] },
};
export const sampleCatalog = {
  tools: [
    'get_profile',
    'get_positions',
    'get_assets',
    'create_order',
    'cancel_order',
    'exchange_currency',
  ].map((name, i) => ({
    name,
    description: 'Synthetic tool ' + name,
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: i < 3, destructiveHint: i >= 3 },
  })),
};
export function rockflowFixture(options = {}) {
  const calls = [];
  const config = {
    mode: 'live',
    limits: { minIntervalMs: 0, timeoutMs: 2500, maxItems: 100, ...options.limits },
    rockflow: {
      accountId: rockflowId,
      environment: 'PAPER',
      acknowledgeAllToolsGrant: true,
      accessTokenEnv: syntheticKey,
      reviewedCatalogSha256: rockflowCatalogDigest(sampleCatalog),
      bindings: structuredClone(bindings),
      ...options.rockflow,
    },
  };
  const owner = { reference: rockflowId, environment: 'PAPER' };
  const state = {
    catalog: structuredClone(sampleCatalog),
    get_profile: { owner: { ...owner }, name: 'redacted-test-person' },
    get_positions: {
      owner: { ...owner },
      items: [
        {
          identifier: 'p-A',
          ticker: 'TEST',
          ccy: 'USD',
          kind: 'STOCK',
          units: '12.50123',
          note: 'untrusted-test-note',
        },
        { identifier: 'p-B', ticker: 'TEST', ccy: 'USD', kind: 'OPTION', units: '-1' },
      ],
    },
    get_assets: {
      owner: { ...owner },
      balances: [
        { currency: 'USD', cash: '104.05' },
        { currency: 'HKD', cash: '-0.01' },
      ],
    },
  };
  const env = options.env ?? { [syntheticKey]: syntheticToken };
  const fetchImpl = async (url, init) => {
    const req = JSON.parse(init.body);
    const name = req.method === 'tools/call' ? req.params.name : req.method;
    calls.push({ url: String(url), name, id: req.id, params: req.params });
    const context = { url, init, name, req, state, calls };
    if (options.onFetch) {
      const custom = await options.onFetch(context);
      if (custom) return custom;
    }
    const headers = { 'content-type': 'application/json' };
    if (name === 'notifications/initialized') return new Response(null, { status: 202 });
    let result;
    if (name === 'initialize') {
      result = {
        serverInfo: { name: 'test', version: '1' },
        protocolVersion: '2025-11-25',
        capabilities: { tools: {} },
      };
      if (!options.stateless) headers['mcp-session-id'] = 'test-local-session-3107';
    } else if (name === 'tools/list') result = state.catalog;
    else if (['get_profile', 'get_positions', 'get_assets'].includes(name)) {
      const body = state[name];
      result = options.text
        ? { content: [{ type: 'text', text: JSON.stringify(body) }] }
        : { structuredContent: body, content: [] };
    } else throw Error('unexpected tool');
    const reply = { id: req.id, jsonrpc: '2.0', result };
    if (options.onReply) {
      const custom = await options.onReply({ ...context, reply, headers });
      if (custom) return custom;
    }
    let data = JSON.stringify(reply);
    if (options.sse) {
      headers['content-type'] = 'text/event-stream; charset=utf-8';
      data = ': keep-alive\r\nevent: message\r\ndata: ' + data + '\r\n\r\n';
    }
    return new Response(data, { headers });
  };
  const provider = createProviders(config, { env, fetchImpl });
  return {
    config,
    state,
    env,
    fetchImpl,
    calls,
    provider,
    list: () => provider.request('broker.accounts'),
    snapshot: (signal) =>
      provider.request('broker.snapshot', { accountId: rockflowAccount }, { signal }),
  };
}
