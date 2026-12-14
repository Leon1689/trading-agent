import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustedStrategyPerformance } from '../../domain/src/strategy-flow-adjustment.ts';
test('external flow totals exceed safe Number without losing cents; floating return overflow and underflow are unknown', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const large = {
    adjustment: {
      timing: 'BEFORE_END_VALUATION',
      complete: true,
      sourceRef: 'synthetic',
      flows: [
        { id: 'a', date: '2026-01-02', amountCents: -max },
        { id: 'b', date: '2026-01-02', amountCents: -max },
      ],
    },
    points: [
      { date: '2026-01-01', valueCents: 1 },
      { date: '2026-01-02', valueCents: 1 },
    ],
  };
  assert.equal(
    adjustedStrategyPerformance(large, null).cashFlowAdjustment.netCents,
    '-18014398509481982',
  );
  for (const direction of ['OVERFLOW', 'UNDERFLOW']) {
    const points = Array.from({ length: 30 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, '0')}`,
      valueCents: direction === 'OVERFLOW' ? 1 : max,
    }));
    const adjustment = {
      timing: 'BEFORE_END_VALUATION',
      complete: true,
      sourceRef: 'synthetic extremes',
      flows: points.slice(1).map((p, i) => ({
        id: String(i),
        date: p.date,
        amountCents: direction === 'OVERFLOW' ? -max : max - 1,
      })),
    };
    assert.equal(adjustedStrategyPerformance({ adjustment, points }, null), null);
  }
});
