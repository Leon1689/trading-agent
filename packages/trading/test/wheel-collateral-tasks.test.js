import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import { instant, snapshotData, userEvidence } from './wheel-collateral-fixture.js';

function fixture() {
  const snapshot = { ...snapshotData(), id: 'collateral-view', revision: 1 };
  const task = createTradingTasks({
    now: () => Date.parse(instant),
    createId: () => 'synthetic-assessment',
    accounts: { snapshot: async () => snapshot },
    calculations: { wheel: analyzeWheel },
    ledger: {
      read: () => ({
        revision: 4,
        positions: [
          {
            symbol: 'TEST',
            shares: '240',
            nominalCost: '12000',
            netPremium: '100',
            currency: 'USD',
            accountId: 'DU1',
            accountScopeConfirmed: true,
          },
        ],
      }),
    },
  });
  const scopes = { allowedScopes: ['compute', 'broker', 'ledger', 'portfolio'] };
  const brief = () =>
    task.prepare_portfolio_brief(
      {
        accountIds: ['DU1'],
        includeWheel: true,
        includeNews: false,
        snapshots: { DU1: snapshot.id },
      },
      scopes,
    );
  const assess = (wheel) =>
    task.assess_position(
      { accountId: 'DU1', symbol: 'TEST', snapshotId: snapshot.id, wheel },
      scopes,
    );
  return { snapshot, brief, assess };
}
test('W03/W04 fixed holdings include the open remainder and account-wide puts, with unknown states kept separate', async () => {
  const { snapshot, brief } = fixture();
  const result = await brief();
  const row = result.data.wheel[0].holdings[0];
  assert.equal(row.availableShares, '100');
  assert.equal(row.coveredShares, '100');
  assert.deepEqual(row.collateral, {
    sharesIssue: null,
    cashIssue: null,
    putDemand: '4000',
    grossForPuts: '9601',
    settledAvailable: '6601',
  });
  assert.equal(result.submitted, false);
  assert.doesNotMatch(JSON.stringify(result.data.wheel), /call-client|999999|approval|digest/);
  delete snapshot.data.cash[0].otherReserved;
  const partial = await brief();
  assert.equal(partial.status, 'PARTIAL');
  assert.ok(partial.missing.some((item) => item.field === 'wheel:DU1:TEST:collateral'));
  const incomplete = partial.data.wheel[0].holdings[0];
  assert.equal(incomplete.availableShares, '100');
  assert.equal(incomplete.collateral.cashIssue, 'CASH');
  assert.equal(incomplete.collateral.grossForPuts, null);
  delete snapshot.data.positions[1].deliverableShares;
  const unproven = (await brief()).data.wheel[0].holdings[0];
  assert.equal(unproven.availableShares, null);
  assert.equal(unproven.collateral.sharesIssue, 'DELIVERABLE');
});
test('account assessment cannot certify synthetic data or override an existing broker hold via user-supplied booleans', async () => {
  const { assess } = fixture();
  const input = userEvidence();
  delete input.strategy;
  delete input.symbol;
  delete input.candidates[0].expectedPremium;
  for (const key of ['liquidity', 'eventRisk', 'concentration']) input.riskChecks[key] = 'PASS';
  const verified = await assess(input);
  assert.equal(
    verified.missing.some((x) => x.field === 'wheel.collateral'),
    false,
  );
  assert.notEqual(verified.data.wheel.decision, 'ALLOW');
  for (const key of ['existingObligations', 'stockReservations']) {
    const result = await assess({ ...input, [key]: [] });
    assert.ok(result.missing.some((x) => x.field === 'wheel.collateral'));
    assert.notEqual(result.data.wheel.decision, 'ALLOW');
    assert.equal(result.submitted, false);
    assert.deepEqual(result.effects, []);
  }
});
