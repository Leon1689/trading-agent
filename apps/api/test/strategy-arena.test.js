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
async function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'arena-http-'));
  let modelCalls = 0;
  const runtime = await createStandaloneRuntime({
    home,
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
