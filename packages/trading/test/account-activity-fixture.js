import { createProviders } from '../providers.js';
// Isolated HTTP stubs exercise the same schemas and GET-only transport as the read adapter.
export function accountActivityFixture() {
  const accountIds = ['DU1', 'DU2', 'DU3'];
  const config = {
    mode: 'live',
    ibkr: { accountIds, baseUrl: 'http://127.0.0.1:59999/v1/api' },
    limits: { minIntervalMs: 0, timeoutMs: 7500, maxItems: 100 },
  };
  const calls = [];
  const state = {
    selected: 'DU1',
    paper: true,
    accounts: ['DU1', 'DU2', 'DUX'],
    unavailable: false,
    extraOrders: 0,
    wrongIdentity: false,
  };
  const fetchImpl = async (url, init) => {
    const path = url.pathname.replace('/v1/api', '');
    calls.push({ method: init.method, path });
    if (init.method !== 'GET' || url.hostname !== '127.0.0.1') throw Error('No network writes');
    const id = path.split('/')[2];
    if (path === '/portfolio/accounts')
      return Response.json(
        [...accountIds, 'DUX'].map((id) => ({
          id,
          accountId: id,
          currency: 'USD',
          type: 'Synthetic HTTP test',
        })),
      );
    if (path === '/iserver/accounts')
      return state.unavailable
        ? new Response('', { status: 403 })
        : Response.json({
            accounts: state.accounts,
            isPaper: state.paper,
            selectedAccount: state.selected,
            sessionId: 'not-an-output',
            aliases: { DUX: 'private alias' },
          });
    if (path.endsWith('/summary'))
      return new Response(
        JSON.stringify({
          accountcode: { value: id },
          availablefunds: { amount: 'TO_REPLACE', currency: 'USD', timestamp: 1772914200000 },
          buyingpower: { currency: 'USD', amount: '902.10' },
          private_note: 'private summary',
        }).replace('"TO_REPLACE"', '12345678901234567.89'),
        { headers: { 'content-type': 'application/json' } },
      );
    if (path.endsWith('/ledger'))
      return Response.json({
        USD: { cashbalance: '803.12', settledcash: '456.00', timestamp: 1772914200, acctcode: id },
        EUR: { cashbalance: '-4.88', acctcode: id },
        BASE: { cashbalance: '800', currency: 'BASE', acctcode: id },
      });
    if (path.endsWith('/positions/0'))
      return Response.json([
        {
          acctId: state.wrongIdentity ? 'DUX' : id,
          conid: 810,
          ticker: 'SYNTH-A',
          currency: 'USD',
          position: '1.25',
          mktValue: '103.00',
          mktPrice: '82.4',
          assetClass: 'STK',
          private_note: 'private position',
        },
      ]);
    if (path === '/iserver/account/orders')
      return Response.json({
        snapshot: true,
        orders: [
          { account: 'DUX', orderId: 'other-order' },
          { orderId: 'unbound-order' },
          ...Array.from({ length: 1 + state.extraOrders }, (_, index) => ({
            account: 'DU1',
            orderId: String(700 + index),
            ticker: 'SYNTH-A',
            side: 'BUY',
            price: '10.20',
            totalSize: '5',
            filledQuantity: '2',
            remainingQuantity: '3',
            orderType: 'LMT',
            currency: 'USD',
            status: 'Submitted',
            lastExecutionTime_r: 1772914000000,
            private_note: 'private order',
          })),
        ],
      });
    if (path === '/iserver/account/trades')
      return Response.json([
        {
          account: 'DU1',
          execution_id: 'exec-1',
          order_ref: 'ref-1',
          side: 'B',
          size: '2',
          symbol: 'SYNTH-A',
          price: '10.15',
          commission: '0.11',
          net_amount: '-20.41',
          currency: 'USD',
          trade_time_r: 1772913900000,
          private_note: 'private execution',
        },
        { account: 'DUX', execution_id: 'other-execution' },
        { execution_id: 'unbound-execution' },
      ]);
    throw Error('Unsupported path');
  };
  return { provider: createProviders(config, { fetchImpl }), config, state, calls };
}
export const readActivity = {
  accountId: 'DU1',
  selectionRevision: 1,
  allowedScopes: ['broker', 'portfolio'],
};
export const observedTime = Date.parse('2026-03-08T21:00:00Z');
export function syntheticActivity(overrides = {}) {
  return {
    id: 'snapshot-1',
    revision: 1,
    accountId: 'DU1',
    immutable: true,
    source: 'ibkr',
    mode: 'live',
    receivedAt: '2026-03-08T20:30:00Z',
    asOf: null,
    missing: ['non_atomic_snapshot'],
    data: {
      accountId: 'DU1',
      brokerSession: {
        accountId: 'DU1',
        source: 'IBKR_ISERVER_ACCOUNTS',
        selected: true,
        listed: true,
        isPaper: true,
        observedAt: '2026-03-08T20:00:00Z',
      },
      cash: [{ currency: 'USD', cash: '25.15', settledCash: '20.01' }],
      summary: {
        availablefunds: { currency: 'USD', amount: '503.24' },
        buyingpower: { currency: 'USD', amount: '520.88' },
      },
      positions: [],
      orders: [],
      executions: [],
      coverage: {
        positionsComplete: true,
        cashComplete: true,
        accountAtomic: false,
        ordersComplete: true,
        executionsComplete: true,
      },
    },
    ...overrides,
  };
}
