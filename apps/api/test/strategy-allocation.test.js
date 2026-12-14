import {
  fundingWork,
  fundingSnapshot,
} from '../../../packages/trading/test/allocation-funding-fixture.js';
import { mixedAllocation } from '../../../packages/trading/test/allocation-mixed-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import {
  allocationConfiguration as config,
  allocationSnapshot as snapshot,
  seedAllocationStrategies,
} from '../../../packages/trading/test/strategy-allocation-fixture.js';
import { TradeFlow } from '../../../packages/infrastructure/src/order-host.ts';
async function fixture(t, funding = false) {
  const home = mkdtempSync(join(tmpdir(), 'allocation-api-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      ...(funding
        ? {
            providers: {
              mode: 'synthetic',
              fixtures: {
                'broker.accounts': [
                  { accountId: 'DU1', currency: 'USD' },
                  { accountId: 'DU2', currency: 'USD' },
                ],
              },
            },
          }
        : {}),
      execution: {
        mode: 'IBKR_PAPER',
        ibkr: {
          baseUrl: 'http://127.0.0.1:59999/v1/api',
          environment: 'PAPER',
          accountIds: ['DU1'],
        },
      },
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = () => assert.fail('No legacy dispatcher');
  seedAllocationStrategies(runtime.service.store);
  if (funding)
    runtime.service.trades = new TradeFlow(runtime.service.store, runtime.config, {
      readAccounts: () => ['DU1'],
      gateway: {
        preview: async () => ({
          whatIf: { amount: { commission: '1.00', currency: 'USD' } },
          receivedAt: new Date().toISOString(),
        }),
        submit: async () => assert.fail('No submission'),
        reply: async () => assert.fail('No replies'),
      },
    });
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'synthetic-allocation-browser-token' },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const login = await raw('/auth?token=synthetic-allocation-browser-token');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const call = async (path, input, expected = 200) => {
    const response = await raw(
      path,
      input === undefined
        ? { headers: { cookie } }
        : {
            method: 'POST',
            headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': csrf },
            body: JSON.stringify(input),
          },
    );
    const body = await response.json();
    assert.equal(response.status, expected, JSON.stringify(body));
    return body.data ?? body.error;
  };
  return { runtime, raw, call, cookie, csrf };
}
const allowedScopes = ['portfolio', 'compute', 'trade'];
const mutation = (plan) => ({ id: plan.id, expectedRevision: plan.revision, allowedScopes });

test('authenticated Hono allocation workflow creates draft only; reload, stale revision and scope boundaries', async (t) => {
  const f = await fixture(t);
  let plan = await f.call('/api/strategy-allocations', {
    expectedRevision: 0,
    configuration: config(),
    allowedScopes,
  });
  assert.equal(plan.state, 'PAUSED');
  const current = { ...snapshot(), asOf: new Date().toISOString() };
  plan = await f.call('/api/strategy-allocations/snapshot', {
    ...mutation(plan),
    snapshot: current,
  });
  plan = await f.call('/api/strategy-allocations/resume', mutation(plan));
  const report = await f.call('/api/strategy-allocations/run', mutation(plan));
  await f.call('/api/strategy-allocations/pause', mutation(plan), 409);
  plan = (await f.call('/api/strategy-allocations?allowedScopes=portfolio,compute')).plans[0];
  const input = { ...mutation(plan), reportId: report.id, symbol: 'AAA' };
  const result = await f.call('/api/strategy-allocations/draft', input);
  assert.equal(result.orderSubmitted, false);
  const order = f.runtime.service.trades.application.get(result.draftId);
  assert.equal(order.fields.quantity, 75);
  assert.equal(order.fields.limitPrice, '10.00');
  assert.ok(['NEEDS_INPUT', 'READY'].includes(order.status));
  assert.equal(order.fields.accountId, 'DU1');
  assert.equal((await f.call('/api/strategy-allocations/draft', input)).draftId, result.draftId);
  await f.call('/api/strategy-allocations/draft', { ...input, actor: 'human' }, 400);
  await f.call('/api/strategy-allocations/run', { ...mutation(plan), allowedScopes: [] }, 403);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 1);
  assert.equal(f.runtime.service.modelTools(['compute']).length, 10);
});

