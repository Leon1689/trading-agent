import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessSnapshotConsolidation } from '../../domain/src/snapshot-consolidation.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { TaskSnapshotSchema } from '../../contracts/src/task-runtime.ts';
const instant = '2026-12-07T12:00:00Z';
const snapshot = (accountId, patch = {}) => ({
  id: `snapshot-${accountId}`,
  accountId,
  source: 'fixture-broker',
  mode: 'synthetic',
  environment: 'PAPER',
  asOf: instant,
  receivedAt: instant,
  immutable: true,
  missing: [],
  data: {
    accountId,
    positions: [
      {
        instrumentId: '1',
        symbol: 'TEST',
        currency: 'USD',
        quantity: '1',
        marketValue: '0.10',
        assetClass: 'STK',
      },
    ],
    cash: [{ currency: 'USD', cash: '0.20' }],
    coverage: { positionsComplete: true },
  },
  ...patch,
});
function run(snapshots, input = {}) {
  const calls = [];
  const tasks = createTradingTasks({
    now: () => Date.parse(instant),
    createId: () => 'task-1',
    accounts: {
      snapshot: async (id, snapshotId) => {
        calls.push([id, snapshotId]);
        return snapshots[id];
      },
    },
  });
  return tasks
    .prepare_portfolio_brief(
      { accountIds: Object.keys(snapshots), includeNews: false, ...input },
      { allowedScopes: ['broker', 'portfolio'] },
    )
    .then((result) => ({ result, calls }));
}

test('same-instant fixed snapshots retain broker/account detail and exact decimal sums; duplicate selections count once', async () => {
  const first = snapshot('DU1');
  const second = snapshot('DU2', {
    source: 'other-fixture-broker',
    asOf: '2026-12-07T20:00:00+08:00',
  });
  const { result, calls } = await run(
    { DU1: first, DU2: second },
    { accountIds: ['DU1', 'DU1', 'DU2'], snapshots: { DU1: first.id, DU2: second.id } },
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(calls.length, 2);
  assert.equal(result.data.currencies[0].netAssetValue, '0.6');
  assert.equal(result.data.accounts.length, 2);
  assert.equal(result.data.accounts[1].source, 'other-fixture-broker');
  assert.equal(result.data.consolidation.mode, 'synthetic');
  assert.equal(result.data.consolidation.environment, 'PAPER');
  assert.equal(result.data.consolidation.commonAsOf, '2026-12-07T12:00:00.000Z');
  assert.equal(result.data.crossCurrencyTotal, null);
  assert.deepEqual(result.effects, []);
});

test('time, simulation, environment and source gaps suppress sums but preserve all account facts', async () => {
  for (const [patch, reason] of [
    [{ asOf: '2026-12-07T12:01:00Z' }, 'MISALIGNED_SNAPSHOT_TIMES'],
    [{ mode: 'live' }, 'MIXED_SOURCE_MODES'],
    [{ environment: 'LIVE' }, 'MIXED_ENVIRONMENTS'],
    [{ environment: undefined }, 'UNKNOWN_ENVIRONMENT'],
    [{ source: null }, 'UNKNOWN_SOURCE'],
    [{ missing: ['cash_pending'] }, 'INCOMPLETE_SOURCE'],
  ]) {
    const { result } = await run({ DU1: snapshot('DU1'), DU2: snapshot('DU2', patch) });
    assert.equal(result.status, 'PARTIAL', reason);
    assert.equal(result.data.accounts.length, 2);
    assert.equal(result.data.currencies[0].netAssetValue, null, reason);
    assert.ok(result.data.consolidation.reasons.includes(reason), reason);
  }
});

test('cross-currency sums stay separate and duplicate contract/cash rows cannot inflate totals', async () => {
  const second = snapshot('DU2');
  second.data.positions[0].currency = 'EUR';
  second.data.cash[0].currency = 'EUR';
  const { result } = await run({ DU1: snapshot('DU1'), DU2: second });
  assert.deepEqual(
    result.data.currencies.map((row) => [row.currency, row.netAssetValue]),
    [
      ['USD', '0.3'],
      ['EUR', '0.3'],
    ],
  );
  assert.equal(result.data.crossCurrencyTotal, null);
  for (const key of ['cash', 'positions']) {
    const bad = snapshot('DU1');
    bad.data[key].push({ ...bad.data[key][0] });
    const blocked = (await run({ DU1: bad })).result;
    assert.equal(blocked.status, 'BLOCKED');
    assert.equal(blocked.data, null);
    assert.ok(
      blocked.missing.some(
        (item) => item.field === (key === 'cash' ? 'DUPLICATE_CASH' : 'DUPLICATE_POSITION'),
      ),
    );
  }
});

test('reusing one snapshot across account identities is incompatible and raw live mode is not PAPER authority', () => {
  const first = snapshot('DU1');
  const result = assessSnapshotConsolidation([first, snapshot('DU2', { id: first.id })]);
  assert.ok(result.reasons.includes('REUSED_SNAPSHOT_ID'));
  const raw = assessSnapshotConsolidation([
    snapshot('DU1', { mode: 'live', environment: undefined }),
    snapshot('DU2', { mode: 'live', environment: undefined }),
  ]);
  assert.equal(raw.environment, 'UNKNOWN');
  assert.equal(raw.compatible, false);
  assert.equal(TaskSnapshotSchema.parse(first).environment, 'PAPER');
  assert.throws(() => TaskSnapshotSchema.parse({ ...first, environment: 'TRUST_ME' }));
});

test('explicit unknown or conflicting execution environment is never replaced by a legacy mode label', () => {
  for (const environment of ['UNKNOWN', 'LIVE']) {
    const result = assessSnapshotConsolidation([snapshot('DU1', { mode: 'PAPER', environment })]);
    assert.equal(result.compatible, false);
    assert.equal(result.environment, environment);
    assert.ok(result.reasons.includes('ENVIRONMENT_CONFLICT'));
  }
});
