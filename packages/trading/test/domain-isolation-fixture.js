// Copied beside domain source only by domain-isolation.test.js; no application dependencies.
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';

const NativeDate = Date;
const forbidden = () => {
  throw new Error('Domain used an ambient effect');
};
globalThis.fetch = forbidden;
Math.random = forbidden;
globalThis.Date = new Proxy(NativeDate, {
  apply: forbidden,
  construct(target, args) {
    assert.equal(args.length, 1, 'Dates require an explicit value');
    return Reflect.construct(target, args);
  },
  get(target, property) {
    return property === 'now' ? forbidden : Reflect.get(target, property);
  },
});

const files = (await readdir(new URL('./domain/', import.meta.url))).sort();
for (const name of files) await import(`./domain/${name}`);
const { priceOptionDomain, impliedVolatilityDomain } = await import('./domain/option-pricing.ts');
const { analyzeWheelDomain } = await import('./domain/wheel-analysis.ts');
const { portfolioRiskDomain } = await import('./domain/portfolio-risk.ts');
const { previewAssignment, summarize } = await import('./domain/options-ledger.ts');
const { transitionOrder } = await import('./domain/order-state.ts');

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function repeat(fn, input) {
  const before = JSON.stringify(input);
  freeze(input);
  const first = fn(input);
  assert.deepEqual(fn(input), first);
  assert.equal(JSON.stringify(input), before, 'Rule mutated its explicit input');
  return first;
}
const option = freeze({
  model: 'BLACK_SCHOLES',
  right: 'CALL',
  spot: 100,
  strike: 100,
  timeYears: 1,
  rate: 0.05,
  dividendYield: 0,
  volatility: 0.2,
});
const price = repeat(priceOptionDomain, option);
assert.ok(Math.abs(price.price - 10.450583572185565) < 1e-10);
assert.ok(Math.abs(price.greeks.delta - 0.6368306511756191) < 1e-10);
const iv = repeat(impliedVolatilityDomain, {
  ...option,
  targetPrice: price.price,
  minVol: 0.001,
  maxVol: 2,
  tolerance: 1e-9,
  maxIterations: 100,
});
assert.equal(iv.converged, true);
assert.ok(Math.abs(iv.volatility - 0.2) < 1e-9);
const american = repeat(priceOptionDomain, { ...option, right: 'PUT', model: 'CRR', steps: 200 });
assert.equal(american.exerciseStyle, 'AMERICAN');
assert.ok(american.price > priceOptionDomain({ ...option, right: 'PUT' }).price);

const wheelInput = freeze({
  strategy: 'CC',
  symbol: 'TEST',
  currency: 'USD',
  position: { shares: '200', nominalCost: '11000', netPremium: '500', confirmed: true },
  candidates: [
    {
      id: 'cc',
      symbol: 'TEST',
      strategy: 'CC',
      currency: 'USD',
      contracts: 1,
      multiplier: 100,
      strike: '54',
      standardDeliverableVerified: true,
    },
  ],
  existingObligations: [],
  stockReservations: [],
  estimatedFees: '1',
  dataQuality: {
    fresh: true,
    reconciled: true,
    complete: true,
    asOf: '2026-12-09T00:00:00Z',
    checkedAt: '2026-12-09T00:01:00Z',
    maxAgeMs: 120000,
  },
  riskChecks: {
    willingToTakeAssignment: true,
    batchPolicyConfirmed: true,
    liquidity: 'PASS',
    eventRisk: 'PASS',
    concentration: 'PASS',
  },
});
const wheel = repeat(analyzeWheelDomain, wheelInput);
assert.equal(wheel.decision, 'ALLOW');
assert.equal(wheel.position.actualCostPerShare, '52.5');
const equalStrike = repeat(analyzeWheelDomain, {
  ...wheelInput,
  candidates: [{ ...wheelInput.candidates[0], strike: '52.5', expectedPremium: '9999' }],
});
assert.equal(equalStrike.decision, 'BLOCK');
const unknownWheel = repeat(analyzeWheelDomain, { ...wheelInput, existingObligations: null });
assert.equal(unknownWheel.decision, 'MANUAL_REVIEW');
assert.equal(unknownWheel.position.availableShares, null);

