export const allocationContext = {
  authority: 'HUMAN_UI',
  allowedScopes: ['portfolio', 'compute', 'trade'],
};
export const allocationConfiguration = () => ({
  name: 'Synthetic two strategy fund',
  accountId: 'DU1',
  environment: 'PAPER',
  currency: 'USD',
  capitalMinor: '100000',
  pauseBelowNavMinor: '50000',
  cashReserveMinor: '10000',
  feePerOrderMinor: '100',
  minimumTradeMinor: '0',
  maxSnapshotAgeSeconds: 86400,
  schedule: { kind: 'DAILY', timeZone: 'Asia/Shanghai', localTime: '09:00' },
  sleeves: [
    { strategyVersionId: 'v1', weightBps: 5000, targets: [{ symbol: 'AAA', weightBps: 10000 }] },
    {
      strategyVersionId: 'v2',
      weightBps: 5000,
      targets: [
        { symbol: 'AAA', weightBps: 5000 },
        { symbol: 'BBB', weightBps: 5000 },
      ],
    },
  ],
  acknowledgedResearchOnly: true,
});
export const allocationSnapshot = () => ({
  accountId: 'DU1',
  currency: 'USD',
  asOf: '2026-12-08T00:00:00Z',
  source: 'Synthetic fixture, no broker data',
  authority: 'USER_CONFIRMED_SNAPSHOT',
  cashMinor: '100000',
  positions: [
    { symbol: 'AAA', quantity: 0, priceMinor: '1000' },
    { symbol: 'BBB', quantity: 0, priceMinor: '1000' },
  ],
  completeLongOnlyStocks: true,
  noOpenOrdersOrOtherObligations: true,
});
export function seedAllocationStrategies(store) {
  for (const id of ['v1', 'v2']) {
    store.put(
      'taskStrategyVersion',
      id,
      {
        strategyId: 's' + id,
        version: 1,
        fields: { name: `Synthetic ${id}`, currency: 'USD', budget: 1000 },
        parameterSources: { currency: 'USER', budget: 'USER' },
        requiredScopes: ['portfolio'],
        status: 'READY',
        running: false,
      },
      0,
    );
    store.put(
      'taskStrategyHead',
      's' + id,
      { version: 1, versionId: id, requiredScopes: ['portfolio'] },
      0,
    );
  }
}
