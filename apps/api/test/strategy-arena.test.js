import {
  historyScopes,
  settlementFixture,
  localHistoryFixture,
} from '../../../packages/trading/test/strategy-history-fixture.js';
import {
  observedFixture,
  flowAdjustedFixture,
} from '../../../packages/trading/test/strategy-record-fixture.js';
import test from 'node:test';
import { ArenaDetailResultSchema } from '../../../packages/contracts/src/strategy-arena.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  seedArena,
  arenaAccess,
  arenaRange,
} from '../../../packages/trading/test/arena-fixture.js';
const query = {
  allowedScopes: arenaAccess,
  range: arenaRange,
  sort: 'RETURN',
  filter: 'ALL',
  returnFilter: 'ALL',
  limit: 5,
  offset: 0,
};
async function setup(t, config) {
  const home = mkdtempSync(join(tmpdir(), 'arena-http-'));
  let modelCalls = 0;
  const runtime = await createStandaloneRuntime({
    home,
    ...(config ? { config } : {}),
    runner: async () => {
      modelCalls++;
      throw new Error('No model allowed');
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const records = await seedArena(runtime.service.taskRuntime.tasks);
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No compatibility path');
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-arena-local-token-not-credentials' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=synthetic-arena-local-token-not-credentials');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const request = async (path, input, expected = 200) => {
    const response = await raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
      body: JSON.stringify(input),
    });
    const body = await response.json();
    assert.equal(response.status, expected, JSON.stringify(body));
    return body.data ?? body.error;
  };
  return { runtime, records, raw, request, modelCalls: () => modelCalls };
}
test('Hono research routes use fixed task archives, strict input, scope checks and no model or order effects', async (t) => {
  const f = await setup(t);
  const before = f.runtime.service.store
    .events()
    .filter((event) => event.operation !== 'http.request');
  const page = await f.request('/api/strategy-research/list', query);
  assert.equal(page.total, 6);
  assert.equal(page.rows.length, 5);
  const row = page.rows[0];
  const detail = await f.request('/api/strategy-research/detail', {
    allowedScopes: arenaAccess,
    strategyId: row.strategyId,
    runId: row.runId,
    range: arenaRange,
  });
  assert.deepEqual(detail.row.performance, row.performance);
  assert.equal(
    (await f.request('/api/strategy-research/list', { ...query, allowedScopes: [] }, 403)).code,
    'SCOPE_DENIED',
  );
  await f.request('/api/strategy-research/list', { ...query, actor: 'human' }, 400);
  await f.request(
    '/api/strategy-research/list',
    { ...query, range: { from: '2026-02-30', to: '2026-12-02' } },
    400,
  );
  await f.request('/api/strategy-research/list', { ...query, limit: 500 }, 400);
  await f.request(
    '/api/strategy-research/detail',
    {
      allowedScopes: arenaAccess,
      strategyId: f.records[6].strategyId,
      runId: f.records[6].runId,
      range: null,
    },
    404,
  );
  assert.deepEqual(
    f.runtime.service.store.events().filter((event) => event.operation !== 'http.request'),
    before,
  );
  assert(
    f.runtime.service.store
      .events()
      .some((event) => event.operation === 'http.request' && event.phase === 'RESPONSE_READY'),
  );
  assert.equal(f.modelCalls(), 0);
  const noAuth = await f.raw('/api/strategy-research/follow', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.notEqual(noAuth.status, 200);
});
test('follow routes persist consistent list/detail state and reject spoofed execution fields and stale revisions', async (t) => {
  const f = await setup(t);
  const { strategyId, runId } = f.records[0];
  const body = { allowedScopes: arenaAccess, strategyId, revision: 0, followed: true };
  const before = f.runtime.service.store.list('taskStrategyMonitor');
  await f.request(
    '/api/strategy-research/follow',
    { ...body, confirmationToken: 'model-forged' },
    400,
  );
  const saved = await f.request('/api/strategy-research/follow', body);
  assert.equal(saved.revision, 1);
  const list = await f.request('/api/strategy-research/list', { ...query, filter: 'FOLLOWED' });
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].strategyId, strategyId);
  const detail = await f.request('/api/strategy-research/detail', {
    allowedScopes: arenaAccess,
    strategyId,
    runId,
    range: null,
  });
  assert.equal(detail.row.followed, true);
  await f.request('/api/strategy-research/follow', { ...body, followed: false }, 409);
  await f.request('/api/strategy-research/follow', { ...body, revision: 1, followed: false });
  assert.equal(
    (await f.request('/api/strategy-research/list', { ...query, filter: 'FOLLOWED' })).total,
    0,
  );
  assert.deepEqual(f.runtime.service.store.list('taskStrategyMonitor'), before);
  assert.equal(f.runtime.service.store.list('tradeDraft').length, 0);
  assert.equal(f.modelCalls(), 0);
});

