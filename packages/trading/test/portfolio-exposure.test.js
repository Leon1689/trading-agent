import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePortfolioExposure } from '../../application/src/portfolio-exposure.ts';
import {
  PortfolioExposureInputSchema,
  PortfolioExposureReportSchema,
} from '../../contracts/src/portfolio-exposure.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { exposureFixture } from './portfolio-exposure-fixture.js';
const now = Date.parse('2026-12-11T11:00:00Z');
const run = (input) => analyzePortfolioExposure(input, now);
test('explicit identity combines direct and ETF exposures using directed timestamped FX, without mutation', () => {
  const input = exposureFixture();
  const before = structuredClone(input);
  const report = run(input);
  assert.deepEqual(input, before);
  assert.equal(report.complete, true);
  assert.equal(report.grossConvertedValue, '210');
  assert.equal(report.grossMappedValue, '210');
  assert.equal(report.grossUnmappedValue, '0');
  assert.deepEqual(
    report.groups.map((g) => [
      g.underlyingId,
      g.signedBaseValue,
      g.grossBaseValue,
      g.duplicateExposure,
      g.aboveLimit,
    ]),
    [
      ['EQ-TEST', '155', '155', true, true],
      ['EQ-OTHER', '55', '55', false, false],
    ],
  );
  assert.equal(report.groups[0].contributions.length, 2);
  assert.equal(report.positions[1].fx.rate, '1.1');
  assert.equal(report.provenance, 'INPUT_DECLARED_UNVERIFIED');
  assert.equal(report.orderSubmitted, false);
});
test('exact FX and weights preserve amounts beyond Number precision and never net away opposing gross exposure', () => {
  const input = exposureFixture();
  input.positions = [
    input.positions[0],
    { ...input.positions[0], accountRef: 'SYNTH-B', signedMarketValue: '-100' },
  ];
  let report = run(input);
  assert.equal(report.groups[0].signedBaseValue, '0');
  assert.equal(report.groups[0].grossBaseValue, '200');
  assert.equal(report.groups[0].grossWeight, 1);
  input.positions = [
    { ...input.positions[0], signedMarketValue: '9007199254740993.12345678', currency: 'EUR' },
  ];
  input.fx[0].rate = '1.000000000001';
  report = run(input);
  assert.equal(report.groups[0].signedBaseValue, '9007199254750000.32271152099312345678');
  const tiny = exposureFixture();
  tiny.positions = [tiny.positions[1]];
  tiny.positions[0].signedMarketValue = '0.00000001';
  tiny.fx[0].rate = '0.000000000001';
  tiny.positions[0].composition.components = [{ id: 'X', label: 'X', weight: '0.00000001' }];
  report = run(tiny);
  assert.equal(report.grossMappedValue, '0.0000000000000000000000000001');
  assert.equal(report.complete, false);
  assert.equal(report.groups[0].grossWeight, null);
});
test('missing or stale FX and valuation remain unknown; partial composition preserves residual without global weights', () => {
  for (const change of [
    (x) => {
      x.fx = [];
    },
    (x) => {
      x.fx[0].asOf = '2026-12-10T00:00:00Z';
    },
    (x) => {
      x.positions[1].valuedAt = null;
    },
    (x) => {
      x.positions[1].signedMarketValue = null;
    },
    (x) => {
      x.positions[1].valuedAt = '2026-12-11T10:00:01Z';
    },
  ]) {
    const input = exposureFixture();
    change(input);
    const report = run(input);
    assert.equal(report.complete, false);
    assert.equal(report.grossConvertedValue, '100');
    assert.equal(report.positions[1].signedBaseValue, null);
    assert.ok(report.positions[1].reasons.length);
    assert.ok(report.groups.every((x) => x.grossWeight === null && x.aboveLimit === null));
  }
  const partial = exposureFixture();
  partial.positions[1].composition.components.pop();
  const report = run(partial);
  assert.equal(report.grossMappedValue, '155');
  assert.equal(report.grossUnmappedValue, '55');
  assert.ok(report.positions[1].reasons.includes('COMPOSITION_INCOMPLETE'));
});
test('ticker aliases do not imply shared identity; conflicting instrument mappings and option premium stay unmapped', () => {
  const input = exposureFixture();
  input.positions = [
    input.positions[0],
    {
      ...input.positions[0],
      accountRef: 'SYNTH-B',
      instrumentId: 'OTHER-INSTRUMENT',
      mapping: { ...input.positions[0].mapping, underlying: { id: 'OTHER-ID', label: 'TEST' } },
    },
  ];
  assert.equal(run(input).groups.length, 2);
  input.positions[1].instrumentId = input.positions[0].instrumentId;
  let report = run(input);
  assert.equal(report.groups.length, 0);
  assert.equal(report.grossUnmappedValue, '200');
  assert.ok(report.positions.every((x) => x.reasons.includes('INSTRUMENT_MAPPING_CONFLICT')));
  const options = exposureFixture();
  options.positions = [{ ...options.positions[0], assetClass: 'OPTION', mapping: null }];
  report = run(options);
  assert.equal(report.groups.length, 0);
  assert.equal(report.grossUnmappedValue, '100');
  assert.ok(report.positions[0].reasons.includes('OPTION_RISK_NOT_PREMIUM_VALUE'));
});
test('refuses duplicate source positions, ambiguous FX, leverage, contradictory mapping and unbounded inputs', () => {
  for (const change of [
    (x) => {
      x.positions.push({ ...x.positions[0] });
    },
    (x) => {
      x.fx.push({ ...x.fx[0] });
    },
    (x) => {
      x.fx[0].to = 'JPY';
    },
    (x) => {
      x.fx[0].rate = '0';
    },
    (x) => {
      x.positions[1].composition.components[0].weight = '0.8';
    },
    (x) => {
      x.positions[1].composition.components.push({
        ...x.positions[1].composition.components[0],
        weight: '0.1',
      });
    },
    (x) => {
      x.positions[1].composition.components[0].weight = '0';
    },
    (x) => {
      x.positions[0].assetClass = 'OPTION';
    },
    (x) => {
      x.valuationAt = '2026-12-12T10:00:00Z';
    },
  ]) {
    const input = exposureFixture();
    change(input);
    assert.throws(() => run(input));
  }
  for (const change of [
    (x) => {
      x.maxAgeSeconds = 0;
    },
    (x) => {
      x.positions[0].signedMarketValue = 'Infinity';
    },
    (x) => {
      x.positions[0].signedMarketValue = 100;
    },
    (x) => {
      x.fx[0].rate = '0.1234567890123';
    },
    (x) => {
      x.valuationAt = '2026-12-11T10:00:00';
    },
    (x) => {
      x.extra = true;
    },
    (x) => {
      delete x.maxGrossWeight;
    },
    (x) => {
      x.positions[0].composition = {};
    },
  ]) {
    const input = exposureFixture();
    change(input);
    assert.equal(PortfolioExposureInputSchema.safeParse(input).success, false);
  }
});
test('strict concentration boundary and zero denominator preserve exact decisions', () => {
  const input = exposureFixture();
  input.positions = [input.positions[0]];
  input.maxGrossWeight = '1';
  let report = run(input);
  assert.equal(report.groups[0].aboveLimit, false);
  input.maxGrossWeight = '0.99999999';
  assert.equal(run(input).groups[0].aboveLimit, true);
  input.positions[0].signedMarketValue = '0';
  report = run(input);
  assert.equal(report.complete, true);
  assert.equal(report.groups[0].grossWeight, null);
  assert.equal(report.groups[0].aboveLimit, null);
  assert.equal(report.groups[0].duplicateExposure, false);
});
test('existing ten-task research requires compute and private portfolio scopes, supports partial results and has no external effects', async () => {
  let calls = 0;
  const forbidden = () => {
    calls++;
    throw new Error('External access forbidden');
  };
  const tasks = createTradingTasks({
    now: () => now,
    createId: () => 'exposure-test',
    market: { quote: forbidden, news: forbidden },
    accounts: { snapshot: forbidden },
    orders: { create: forbidden },
  });
  assert.equal(Object.keys(tasks).length, 10);
  const parameters = {
    question: 'Check explicit synthetic source',
    calculation: { portfolioExposure: exposureFixture() },
  };
  for (const allowedScopes of [[], ['compute'], ['portfolio']])
    assert.equal((await tasks.research_market(parameters, { allowedScopes })).status, 'BLOCKED');
  let result = await tasks.research_market(parameters, { allowedScopes: ['portfolio', 'compute'] });
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.calculation.portfolioExposure.groups[0].grossBaseValue, '155');
  assert.deepEqual(result.effects, []);
  assert.equal(result.submitted, false);
  parameters.calculation.portfolioExposure.fx = [];
  result = await tasks.research_market(parameters, { allowedScopes: ['portfolio', 'compute'] });
  assert.equal(result.status, 'PARTIAL');
  assert.ok(result.missing.some((x) => x.field === 'calculation.portfolioExposure.coverage'));
  assert.equal(calls, 0);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    tasks.research_market(parameters, {
      allowedScopes: ['portfolio', 'compute'],
      signal: controller.signal,
    }),
  );
});

