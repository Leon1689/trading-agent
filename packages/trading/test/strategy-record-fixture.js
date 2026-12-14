export function observedFixture(versionId, kind = 'SIMULATION') {
  return {
    schemaVersion: 1,
    versionId,
    kind,
    sourceId: 'SYNTHETIC-SOURCE-v1',
    sourceLabel: '合成验收记录',
    accountLabel: 'SYNTHETIC-ACCOUNT',
    asOf: '2026-12-03T00:00:01Z',
    currency: 'USD',
    cashFlows: 'NONE_CONFIRMED',
    points: [
      { date: '2026-11-02', valueCents: 100000, cashCents: 100000, positions: [] },
      {
        date: '2026-11-06',
        valueCents: 120000,
        cashCents: 50000,
        positions: [{ symbol: 'TEST', quantity: 10, marketValueCents: 70000 }],
      },
      {
        date: '2026-11-16',
        valueCents: 90000,
        cashCents: 50000,
        positions: [{ symbol: 'TEST', quantity: 10, marketValueCents: 40000 }],
      },
      {
        date: '2026-12-02',
        valueCents: 110000,
        cashCents: 50000,
        positions: [{ symbol: 'TEST', quantity: 10, marketValueCents: 60000 }],
      },
    ],
    trades: [
      {
        executionId: 'SYNTHETIC-EXEC-1',
        date: '2026-11-06',
        symbol: 'TEST',
        quantity: 10,
        feeCents: 5,
        reason: 'Synthetic imported fill',
      },
    ],
  };
}

export function flowAdjustedFixture(versionId, kind = 'SIMULATION') {
  const record = observedFixture(versionId, kind);
  record.sourceId = 'SYNTHETIC-FLOW-v1';
  record.cashFlows = 'PRESENT';
  record.cashFlowAdjustment = {
    timing: 'BEFORE_END_VALUATION',
    complete: true,
    sourceRef: 'SYNTHETIC-FLOW-SOURCE',
    flows: [
      { id: 'CONTRIBUTION-1', date: '2026-11-06', amountCents: 50000 },
      { id: 'WITHDRAWAL-1', date: '2026-11-16', amountCents: -10000 },
    ],
  };
  for (const [i, valueCents] of [100000, 160000, 102000, 122400].entries()) {
    record.points[i].valueCents = valueCents;
    record.points[i].cashCents =
      valueCents - record.points[i].positions.reduce((sum, p) => sum + p.marketValueCents, 0);
  }
  return record;
}