test('allocation routes reject unauthenticated/CSRF calls and unknown body fields before side effects', async (t) => {
  const f = await fixture(t);
  assert.equal((await f.raw('/api/strategy-allocations?allowedScopes=portfolio')).status, 401);
  const response = await f.raw('/api/strategy-allocations', {
    method: 'POST',
    headers: {
      cookie: f.cookie,
      origin: 'http://127.0.0.1:3100',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ configuration: config(), expectedRevision: 0, allowedScopes }),
  });
  assert.equal(response.status, 403);
  await f.call(
    '/api/strategy-allocations',
    { configuration: { ...config(), environment: 'LIVE' }, expectedRevision: 0, allowedScopes },
    400,
  );
  await f.call(
    '/api/strategy-allocations',
    { configuration: config(), expectedRevision: 0, allowedScopes, authority: 'HUMAN_UI' },
    400,
  );
  const plans = await f.call('/api/strategy-allocations?allowedScopes=portfolio');
  assert.deepEqual(plans.plans, []);
});

test('Hono allocation run and draft keep server traces distinct from caller metadata and the earlier report', async (t) => {
  const f = await fixture(t);
  let plan = await f.call('/api/strategy-allocations', {
    expectedRevision: 0,
    configuration: config(),
    allowedScopes,
  });
  plan = await f.call('/api/strategy-allocations/snapshot', {
    ...mutation(plan),
    snapshot: { ...snapshot(), asOf: new Date().toISOString() },
  });
  plan = await f.call('/api/strategy-allocations/resume', mutation(plan));
  const post = (path, input) =>
    f.raw(path, {
      method: 'POST',
      headers: {
        cookie: f.cookie,
        origin: 'http://127.0.0.1:3100',
        'content-type': 'application/json',
        'x-trading-csrf': f.csrf,
        'x-trace-id': 'caller-forged',
      },
      body: JSON.stringify(input),
    });
  assert.equal(
    (await post('/api/strategy-allocations/run', { ...mutation(plan), traceId: 'body-forged' }))
      .status,
    400,
  );
  const response = await (await post('/api/strategy-allocations/run', mutation(plan))).json();
  assert.equal(response.ok, true, JSON.stringify(response));
  const report = response.data;
  assert.equal(report.diagnostics.traceId, response.traceId);
  assert.notEqual(response.traceId, 'caller-forged');
  assert.equal(report.diagnostics.trigger, 'MANUAL');
  assert.equal(report.diagnostics.accounts[0].environment, 'UNKNOWN');
  const reloaded = await f.call('/api/strategy-allocations?allowedScopes=portfolio,compute');
  assert.deepEqual(reloaded.reports[0].diagnostics, report.diagnostics);
  plan = reloaded.plans[0];
  const draftResponse = await (
    await post('/api/strategy-allocations/draft', {
      ...mutation(plan),
      reportId: report.id,
      symbol: 'AAA',
    })
  ).json();
  assert.equal(draftResponse.ok, true, JSON.stringify(draftResponse));
  const audit = f.runtime.service.store
    .events()
    .find((event) => event.operation === 'allocation.draft');
  assert.equal(audit.diagnostics.traceId, draftResponse.traceId);
  assert.notEqual(audit.diagnostics.taskId, report.diagnostics.taskId);
  assert.equal(audit.reportId, report.id);
  const events = f.runtime.service.businessEvents.read({
    taskId: audit.diagnostics.taskId,
    allowedScopes: ['trade'],
  }).events;
  assert.equal(events.length, 1);
  assert.equal(events[0].payload.traceId, draftResponse.traceId);
  const draft = f.runtime.service.trades.get(draftResponse.data.draftId);
  assert.equal(draft.approval, undefined);
  assert.equal(draft.requiresHumanConfirmation, true);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 1);
});

