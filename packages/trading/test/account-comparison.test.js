import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { AccountComparisonReportSchema } from '../../contracts/src/account-comparison.ts';
import { comparisonFixture, now, then } from './account-comparison-fixture.js';
const scopes = ['portfolio', 'broker', 'compute'];
async function run(edit = () => {}, allowedScopes = scopes) {
  const fixture = comparisonFixture();
  edit(fixture);
  const calls = [];
  const tasks = createTradingTasks({
    now: () => Date.parse(now) + 60000,
    createId: () => 'comparison-1',
    accounts: {
      snapshot: async (id, key) => {
        calls.push([id, key]);
        return fixture.values[key];
      },
    },
  });
  const result = await tasks.prepare_portfolio_brief(fixture.input, { allowedScopes });
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  return { calls, result, report: result.data?.comparison };
}
test('fixed account comparison nets one security across two brokers with separate account and FX evidence', async () => {
  const { calls, result, report } = await run();
  assert.equal(result.status, 'COMPLETE', JSON.stringify(result.missing));
  assert.equal(calls.length, 4);
  assert.ok(calls.every(([id, key]) => key.startsWith(id + '-')));
  assert.deepEqual(report.current.totals, { cash: '7.6', positions: '374', assets: '381.6' });
  assert.deepEqual(report.previous.totals, { cash: '10.5', positions: '340', assets: '350.5' });
  assert.deepEqual(report.current.assets, [
    {
      assetId: 'GLOBAL-A',
      assetClass: 'STOCK',
      quantity: '3.1',
      converted: '374',
      accounts: ['DU1', 'DU2'],
      symbols: ['ALPHA', 'BETA'],
    },
  ]);
  assert.deepEqual(
    report.current.accounts.map((row) => [
      row.source,
      row.cash[0].amount,
      row.positions[0].authority,
      row.positions[0].marketValue,
    ]),
    [
      ['Synthetic Broker A', '10', 'SNAPSHOT', '110'],
      ['Synthetic Broker B', '-2', 'DECLARED', '220'],
    ],
  );
  assert.equal(report.complete, true);
  assert.equal(report.tradingAuthority, false);
  assert.equal(result.data.crossCurrencyTotal, null);
  assert.equal(report.includesCashFlows, true);
  assert.deepEqual(report.change, {
    kind: 'DAY',
    amounts: { cash: '-2.9', positions: '34', assets: '31.1' },
    assets: [
      { assetId: 'GLOBAL-A', converted: '54' },
      { assetId: 'CLOSED', converted: '-20' },
    ],
  });
  assert.equal(result.sources.filter((item) => item.label.startsWith('FX')).length, 2);
});
test('day compares matching wall clocks across DST and labels nonmatching times as intervals', async () => {
  const { report } = await run(({ settings }) => {
    settings.timeZone = 'UTC';
    settings.fx[0].asOf = '2026-03-09T04:00:00+08:00';
  });
  assert.equal(report.change.kind, 'INTERVAL');
  assert.equal(report.change.amounts.assets, '31.1');
  const reverse = await run(({ input, settings }) => {
    [input.snapshots, settings.previousSnapshots] = [settings.previousSnapshots, input.snapshots];
  });
  assert.equal(reverse.report.change, null);
  assert.ok(reverse.report.issues.includes('HISTORY'));
});
test('20-place conversion preserves the last unit, short quantity, debt and distinct assets sharing a ticker', async () => {
  const { report } = await run(({ second, settings }) => {
    second.data.positions[0].symbol = 'ALPHA';
    settings.identities[0].assetId = 'DIFFERENT';
    second.data.positions[0].quantity = '-0.00000001';
    second.data.positions[0].marketValue = '-0.00000001';
    second.data.cash[0].cash = '0';
    settings.fx[0].rate = '0.000000000001';
    settings.fx.pop();
    delete settings.previousSnapshots;
  });
  assert.equal(report.current.assets.length, 2);
  assert.equal(report.current.assets[1].quantity, '-0.00000001');
  assert.equal(report.current.assets[1].converted, '-0.00000000000000000001');
  assert.equal(report.current.totals.assets, '119.99999999999999999999');
  assert.equal(report.previous, null);
  assert.equal(report.change, null);
});
test('comparison requires independent scopes, both full snapshot maps and unique IDs before any read', async () => {
  for (const scope of scopes) {
    const { calls, result } = await run(
      undefined,
      scopes.filter((item) => scope !== item),
    );
    assert.equal(result.status, 'BLOCKED');
    assert.deepEqual(calls, []);
  }
  for (const edit of [
    ({ input }) => delete input.snapshots,
    ({ input }) => input.accountIds.push('DU2'),
    ({ settings }) => delete settings.previousSnapshots.DU1,
    ({ settings }) => (settings.previousSnapshots.DU1 = 'DU2-current'),
    ({ settings }) => (settings.previousSnapshots.DU3 = 'extra'),
    ({ settings }) => (settings.identities[0].accountId = 'other'),
    ({ settings }) => settings.identities.push({ ...settings.identities[0] }),
    ({ settings }) => (settings.timeZone = 'local-unset'),
    ({ settings }) => (settings.fx[0].rate = '0'),
    ({ settings }) => (settings.fx[0].rate = '1e-1'),
    ({ settings }) => (settings.fx[0].rate = '1.0000000000001'),
    ({ settings }) => (settings.fx[0].to = 'GBP'),
    ({ settings }) => (settings.fx[0].from = 'USD'),
    ({ settings }) => (settings.fx[0].asOf = '2026-03-08T20:00:00.0001Z'),
    ({ settings }) => (settings.fx[0].asOf = '2026-03-08T20:00:00'),
    ({ settings }) => settings.fx.push({ ...settings.fx[0], asOf: '2026-03-09T04:00:00+08:00' }),
    ({ settings }) => (settings.tradingAuthority = true),
  ]) {
    const { result, calls } = await run(edit);
    assert.equal(result.status, 'BLOCKED', String(edit));
    assert.deepEqual(calls, []);
  }
});
test('incomplete evidence disables consolidation without substituting available balances, ticker or stale quotes', async () => {
  for (const [issue, edit] of [
    ['COVERAGE', ({ first }) => delete first.data.coverage.cashComplete],
    ['COVERAGE', ({ first }) => (first.data.coverage.accountAtomic = false)],
    [
      'DUPLICATE_CUSTODY',
      ({ first, second }) => (second.data.custodyAccountId = first.data.custodyAccountId),
    ],
    ['TIME', ({ second }) => (second.data.cash[0].asOf = then)],
    ['TIME', ({ second }) => (second.data.positions[0].valuedAt = then)],
    ['TIME', ({ second }) => (second.receivedAt = '2026-03-08T21:00:00Z')],
    ['TIME', ({ second }) => (second.receivedAt = then)],
    ['CASH', ({ second }) => delete second.data.cash[0].cash],
    ['POSITION', ({ first }) => (first.data.positions[0].marketValue = null)],
    ['POSITION', ({ first }) => (first.data.positions[0].quantity = '0.000000001')],
    ['IDENTITY', ({ settings }) => (settings.identities = [])],
    [
      'IDENTITY',
      ({ second }) =>
        (second.data.positions[0].securityIdentity = {
          instrumentId: 'remote-9',
          assetId: 'GLOBAL-A',
          source: 'Override',
          asOf: then,
        }),
    ],
    [
      'CONFLICT',
      ({ second }) =>
        (second.data.positions[0].securityIdentity = {
          instrumentId: 'remote-9',
          assetId: 'B',
          source: 'Override',
          asOf: now,
        }),
    ],
    ['CONFLICT', ({ second }) => (second.data.positions[0].assetClass = 'ETF')],
    ['FX', ({ settings }) => settings.fx.shift()],
    ['FX', ({ settings }) => (settings.fx[0].asOf = '2026-03-08T19:59:59Z')],
    [
      'AMBIGUOUS_ASSET',
      ({ second, settings }) => {
        second.data.positions.push({ ...second.data.positions[0], instrumentId: 'copy' });
        settings.identities.push({ ...settings.identities[0], instrumentId: 'copy' });
      },
    ],
  ]) {
    const { result, report } = await run(edit);
    assert.equal(result.status, 'PARTIAL', issue + JSON.stringify(result.missing));
    assert.ok(report.current.issues.includes(issue), issue);
    assert.equal(report.current.accounts.length, 2);
    assert.equal(report.current.totals, null);
    assert.deepEqual(report.current.assets, []);
    assert.equal(report.change, null);
    if (issue !== 'FX') assert.equal(result.data.currencies[0].netAssetValue, null, issue);
  }
});
test('reuse of old cash row, changing custody or source, stale aliases and extra inputs cannot create changes', async () => {
  for (const edit of [
    ({ old }) => old.data.cash.push({ ...old.data.cash[0] }),
    ({ old }) => (old.source = 'different broker'),
    ({ old }) => (old.data.custodyAccountId = 'another'),
    ({ old }) => (old.data.positions[0].symbol = 'OTHER'),
    ({ old }) => (old.environment = 'PAPER'),
    ({ old }) =>
      (old.data.positions[0].securityIdentity = {
        assetId: 'B',
        instrumentId: 'remote-9',
        source: 'old',
        asOf: then,
      }),
    ({ settings }) => settings.fx.push({ ...settings.fx[0], from: 'HKD' }),
    ({ settings }) => settings.identities.push({ ...settings.identities[0], instrumentId: 'typo' }),
  ]) {
    const { report } = await run(edit);
    assert.equal(report.current.totals.assets, '381.6');
    assert.equal(report.complete, false);
    assert.equal(report.change, null);
  }
});
test('option aliases require identical dates, deliverable terms, currency, strike and direction', async () => {
  const makeOptions = ({ first, second, settings }) => {
    delete settings.previousSnapshots;
    settings.fx.pop();
    for (const row of [first, second]) {
      row.data.cash[0].currency = 'USD';
      Object.assign(row.data.positions[0], {
        currency: 'USD',
        assetClass: 'OPT',
        strike: '20',
        right: 'C',
        expiration: '20261218',
        underlyingSymbol: 'U',
        multiplier: 100,
        standardDeliverableVerified: true,
        deliverableShares: 100,
      });
    }
  };
  assert.equal((await run(makeOptions)).report.current.assets[0].quantity, '3.1');
  for (const patch of [
    { right: 'P' },
    { multiplier: 10 },
    { expiration: '20260230' },
    { adjusted: true },
    { standardDeliverableVerified: false },
    { deliverableShares: 90 },
    { strike: '21' },
    { underlyingSymbol: 'V' },
  ]) {
    const { report } = await run((f) => {
      makeOptions(f);
      Object.assign(f.second.data.positions[0], patch);
    });
    assert.equal(report.current.totals, null);
  }
});
test('historical comparison rejects mismatched fixed records without exposing unrelated private data', async () => {
  for (const edit of [
    ({ old }) => (old.data.positions[0].accountId = 'DU_PRIVATE'),
    ({ old }) => (old.id = 'OTHER'),
    ({ old }) => (old.data.accountId = 'DU_PRIVATE'),
    ({ old }) => (old.immutable = false),
  ]) {
    const { result } = await run(edit);
    assert.notEqual(result.status, 'COMPLETE');
    assert.equal(result.data?.comparison?.change ?? null, null);
    assert.doesNotMatch(JSON.stringify(result), /DU_PRIVATE/);
  }
});
test('validated task output independently checks amounts, FX evidence, custody attribution and period differences', async () => {
  const { report } = await run();
  for (const mutate of [
    (view) => (view.fx[0].rate = '2'),
    (view) => (view.current.accounts[0].positions[0].quantity = '5'),
    (view) => (view.current.accounts[0].cash[0].amount = '11'),
    (view) => (view.current.totals.assets = '0'),
    (view) => (view.current.totals.cash = 'oops'),
    (view) => (view.previous.accounts[0].source = 'other'),
    (view) => (view.current.assets[0].accounts = ['DU2', 'DU2']),
    (view) => (view.change.amounts.assets = '30'),
    (view) => view.change.assets.pop(),
    (view) => (view.change.kind = 'INTERVAL'),
    (view) => (view.current.assets[0].assetClass = 'ETF'),
    (view) => (view.current.assets[0].symbols = ['FAKE']),
    (view) => (view.tradingAuthority = true),
  ]) {
    const copy = structuredClone(report);
    mutate(copy);
    assert.equal(AccountComparisonReportSchema.safeParse(copy).success, false, String(mutate));
  }
});
