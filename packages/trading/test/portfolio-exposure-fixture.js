export function exposureFixture(asOf = '2026-12-11T10:00:00Z') {
  const position = {
    accountRef: 'SYNTH-A',
    positionRef: 'stock',
    instrumentId: 'SYNTH-STOCK',
    symbol: 'TEST',
    assetClass: 'STOCK',
    currency: 'USD',
    signedMarketValue: '100',
    valuedAt: asOf,
    mapping: {
      source: 'Synthetic identity statement',
      asOf,
      underlying: { id: 'EQ-TEST', label: 'TEST' },
    },
    composition: null,
  };
  return {
    baseCurrency: 'USD',
    valuationAt: asOf,
    maxAgeSeconds: 3600,
    maxGrossWeight: '0.6',
    inputSource: 'Explicit synthetic fixed holdings; not broker data',
    positions: [
      position,
      {
        ...position,
        accountRef: 'SYNTH-B',
        positionRef: 'fund',
        instrumentId: 'SYNTH-FUND',
        symbol: 'FUND',
        assetClass: 'ETF',
        currency: 'EUR',
        signedMarketValue: '100',
        mapping: null,
        composition: {
          basis: 'LONG_ONLY_EQUITY_NAV_WEIGHTS',
          source: 'Synthetic equity NAV composition',
          asOf,
          components: [
            { id: 'EQ-TEST', label: 'TEST alias', weight: '0.5' },
            { id: 'EQ-OTHER', label: 'OTHER', weight: '0.5' },
          ],
        },
      },
    ],
    fx: [{ from: 'EUR', to: 'USD', rate: '1.1', asOf, source: 'Synthetic explicit EUR/USD' }],
  };
}
