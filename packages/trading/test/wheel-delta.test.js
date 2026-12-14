import assert from 'node:assert/strict';
import test from 'node:test';
import { wheelFixture } from './wheel-brief-fixture.js';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import { WheelBriefSchema } from '../../contracts/src/wheel-brief.ts';
import { TASK_INPUT_SCHEMAS, TRADING_TASK_NAMES } from '../../contracts/src/trading-tasks.ts';

const asOf = '2026-12-08T12:00:00.000Z';
const permissions = { allowedScopes: ['compute', 'broker', 'ledger', 'portfolio'] };
function attach(row, value) {
  row.deltaObservation = {
    instrumentId: row.instrumentId,
    unit: 'PER_UNDERLYING_UNIT',
    source: 'explicit fixed observation',
    asOf,
    value,
  };
  return row;
}
function fixture() {
  const { snapshot, ledger } = wheelFixture();
  const [stock, call, put] = snapshot.data.positions;
  attach(call, '0.60');
  attach(put, '-0.25');
  const counters = { read: 0, ledger: 0 };
  const tasks = createTradingTasks({
    now: () => Date.parse(asOf) + 500,
    createId: () => 'fixed-wheel-test',
    accounts: {
      snapshot: async () => {
        counters.read++;
        return snapshot;
      },
    },
    ledger: {
      read: () => {
        counters.ledger++;
        return ledger;
      },
    },
    calculations: { wheel: analyzeWheel },
  });
  const input = { accountId: snapshot.accountId, snapshotId: snapshot.id, symbol: 'TEST' };
  const assess = (patch = {}, scope = permissions) =>
    tasks.assess_position({ ...input, ...patch }, scope);
  const brief = () =>
    tasks.prepare_portfolio_brief(
      {
        accountIds: [input.accountId],
        snapshots: { [input.accountId]: snapshot.id },
        includeWheel: true,
        includeNews: false,
      },
      permissions,
    );
  return { snapshot, ledger, counters, tasks, input, assess, brief, stock, call, put };
}
const scenario = {
  currency: 'USD',
  legs: [
    { instrumentId: 'put-1', unitDelta: '-0.15' },
    { instrumentId: 'call-1', unitDelta: '0.42' },
  ],
};
const holding = (result) => result.data.accountWheel.holdings[0];

test('F16 one fixed position and one bound ledger produce the same unreserved exposure in holdings, assessment, CC and CSP', async () => {
  const f = fixture();
  const before = structuredClone([f.snapshot, f.ledger]);
  const portfolio = (await f.brief()).data.wheel[0];
  const row = portfolio.holdings[0];
  assert.equal(row.actualCostPerShare, '52.5');
  assert.equal(row.brokerCostBasis, '55');
  assert.equal(row.availableShares, '75');
  assert.equal(row.delta.stockShares, '200');
  assert.equal(row.delta.optionDelta, '-35');
  assert.equal(row.delta.netDelta, '165');
  assert.deepEqual(
    row.delta.legs.map((leg) => leg.shareDelta),
    ['-60', '25'],
  );
  assert.equal(row.delta.unit, 'SHARE_EQUIVALENTS');
  assert.equal(row.delta.tradingAuthority, false);
  assert.equal(row.delta.basis, 'SNAPSHOT');
  for (const task of ['assess_position', 'suggest_cc_roll', 'suggest_csp']) {
    const result = await f.tasks[task](
      {
        ...f.input,
        wheel: {
          position: { shares: '999', nominalCost: '1', netPremium: '10000', confirmed: true },
        },
      },
      permissions,
    );
    assert.deepEqual(result.data.accountWheel, portfolio);
    assert.equal((result.data.wheel ?? result.data.analysis).position.actualCostPerShare, '52.5');
    assert.equal(result.submitted, false);
    assert.deepEqual(result.effects, []);
  }
  assert.deepEqual([f.snapshot, f.ledger], before);
  assert.equal(TRADING_TASK_NAMES.length, 10);
});