test('Hono accepts only explicitly confirmed stock holds and never drafts an already encumbered symbol', async (t) => {
  const f = await fixture(t);
  let plan = await f.call('/api/strategy-allocations', {
    expectedRevision: 0,
    configuration: config(),
    allowedScopes,
  });
  const current = {
    ...snapshot(),
    asOf: new Date().toISOString(),
    noOpenOrdersOrOtherObligations: false,
    openStockOrders: {
      cashBasis: 'TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS',
      coverageConfirmed: true,
      noOtherObligations: true,
      cashIncludesFees: true,
      orders: [
        {
          orderId: 'synthetic-source-1',
          symbol: 'AAA',
          side: 'BUY',
          remainingQuantity: 5,
          limitPriceMinor: '1000',
          cashReservedMinor: '5100',
        },
      ],
    },
  };
  await f.call(
    '/api/strategy-allocations/snapshot',
    {
      ...mutation(plan),
      snapshot: {
        ...current,
        openStockOrders: { ...current.openStockOrders, cashBasis: 'AVAILABLE' },
      },
    },
    400,
  );
  assert.equal(
    (await f.call('/api/strategy-allocations?allowedScopes=portfolio')).plans[0].revision,
    plan.revision,
  );
  plan = await f.call('/api/strategy-allocations/snapshot', {
    ...mutation(plan),
    snapshot: current,
  });
  plan = await f.call('/api/strategy-allocations/resume', mutation(plan));
  const report = await f.call('/api/strategy-allocations/run', mutation(plan));
  assert.equal(report.calculation.stockOrderReservations.cashReservedMinor, '5100');
  assert.equal(report.calculation.navMinor, '100000');
  plan = (await f.call('/api/strategy-allocations?allowedScopes=portfolio')).plans[0];
  await f.call(
    '/api/strategy-allocations/draft',
    { ...mutation(plan), reportId: report.id, symbol: 'AAA' },
    409,
  );
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  const draft = await f.call('/api/strategy-allocations/draft', {
    ...mutation(plan),
    reportId: report.id,
    symbol: 'BBB',
  });
  const actual = f.runtime.service.trades.application.get(draft.draftId);
  assert.equal(actual.fields.symbol, 'BBB');
  assert.equal(actual.fields.quantity, 25);
  assert.equal(actual.approval, undefined);
  assert.equal(draft.orderSubmitted, false);
});

test('mixed Hono plan transfers an exact option contract and ETF only on separate human draft requests', async (t) => {
  const f = await fixture(t);
  const { plan: configuration, snapshot, fund, put } = mixedAllocation();
  snapshot.asOf = new Date().toISOString();
  const base = '/api/strategy-allocations';
  let plan = await f.call(base, { configuration, expectedRevision: 0, allowedScopes });
  await f.call(
    base + '/snapshot',
    { ...mutation(plan), snapshot: { ...snapshot, completeLongOnlyStocks: true } },
    400,
  );
  plan = await f.call(base + '/snapshot', { ...mutation(plan), snapshot });
  plan = await f.call(base + '/resume', mutation(plan));
  const report = await f.call(base + '/run', mutation(plan));
  assert.equal(report.calculation.mixedReservations.deliveryCashMinor, '400000');
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  plan = (await f.call(base + '?allowedScopes=portfolio,compute')).plans[0];
  const handoff = { ...mutation(plan), reportId: report.id, symbol: fund.symbol };
  await f.call(base + '/draft', { ...handoff, allowedScopes: ['portfolio'] }, 403);
  await f.call(base + '/draft', { ...handoff, symbol: put.symbol }, 409);
  const first = await f.call(base + '/draft', handoff);
  assert.equal(first.orderSubmitted, false);
  const intent = f.runtime.service.trades.application.get(first.draftId);
  assert.deepEqual(intent.fields, {
    accountId: 'DU1',
    symbol: 'FUND',
    assetClass: 'OPTION',
    side: 'BUY',
    positionEffect: 'OPEN',
    type: 'LIMIT',
    quantity: 1,
    currency: 'USD',
    limitPrice: '0.50',
    expiration: fund.expiration,
    right: 'CALL',
    strike: '20.00',
    multiplier: 100,
  });
  assert(!intent.approval && !intent.brokerOrderId);
  const second = await f.call(base + '/draft', { ...handoff, symbol: 'FUND' });
  const etf = f.runtime.service.trades.application.get(second.draftId);
  assert.equal(etf.fields.assetClass, 'STOCK');
  assert.equal(etf.fields.quantity, 60);
  assert(!etf.approval && !etf.brokerOrderId);
  assert.notEqual(first.draftId, second.draftId);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 2);
});