test('report validation rejects corrupted aggregation, FX direction, precision, duplicate identities and false complete weights', () => {
  const report = run(exposureFixture());
  for (const change of [
    (r) => {
      r.grossConvertedValue = '211';
    },
    (r) => {
      r.groups[0].grossBaseValue = '150';
    },
    (r) => {
      r.groups[0].signedBaseValue = '150';
    },
    (r) => {
      r.groups[0].duplicateExposure = false;
    },
    (r) => {
      r.groups[0].contributions[0].weight = '0.5';
    },
    (r) => {
      r.groups[0].contributions[0].instrumentId = 'forged';
    },
    (r) => {
      r.groups[0].aboveLimit = false;
    },
    (r) => {
      r.groups[0].grossWeight = 0.9;
    },
    (r) => {
      r.positions[1].fx.rate = '2';
    },
    (r) => {
      r.positions[1].fx.to = 'EUR';
    },
    (r) => {
      r.positions.push({ ...r.positions[0] });
    },
    (r) => {
      r.complete = false;
    },
    (r) => {
      r.orderSubmitted = true;
    },
  ]) {
    const corrupted = structuredClone(report);
    change(corrupted);
    assert.equal(PortfolioExposureReportSchema.safeParse(corrupted).success, false);
  }
});

test('report rejects claimed usable values whose source times violate the declared bound', () => {
  const report = run(exposureFixture());
  for (const change of [
    (r) => {
      r.positions[0].valuedAt = '2026-12-12T00:00:00Z';
    },
    (r) => {
      r.positions[1].fx.asOf = '2026-12-09T00:00:00Z';
    },
    (r) => {
      r.groups[0].contributions[0].mappingAsOf = '2026-12-12T00:00:00Z';
    },
  ]) {
    const value = structuredClone(report);
    change(value);
    assert.equal(PortfolioExposureReportSchema.safeParse(value).success, false);
  }
});