test('F16 exact signs, mixed multipliers, fractional stock and long options are applied once, grouped by symbol and currency', async () => {
  const f = fixture();
  f.stock.quantity = '200.12345678';
  f.call.quantity = '-2';
  f.call.multiplier = f.call.deliverableShares = '50';
  attach(f.call, '0.33333333');
  const extra = (id, quantity, multiplier, underlyingSymbol, currency, value) =>
    attach(
      {
        ...f.put,
        instrumentId: id,
        quantity,
        multiplier,
        deliverableShares: multiplier,
        underlyingSymbol,
        currency,
      },
      value,
    );
  f.snapshot.data.positions.push(
    extra('long', '3', '10', 'TEST', 'USD', '-0.00000001'),
    extra('other', '1', '65', 'OTHER', 'USD', '-0.8'),
    extra('foreign', '-1', '25', 'TEST', 'HKD', '-0.8'),
  );
  const brief = (await f.brief()).data.wheel[0];
  assert.deepEqual(
    brief.holdings.map((row) => [row.symbol, row.currency, row.delta.netDelta]),
    [
      ['TEST', 'USD', '191.79012348'],
      ['OTHER', 'USD', '-52'],
      ['TEST', 'HKD', '20'],
    ],
  );
  const result = await f.assess();
  assert.deepEqual(
    result.data.accountWheel.holdings.map((row) => row.currency),
    ['USD', 'HKD'],
  );
  assert.equal(holding(result).delta.legs[2].shareDelta, '-0.0000003');
  assert.equal(result.data.accountWheel.holdings[1].actualCostPerShare, null);
  assert.doesNotMatch(JSON.stringify(result.data.accountWheel), /OTHER/);
});

test('F16 exact zero, a stock short, full close with retained premium and long-only options remain distinct', async () => {
  const f = fixture();
  f.stock.quantity = '35';
  assert.equal(holding(await f.assess()).delta.netDelta, '0');
  f.snapshot.data.positions = [f.stock];
  f.stock.quantity = '-2.00000001';
  assert.equal(holding(await f.assess()).delta.netDelta, '-2.00000001');
  f.snapshot.data.positions = [];
  Object.assign(f.ledger.positions[0], { shares: '0', nominalCost: '0' });
  const closed = holding(await f.assess());
  assert.equal(closed.delta.netDelta, '0');
  assert.equal(closed.actualCostPerShare, null);
  assert.equal(closed.netPremium, '500');
  f.call.quantity = '2';
  f.snapshot.data.positions = [f.call];
  const long = holding(await f.assess());
  assert.equal(long.delta.netDelta, '120');
  assert.equal(long.coveredShares, '0');
});

test('F16 missing, stale, wrong-sign and unverified provider Greeks never become stock-only exposure', async () => {
  for (const change of [
    (f) => delete f.call.deltaObservation,
    (f) => {
      delete f.call.deltaObservation;
      f.call.greeks = { delta: 0.8 };
      f.call.delta = 0.8;
    },
    (f) => (f.call.deltaObservation.unit = 'PER_CONTRACT'),
    (f) => (f.call.deltaObservation.instrumentId = 'put-1'),
    (f) => (f.call.deltaObservation.source = ''),
    (f) => (f.call.deltaObservation.asOf = '2026-12-08T11:59:59Z'),
    (f) => (f.call.deltaObservation.asOf = '2026-12-08T12:00:01Z'),
    (f) => (f.call.deltaObservation.asOf = '2026-02-30T12:00:00Z'),
    (f) => (f.call.deltaObservation.value = '-0.1'),
    (f) => (f.put.deltaObservation.value = '0.1'),
    (f) => (f.put.deltaObservation.value = '-1.00000001'),
    (f) => (f.put.deltaObservation.value = '-0.000000001'),
    (f) => (f.put.deltaObservation.netDelta = '10'),
  ]) {
    const f = fixture();
    change(f);
    const result = await f.assess();
    assert.equal(holding(result).delta.netDelta, null, String(change));
    assert.equal(holding(result).delta.optionDelta, null);
    assert.ok(holding(result).delta.issues.includes('OBSERVATION'));
    assert.equal(holding(result).actualCostPerShare, '52.5');
    assert.ok(result.missing.some((item) => item.field.startsWith('wheel.delta:')));
  }
});
test('F16 invalid source, unknown stock/contract identity or incomplete evidence also disables user scenarios', async () => {
  for (const change of [
    (f) => (f.snapshot.data.coverage.positionsComplete = false),
    (f) => (f.snapshot.missing = ['unverified']),
    (f) => (f.snapshot.source = null),
    (f) => (f.snapshot.mode = 'unrecognized'),
    (f) => (f.snapshot.asOf = null),
    (f) => (f.snapshot.receivedAt = '2026-12-08T12:00:01Z'),
    (f) => (f.snapshot.receivedAt = '2026-12-08T11:59:59Z'),
    (f) => f.snapshot.data.positions.push({ ...f.stock, instrumentId: 'second' }),
    (f) => (f.put.instrumentId = f.call.instrumentId),
    (f) => (f.put.currency = null),
    (f) => (f.call.underlyingSymbol = null),
    (f) => (f.put.assetClass = 'UNKNOWN'),
    (f) => (f.stock.quantity = null),
    (f) => (f.call.expiration = '20260230'),
    (f) => (f.call.expiration = '20261130'),
    (f) => (f.call.quantity = '-0.5'),
    (f) => (f.call.multiplier = '99'),
    (f) => (f.call.strike = '0'),
    (f) => (f.put.settlementType = 'CASH'),
    (f) => (f.put.standardDeliverableVerified = false),
  ]) {
    const f = fixture();
    change(f);
    const row = holding(await f.assess({ deltaScenario: scenario }));
    assert.equal(row.delta.netDelta, null, String(change));
    assert.equal(row.deltaScenario.netDelta, null, String(change));
    assert.ok(row.deltaScenario.issues.length);
  }
});

