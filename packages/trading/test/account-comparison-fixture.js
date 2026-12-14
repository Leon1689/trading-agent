export const then = '2026-03-07T21:00:00Z';
export const now = '2026-03-08T20:00:00Z';
export function comparisonFixture() {
  const values = {};
  const fx = [];
  for (const current of [true, false]) {
    const asOf = current ? now : then;
    const suffix = current ? 'current' : 'previous';
    fx.push({ from: 'EUR', to: 'USD', rate: current ? '1.2' : '1.1', asOf, source: 'Test rates' });
    for (const local of [true, false]) {
      const accountId = local ? 'DU1' : 'DU2';
      const id = accountId + '-' + suffix;
      const currency = local ? 'USD' : 'EUR';
      const instrumentId = local ? 'local-1' : 'remote-9';
      const row = {
        instrumentId,
        symbol: local ? 'ALPHA' : 'BETA',
        assetClass: 'STK',
        currency,
        marketValue: local ? (current ? '110' : '100') : current ? '220' : '200',
        quantity: local ? (current ? '1.1' : '1') : '2',
        ...(local
          ? {
              securityIdentity: {
                assetId: 'GLOBAL-A',
                instrumentId,
                asOf,
                source: 'Synthetic reference',
              },
            }
          : {}),
      };
      const positions = [row];
      if (local && !current)
        positions.push({
          ...row,
          symbol: 'EXIT',
          instrumentId: 'gone',
          marketValue: '20',
          securityIdentity: { ...row.securityIdentity, assetId: 'CLOSED', instrumentId: 'gone' },
        });
      values[id] = {
        id,
        accountId,
        source: local ? 'Synthetic Broker A' : 'Synthetic Broker B',
        mode: 'synthetic',
        environment: 'LOCAL_SIM',
        asOf,
        receivedAt: asOf,
        immutable: true,
        missing: [],
        data: {
          accountId,
          positions,
          cash: [
            {
              currency,
              cash: local ? (current ? '10' : '5') : current ? '-2' : '5',
              available: '99999',
            },
          ],
          coverage: { accountAtomic: true, positionsComplete: true, cashComplete: true },
          custodyAccountId: 'test-' + accountId,
        },
      };
    }
  }
  const input = {
    accountIds: ['DU1', 'DU2'],
    snapshots: { DU1: 'DU1-current', DU2: 'DU2-current' },
    includeNews: false,
    comparison: {
      baseCurrency: 'USD',
      timeZone: 'America/New_York',
      previousSnapshots: { DU1: 'DU1-previous', DU2: 'DU2-previous' },
      fx,
      identities: [
        {
          accountId: 'DU2',
          instrumentId: 'remote-9',
          assetId: 'GLOBAL-A',
          source: 'Synthetic alias',
        },
      ],
    },
  };
  return {
    values,
    input,
    first: values['DU1-current'],
    second: values['DU2-current'],
    old: values['DU2-previous'],
    settings: input.comparison,
  };
}

export function statementFixture() {
  const { values, settings } = comparisonFixture();
  const statements = (suffix) =>
    Object.values(values)
      .filter((row) => row.id.endsWith(suffix))
      .map((row) => ({
        id: row.id,
        accountId: row.accountId,
        custodyAccountId: row.data.custodyAccountId,
        environment: row.environment,
        source: row.source,
        asOf: row.asOf,
        receivedAt: row.receivedAt,
        positions: row.data.positions.map(
          ({ instrumentId, symbol, currency, quantity, marketValue }) => ({
            instrumentId,
            symbol,
            currency,
            quantity,
            marketValue,
            assetClass: 'STOCK',
          }),
        ),
        cash: row.data.cash.map(({ currency, cash }) => ({ currency, cash })),
      }));
  delete settings.previousSnapshots;
  settings.identities.push(
    { accountId: 'DU1', instrumentId: 'local-1', assetId: 'GLOBAL-A', source: 'Statement alias' },
    { accountId: 'DU1', instrumentId: 'gone', assetId: 'CLOSED', source: 'Statement alias' },
  );
  return {
    allowedScopes: ['portfolio', 'compute'],
    completeAtStatedTimes: true,
    material: { settings, current: statements('current'), previous: statements('previous') },
  };
}
