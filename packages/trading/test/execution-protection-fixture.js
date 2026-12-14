export const instant = '2026-12-12T06:00:00.000Z';
export const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
};
export const protection = {
  pauseAtNavMinor: '800000',
  maxGrossMinor: '300000',
  minCashMinor: '100000',
  maxDrawdownBps: 1000,
  maxAgeSeconds: 300,
};
export const budget = {
  accountId: 'DU1',
  currency: 'USD',
  status: 'ACTIVE',
  cashLimitMinor: '700000',
  shareLimits: [{ symbol: 'TEST', shares: '300' }],
  feeReserveMinor: '100',
  maxOrdersPerWindow: 5,
  windowMs: 60000,
  revision: 0,
  acknowledgedAllocationBasis: true,
  acknowledgeProtection: true,
  protection,
};
export const check = {
  accountId: 'DU1',
  revision: 1,
  selectionRevision: 1,
  refresh: true,
  allowedScopes: ['broker', 'portfolio', 'trade'],
};
export function sample(at = instant) {
  return {
    source: 'Isolated account evidence',
    mode: 'synthetic',
    receivedAt: at,
    asOf: at,
    missing: [],
    data: {
      accountId: 'DU1',
      summary: {
        availablefunds: { amount: '7000', currency: 'USD', asOf: at },
        buyingpower: { amount: '5000000', currency: 'USD', asOf: at },
        note: 'PRIVATE-NOT-EXPORTED',
      },
      cash: [{ currency: 'USD', cash: '9000.00', settledCash: '8950.00', asOf: at }],
      positions: [
        {
          instrumentId: '1001',
          assetClass: 'STK',
          symbol: 'TEST',
          quantity: '10',
          marketValue: '1000.00',
          currency: 'USD',
          asOf: at,
        },
      ],
      orders: [],
      executions: [],
      coverage: {
        accountAtomic: true,
        cashComplete: true,
        positionsComplete: true,
        ordersComplete: true,
      },
    },
  };
}
export function providerConfig() {
  const ids = ['DU1', 'DU2'];
  return {
    scheduler: { enabled: false },
    strategyMonitoring: { enabled: false },
    orderMonitoring: { enabled: false },
    providers: {
      mode: 'synthetic',
      fixtures: { 'broker.accounts': ids.map((accountId) => ({ accountId, currency: 'USD' })) },
    },
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { environment: 'PAPER', baseUrl: 'http://127.0.0.1:59999/v1/api', accountIds: ids },
    },
  };
}
export function accountProvider(request) {
  return {
    readAccountIds: () => ['DU1', 'DU2'],
    capabilities: () => [],
    request: async (name, input, ctx) => {
      if (name === 'broker.accounts')
        return {
          source: 'Synthetic account list',
          mode: 'synthetic',
          receivedAt: new Date().toISOString(),
          asOf: null,
          missing: [],
          data: [
            { accountId: 'DU1', currency: 'USD' },
            { accountId: 'DU2', currency: 'USD' },
          ],
        };
      if (name !== 'broker.snapshot' || input.accountId !== 'DU1')
        throw new Error('Unexpected access');
      return request(ctx);
    },
  };
}