test('F16 scenario overlays keep measured Delta unchanged and never repair missing current evidence', async () => {
  const f = fixture();
  for (const expected of ['165', null]) {
    const result = await f.assess({ deltaScenario: scenario });
    const row = holding(result);
    assert.equal(row.delta.netDelta, expected);
    assert.equal(row.deltaScenario.netDelta, '173');
    assert.equal(row.deltaScenario.basis, 'SCENARIO');
    assert.ok(row.deltaScenario.legs.every((leg) => leg.source === null && leg.asOf === null));
    assert.equal(row.actualCostPerShare, '52.5');
    assert.notEqual(result.data.wheel.decision, 'ALLOW');
    assert.equal((await f.brief()).data.wheel[0].holdings[0].deltaScenario, undefined);
    delete f.call.deltaObservation;
  }
});
test('F16 each scenario needs an exact fixed account, currency, unique full set of legs and valid signs', async () => {
  const f = fixture();
  for (const change of [
    (s) => s.legs.pop(),
    (s) => s.legs.push(s.legs[0]),
    (s) => (s.legs[0].instrumentId = 'other-account'),
    (s) => (s.legs[0].unitDelta = '0.5'),
    (s) => (s.legs[1].unitDelta = '-0.4'),
    (s) => (s.currency = 'EUR'),
  ]) {
    const input = structuredClone(scenario);
    change(input);
    const result = await f.assess({ deltaScenario: input });
    assert.equal(holding(result).delta.netDelta, '165');
    assert.ok(holding(result).deltaScenario?.netDelta == null);
    assert.ok(result.missing.some((item) => item.field === 'wheel.deltaScenario'));
  }
  const before = { ...f.counters };
  for (const key of ['accountId', 'snapshotId']) {
    const input = { ...f.input, deltaScenario: scenario };
    delete input[key];
    const result = await f.tasks.assess_position(input, permissions);
    assert.equal(result.status, 'BLOCKED');
  }
  assert.deepEqual(f.counters, before);
});
test('F16 invalid task claims and substituted snapshot evidence are rejected without losing historic cards', async () => {
  const f = fixture();
  for (const fake of [
    { netDelta: '500' },
    { deltaObservation: f.call.deltaObservation },
    { wheel: { netDelta: '500' } },
    { wheel: { position: { actualCostPerShare: '1' } } },
    { deltaScenario: { ...scenario, netDelta: '99' } },
    { deltaScenario: { ...scenario, legs: [{ ...scenario.legs[1], multiplier: 150 }] } },
    { deltaScenario: { ...scenario, legs: [{ ...scenario.legs[1], source: 'broker' }] } },
    { deltaScenario: { ...scenario, legs: [{ ...scenario.legs[1], unitDelta: '1.01' }] } },
  ])
    assert.equal(
      TASK_INPUT_SCHEMAS.assess_position.safeParse({ ...f.input, ...fake }).success,
      false,
    );
  const brief = (await f.assess()).data.accountWheel;
  for (const patch of [
    { accountId: 'DU2' },
    { snapshotId: 'latest' },
    { currency: 'JPY' },
    { symbol: 'OTHER' },
    { basis: 'SCENARIO' },
    { tradingAuthority: true },
    { source: 'elsewhere' },
    { asOf: null },
    { netDelta: null },
  ]) {
    const value = structuredClone(brief);
    Object.assign(value.holdings[0].delta, patch);
    assert.equal(WheelBriefSchema.safeParse(value).success, false, JSON.stringify(patch));
  }
  delete brief.holdings[0].delta;
  assert.ok(WheelBriefSchema.safeParse(brief).success);
});
test('F16 a wrong account row, wrong pinned snapshot or missing broker permission never reads the ledger', async () => {
  for (const change of [
    (f) => (f.snapshot.data.accountId = 'DU2'),
    (f) => (f.call.accountId = 'DU2'),
    (f) => (f.snapshot.data.cash[0].accountId = 'DU2'),
    (f) => (f.snapshot.data.stockReservations[0].accountId = 'DU2'),
    (f) => (f.snapshot.immutable = false),
    (f) => (f.snapshot.id = 'swapped'),
  ]) {
    const f = fixture();
    change(f);
    const result = await f.assess();
    assert.equal(result.status, 'BLOCKED');
    assert.equal(result.data?.accountWheel, undefined);
    assert.equal(f.counters.ledger, 0);
  }
  const f = fixture();
  const denied = await f.assess({}, { allowedScopes: ['compute', 'ledger'] });
  assert.equal(denied.status, 'BLOCKED');
  assert.deepEqual(f.counters, { read: 0, ledger: 0 });
  const noLedger = await f.assess({}, { allowedScopes: ['compute', 'broker'] });
  assert.equal(holding(noLedger).actualCostPerShare, null);
  assert.equal(holding(noLedger).delta.netDelta, '165');
  assert.equal(f.counters.ledger, 0);
});
test('F16 missing, duplicate or stale ledger bindings cannot be repaired by a confirmed model position', async () => {
  for (const change of [
    (ledger) => (ledger.positions[0].accountId = 'DU2'),
    (ledger) => (ledger.positions[0].accountScopeConfirmed = false),
    (ledger) => ledger.positions.push({ ...ledger.positions[0], nominalCost: '9999' }),
  ]) {
    const f = fixture();
    change(f.ledger);
    const result = await f.assess({
      wheel: {
        currency: 'USD',
        position: { shares: '200', nominalCost: '1', netPremium: '20', confirmed: true },
      },
    });
    assert.equal(result.data.ledger, null);
    assert.equal(holding(result).actualCostPerShare, null);
    assert.equal(result.data.wheel.position.actualCostPerShare, null);
    assert.notEqual(result.data.wheel.decision, 'ALLOW');
  }
  const f = fixture();
  const conflict = await f.assess({ wheel: { currency: 'HKD' } });
  assert.equal(conflict.status, 'BLOCKED');
  assert.equal(conflict.data.wheel.position.actualCostPerShare, null);
  assert.equal(holding(conflict).actualCostPerShare, '52.5');
});
test('F16 a roll estimates buyback on the proposed side only, preserving original cost, positions and net Delta', async () => {
  const f = fixture();
  const current = {
    id: 'call-1',
    symbol: 'TEST',
    currency: 'USD',
    strategy: 'CC',
    contracts: 1,
    multiplier: 100,
    strike: '60',
    standardDeliverableVerified: true,
  };
  assert.equal(
    TASK_INPUT_SCHEMAS.suggest_cc_roll.safeParse({
      ...f.input,
      wheel: { candidates: [{ ...current, expectedPremium: '999999' }] },
    }).success,
    false,
  );
  const result = await f.tasks.suggest_cc_roll(
    {
      ...f.input,
      positionId: 'call-1',
      wheel: {
        currency: 'USD',
        existingObligations: [current],
        candidates: [{ ...current, id: 'new', strike: '53.01' }],
      },
      close: {
        obligationId: 'call-1',
        contracts: 1,
        multiplier: 100,
        buybackPrice: '1',
        fees: '2',
      },
    },
    permissions,
  );
  assert.equal(holding(result).actualCostPerShare, '52.5');
  assert.equal(holding(result).delta.netDelta, '165');
  assert.equal(result.data.analysis.position.actualCostPerShare, '53.01');
  assert.equal(result.data.analysis.checks.cc_cost, 'FAIL');
  assert.equal(result.data.analysis.decision, 'BLOCK');
  assert.equal(result.data.roll.ledgerUpdated, false);
  assert.equal(f.ledger.positions[0].netPremium, '500');
});

