export function seedReconciliationFixture(runtime) {
  if (runtime.ledger.read().revision === 0)
    runtime.ledger.change({
      action: 'savePosition',
      revision: 0,
      data: {
        symbol: 'TEST',
        shares: '100.000001',
        nominalCost: '5000',
        openingNetPremium: '10',
        asOf: '2026-12-08',
        note: 'Explicit synthetic local fixture',
      },
    });
  const asOf = '2026-12-08T10:00:00.000Z';
  const snapshot = {
    immutable: true,
    accountId: 'DU1',
    source: 'explicit synthetic reconciliation fixture',
    mode: 'synthetic',
    inputAuthority: 'SYNTHETIC_FIXTURE',
    asOf,
    receivedAt: asOf,
    missing: ['synthetic_source'],
    data: {
      accountId: 'DU1',
      positions: [
        {
          instrumentId: '101',
          symbol: 'TEST',
          currency: 'USD',
          assetClass: 'STK',
          quantity: '99.000001',
          marketValue: '4950',
        },
        {
          instrumentId: '102',
          symbol: 'TEST-CALL',
          currency: 'USD',
          assetClass: 'OPT',
          quantity: '-1',
        },
      ],
      cash: [{ currency: 'USD', cash: '1000' }],
      executions: [
        {
          executionId: 'unlinked-fill',
          accountId: 'DU1',
          orderRef: 'unknown-order',
          instrumentId: '101',
          side: 'BUY',
          quantity: '1',
          price: '50',
          commission: null,
          currency: 'USD',
          asOf,
        },
      ],
      coverage: { positionsComplete: true },
    },
  };
  if (!runtime.service.store.get('snapshot', 'fixed-reconciliation'))
    runtime.service.store.put('snapshot', 'fixed-reconciliation', snapshot, 0);
  return {
    snapshotId: 'fixed-reconciliation',
    accountId: 'DU1',
    ledgerRevision: runtime.ledger.read().revision,
    accountScopeConfirmed: true,
    bindings: [{ symbol: 'TEST', instrumentId: '101', currency: 'USD' }],
    allowedScopes: ['broker', 'ledger'],
  };
}