test('Hono imports fixed user records with CSRF, scope checks and source conflict protection', async (t) => {
  const f = await setup(t);
  const record = observedFixture(f.records[0].versionId, 'ACTUAL');
  const input = { allowedScopes: [...arenaAccess, 'broker'], record };
  const unauthorized = await f.raw('/api/strategy-research/import', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  assert.equal(unauthorized.status, 401);
  await f.request('/api/strategy-research/import', { ...input, allowedScopes: arenaAccess }, 403);
  await f.request(
    '/api/strategy-research/import',
    { ...input, record: { ...record, dataAuthority: 'BROKER_VERIFIED' } },
    400,
  );
  const saved = await f.request('/api/strategy-research/import', input);
  assert.equal(saved.deduplicated, false);
  assert.equal((await f.request('/api/strategy-research/import', input)).deduplicated, true);
  await f.request(
    '/api/strategy-research/import',
    { ...input, record: { ...record, sourceLabel: 'changed' } },
    409,
  );
  const detail = await f.request('/api/strategy-research/detail', {
    allowedScopes: input.allowedScopes,
    strategyId: saved.strategyId,
    runId: saved.runId,
    range: arenaRange,
  });
  assert.equal(detail.row.kind, 'ACTUAL');
  assert.equal(detail.row.dataAuthority, 'USER_IMPORTED_RECORDS');
  const hidden = await f.request('/api/strategy-research/list', { ...query, kind: 'ACTUAL' });
  assert.equal(hidden.total, 0);
  const visible = await f.request('/api/strategy-research/list', {
    ...query,
    kind: 'ACTUAL',
    allowedScopes: input.allowedScopes,
  });
  assert.equal(visible.total, 1);
  assert.deepEqual(visible.rows[0].performance, detail.row.performance);
  assert.equal(f.modelCalls(), 0);
  assert.equal(f.runtime.service.store.paperOrders().length, 0);
});

test('human Hono imports and reads explicit flow adjustments with the existing independent actual-data scope', async (t) => {
  const f = await setup(t);
  const record = flowAdjustedFixture(f.records[0].versionId, 'ACTUAL');
  const scopes = [...arenaAccess, 'broker'];
  await f.request('/api/strategy-research/import', { allowedScopes: arenaAccess, record }, 403);
  const saved = await f.request('/api/strategy-research/import', { allowedScopes: scopes, record });
  const input = {
    allowedScopes: scopes,
    strategyId: saved.strategyId,
    runId: saved.runId,
    range: null,
  };
  const detail = await f.request('/api/strategy-research/detail', input);
  assert.equal(detail.row.performance.basis, 'CASH_FLOW_ADJUSTED');
  assert.equal(detail.row.performance.cashFlowAdjustment.netCents, '40000');
  assert.deepEqual(detail.cashFlowAdjustment, record.cashFlowAdjustment);
  await f.request('/api/strategy-research/detail', { ...input, allowedScopes: arenaAccess }, 404);
  const forged = structuredClone(record);
  forged.sourceId = 'forged';
  forged.cashFlowAdjustment.complete = false;
  await f.request('/api/strategy-research/import', { allowedScopes: scopes, record: forged }, 400);
  assert.equal(f.modelCalls(), 0);
  assert.deepEqual(f.runtime.service.store.list('tradeIntent'), []);
  assert.deepEqual(f.runtime.service.store.list('paperFill'), []);
});

test('Hono fixed history paginates authorized records, keeps period units coherent and rejects mismatched settlement', async (t) => {
  const f = await setup(t);
  const path = '/api/strategy-research/';
  const record = settlementFixture(f.records[0].versionId);
  const r = await f.request(path + 'import', { allowedScopes: historyScopes, record });
  const bad = structuredClone(record);
  bad.settlement.executions[1].priceCents++;
  const error = await f.request(
    path + 'import',
    { allowedScopes: historyScopes, record: bad },
    400,
  );
  assert.equal(error.code, 'INVALID_STRATEGY_RECORD');
  const params = {
    strategyId: r.strategyId,
    allowedScopes: historyScopes,
    kind: 'ACTUAL',
    limit: 1,
    offset: 0,
  };
  const page = await f.request(path + 'history', params);
  assert.equal(page.total, 1);
  assert.equal(page.rows[0].runId, r.runId);
  assert.equal(page.rows[0].reconciled, true);
  assert.equal(
    (await f.request(path + 'history', { ...params, allowedScopes: arenaAccess })).total,
    0,
  );
  await f.request(path + 'history', { ...params, source: 'ignore' }, 400);
  await f.request(path + 'history', { ...params, expectedSnapshot: '0'.repeat(64) }, 409);
  const d = await f.request(path + 'detail', {
    strategyId: r.strategyId,
    allowedScopes: historyScopes,
    runId: r.runId,
    range: arenaRange,
  });
  assert.equal(d.row.kind, 'ACTUAL');
  assert.equal(d.trades.length, 2);
  assert.equal(d.trades[0].unit, 'CONTRACTS');
  assert.equal(d.reconciliation.balances[0].cashCents, 72485);
  assert.equal(d.reconciliation.balances.at(-1).cashCents, 77595);
  assert.equal(f.runtime.service.store.list('strategyExecutionRecord').length, 1);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(f.modelCalls(), 0);
});
test('Hono local simulation history verifies the exact account and version before saving and never submits an order', async (t) => {
  const f = await setup(t);
  const store = f.runtime.service.store;
  const input = localHistoryFixture(store, f.records[0].versionId);
  const before = store.paperOrders();
  const path = '/api/strategy-research/local/';
  assert.equal((await f.raw(path + 'preview', { method: 'POST' })).status, 401);
  await f.request(path + 'preview', { ...input, allowedScopes: ['portfolio'] }, 403);
  const p = await f.request(path + 'preview', input);
  assert.equal(p.record.points.at(-1).valueCents, 106800);
  assert.doesNotMatch(JSON.stringify(p), /tokenHash|confirmationToken|csrfToken/);
  const save = { ...input, digest: p.digest, confirmedDedicatedAccount: true };
  await f.request(path + 'save', { ...save, allowedScopes: arenaAccess }, 403);
  await f.request(path + 'save', { ...save, confirmedDedicatedAccount: false }, 400);
  await f.request(path + 'save', { ...save, revision: 1 }, 409);
  await f.request(path + 'save', { ...save, actor: 'human' }, 400);
  assert.equal(store.list('strategyLocalRun').length, 0);
  const result = await f.request(path + 'save', save);
  assert.equal(result.saved, true);
  assert.equal((await f.request(path + 'save', save)).deduplicated, true);
  assert.deepEqual(store.paperOrders(), before);
  assert.equal(f.modelCalls(), 0);
  const run = await f.request('/api/strategy-research/detail', {
    strategyId: result.strategyId,
    runId: result.runId,
    range: null,
    allowedScopes: arenaAccess,
  });
  assert.equal(run.row.dataAuthority, 'LOCAL_PAPER_FILLS');
  assert.equal(run.row.kind, 'SIMULATION');
  assert.equal(run.reconciliation.balances.at(-1).cashCents, 79800);
  assert.equal(store.list('tradeIntent').length, 0);
});

test('PAPER evidence compares saved executions within one interval and selection without writing or polling', async (t) => {
  const f = await setup(t, {
    scheduler: { enabled: false },
    providers: {
      mode: 'synthetic',
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
      fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
    },
  });
  const { store } = f.runtime.service;
  const path = '/api/strategy-research/';
  const record = settlementFixture(f.records[0].versionId, 'SIMULATION');
  record.accountLabel = record.settlement.accountLabel = 'DU1';
  const saved = await f.request(path + 'import', { record, allowedScopes: historyScopes });
  const selection = await f.request('/api/session/account-selection', {
    accountId: 'DU1',
    revision: 0,
  });
  const input = {
    allowedScopes: historyScopes,
    strategyId: saved.strategyId,
    runId: saved.runId,
    range: null,
  };
  const paperCheck = { accountId: 'DU1', selectionRevision: selection.revision };
  const request = (overrides = {}, code = 200) =>
    f.request(path + 'detail', { ...input, paperCheck, ...overrides }, code);
  const original = await f.request(path + 'detail', input);
  assert.equal(original.paperCheck, undefined);
  const prior = store.list('strategyExecutionRecord');
  let reads = 0;
  const originalList = store.list.bind(store);
  store.list = (key, ...args) => {
    if (key === 'snapshot') reads++;
    return originalList(key, ...args);
  };
  await request({ paperCheck: { ...paperCheck, selectionRevision: 42 } }, 409);
  await request({ paperCheck: { ...paperCheck, accountId: 'U1' } }, 400);
  await request({ paperCheck: { ...paperCheck, snapshotId: 'foreign' } }, 400);
  for (const missing of ['broker', 'portfolio', 'compute']) {
    const response = await request(
      { allowedScopes: historyScopes.filter((x) => x !== missing) },
      403,
    );
    assert.equal(response.code, 'SCOPE_DENIED');
  }
  assert.equal(reads, 0);
  await request({}, 409);
  assert.equal(reads, 1);
  const receivedAt = '2026-12-03T01:00:00Z';
  const stock = {
    accountId: 'DU1',
    instrumentId: '121',
    symbol: 'TEST',
    side: 'SLD',
    quantity: '2.0000',
    price: '60.000',
    commission: '0.05',
    asOf: '2026-12-02T15:00:00Z',
    currency: 'USD',
    executionId: 'sell',
    raw: { sec_type: 'STK', conid: 121, privateNote: 'private-data-must-never-be-returned' },
  };
  const snapshot = {
    accountId: 'DU1',
    immutable: true,
    mode: 'live',
    source: 'ibkr',
    accessMode: 'READ_ONLY',
    environment: 'PAPER',
    receivedAt,
    data: {
      accountId: 'DU1',
      positions: [],
      cash: [],
      brokerSession: {
        source: 'IBKR_ISERVER_ACCOUNTS',
        listed: true,
        selected: true,
        isPaper: true,
        accountId: 'DU1',
        observedAt: receivedAt,
      },
      executions: [
        stock,
        {
          ...stock,
          executionId: 'close',
          side: 'BUY',
          asOf: '2026-11-24T14:00:00Z',
          raw: { sec_type: 'OPT' },
          quantity: '1',
          price: '.70',
          commission: '0.15',
        },
        { ...stock, executionId: 'UNRELATED-SECRET' },
      ],
    },
  };
  store.put('snapshot', 'fixture-paper', snapshot, 0);
  const result = await request({ range: { from: '2026-11-02', to: '2026-12-02' } });
  assert.deepEqual(result.paperCheck, {
    ...paperCheck,
    basis: 'RECENT_PAPER_EXECUTIONS',
    snapshotId: 'fixture-paper',
    snapshotRevision: 1,
    receivedAt,
    total: 2,
    matched: 1,
    missing: 0,
    incomplete: 1,
    different: 0,
    ambiguous: 0,
    exceptions: [{ executionId: 'close', reason: 'INCOMPLETE' }],
  });
  assert.doesNotMatch(JSON.stringify(result), /private-data|UNRELATED-SECRET/);
  const { paperCheck: all, ...after } = await request();
  assert.deepEqual(after, original);
  assert.equal(all.total, 4);
  assert.equal(all.missing, 2);
  assert.equal(all.matched, 1);
  assert.deepEqual(store.list('strategyExecutionRecord'), prior);
  assert.equal(store.list('snapshot').length, 1);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(f.modelCalls(), 0);
  const history = { snapshotId: all.snapshotId, snapshotRevision: all.snapshotRevision };
  const lookup = { paperCheck: { ...paperCheck, history } };
  const earlierAt = '2026-11-03T01:30:00Z';
  const buy = {
    ...stock,
    executionId: 'buy',
    side: 'BOT',
    asOf: '2026-10-30T15:04:00Z',
    quantity: '10',
    price: '50.00',
  };
  store.put(
    'snapshot',
    'early-evidence',
    {
      ...snapshot,
      receivedAt: earlierAt,
      data: {
        ...snapshot.data,
        brokerSession: { ...snapshot.data.brokerSession, observedAt: earlierAt },
        executions: [buy],
      },
    },
    0,
  );
  const { paperCheck: combined, ...unchanged } = await request(lookup);
  assert.equal(combined.matched, 2);
  assert.equal(combined.basis, 'SAVED_PAPER_EXECUTIONS');
  assert.deepEqual(combined.history, { snapshots: 2, onlyEarlier: 1, oldestReceivedAt: earlierAt });
  assert.deepEqual(unchanged, original);
  assert.equal((await request()).paperCheck.matched, 1);
  const recent = await request({ ...lookup, range: { from: '2026-11-02', to: '2026-12-02' } });
  assert.equal(recent.paperCheck.total, 2);
  assert.equal(recent.paperCheck.history.onlyEarlier, 0);
  assert.doesNotMatch(JSON.stringify(combined), /early-evidence|private-data|UNRELATED-SECRET/);
  assert.equal(
    ArenaDetailResultSchema.safeParse({
      ...recent,
      paperCheck: {
        ...recent.paperCheck,
        exceptions: [{ executionId: 'outside', reason: 'INCOMPLETE' }],
      },
    }).success,
    false,
  );
  await request(
    { paperCheck: { ...paperCheck, history: { ...history, snapshotId: 'early-evidence' } } },
    409,
  );
  await request(
    { paperCheck: { ...paperCheck, history: { ...history, snapshotRevision: 2 } } },
    409,
  );
  await request({ paperCheck: { ...paperCheck, history: true } }, 400);
  assert.equal(store.list('snapshot').length, 2);
  assert.deepEqual(store.list('strategyExecutionRecord'), prior);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(f.modelCalls(), 0);
  async function importClaim(index, account, sourceId, scopes = historyScopes) {
    const claim = settlementFixture(f.records[index].versionId, 'SIMULATION');
    claim.accountLabel = claim.settlement.accountLabel = account;
    claim.sourceId = sourceId;
    await f.request(path + 'import', { record: claim, allowedScopes: scopes });
  }
  await importClaim(0, 'DU1', 'same-version-second-statement');
  await importClaim(1, 'DU2', 'other-account');
  assert.deepEqual((await request(lookup)).paperCheck, combined);
  await importClaim(6, 'DU1', 'scope-private-source', [...historyScopes, 'files']);
  assert.deepEqual((await request(lookup)).paperCheck, combined);
  const collision = (await request({ ...lookup, allowedScopes: [...historyScopes, 'files'] }))
    .paperCheck;
  assert.equal(collision.matched, 0);
  assert.equal(collision.ambiguous, 4);
  assert.equal(collision.history.onlyEarlier, 0);
  assert.ok(collision.exceptions.every((item) => item.reason === 'OTHER_STRATEGY_VERSION'));
  assert.doesNotMatch(JSON.stringify(collision), /scope-private-source|Synthetic strategy 7/);
  const legacy = settlementFixture(f.records[3].versionId, 'SIMULATION');
  legacy.accountLabel = 'DU1';
  legacy.sourceId = 'claim-without-settlement';
  delete legacy.settlement;
  await f.request(path + 'import', { record: legacy, allowedScopes: historyScopes });
  assert.deepEqual((await request(lookup)).paperCheck, collision);
  const publicDetail = await f.request(path + 'detail', input);
  assert.equal(Object.hasOwn(publicDetail, 'importedAccountLabel'), false);
  assert.equal(Object.hasOwn(publicDetail.row, 'importedAccountLabel'), false);
  await importClaim(2, 'DU1', 'another-visible-version');
  assert.equal((await request()).paperCheck.ambiguous, 4);
  assert.deepEqual((await request(lookup)).paperCheck, collision);
  assert.equal(store.list('tradeIntent').length, 0);
  const newer = { ...snapshot, receivedAt: '2026-12-03T02:00:00Z', mode: 'synthetic' };
  store.put('snapshot', 'newest', newer, 0);
  await request({}, 409);
  await request(lookup, 409);
  await f.request('/api/session/account-selection', {
    accountId: 'DU2',
    revision: selection.revision,
  });
  assert.equal((await request({}, 403)).code, 'ACCOUNT_SELECTION_MISMATCH');
  assert.equal((await request(lookup, 403)).code, 'ACCOUNT_SELECTION_MISMATCH');
});

test('desktop IBKR statement comparisons bind one human selection, exact daily cash, positions, marks and the same performance period', async (t) => {
  const f = await setup(t, {
    scheduler: { enabled: false },
    providers: {
      mode: 'synthetic',
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
      fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
    },
  });
  const accountId = 'DU1';
  const { store } = f.runtime.service;
  const path = '/api/strategy-research/';
  const record = settlementFixture(f.records[0].versionId, 'SIMULATION');
  record.accountLabel = record.settlement.accountLabel = accountId;
  const { strategyId, runId } = await f.request(path + 'import', {
    record,
    allowedScopes: historyScopes,
  });
  const selection = await f.request('/api/session/account-selection', { accountId, revision: 0 });
  const input = {
    strategyId,
    runId,
    range: { from: '2026-11-02', to: '2026-12-02' },
    allowedScopes: historyScopes,
  };
  const baseline = await f.request(path + 'detail', input);
  const prior = store.list('strategyExecutionRecord');
  const days = record.points.slice(-3).map((p) => ({
    date: p.date,
    cashCents: p.cashCents,
    valueCents: p.valueCents,
    positions: p.positions.map((pos) => ({
      symbol: pos.symbol,
      asset: pos.symbol === 'TEST' ? 'STK' : 'OPT',
      quantityE8: String(pos.quantity * 1e8),
      marketValueCents: pos.marketValueCents,
    })),
  }));
  const paperClose = {
    accountId,
    selectionRevision: selection.revision,
    dedicatedAccountConfirmed: true,
    days,
  };
  const verify = (patch = {}, code = 200, other = {}) =>
    f.request(
      path + 'detail',
      { ...input, paperClose: { ...paperClose, ...patch }, ...other },
      code,
    );
  const { paperClose: comparison, ...unchanged } = await verify();
  assert.deepEqual(unchanged, baseline);
  assert.equal(comparison.expected, 3);
  assert.equal(comparison.days.length, 3);
  assert.ok(comparison.days.every((x) => !x.issues.length));
  assert.equal(comparison.performance.totalReturn, baseline.row.performance.totalReturn);
  assert.equal(comparison.performance.maxDrawdown, baseline.row.performance.maxDrawdown);
  assert.equal(comparison.performance.basis, 'CASH_FLOW_ADJUSTED');
  assert.doesNotMatch(JSON.stringify(comparison), /quantityE8|marketValueCents|TEST2612|sourceRef/);
  const withFlow = days.map((d, i) => ({ ...d, netDepositsCents: i === 0 ? 10000 : 0 }));
  assert.deepEqual((await verify({ days: withFlow })).paperClose, comparison);
  for (const amount of [1, -1, 50000]) {
    const different = structuredClone(withFlow);
    different[1].netDepositsCents = amount;
    const observed = (await verify({ days: different })).paperClose;
    assert.deepEqual(observed.days[1].issues, ['NET_DEPOSITS']);
    assert.equal(observed.performance, null);
  }
  const part = (await verify({ days: days.slice(1) })).paperClose;
  assert.equal(part.expected, 3);
  assert.equal(part.performance, null);
  const altered = structuredClone(days);
  altered[0].positions[0].marketValueCents++;
  altered[0].positions[1].marketValueCents--;
  altered[1].positions[0].quantityE8 = '1000000001';
  altered[2].valueCents--;
  altered[2].cashCents--;
  const differing = (await verify({ days: altered })).paperClose;
  assert.deepEqual(
    differing.days.map((x) => x.issues),
    [['MARK'], ['QUANTITY'], ['CASH', 'NAV']],
  );
  assert.notEqual(differing.performance.totalReturn, comparison.performance.totalReturn);
  const incomplete = (await verify({ days: [{ ...days[0], positions: null }] })).paperClose;
  assert.deepEqual(incomplete.days[0].issues, ['NO_POSITIONS']);
  const accountChange = { accountId: 'DU2', revision: selection.revision };
  await verify({ dedicatedAccountConfirmed: false }, 400);
  await verify({ selectionRevision: 99 }, 409);
  await verify({ accountId: 'U1' }, 400);
  await verify({ accountId: 'DU2' }, 403);
  await verify({ days: [days[0], days[0]] }, 400);
  await verify({ days: [days[1], days[0]] }, 400);
  await verify({ days: [{ ...days[0], valueCents: 10 }] }, 400);
  await verify({ days: [{ ...days[0], date: '2026-10-22' }] }, 409);
  await verify(
    { days: [{ ...days[0], positions: [days[0].positions[0], days[0].positions[0]] }] },
    400,
  );
  await verify({ raw: 'private-data' }, 400);
  await verify({}, 400, { paperCheck: { accountId, selectionRevision: selection.revision } });
  for (const s of ['compute', 'portfolio', 'broker'])
    await verify({}, 403, { allowedScopes: historyScopes.filter((x) => x !== s) });
  const withoutFiles = await f.request(path + 'detail', input);
  assert.deepEqual(withoutFiles, baseline);
  assert.equal(store.list('snapshot').length, 0);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(f.modelCalls(), 0);
  assert.deepEqual(store.list('strategyExecutionRecord'), prior);
  await f.request('/api/session/account-selection', accountChange);
  await verify({}, 403);
});

test('strategy imports and PAPER comparisons reject numbers rounded in JSON before saving or matching', async (t) => {
  const f = await setup(t, {
    scheduler: { enabled: false },
    providers: {
      mode: 'synthetic',
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1'] },
      fixtures: { 'broker.accounts': [{ accountId: 'DU1' }] },
    },
  });
  const path = '/api/strategy-research/';
  const accountId = 'DU1';
  const { store } = f.runtime.service;
  const makeRecord = () => {
    const record = settlementFixture(f.records[0].versionId, 'SIMULATION');
    record.accountLabel = record.settlement.accountLabel = accountId;
    return record;
  };
  const send = (record, code) =>
    f.request(path + 'import', { record, allowedScopes: historyScopes }, code);
  const before = store.list('strategyExecutionRecord');
  for (const change of [
    (r) => (r.points[2].positions[0].quantity = JSON.rawJSON('10.000000000000000001')),
    (r) => (r.trades[0].feeCents = JSON.rawJSON('5.000000000000000001')),
    (r) => (r.settlement.executions[0].priceCents = JSON.rawJSON('4999.99999999999999999')),
    (r) => (r.cashFlowAdjustment.flows[0].amountCents = JSON.rawJSON('1.00000000000000001e4')),
  ]) {
    const record = makeRecord();
    change(record);
    const error = await send(record, 400);
    assert.equal(error.code, 'VALIDATION_FAILED');
    assert.doesNotMatch(JSON.stringify(error), /000000000000|S236-MIXED/);
  }
  assert.deepEqual(store.list('strategyExecutionRecord'), before);
  const exact = makeRecord();
  exact.trades[0].quantity = JSON.rawJSON('1.000e1');
  exact.trades[0].feeCents = JSON.rawJSON('5.00');
  const { strategyId, runId, deduplicated } = await send(exact, 200);
  assert.equal(deduplicated, false);
  assert.equal((await send(makeRecord(), 200)).deduplicated, true);
  const { revision } = await f.request('/api/session/account-selection', {
    accountId,
    revision: 0,
  });
  const input = {
    strategyId,
    runId,
    allowedScopes: historyScopes,
    range: { from: '2026-11-02', to: '2026-12-02' },
  };
  const day = {
    date: '2026-12-02',
    cashCents: JSON.rawJSON('7.75950E+4'),
    valueCents: 132595,
    positions: [{ symbol: 'TEST', asset: 'STK', quantityE8: '800000000', marketValueCents: 55000 }],
  };
  const check = (patch, code) =>
    f.request(
      path + 'detail',
      {
        ...input,
        paperClose: {
          accountId,
          selectionRevision: revision,
          dedicatedAccountConfirmed: true,
          days: [day],
          ...patch,
        },
      },
      code,
    );
  const prior = store.list('strategyExecutionRecord');
  assert.deepEqual((await check({}, 200)).paperClose.days[0].issues, []);
  for (const patch of [
    { selectionRevision: JSON.rawJSON(revision + '.000000000000000001') },
    { days: [{ ...day, valueCents: JSON.rawJSON('132595.000000000000001') }] },
    { days: [{ ...day, cashCents: JSON.rawJSON('77594.9999999999999') }] },
    {
      days: [
        {
          ...day,
          positions: [
            { ...day.positions[0], marketValueCents: JSON.rawJSON('55000.000000000001') },
          ],
        },
      ],
    },
  ])
    assert.equal((await check(patch, 400)).code, 'VALIDATION_FAILED');
  assert.deepEqual(store.list('strategyExecutionRecord'), prior);
  assert.equal(f.modelCalls(), 0);
});