test('F16 account roll cannot close a stock, a short Put, another obligation, more than held, or a made-up strike', async () => {
  for (const override of [
    { positionId: 'stock-1' },
    { positionId: 'put-1' },
    { id: 'false-old' },
    { strike: '1' },
    { contracts: 2, buyback: 2 },
    { currency: 'HKD' },
    { multiplier: 25 },
  ]) {
    const f = fixture();
    const { positionId = 'call-1', buyback = 1, ...change } = override;
    const current = {
      id: 'call-1',
      symbol: 'TEST',
      currency: 'USD',
      strategy: 'CC',
      contracts: 1,
      multiplier: 100,
      strike: '60',
      standardDeliverableVerified: true,
      ...change,
    };
    const result = await f.tasks.suggest_cc_roll(
      {
        ...f.input,
        positionId,
        wheel: { currency: 'USD', existingObligations: [current] },
        close: {
          obligationId: current.id,
          contracts: buyback,
          multiplier: current.multiplier,
          buybackPrice: '1',
          fees: '2',
        },
      },
      permissions,
    );
    assert.equal(result.data.roll, null, JSON.stringify(override));
    assert.equal(result.data.analysis, null);
    assert.equal(result.status, 'BLOCKED');
    assert.equal(holding(result).delta.netDelta, '165');
  }
});