const ledger = freeze({
  version: 2,
  revision: 1,
  proposals: [],
  positions: {
    TEST: {
      symbol: 'TEST',
      shares: 200,
      nominalCostCents: 1100000,
      openingNetCents: 30000,
      asOf: '2026-12-06',
      note: '',
    },
  },
  trades: [
    {
      id: 'cc',
      symbol: 'TEST',
      strategy: 'CC',
      status: 'open',
      contracts: 1,
      grossCents: 20000,
      buybackCents: 0,
      feesCents: 0,
      date: '2026-12-06',
      note: '',
    },
  ],
});
const assignmentInput = freeze({
  tradeId: 'cc',
  strike: 54,
  stockFees: 0,
  multiplier: 100,
  assignedNominalCost: 5500,
  asOf: '2026-12-07',
});
const assignment = repeat((state) => previewAssignment(state, assignmentInput), ledger);
assert.equal(assignment.record.lossTransferredCents, 10000);
assert.equal(assignment.position.nominalCostCents, 560000);
assert.equal(assignment.netPremium, 500);
assert.equal(assignment.actualPerShare, 51);
const summary = repeat(summarize, ledger);
assert.equal(summary.rows[0].actualPerShare, 52.5);

const riskInput = freeze({
  currency: 'USD',
  cash: 200,
  positions: [
    { id: 'stock', symbol: 'TEST', assetClass: 'STOCK', signedQuantity: 100, price: 100 },
    {
      id: 'call',
      symbol: 'TEST',
      assetClass: 'OPTION',
      signedQuantity: -1,
      multiplier: 100,
      price: 2,
      underlyingSpot: 100,
      greeks: {
        delta: 0.6,
        gamma: 0.02,
        thetaPerDay: -0.01,
        vegaPerPercentagePoint: 0.1,
        rhoPerPercentagePoint: 0.02,
      },
    },
  ],
});
const risk = repeat(portfolioRiskDomain, riskInput);
assert.equal(risk.greeksByUnderlying.TEST.delta, 40);
assert.equal(risk.netMarketValue, 9800);
assert.equal(risk.equity, 10000);
const unknownRisk = repeat(portfolioRiskDomain, {
  ...riskInput,
  positions: [{ ...riskInput.positions[1], greeks: null, price: null }],
});
assert.equal(unknownRisk.netMarketValue, null);
assert.equal(unknownRisk.greeksByUnderlying.TEST.delta, null);

const states = [{ kind: 'READY' }];
function move(event) {
  const next = repeat(({ state, event }) => transitionOrder(state, event), {
    state: states.at(-1),
    event,
  });
  assert.notEqual(next, null);
  states.push(next);
}
assert.equal(transitionOrder(freeze(states[0]), freeze({ type: 'RESERVE' })), null);
move({ type: 'PREVIEW' });
move({ type: 'REVIEW', action: 'SUBMIT' });
move({ type: 'RESERVE' });
move({ type: 'SUBMISSION_UNCERTAIN' });
assert.equal(transitionOrder(freeze(states.at(-1)), freeze({ type: 'RESERVE' })), null);
move({
  type: 'OBSERVE',
  quantity: 2,
  receipt: {
    orderId: 'o1',
    snapshot: true,
    status: 'Filled',
    filledQuantity: 2,
    remainingQuantity: 0,
  },
});
assert.equal(states.at(-1).kind, 'FILLED');

// Stable JSON comparison is performed by the parent in independent timezone processes.
process.stdout.write(
  JSON.stringify({
    modules: files.length,
    price,
    iv,
    american,
    wheel,
    equalStrike,
    unknownWheel,
    assignment,
    summary,
    risk,
    unknownRisk,
    states,
  }),
);
