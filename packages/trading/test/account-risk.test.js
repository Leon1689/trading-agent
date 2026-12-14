import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskFixture, riskStatements } from './account-risk-fixture.js';
import { then, now } from './account-comparison-fixture.js';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { compareStatements } from '../../application/src/statement-comparison.ts';
import { AccountComparisonReportSchema } from '../../contracts/src/account-comparison.ts';
import { PortfolioExposureReportSchema } from '../../contracts/src/portfolio-exposure.ts';
import { analyzePortfolioExposure } from '../../application/src/portfolio-exposure.ts';

const scopes = ['broker', 'portfolio', 'compute'];
async function run(mutate = () => {}, allowedScopes = scopes) {
  const fixture = riskFixture();
  mutate(fixture);
  const calls = [];
  const tasks = createTradingTasks({
    createId: () => 'risk-test',
    now: () => Date.parse(now),
    accounts: {
      snapshot: async (account, key) => {
        calls.push([account, key]);
        return fixture.values[key];
      },
    },
  });
  const result = await tasks.prepare_portfolio_brief(fixture.input, { allowedScopes });
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  const report = result.data?.comparison;
  return { calls, result, report, risk: report?.risk };
}
test('account-bound risk uses absolute contributions before netting and excludes cash and option premium', async () => {
  const { calls, result, report, risk } = await run();
  assert.equal(result.status, 'COMPLETE', JSON.stringify(result.missing));
  assert.equal(calls.length, 4);
  assert.equal(report.current.totals.assets, '497.6');
  assert.equal(report.current.assets.find((row) => row.assetId === 'CALL-A').converted, '-6');
  assert.equal(risk.complete, true);
  assert.deepEqual(risk.totals, { gross: '628', net: '364', shockChange: '-36.4' });
  const [a, b] = risk.groups;
  assert.equal(a.underlyingId, 'GLOBAL-A');
  assert.deepEqual(a.labels, ['ALPHA', 'BETA']);
  assert.equal(a.gross, '588');
  assert.equal(a.net, '324');
  assert.equal(a.duplicate, true);
  assert.equal(a.offsetting, true);
  assert.equal(a.grossWeight, '0.936305732484');
  assert.equal(a.aboveLimit, true);
  assert.equal(a.shockChange, '-32.4');
  assert.deepEqual(
    a.contributions.map((item) => [item.accountId, item.kind, item.signed]),
    [
      ['DU1', 'STOCK', '132'],
      ['DU1', 'ETF', '60'],
      ['DU2', 'STOCK', '264'],
      ['DU2', 'OPTION', '-132'],
    ],
  );
  const leg = a.contributions.at(-1).option;
  assert.equal(leg.basis, 'SNAPSHOT');
  assert.equal(leg.deltaSource, 'Synthetic normalized delta');
  assert.equal(leg.fxRate, '1.2');
  assert.equal(b.duplicate, false);
  assert.equal(b.gross, '40');
  assert.equal(b.aboveLimit, false);
  assert.equal(risk.proposal, 'RESEARCH_ONLY');
  assert.deepEqual(a.adjustment, {
    targetWeight: '0.6',
    targetGross: '376.8',
    difference: '-211.2',
    action: 'REDUCE',
  });
  assert.deepEqual(b.adjustment, {
    targetWeight: '0.4',
    targetGross: '251.2',
    difference: '211.2',
    action: 'REVIEW_INCREASE',
  });
  assert.equal(risk.tradingAuthority, false);
  assert.doesNotMatch(JSON.stringify(risk), /orderId|confirmationToken|orderDraft/);
});
test('a declared delta scenario cannot rewrite reported holdings, its evidence or the actual broker result', async () => {
  const { report, risk } = await run(({ option, risk }) => {
    option.unitDelta = '0.1';
    delete risk.targets;
  });
  assert.equal(risk.groups[0].contributions.at(-1).option.basis, 'SCENARIO');
  assert.equal(risk.proposal, 'NOT_REQUESTED');
  assert.equal(risk.totals.net, '-164');
  assert.equal(risk.totals.shockChange, '16.4');
  assert.equal(risk.groups[0].adjustment, null);
  assert.equal(report.current.totals.assets, '497.6');
  const actual = await run();
  assert.deepEqual(report.current, actual.report.current);
  assert.equal(actual.risk.totals.net, '364');
});
test('unverified statement risk cannot impersonate a snapshot observation and exposes explicit FX and option assumptions', () => {
  const input = riskStatements();
  const view = compareStatements(input, Date.parse(now));
  assert.equal(view.provenance, 'HUMAN_STATEMENTS_UNVERIFIED');
  assert.equal(view.risk.groups[0].contributions.at(-1).option.basis, 'SCENARIO');
  assert.equal(view.risk.totals.gross, '628');
  delete input.material.settings.risk.options[0].unitDelta;
  const gap = compareStatements(input, Date.parse(now));
  assert.equal(gap.risk.complete, false);
  assert.equal(gap.risk.totals, null);
  assert.equal(gap.risk.proposal, 'WITHHELD');
  assert.ok(gap.risk.issues.some((row) => row.code === 'OPTION_DELTA'));
});
test('fund gaps, stale components, invalid contracts, FX and partial targets suppress weights and research adjustments', async () => {
  for (const [code, change] of [
    ['FUND_COVERAGE', ({ fund }) => (fund.components[0].weight = '0.59')],
    ['FUND_COVERAGE', ({ fund }) => (fund.components[0].weight = '0.60000001')],
    ['FUND_TIME', ({ fund }) => (fund.asOf = then)],
    ['MISSING_FUND', ({ risk }) => (risk.funds = [])],
    ['UNSUPPORTED_COMPONENT', ({ fund }) => (fund.components[0].underlyingId = 'ETF-X')],
    ['OPTION_INPUT', ({ risk }) => (risk.options = [])],
    ['OPTION_TIME', ({ option }) => (option.asOf = then)],
    ['OPTION_CONTRACT', ({ option }) => (option.underlyingSymbol = 'WRONG')],
    ['OPTION_CONTRACT', ({ call }) => (call.quantity = '-1.5')],
    ['OPTION_CONTRACT', ({ call }) => (call.settlementType = 'CASH')],
    ['OPTION_CONTRACT', ({ call }) => (call.expiration = '2025-09-01')],
    ['OPTION_DELTA', ({ call }) => (call.deltaObservation.instrumentId = 'other')],
    ['OPTION_DELTA', ({ call }) => (call.deltaObservation.asOf = then)],
    ['OPTION_DELTA', ({ call }) => (call.deltaObservation.unit = 'PER_CONTRACT')],
    ['OPTION_DELTA', ({ option }) => (option.unitDelta = '-0.05')],
    ['VALUE_DIRECTION', ({ etf }) => (etf.quantity = '-2')],
    ['INCOMPLETE_SNAPSHOT', ({ settings }) => settings.fx.shift()],
    ['INCOMPLETE_SNAPSHOT', ({ first }) => (first.data.coverage.positionsComplete = false)],
    ['TARGET_UNIVERSE', ({ risk }) => (risk.targets[0].underlyingId = 'UNHELD')],
    ['EXTRA_EVIDENCE', ({ risk, option }) => risk.options.push({ ...option, assetId: 'leftover' })],
  ]) {
    const { risk, result } = await run(change);
    assert.equal(result.status, 'PARTIAL', code + JSON.stringify(result.missing));
    assert.equal(risk.totals, null, code);
    assert.equal(risk.proposal, 'WITHHELD', code);
    assert.ok(
      risk.issues.some((row) => row.code === code),
      JSON.stringify(risk.issues),
    );
    for (const row of risk.groups) {
      for (const key of ['adjustment', 'shockChange', 'aboveLimit', 'grossWeight'])
        assert.equal(row[key], null, code + key);
    }
  }
});
test('risk fields cannot change snapshots, forge an exposure, violate the target budget or request execution', async () => {
  for (const change of [
    ({ risk }) => (risk.maxGrossWeight = '0.5'),
    ({ risk }) => (risk.targets[0].weight = '0.59999999'),
    ({ risk }) => (risk.targets[1].weight = '0.40000001'),
    ({ risk }) => (risk.targets[0].underlyingId = 'GLOBAL-B'),
    ({ risk }) => (risk.shockFraction = '-1.1'),
    ({ risk }) => (risk.positions = []),
    ({ risk }) => (risk.submit = true),
    ({ option }) => (option.price = '0'),
    ({ option }) => (option.quantity = '999'),
    ({ option }) => (option.unit = 'PER_CONTRACT'),
    ({ option }) => (option.unitDelta = '1.00000001'),
    ({ fund }) => fund.components.push(fund.components[0]),
    ({ fund }) => (fund.basis = 'LEVERAGED'),
  ]) {
    const { result, calls } = await run(change);
    assert.equal(result.status, 'BLOCKED', String(change));
    assert.deepEqual(calls, []);
  }
  for (const denied of scopes) {
    const { calls, result } = await run(
      undefined,
      scopes.filter((scope) => scope !== denied),
    );
    assert.deepEqual(calls, []);
    assert.equal(result.data, null);
  }
});
test('short puts use positive directional exposure, exact zero delta adds no duplicate, and the limit is strict', async () => {
  const { risk } = await run(({ call }) => {
    call.right = 'PUT';
    call.deltaObservation.value = '-0.02';
  });
  assert.equal(risk.groups[0].offsetting, false);
  assert.equal(risk.groups[0].net, '588');
  const { risk: flat } = await run(({ option }) => (option.unitDelta = '0'));
  assert.equal(flat.totals.net, '496');
  assert.equal(flat.totals.gross, '496');
  const single = await run(({ input, settings, risk, first }) => {
    input.accountIds = ['DU1'];
    input.snapshots = { DU1: first.id };
    delete settings.previousSnapshots;
    settings.identities = settings.identities.filter((item) => item.accountId === 'DU1');
    settings.fx = [];
    risk.options = [];
    first.data.positions[0].marketValue = '100';
    risk.maxGrossWeight = '0.8';
  });
  assert.equal(single.risk.groups[0].grossWeight, '0.8');
  assert.equal(single.risk.groups[0].aboveLimit, false);
  assert.equal(single.risk.totals.gross, '200');
  assert.deepEqual(single.calls, [['DU1', 'DU1-current']]);
});
test('risk output catches adjusted signs, missing rows, source substitutions, forged target sizes and lost scope', async () => {
  const { report } = await run();
  for (const change of [
    (risk) => (risk.groups[0].contributions[0].accountId = 'other'),
    (risk) => (risk.groups[0].contributions[0].snapshotId = 'DU1-previous'),
    (risk) => (risk.groups[0].contributions[1].weight = '0.5'),
    (risk) => (risk.groups[0].contributions.at(-1).option.price = '10'),
    (risk) => (risk.groups[0].contributions.at(-1).option.basis = 'SCENARIO'),
    (risk) => (risk.groups[0].grossWeight = '0.12'),
    (risk) => (risk.groups[0].shockChange = '0'),
    (risk) => (risk.groups[0].gross = 'bad'),
    (risk) => (risk.groups[0].duplicate = false),
    (risk) => (risk.groups[0].offsetting = false),
    (risk) => (risk.groups[1].adjustment.action = 'REDUCE'),
    (risk) => (risk.groups[1].adjustment.difference = '211.1'),
    (risk) => (risk.totals.net = '0'),
    (risk) => (risk.totals = null),
    (risk) => (risk.proposal = 'NOT_REQUESTED'),
    (risk) => (risk.tradingAuthority = true),
  ]) {
    const value = structuredClone(report);
    change(value.risk);
    assert.equal(AccountComparisonReportSchema.safeParse(value).success, false, String(change));
  }
});
test('malformed historical exposure amounts fail validation without throwing during decimal conversion', () => {
  const report = analyzePortfolioExposure(
    {
      baseCurrency: 'USD',
      valuationAt: now,
      maxAgeSeconds: 60,
      maxGrossWeight: '1',
      inputSource: 'Test',
      positions: [
        {
          accountRef: 'account',
          positionRef: 'row',
          instrumentId: 'stock',
          symbol: 'TEST',
          assetClass: 'STOCK',
          currency: 'USD',
          signedMarketValue: '100',
          valuedAt: now,
          mapping: { source: 'Fixture', asOf: now, underlying: { id: 'id', label: 'TEST' } },
          composition: null,
        },
      ],
      fx: [],
    },
    Date.parse(now),
  );
  report.groups[0].grossBaseValue = 'not-a-number';
  assert.equal(PortfolioExposureReportSchema.safeParse(report).success, false);
});
