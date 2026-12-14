export function wheelFixture() {
  const asOf = '2026-12-08T12:00:00.000Z';
  const snapshot = {
    id: 'snapshot-wheel-test',
    accountId: 'DU-WHEEL-SYNTHETIC',
    immutable: true,
    source: 'explicit synthetic Wheel fixture',
    asOf,
    receivedAt: asOf,
    mode: 'synthetic',
    environment: 'LOCAL_SIM',
    data: {
      accountId: 'DU-WHEEL-SYNTHETIC',
      positions: [
        {
          instrumentId: 'stock-1',
          assetClass: 'STK',
          symbol: 'TEST',
          currency: 'USD',
          quantity: '200',
          marketValue: '12000',
          brokerCostBasis: '55',
          costBasisUnit: 'broker_avgCost_native',
        },
        {
          instrumentId: 'call-1',
          assetClass: 'OPT',
          symbol: 'TEST-CALL',
          underlyingSymbol: 'TEST',
          currency: 'USD',
          quantity: '-1',
          marketValue: '-100',
          multiplier: '100',
          strike: '60',
          right: 'C',
          expiration: '20261218',
          standardDeliverableVerified: true,
          settlementType: 'PHYSICAL',
          deliverableShares: '100',
        },
        {
          instrumentId: 'put-1',
          assetClass: 'OPT',
          symbol: 'TEST-PUT',
          underlyingSymbol: 'TEST',
          currency: 'USD',
          quantity: '-1',
          marketValue: '-50',
          multiplier: '100',
          strike: '45',
          right: 'PUT',
          expiration: '2026-12-18',
          standardDeliverableVerified: true,
          settlementType: 'PHYSICAL',
          deliverableShares: '100',
        },
      ],
      cash: [{ currency: 'USD', cash: '5000' }],
      coverage: { positionsComplete: true, stockReservationsComplete: true },
      stockReservations: [{ id: 'sell-1', symbol: 'TEST', currency: 'USD', shares: '25' }],
    },
  };
  const ledger = {
    revision: 7,
    positions: [
      {
        symbol: 'TEST',
        shares: '200',
        nominalCost: '11000',
        netPremium: '500',
        currency: 'USD',
        accountId: snapshot.accountId,
        accountScopeConfirmed: true,
      },
    ],
  };
  return { snapshot, ledger };
}
