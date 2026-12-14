import test from 'node:test';
import assert from 'node:assert/strict';
import { DailyAttributionSchema } from '../../contracts/src/daily-attribution.ts';
import { holdingsReportRecordSchema } from '../../contracts/src/accounts.ts';
import { dailyAttribution } from '../../application/src/daily-attribution.ts';
import { dailyProof, dailySnapshot, observation } from './daily-attribution-fixture.js';
function compute(change) {
  const s = dailySnapshot();
  change?.(s.data.dailyPnl, s.data.dailyPnl.dailyDetails, s.data, s);
  return dailyAttribution(s, observation);
}
test('daily source reconciles signed fills and full closure over a 23-hour local day, keeps currencies and external flow separate', () => {
  const day = compute();
  assert.equal(day.status, 'RECONCILED', day.issue);
  assert.equal(day.sourceKind, 'SYNTHETIC_FIXTURE');
  assert.equal(day.tradingAuthority, false);
  assert.deepEqual(
    day.rows.map((p) => [
      p.openingValueCents,
      p.closingValueCents,
      p.tradeCashCents,
      p.netPnlCents,
      p.endQuantity,
    ]),
    [
      ['10000', '13200', '-2100', '1150', '12'],
      ['2000', '0', '1900', '-110', '0'],
      ['3200', '3000', '0', '-200', '1'],
    ],
  );
  assert.deepEqual(
    day.totals.map((t) => [
      t.currency,
      t.positionsNetPnlCents,
      t.otherNetPnlCents,
      t.totalNetPnlCents,
      t.bestInstrumentId,
      t.worstInstrumentId,
      t.closingCashCents,
    ]),
    [
      ['USD', '1040', '5', '1045', 'a1', 'exit', '7245'],
      ['EUR', '-200', '0', '-200', null, 'b1', '1000'],
    ],
  );
  const out = compute((_, d, data) => {
    d.cash[0].externalFlowCents = '-1600';
    data.cash[0].cash = '32.45';
  });
  assert.equal(out.totals[0].totalNetPnlCents, '1045');
  assert.equal(out.totals[0].closingCashCents, '3245');
});
test('evidence for a short option uses signed contract value and its declared multiplier, never available funds', () => {
  const change = (_, d, data) => {
    Object.assign(data.positions[1], {
      assetClass: 'OPT',
      quantity: '-1',
      multiplier: '100',
      marketValue: '-30',
    });
    Object.assign(d.positions[2], {
      assetClass: 'OPTION',
      multiplier: '100',
      startQuantity: '-1',
      startPrice: '0.28',
      endPrice: '0.30',
    });
  };
  const day = compute(change);
  assert.equal(day.status, 'RECONCILED', day.issue);
  assert.equal(day.rows[2].openingValueCents, '-2800');
  assert.equal(day.rows[2].netPnlCents, '-200');
  assert.equal(
    compute((p, d, data) => {
      change(p, d, data);
      data.positions[1].multiplier = '10';
    }).issue,
    'IDENTITY',
  );
  assert.equal(
    compute((p, d, data) => {
      change(p, d, data);
      d.positions[2].startQuantity = '-1.5';
    }).issue,
    'QUANTITY',
  );
});
test('manual evidence is distinct from native data and remains unverified even when arithmetic agrees', () => {
  const s = dailySnapshot();
  const proof = dailyProof();
  delete s.data.dailyPnl;
  assert.equal(dailyAttribution(s, observation).issue, 'NOT_PROVIDED');
  s.mode = 'live';
  s.revision = 7;
  const manual = dailyAttribution(s, observation, proof);
  assert.equal(manual.status, 'RECONCILED', manual.issue);
  assert.equal(manual.sourceKind, 'HUMAN_IMPORTED_UNVERIFIED');
  assert.equal(manual.snapshotRevision, 7);
  assert.equal(dailyAttribution(s, observation, { ...proof, snapshotId: 'else' }).issue, 'ACCOUNT');
  assert.equal(dailyAttribution(s, observation, { ...proof, accountId: 'DU2' }).issue, 'ACCOUNT');
  assert.equal(
    dailyAttribution(s, observation, { ...proof, sourceObservedAt: '2026-03-08T20:03:01Z' }).issue,
    'OBSERVED_AT',
  );
});
test('unknown values, conflicting identities, partial sources and unsupported rounding never produce a partial sum', () => {
  for (const [expect, change] of [
    [
      'EVIDENCE',
      (p) => {
        p.snapshotId = 'forced';
      },
    ],
    [
      'COVERAGE',
      (_, d, data, s) => {
        s.missing = ['cash'];
      },
    ],
    [
      'COVERAGE',
      (_, d, data) => {
        data.coverage.accountAtomic = false;
      },
    ],
    [
      'COVERAGE',
      (_, d, data) => {
        data.cash.pop();
      },
    ],
    [
      'COVERAGE',
      (_, d, data) => {
        data.positions.push(data.positions[0]);
      },
    ],
    [
      'ACCOUNT',
      (_, d, data) => {
        data.positions[0].acctId = 'DU2';
      },
    ],
    [
      'ACCOUNT',
      (p) => {
        p.accountId = 'DU2';
      },
    ],
    [
      'MISSING_VALUE',
      (p) => {
        p.rows[0].netPnlCents = null;
      },
    ],
    [
      'MISSING_VALUE',
      (p) => {
        p.totals[0].totalNetPnlCents = null;
      },
    ],
    [
      'MISSING_VALUE',
      (_, d) => {
        d.positions[0].startPrice = null;
      },
    ],
    [
      'MISSING_VALUE',
      (_, d) => {
        d.positions[0].endPrice = null;
      },
    ],
    [
      'PRECISION',
      (_, d) => {
        d.positions[0].fills[0].price = '10.501';
      },
    ],
    [
      'PRECISION',
      (_, d) => {
        d.positions[2].startPrice = '32.00000001';
      },
    ],
    [
      'PRICE',
      (_, d, data) => {
        data.positions[0].marketValue = '132.01';
      },
    ],
    [
      'QUANTITY',
      (_, d) => {
        d.positions[0].multiplier = '2';
      },
    ],
    [
      'QUANTITY',
      (_, d) => {
        d.positions[1].fills = [];
      },
    ],
    [
      'QUANTITY',
      (_, d) => {
        d.positions[0].fills[0].quantity = '1';
      },
    ],
    [
      'IDENTITY',
      (p) => {
        p.rows[0].symbol = 'BETA';
      },
    ],
    [
      'IDENTITY',
      (_, d) => {
        d.positions[2].instrumentId = 'b2';
      },
    ],
    [
      'EVIDENCE',
      (_, d) => {
        d.positions[1].fills[0].id = 'buy';
      },
    ],
    [
      'EVIDENCE',
      (_, d) => {
        d.positions[2].feesCents = '-1';
      },
    ],
    [
      'EVIDENCE',
      (_, d) => {
        d.priceSource = '';
      },
    ],
    [
      'POSITION_PNL',
      (p) => {
        p.rows[0].netPnlCents = '1151';
      },
    ],
    [
      'TOTAL_PNL',
      (p) => {
        p.totals[0].totalNetPnlCents = '1040';
      },
    ],
    [
      'CASH',
      (_, d) => {
        d.cash[0].externalFlowCents = '0';
      },
    ],
    [
      'CASH',
      (_, d, data) => {
        delete data.cash[0].cash;
      },
    ],
  ]) {
    const day = compute(change);
    assert.equal(day.status, 'UNAVAILABLE', String(change));
    assert.equal(day.issue, expect, String(change));
    assert.equal(day.totals, undefined);
  }
});
test('requires a real consecutive local day, consistent valuation time and fills in the open-closed interval', () => {
  for (const [expect, change] of [
    [
      'PERIOD',
      (p) => {
        p.timeZone = 'UTC';
      },
    ],
    [
      'PERIOD',
      (p) => {
        p.periodStartAt = '2026-03-07T21:00:01Z';
      },
    ],
    [
      'PERIOD',
      (_, d, data) => {
        data.positions[0].asOf = '2026-03-08T19:59:59Z';
      },
    ],
    [
      'PERIOD',
      (_, d, data, s) => {
        s.asOf = '2026-03-08T20:00:00.0001Z';
      },
    ],
    [
      'OBSERVED_AT',
      (p) => {
        p.sourceObservedAt = '2026-03-08T20:02:01Z';
      },
    ],
    [
      'FILL_TIME',
      (p, d) => {
        d.positions[0].fills[0].at = p.periodStartAt;
      },
    ],
    [
      'FILL_TIME',
      (_, d) => {
        d.positions[0].fills[0].at = '2026-03-08T20:00:01Z';
      },
    ],
  ])
    assert.equal(compute(change).issue, expect, String(change));
  assert.equal(
    compute((p, d) => {
      d.positions[0].fills[0].at = p.periodEndAt;
    }).status,
    'RECONCILED',
  );
});
test('response boundary independently rejects tampered daily math, dates, ranks, fills, account or provenance', () => {
  const day = compute();
  assert(DailyAttributionSchema.safeParse(day).success);
  for (const mutate of [
    (d) => (d.rows[0].feesCents = '-1'),
    (d) => (d.rows[0].startQuantity = '10.1'),
    (d) => (d.rows[0].endQuantity = '11'),
    (d) => (d.rows[0].endPrice = 'foo'),
    (d) => (d.rows[0].fills[0].price = '10.6'),
    (d) => (d.rows[0].fills[0].quantity = '0.1'),
    (d) => (d.rows[0].openingValueCents = 'no'),
    (d) => (d.rows[0].positionStatus = 'CLOSED_DURING_PERIOD'),
    (d) => (d.totals[0].bestInstrumentId = 'exit'),
    (d) => (d.totals[0].totalNetPnlCents = '1046'),
    (d) => (d.totals[0].closingCashCents = '0'),
    (d) => (d.timeZone = 'UTC'),
    (d) => (d.timeZone = 'bad'),
    (d) => (d.tradingAuthority = true),
  ]) {
    const modified = structuredClone(day);
    mutate(modified);
    assert.equal(DailyAttributionSchema.safeParse(modified).success, false, String(mutate));
  }
  const report = {
    id: 'r',
    revision: 1,
    accountId: 'DU1',
    snapshotId: day.snapshotId,
    dailyContribution: day,
  };
  assert(holdingsReportRecordSchema.safeParse(report).success);
  for (const patch of [
    { accountId: 'DU2' },
    { snapshotId: 's2' },
    { importedDailyContribution: day },
    { dailyContribution: { ...day, sourceKind: 'HUMAN_IMPORTED_UNVERIFIED' } },
  ])
    assert.equal(holdingsReportRecordSchema.safeParse({ ...report, ...patch }).success, false);
});
