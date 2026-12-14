import { comparisonFixture, now } from './account-comparison-fixture.js';

export function riskFixture() {
  const f = comparisonFixture();
  const { first, second, settings } = f;
  Object.assign(first.data.positions[0], { quantity: '1', marketValue: '132' });
  const etf = {
    instrumentId: 'fund1',
    symbol: 'FUND',
    assetClass: 'ETF',
    currency: 'USD',
    quantity: '2',
    marketValue: '100',
  };
  const call = {
    instrumentId: 'call9',
    symbol: 'TESTCALL',
    assetClass: 'OPTION',
    currency: 'EUR',
    quantity: '-1',
    marketValue: '-5',
    underlyingSymbol: 'BETA',
    right: 'CALL',
    strike: '150',
    multiplier: '50',
    expiration: '2026-08-21',
    adjusted: false,
    standardDeliverableVerified: true,
    settlementType: 'PHYSICAL',
    deliverableShares: '50',
    deltaObservation: {
      instrumentId: 'call9',
      source: 'Synthetic normalized delta',
      unit: 'PER_UNDERLYING_UNIT',
      value: '0.02',
      asOf: now,
    },
  };
  first.data.positions.push(etf);
  second.data.positions.push(call);
  settings.identities.push(
    { accountId: 'DU1', instrumentId: 'fund1', assetId: 'ETF-X', source: 'Fund registry' },
    { accountId: 'DU2', instrumentId: 'call9', assetId: 'CALL-A', source: 'Contract registry' },
  );
  settings.fx[0].rate = '1.2000';
  const risk = {
    maxGrossWeight: '0.7',
    shockFraction: '-0.1',
    funds: [
      {
        assetId: 'ETF-X',
        basis: 'LONG_ONLY_EQUITY_NAV_WEIGHTS',
        source: 'Synthetic fund disclosure',
        asOf: now,
        components: [
          { underlyingId: 'GLOBAL-A', label: 'ALPHA', weight: '0.6' },
          { underlyingId: 'GLOBAL-B', label: 'BRAVO', weight: '0.4' },
        ],
      },
    ],
    options: [
      {
        assetId: 'CALL-A',
        underlyingId: 'GLOBAL-A',
        underlyingSymbol: 'BETA',
        currency: 'EUR',
        price: '110',
        unit: 'PER_UNDERLYING_UNIT',
        source: 'Synthetic underlying price',
        asOf: now,
      },
    ],
    targets: [
      { underlyingId: 'GLOBAL-A', weight: '0.6' },
      { underlyingId: 'GLOBAL-B', weight: '0.4' },
    ],
  };
  settings.risk = risk;
  return { ...f, etf, call, risk, fund: risk.funds[0], option: risk.options[0] };
}

export function riskStatements() {
  const { settings, first, second } = riskFixture();
  settings.risk.options[0].unitDelta = '0.02';
  settings.identities.push({
    accountId: 'DU1',
    instrumentId: 'local-1',
    assetId: 'GLOBAL-A',
    source: 'Declared registry',
  });
  delete settings.previousSnapshots;
  settings.fx.pop();
  const current = [first, second].map((row) => ({
    id: row.id,
    accountId: row.accountId,
    source: row.source,
    environment: row.environment,
    asOf: row.asOf,
    receivedAt: row.receivedAt,
    custodyAccountId: row.data.custodyAccountId,
    cash: row.data.cash.map(({ cash, currency }) => ({ cash, currency })),
    positions: row.data.positions.map((item) => {
      const value = { ...item };
      if (value.assetClass === 'STK') value.assetClass = 'STOCK';
      for (const key of [
        'securityIdentity',
        'standardDeliverableVerified',
        'settlementType',
        'deltaObservation',
      ])
        delete value[key];
      return value;
    }),
  }));
  return {
    material: { settings, current },
    completeAtStatedTimes: true,
    allowedScopes: ['portfolio', 'compute'],
  };
}
