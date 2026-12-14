export const observation = Date.parse('2026-03-08T20:03:00Z');
export function dailySnapshot() {
  return {
    id: 'snap-day',
    accountId: 'DU1',
    immutable: true,
    source: 'Synthetic daily statement',
    mode: 'synthetic',
    environment: 'LOCAL_SIM',
    asOf: '2026-03-08T20:00:00Z',
    receivedAt: '2026-03-08T20:02:00Z',
    missing: [],
    data: {
      accountId: 'DU1',
      coverage: { positionsComplete: true, cashComplete: true, accountAtomic: true },
      positions: [
        {
          accountId: 'DU1',
          assetClass: 'STK',
          instrumentId: 'a1',
          symbol: 'ALPHA',
          quantity: '12',
          currency: 'USD',
          marketValue: '132',
        },
        {
          instrumentId: 'b1',
          symbol: 'BETA',
          assetClass: 'ETF',
          currency: 'EUR',
          quantity: '1',
          marketValue: '30',
        },
      ],
      cash: [
        { currency: 'USD', cash: '72.45', available: '9999' },
        { currency: 'EUR', cash: '10' },
      ],
      dailyPnl: {
        schemaVersion: 1,
        accountId: 'DU1',
        sourceId: 'stmt-1',
        sourceDescription: 'Synthetic daily PnL',
        timeZone: 'America/New_York',
        periodStartAt: '2026-03-07T21:00:00Z',
        periodEndAt: '2026-03-08T20:00:00Z',
        sourceObservedAt: '2026-03-08T20:01:00Z',
        basis: 'NET_PERIOD_PNL_INCLUDING_INCOME_AND_FEES',
        rows: [
          {
            instrumentId: 'a1',
            symbol: 'ALPHA',
            currency: 'USD',
            positionStatus: 'HELD_AT_SNAPSHOT',
            netPnlCents: '1150',
          },
          {
            instrumentId: 'exit',
            symbol: 'OLD',
            currency: 'USD',
            positionStatus: 'CLOSED_DURING_PERIOD',
            netPnlCents: '-110',
          },
          {
            instrumentId: 'b1',
            symbol: 'BETA',
            currency: 'EUR',
            positionStatus: 'HELD_AT_SNAPSHOT',
            netPnlCents: '-200',
          },
        ],
        totals: [
          { currency: 'USD', totalNetPnlCents: '1045' },
          { currency: 'EUR', totalNetPnlCents: '-200' },
        ],
        dailyDetails: {
          scope: 'FULL_ACCOUNT_CALENDAR_DAY',
          priceSource: 'SYNTH quotes at both endpoints',
          activitySource: 'SYNTH fills, income, fees and cash',
          positions: [
            {
              instrumentId: 'a1',
              assetClass: 'STOCK',
              multiplier: '1',
              startQuantity: '10',
              startPrice: '10',
              endPrice: '11',
              fills: [{ id: 'buy', at: '2026-03-08T14:00:00Z', quantity: '2', price: '10.5' }],
              incomeCents: '100',
              feesCents: '50',
            },
            {
              instrumentId: 'exit',
              assetClass: 'STOCK',
              multiplier: '1',
              startQuantity: '1',
              startPrice: '20',
              endPrice: null,
              fills: [{ id: 'exit-fill', at: '2026-03-08T14:02:00Z', quantity: '-1', price: '19' }],
              incomeCents: '0',
              feesCents: '10',
            },
            {
              instrumentId: 'b1',
              assetClass: 'ETF',
              multiplier: '1',
              startQuantity: '1',
              startPrice: '32',
              endPrice: '30',
              fills: [],
              incomeCents: '0',
              feesCents: '0',
            },
          ],
          cash: [
            {
              currency: 'USD',
              openingCashCents: '5000',
              externalFlowCents: '2400',
              otherNetPnlCents: '5',
            },
            {
              currency: 'EUR',
              openingCashCents: '1000',
              externalFlowCents: '0',
              otherNetPnlCents: '0',
            },
          ],
        },
      },
    },
  };
}
export function dailyEnvelope() {
  const { id: _id, accountId: _account, immutable: _immutable, ...snapshot } = dailySnapshot();
  return snapshot;
}
export function dailyProof(snapshotId = 'snap-day') {
  return {
    ...dailySnapshot().data.dailyPnl,
    snapshotId,
    sourceId: 'manual-v1',
    sourceDescription: 'Human copy of synthetic account statement',
  };
}
export function syntheticNews(symbol) {
  return {
    source: 'Synthetic event feed',
    mode: 'synthetic',
    asOf: '2026-03-08T20:00:00Z',
    receivedAt: '2026-03-08T20:02:00Z',
    missing: [],
    data: [
      {
        symbol,
        title: 'Synthetic ' + symbol + ' event',
        url: 'https://example.org/events/' + symbol,
        publishedDate: '2026-03-08T17:00:00Z',
        text: 'Synthetic event for testing',
      },
    ],
  };
}
