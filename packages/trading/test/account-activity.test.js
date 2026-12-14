import { webullFixture, webullAccount } from './webull-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountActivity,
  accountPolicy,
  readAccountActivity,
} from '../../application/src/account-activity.ts';
import {
  AccountActivitySchema,
  ActivityInputSchema,
} from '../../contracts/src/account-activity.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import {
  syntheticActivity,
  readActivity,
  accountActivityFixture,
  observedTime,
} from './account-activity-fixture.js';
import { moomooFixture, moomooAccount } from './moomoo-fixture.js';
const policy = { executionPolicy: 'IBKR_PAPER_CONFIGURED', configuredIBKR: true };
const project = (snapshot, change = {}) =>
  accountActivity(snapshot, readActivity, { ...policy, ...change }, observedTime);
test('account selection, gateway scope, synthetic source and execution configuration remain independent', () => {
  const s = syntheticActivity();
  const a = project(s);
  assert.equal(a.environment, 'PAPER');
  assert.equal(a.accessMode, 'READ_ONLY');
  assert.equal(a.tradingAuthority, false);
  assert.equal(a.liveWritesAllowed, false);
  assert.equal(project(s, { executionPolicy: 'READ_ONLY' }).environment, 'PAPER');
  s.data.brokerSession.isPaper = false;
  assert.equal(project(s).environment, 'LIVE');
  assert.equal(project(s).liveWritesAllowed, false);
  const other = project(s, { configuredIBKR: false });
  assert.equal(other.environment, 'UNKNOWN');
  assert.equal(other.coverage.orders, 'LIMITED');
  assert.equal(other.executionPolicy, 'READ_ONLY');
  const unknown = project({ ...s, mode: 'synthetic', environment: 'PAPER' });
  assert.equal(unknown.environment, 'UNKNOWN');
  assert.equal(unknown.session, null);
  assert.equal(
    project({ ...s, mode: 'synthetic', environment: 'LOCAL_SIM' }).environment,
    'LOCAL_SIM',
  );
  const config = {
    execution: { mode: 'IBKR_PAPER', ibkr: { accountIds: ['DU1'] } },
    providers: { mode: 'live', ibkr: { accountIds: ['DU1', 'DU2'] } },
  };
  assert.equal(accountPolicy(config, 'DU1', 'live').executionPolicy, 'IBKR_PAPER_CONFIGURED');
  assert.equal(accountPolicy(config, 'DU2', 'live').executionPolicy, 'READ_ONLY');
  assert.equal(accountPolicy(config, 'DU1', 'synthetic').executionPolicy, 'READ_ONLY');
  assert.equal(
    accountPolicy({ ...config, execution: { mode: 'LOCAL_PAPER' } }, 'DU1', 'live').executionPolicy,
    'LOCAL_SIM_SEPARATE',
  );
});
test('DU prefix and mode never prove a session, all aliases including nested financial metrics must match', () => {
  for (const patch of [
    { selected: false },
    { listed: false },
    { isPaper: 'true' },
    { observedAt: '2026-03-08T20:30:01Z' },
    { selected: false, isPaper: null },
    { source: 'guess' },
  ]) {
    const s = syntheticActivity({ environment: 'PAPER' });
    Object.assign(s.data.brokerSession, patch);
    assert.equal(project(s).environment, 'UNKNOWN', JSON.stringify(patch));
  }
  const none = syntheticActivity({ environment: 'LIVE' });
  delete none.data.brokerSession;
  assert.equal(project(none).environment, 'UNKNOWN');
  for (const mutate of [
    (d) => (d.brokerSession.accountId = 'DU2'),
    (d) => (d.summary.availablefunds.acct = 'DU2'),
    (d) => (d.summary.accountcode = { value: 'DU2' }),
    (d) => (d.executions = [{ account_id: 'DU2' }]),
    (d) => (d.orders = [{ accountId: 'DU1', acct: 'DU2' }]),
  ]) {
    const s = syntheticActivity();
    mutate(s.data);
    assert.throws(() => project(s), { code: 'ACCOUNT_MISMATCH' });
  }
});
test('reported absence, incomplete activity, unknown denominations and null source values are not zero or available cash', () => {
  const s = syntheticActivity();
  s.data.summary.availablefunds.isNull = true;
  s.data.summary.availablefunds.amount = '0';
  delete s.data.summary.buyingpower.currency;
  s.data.orders = [{ orderId: 'bad-unbound' }, null];
  s.data.executions = null;
  const a = project(s);
  assert.deepEqual(
    a.funds.map((x) => x.value),
    [null, null],
  );
  assert.equal(a.cash[0].availableCash, null);
  assert.equal(a.coverage.orders, 'LIMITED');
  assert.equal(a.coverage.executions, 'UNAVAILABLE');
  assert.equal(a.orders.length, 0);
  assert(a.warnings.includes('orders_rows_excluded'));
  assert.equal(a.coverage.positions, 'REPORTED_COMPLETE');
  assert.equal(a.positions.length, 0);
  assert.equal(a.coverage.atomic, false);
  const b = project(syntheticActivity());
  assert.equal(b.funds[0].value, '503.24');
  assert.equal(b.funds[1].value, '520.88');
  assert.equal(b.cash[0].cash, '25.15');
});
test('only matching selected revision and exact read scopes reach the account port, aborted observations are discarded', async () => {
  const s = syntheticActivity();
  let called = 0;
  const scope = { actor: 'human', allowedScopes: readActivity.allowedScopes };
  const ports = {
    now: () => observedTime,
    policy: () => policy,
    snapshot: async () => {
      called++;
      return s;
    },
  };
  for (const bad of [
    { actor: 'human' },
    { allowedScopes: ['broker'] },
    { allowedScopes: ['broker', 'portfolio', 'files'] },
    { selectionRevision: 0 },
    { submit: true },
  ])
    assert.equal(ActivityInputSchema.safeParse({ ...readActivity, ...bad }).success, false);
  await assert.rejects(readAccountActivity(readActivity, ports, { ...scope, actor: 'model' }), {
    code: 'SCOPE_DENIED',
  });
  await assert.rejects(
    readAccountActivity(readActivity, ports, { ...scope, allowedScopes: ['portfolio'] }),
    { code: 'SCOPE_DENIED' },
  );
  assert.equal(called, 0);
  const c = new AbortController();
  await assert.rejects(
    readAccountActivity(
      readActivity,
      {
        ...ports,
        snapshot: async () => {
          c.abort();
          return s;
        },
      },
      { ...scope, signal: c.signal },
    ),
    { name: 'AbortError' },
  );
  await assert.rejects(
    readAccountActivity({ ...readActivity, snapshotId: 'other' }, ports, scope),
    { code: 'ACCOUNT_MISMATCH' },
  );
});
test('activity response contract rejects forged environment, authorities, completeness and duplicate funds', () => {
  const a = project(syntheticActivity());
  for (const patch of [
    { environment: 'LIVE' },
    { accountId: 'DU2' },
    { mode: 'synthetic' },
    { source: 'moomoo' },
    { accessMode: 'EXECUTE' },
    { tradingAuthority: true },
    { liveWritesAllowed: true },
    { coverage: { ...a.coverage, orders: 'REPORTED_COMPLETE' } },
    { funds: [a.funds[0], a.funds[0]] },
    { session: { ...a.session, selected: false } },
    { unsafe: 'full account data' },
  ])
    assert.equal(
      AccountActivitySchema.safeParse({ ...a, ...patch }).success,
      false,
      JSON.stringify(patch),
    );
});
test('GET-only IBKR adapter keeps unrounded wire amounts, one selected session, attributed order fills and a minimal response', async () => {
  const f = accountActivityFixture();
  const raw = await f.provider.request('broker.snapshot', { accountId: 'DU1' });
  const a = accountActivity(
    { ...raw, accountId: 'DU1', id: 'test-snap', revision: 1, immutable: true },
    readActivity,
    policy,
    Date.now(),
  );
  assert.equal(a.environment, 'PAPER');
  assert.equal(a.session.selected, true);
  assert.equal(a.funds[0].value, '12345678901234567.89');
  assert.equal(a.funds[0].asOf, new Date(1772914200000).toISOString());
  assert.equal(a.funds[1].value, '902.10');
  assert.equal(a.positions[0].marketValue, '103.00');
  assert.equal(a.cash.length, 2);
  assert.equal(a.cash[0].asOf, a.funds[0].asOf);
  assert.equal(a.orders.length, 1);
  assert.equal(a.orders[0].filled, '2');
  assert.equal(a.orders[0].remaining, '3');
  assert.equal(a.orders[0].asOf, new Date(1772914000000).toISOString());
  assert.equal(a.executions[0].commission, '0.11');
  assert.equal(a.executions[0].asOf, new Date(1772913900000).toISOString());
  assert.doesNotMatch(JSON.stringify(a), /DUX|unbound-|private |sessionId|not-an-output|raw/);
  assert(f.calls.every((x) => x.method === 'GET'));
  assert(
    f.calls.findIndex((x) => x.path === '/iserver/accounts') <
      f.calls.findIndex((x) => x.path === '/iserver/account/orders'),
  );
  for (const change of [
    { source: 'webull' },
    { environment: 'LIVE' },
    { data: { ...raw.data, brokerSession: null } },
  ])
    assert.equal(
      matchesProviderResponse('broker.snapshot', { accountId: 'DU1' }, { ...raw, ...change }),
      false,
    );
});
test('nonselected, unavailable or ambiguous IBKR session does not promote a DU account to paper or suppress other data', async () => {
  await Promise.all(
    [
      { selected: 'DU2' },
      { unavailable: true },
      { accounts: ['DU1', 'DU1'] },
      { paper: 'true' },
      { selected: 'other' },
    ].map(async (patch) => {
      const f = accountActivityFixture();
      Object.assign(f.state, patch);
      const raw = await f.provider.request('broker.snapshot', { accountId: 'DU1' });
      assert.equal(raw.environment, 'UNKNOWN', JSON.stringify(patch));
      assert.equal(raw.data.positions.length, 1);
      assert.equal(raw.data.brokerSession?.isPaper ?? null, null);
    }),
  );
});
test('moomoo keeps aggregate available funds separate from each native currency and never guesses the account environment', async () => {
  const f = moomooFixture();
  f.state.funds.power = '120000';
  const raw = await f.provider.request('broker.snapshot', { accountId: moomooAccount });
  const a = accountActivity(
    { ...raw, accountId: moomooAccount, id: 'snapshot', revision: 1, immutable: true },
    { ...readActivity, accountId: moomooAccount },
    { configuredIBKR: false, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  assert.deepEqual(
    a.funds.map((r) => r.value),
    ['99999', '120000'],
  );
  assert.equal(a.cash.find((r) => r.currency === 'USD').cash, '500.00');
  assert.equal(a.environment, 'UNKNOWN');
  assert.equal(a.coverage.orders, 'UNAVAILABLE');
  assert.equal(a.coverage.executions, 'UNAVAILABLE');
});

test('Webull shows buying power in the original currency while absent balances, times and session remain unknown', async () => {
  const f = webullFixture();
  const raw = await f.provider.request('broker.snapshot', { accountId: webullAccount });
  const a = accountActivity(
    { ...raw, accountId: webullAccount, id: 'snapshot', revision: 1, immutable: true },
    { ...readActivity, accountId: webullAccount },
    { configuredIBKR: false, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  assert.equal(a.cash[0].cash, '1050');
  assert.equal(a.cash[0].buyingPower, '99999');
  assert.equal(a.cash[0].availableCash, null);
  assert.equal(a.funds.length, 0);
  assert.equal(a.cash[1].settledCash, null);
  assert.equal(a.environment, 'UNKNOWN');
  assert.equal(a.session, null);
  assert.equal(a.coverage.orders, 'UNAVAILABLE');
  assert.equal(a.positions[0].marketValue, null);
});

test('fixed IBKR snapshots with conflicting environment or session evidence stay unknown', () => {
  for (const [environment, isPaper, missing = []] of [
    ['LIVE', true],
    ['PAPER', false],
    ['UNKNOWN', true],
    ['LOCAL_SIM', false],
    ['PAPER', true, ['ibkr_session_unverified']],
    ['PAPER', true, ['ibkr_session_account_not_selected']],
    ['LIVE', false, ['ibkr_session_unavailable:AUTH_REQUIRED']],
  ]) {
    const s = syntheticActivity({ environment, missing });
    s.data.brokerSession.isPaper = isPaper;
    const view = accountActivity(s, { ...readActivity, snapshotId: s.id }, policy, observedTime);
    assert.equal(view.readKind, 'FIXED_SNAPSHOT');
    assert.equal(view.environment, 'UNKNOWN');
    assert.equal(view.session, null);
    assert(view.warnings.includes('ibkr_session_unverified'));
    assert.equal(view.funds[0].value, '503.24');
    assert.equal(s.environment, environment);
    assert.equal(s.data.brokerSession.isPaper, isPaper);
  }
});
