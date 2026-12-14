import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { analyzeWheel } from '../quant.js';

const now = Date.parse('2026-12-06T04:00:00.000Z');
const wheel = {
  currency: 'USD',
  existingObligations: [],
  stockReservations: [],
  candidates: [
    {
      id: 'new-call',
      symbol: 'AAPL',
      strategy: 'CC',
      currency: 'USD',
      contracts: 1,
      multiplier: 100,
      strike: '54',
      standardDeliverableVerified: true,
    },
  ],
  estimatedFees: '1',
  dataQuality: {
    fresh: true,
    reconciled: true,
    complete: true,
    asOf: '2026-12-06T03:59:00Z',
    maxAgeMs: 120000,
  },
  riskChecks: {
    willingToTakeAssignment: true,
    batchPolicyConfirmed: true,
    liquidity: 'PASS',
    eventRisk: 'PASS',
    concentration: 'PASS',
  },
};

async function assess(asOf, mode = 'PAPER', fresh = true, quality = {}, accountData = {}) {
  const tasks = createTradingTasks({
    now: () => now,
    createId: () => 'task-freshness',
    accounts: {
      snapshot: async () => ({
        id: 'snapshot-DU1',
        accountId: 'DU1',
        immutable: true,
        asOf,
        source: 'fixture',
        receivedAt: '2026-12-06T04:00:00.000Z',
        mode,
        data: {
          accountId: 'DU1',
          positions: [
            {
              instrumentId: 'stock-AAPL',
              symbol: 'AAPL',
              quantity: '200',
              assetClass: 'STK',
              currency: 'USD',
            },
          ],
          cash: [],
          orders: [],
          stockReservations: [],
          coverage: {
            positionsComplete: true,
            ordersComplete: true,
            accountAtomic: true,
            stockReservationsComplete: true,
          },
          ...accountData,
        },
      }),
    },
    ledger: {
      read: () => ({
        revision: 1,
        positions: [
          {
            symbol: 'AAPL',
            shares: '200',
            nominalCost: '11000',
            netPremium: '500',
            currency: 'USD',
            accountId: 'DU1',
            accountScopeConfirmed: true,
          },
        ],
      }),
    },
    calculations: { wheel: analyzeWheel },
  });
  return tasks.assess_position(
    {
      symbol: 'AAPL',
      accountId: 'DU1',
      snapshotId: 'snapshot-DU1',
      wheel: { ...wheel, dataQuality: { ...wheel.dataQuality, fresh, ...quality } },
    },
    { allowedScopes: ['broker', 'ledger', 'compute'] },
  );
}

test('missing, invalid, and future source timestamps remain unverified despite caller freshness assertions', async () => {
  for (const asOf of [null, '', 'not-a-timestamp', '2026-12-06T04:00:00.001Z']) {
    const result = await assess(asOf);
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.data.wheel.checks.data_fresh, 'UNKNOWN');
    assert.equal(result.data.wheel.decision, 'MANUAL_REVIEW');
    assert.ok(result.missing.some((item) => item.reason.includes('fresh')));
    assert.deepEqual(result.effects, []);
  }
});

test('synthetic source mode and caller-declared stale data never become verified broker freshness', async () => {
  for (const [mode, fresh] of [
    ['synthetic', true],
    ['PAPER', false],
  ]) {
    const result = await assess('2026-12-06T03:59:00.000Z', mode, fresh);
    assert.equal(result.data.wheel.checks.data_fresh, 'UNKNOWN');
    assert.equal(result.data.wheel.decision, 'MANUAL_REVIEW');
  }
});

test('valid contemporaneous UTC and offset source timestamps retain explicit verified scenario checks', async () => {
  for (const asOf of ['2026-12-06T04:00:00.000Z', '2026-12-06T11:59:00+08:00']) {
    const result = await assess(asOf);
    assert.equal(result.status, 'COMPLETE');
    assert.equal(result.data.wheel.checks.data_fresh, 'PASS');
    assert.equal(result.data.wheel.decision, 'ALLOW');
    assert.equal(result.submitted, false);
  }
});

test('fresh timestamps do not let an empty or incomplete account certify a ledger position', async () => {
  for (const data of [
    {
      positions: [],
      cash: [],
      orders: undefined,
      stockReservations: undefined,
      coverage: { positionsComplete: true },
    },
    { positions: [] },
    {
      positions: [
        {
          instrumentId: 'stock-AAPL',
          symbol: 'AAPL',
          quantity: '199',
          assetClass: 'STK',
          currency: 'USD',
        },
      ],
    },
    {
      coverage: {
        positionsComplete: true,
        ordersComplete: false,
        accountAtomic: true,
        stockReservationsComplete: true,
      },
    },
  ]) {
    const result = await assess('2026-12-06T04:00:00.000Z', 'PAPER', true, {}, data);
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.data.wheel.checks.data_fresh, 'PASS');
    assert.equal(result.data.wheel.decision, 'MANUAL_REVIEW');
    assert.ok(result.missing.some((item) => item.field === 'wheel.collateral'));
    assert.equal(result.submitted, false);
  }
});
test('old account observation overrides a caller supplied recent timestamp and cannot bypass TTL', async () => {
  const result = await assess('2026-12-01T00:00:00Z', 'PAPER', true, {
    asOf: '2026-12-06T03:59:00Z',
  });
  assert.equal(result.status, 'BLOCKED');
  assert.equal(result.data.wheel.checks.data_fresh, 'FAIL');
  assert.equal(result.data.wheel.freshness.asOf, '2026-12-01T00:00:00Z');
  assert.equal(result.data.wheel.freshness.checkedAt, '2026-12-06T04:00:00.000Z');
  assert.deepEqual(result.effects, []);
});

test('invalid snapshot timestamps never become a fresh result, a wire source date or a thrown fallback', async () => {
  for (const invalid of [
    '2026-12-06',
    '2026-02-30T01:00:00Z',
    '2026-12-06T03:59:00',
    '2026-12-06T03:59:00+24:00',
  ]) {
    const task = await assess(invalid);
    assert.equal(task.status, 'PARTIAL');
    assert.equal(task.data.wheel.decision, 'MANUAL_REVIEW');
    assert.equal(task.data.wheel.checks.data_fresh, 'UNKNOWN');
    assert.equal(task.sources.find((source) => source.label === 'account:DU1').asOf, null);
    assert.equal(task.submitted, false);
  }
});