async function fundingApi(t) {
  const f = await fixture(t, true);
  const store = f.runtime.service.store;
  const time = new Date(Date.now() - 1000).toISOString();
  const flow = fundingWork(store, f.runtime.service.trades.application, { time });
  store.put('snapshot', 'funding-saved', fundingSnapshot(time), 0);
  const path = '/api/strategy-allocations/funding';
  const select = (accountId, revision) =>
    f.call('/api/session/account-selection', { accountId, revision });
  const check = (patch = {}, code = 200) => f.call(path, { ...flow.input, ...patch }, code);
  const prepare = () =>
    f.runtime.service.trades.application.prepare({ id: flow.draft.draftId, revision: 1 });
  return { f, store, time, flow, path, select, check, prepare };
}
test('funding Hono scopes and session binding reject stale account selection and untrusted review bodies', async (t) => {
  const { store, select, check, flow } = await fundingApi(t);
  await check({}, 409);
  await select('DU1', 0);
  const v = await check();
  assert.equal(v.status, 'BLOCKED');
  assert(v.issues.includes('PREVIEW_REQUIRED'));
  assert.equal(v.selectionRevision, 1);
  assert.equal(v.orders.length, 3);
  assert.equal(v.cashMinor, '1000000');
  assert.doesNotMatch(JSON.stringify(v), /privateMemo|hidden text|sessionId|raw/);
  await check({ allowedScopes: allowedScopes.filter((q) => q !== 'broker') }, 403);
  await check({ snapshotId: 'old-view' }, 409);
  await check({ actor: 'human' }, 400);
  await check({ approval: true }, 400);
  await select('DU2', 1);
  assert.equal((await check({}, 403)).code, 'ACCOUNT_SELECTION_MISMATCH');
  await select('DU1', 2);
  await check({}, 409);
  assert.equal((await check({ selectionRevision: 3 })).snapshotId, 'funding-saved');
  store.put('brokerReadConnection', 'ibkr-read', { enabled: false }, 0);
  await check({ selectionRevision: 3 }, 403);
  assert.equal(store.require('tradeIntent', flow.draft.draftId).status, 'READY');
});
test('funding Hono receipt binds the selected source and matching preview, never grants trading authority', async (t) => {
  const { store, select, check, flow, prepare, time } = await fundingApi(t);
  await select('DU1', 0);
  await prepare();
  const v = await check();
  assert.equal(v.status, 'REVIEW_REQUIRED');
  assert.equal(v.previewFeeMinor, '100');
  const args = {
    snapshotId: v.snapshotId,
    record: { draftId: flow.draft.draftId, digest: v.digest, acknowledgeCoverage: true },
  };
  await check({ ...args, record: { ...args.record, acknowledgeCoverage: false } }, 400);
  await check({ ...args, record: { ...args.record, digest: 'f'.repeat(64) } }, 409);
  const recorded = await check(args);
  assert.equal(recorded.status, 'RECORDED');
  assert.equal(recorded.tradingAuthority, false);
  assert.equal(recorded.liveWritesAllowed, false);
  assert.equal(recorded.orderSubmitted, false);
  assert.equal(store.require('tradeIntent', flow.draft.draftId).approval, null);
  store.put('snapshot', 'independent-update', fundingSnapshot(time), 0);
  await check(args, 409);
  assert.equal((await check()).status, 'REVIEW_REQUIRED');
  assert.equal(store.list('strategyAllocationReview').length, 1);
});
