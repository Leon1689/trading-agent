import test from 'node:test';
import assert from 'node:assert/strict';
import {
  IbkrPaperAccountIdSchema,
  isIbkrPaperAccountId,
  ibkrPaperAccountPattern,
} from '../../contracts/src/account-id.ts';
import { PaperAccountSchema, PaperInstrumentSchema } from '../../contracts/src/ibkr-paper.ts';
import { OrderFieldsSchema } from '../../contracts/src/orders.ts';
import { OrderFieldsSchema as ApiFields } from '../../contracts/src/api.ts';
import {
  IbkrPaperConfigurationSchema,
  DeploymentConfigurationSchema,
} from '../../contracts/src/deployment-config.ts';
import { StrategyMonitorStartSchema } from '../../contracts/src/strategy-controls.ts';
import { OrderStudyListInputSchema } from '../../contracts/src/order-study.ts';
import { AllocationFundingInputSchema } from '../../contracts/src/allocation-funding.ts';
import { ExecutionBudgetPolicySchema } from '../../contracts/src/execution-budget.ts';
import { ProtectionRequestSchema } from '../../contracts/src/execution-protection.ts';
import { requestedOrderStatus } from '../../application/src/order-question.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { IbkrPaperGateway } from '../../infrastructure/src/ibkr-paper-gateway.ts';
import { IbkrPaperTransport } from '../../infrastructure/src/ibkr-paper-transport.ts';
import { accountActivity } from '../../application/src/account-activity.ts';

// Synthetic identifiers and stub HTTP only. No external gateway or brokerage account required.
const accountId = 'DUT000001';
const other = 'DUT000002';
const baseUrl = 'https://localhost:59999/v1/api';
const endpoint = '/iserver/accounts';
const session = { accounts: [accountId], selectedAccount: accountId, isPaper: true };
const readConfig = { baseUrl, accountIds: [accountId], paperOnly: true };
const execution = { baseUrl, accountIds: [accountId], environment: 'PAPER' };
const fields = {
  accountId,
  symbol: 'TEST',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '10.25',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
};
const fx = {
  accountId,
  source: 'USD',
  targets: ['EUR'],
  maxDailyDebitMinor: '25000',
  feeReserveMinor: '50',
  keepCashMinor: '1000',
};

test('IBKR: shared format binds user input, HTML, API and deployment to exact DU and observed DUT shapes', () => {
  const html = new RegExp('^(?:' + ibkrPaperAccountPattern + ')$', 'v');
  for (const id of ['DU1', 'DU000000', 'DU123456789012345678', accountId]) {
    assert.equal(isIbkrPaperAccountId(id), true);
    assert.equal(html.test(id), true);
    for (const schema of [PaperAccountSchema, IbkrPaperAccountIdSchema])
      assert.equal(schema.parse(id), id);
    assert.deepEqual(ApiFields.parse({ accountId: id }), { accountId: id });
    assert.deepEqual(OrderFieldsSchema.parse({ accountId: id }), { accountId: id });
    assert.ok(IbkrPaperConfigurationSchema.safeParse({ ...execution, accountIds: [id] }).success);
  }
  for (const id of [
    'DUT1',
    'DUT00000',
    'DUT0000001',
    'DUT',
    'du1',
    'dut000000',
    'DUT000001 ',
    'DUT000001\n',
    'DUT00000A',
    'U000001',
    'DUX000001',
    'DU1234567890123456789',
    'DU１２',
    'DU1/2',
    'DUT000001.2',
    'DUT000001%2F',
    'DUT000001?foo',
  ]) {
    assert.equal(html.test(id), false, id);
    assert.equal(isIbkrPaperAccountId(id), false, id);
    assert.equal(ApiFields.safeParse({ accountId: id }).success, false);
    assert.equal(OrderFieldsSchema.safeParse({ accountId: id }).success, false);
    assert.equal(
      IbkrPaperConfigurationSchema.safeParse({ ...execution, accountIds: [id] }).success,
      false,
    );
  }
});
test('IBKR: study, monitoring, funding, budget and protection keep the same exact PAPER account', () => {
  const allowedScopes = ['portfolio', 'broker', 'trade'];
  const cases = [
    [OrderStudyListInputSchema, { allowedScopes, offset: 0 }],
    [
      StrategyMonitorStartSchema,
      {
        strategyVersionId: 'example',
        mode: 'PAPER_DRAFT_ONLY',
        intervalSeconds: 300,
        startDate: '2026-01-05',
        costs: { costBps: 1, annualRiskFreeRate: 0, periodsPerYear: 252 },
        source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: 'example' },
      },
    ],
    [
      AllocationFundingInputSchema,
      {
        id: 'plan',
        reportId: 'report',
        expectedRevision: 1,
        selectionRevision: 1,
        symbol: 'TEST',
        allowedScopes,
      },
    ],
    [
      ExecutionBudgetPolicySchema,
      {
        currency: 'USD',
        status: 'PAUSED',
        cashLimitMinor: '0',
        shareLimits: [],
        feeReserveMinor: '0',
        maxOrdersPerWindow: 1,
        windowMs: 60000,
      },
    ],
    [ProtectionRequestSchema, { revision: 1, selectionRevision: 1, allowedScopes, refresh: false }],
  ];
  for (const [schema, options] of cases) {
    for (const id of [accountId, 'DU001'])
      assert.equal(schema.parse({ ...options, accountId: id }).accountId, id);
    for (const id of ['DUT1', 'U000001', accountId + '7', accountId + ' '])
      assert.equal(schema.safeParse({ ...options, accountId: id }).success, false);
  }
});
test('IBKR: read configuration never enables execution, currency conversion or price changes', () => {
  const cfg = DeploymentConfigurationSchema.parse({ providers: { ibkr: readConfig } });
  assert.deepEqual(cfg.execution, { mode: 'READ_ONLY', ibkr: null });
  assert.ok(
    IbkrPaperConfigurationSchema.safeParse({
      ...execution,
      amendmentAccountIds: [accountId],
      conversionLimits: [fx],
    }).success,
  );
  for (const x of [
    { environment: 'LIVE' },
    { amendmentAccountIds: [other] },
    { conversionLimits: [{ ...fx, accountId: other }] },
    { accountIds: [] },
    { baseUrl: 'https://external.invalid/v1/api' },
  ])
    assert.equal(IbkrPaperConfigurationSchema.safeParse({ ...execution, ...x }).success, false);
  for (const change of [
    { accountIds: ['U1'] },
    { accountIds: [accountId, other] },
    { paperOnly: 'true' },
    { accountIds: ['DUT0'] },
  ])
    assert.throws(() => createProviders({ ibkr: { ...readConfig, ...change } }), {
      code: 'INVALID_CONFIG',
    });
});
test('IBKR: status-only chat lookup preserves the entire account token and rejects ambiguity', () => {
  const q = '查询 ' + accountId + ' 的订单 local-07。';
  assert.deepEqual(requestedOrderStatus(q), {
    accountId,
    draftId: 'local-07',
    refreshExisting: true,
  });
  for (const text of [
    q + ' 同时查询 DU9',
    q.replace(accountId, accountId + '0'),
    q.replace('local-07', other),
    q + '并提交',
    q.replace(accountId, 'x' + accountId),
  ])
    assert.equal(requestedOrderStatus(text), null);
});
function fixture(
  sessionResponse = () => session,
  portfolio = [{ id: accountId, currency: 'USD' }],
  orderSample,
) {
  const calls = [];
  let sessions = 0;
  const fetchImpl = async (url, init) => {
    assert.equal(url.origin, 'https://localhost:59999');
    assert.equal(init.redirect, 'error');
    const path = url.pathname.slice(7);
    calls.push({ method: init.method, path, body: init.body && JSON.parse(init.body) });
    if (path === endpoint) {
      const value = sessionResponse(++sessions);
      return value instanceof Response ? value : Response.json(value);
    }
    if (orderSample && path === '/iserver/account/orders') return Response.json(orderSample(url));
    if (orderSample && path === '/iserver/account/trades')
      assert.equal(url.searchParams.get('days'), '7');
    const records = {
      '/portfolio/accounts': portfolio,
      ['/portfolio/' + accountId + '/summary']: {
        accountcode: { value: accountId },
        availablefunds: { amount: 99, currency: 'USD' },
      },
      ['/portfolio/' + accountId + '/ledger']: {
        USD: { acctcode: accountId, currency: 'USD', cashbalance: 100 },
      },
      ['/portfolio/' + accountId + '/positions/0']: [],
      '/iserver/account/orders': { orders: [], snapshot: true },
      '/iserver/account/trades': [],
      '/iserver/contract/1001/info-and-rules': {
        con_id: 1001,
        symbol: 'TEST',
        currency: 'USD',
        instrument_type: 'STK',
        multiplier: null,
      },
      '/iserver/marketdata/snapshot': [{ conid: 1001, 31: '10.25' }],
      ['/iserver/account/' + accountId + '/orders/whatif']: { amount: { amount: '10.25 USD' } },
    };
    assert.ok(Object.hasOwn(records, path), 'unexpected store or write ' + path);
    return Response.json(records[path]);
  };
  const provider = createProviders(
    { ibkr: readConfig, limits: { minIntervalMs: 0, timeoutMs: 30000 } },
    { fetchImpl, env: {} },
  );
  const gw = new IbkrPaperGateway(execution, { fetchImpl, pacing: false });
  return { calls, provider, gw };
}
for (const [kind, bad] of Object.entries({
  LIVE: { ...session, isPaper: false },
  unknown: { ...session, isPaper: undefined },
  wrongType: { ...session, isPaper: 'true' },
  different: { accounts: [accountId, other], selectedAccount: other, isPaper: true },
  duplicate: { ...session, accounts: [accountId, accountId] },
  absent: { ...session, accounts: [other] },
  expired: new Response(null, { status: 401 }),
})) {
  test('IBKR: PAPER-only ' + kind + ' cannot reach a portfolio endpoint', async () => {
    const f = fixture(() => bad);
    await assert.rejects(f.provider.request('broker.snapshot', { accountId }), {
      code: 'IBKR_PAPER_SESSION_REQUIRED',
    });
    assert.deepEqual(
      f.calls.map((x) => x.path),
      [endpoint],
    );
    const g = fixture(() => bad);
    await assert.rejects(g.gw.preview(fields, 'only-whatif'));
    assert.deepEqual(
      g.calls.map((x) => x.path),
      [endpoint],
    );
  });
}
test('IBKR: account list and session both verify the single allowlist; an unknown ID never leaves this host', async () => {
  const f = fixture();
  await assert.rejects(f.provider.request('broker.snapshot', { accountId: other }), {
    code: 'ACCOUNT_SCOPE',
  });
  await assert.rejects(f.provider.observeIbkrSession(other, baseUrl), { code: 'ACCOUNT_SCOPE' });
  await assert.rejects(f.gw.session(other), { code: 'EXECUTION_ACCOUNT_DENIED' });
  assert.equal(f.calls.length, 0);
  const list = await f.provider.request('broker.accounts');
  assert.equal(list.data[0].accountId, accountId);
  const g = fixture();
  assert.deepEqual(await g.provider.observeIbkrSession(accountId, baseUrl), {
    accountId,
    listed: true,
    selected: true,
    isPaper: true,
  });
});
test('IBKR: valid PAPER read projects a bounded snapshot and retains zero authority', async () => {
  const f = fixture();
  const s = await f.provider.request('broker.snapshot', { accountId });
  const view = accountActivity(
    { ...s, accountId, immutable: true, id: 'sample-1', revision: 1 },
    { accountId, selectionRevision: 1, allowedScopes: ['broker', 'portfolio'] },
    { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
    Date.now(),
  );
  assert.equal(view.environment, 'PAPER');
  assert.equal(view.accessMode, 'READ_ONLY');
  assert.equal(view.tradingAuthority, false);
  assert.equal(view.liveWritesAllowed, false);
  assert.equal(view.funds[0].value, '99');
  assert.ok(f.calls.every((x) => x.method === 'GET'));
  assert.equal(f.calls.filter((x) => x.path === endpoint).length, 3);
  assert.equal(f.calls.at(-1).path, endpoint);
});
for (const moment of [2, 3]) {
  test(
    'IBKR: discarded snapshot when the selected account changes at session check ' + moment,
    async () => {
      const f = fixture((n) =>
        n === moment ? { accounts: [other], selectedAccount: other, isPaper: true } : session,
      );
      await assert.rejects(f.provider.request('broker.snapshot', { accountId }), {
        code: 'IBKR_PAPER_SESSION_REQUIRED',
      });
      assert.equal(f.calls.at(-1).path, endpoint);
      if (moment === 2) assert.ok(!f.calls.some((x) => x.path === '/iserver/account/orders'));
    },
  );
}
test('IBKR: PAPER-only discards a newly ambiguous session even if the selection has not changed', async () => {
  for (const moment of [1, 2, 3]) {
    const f = fixture((n) =>
      n === moment ? { ...session, accounts: [accountId, other] } : session,
    );
    await assert.rejects(f.provider.request('broker.snapshot', { accountId }), {
      code: 'IBKR_PAPER_SESSION_REQUIRED',
    });
    assert.equal(f.calls.at(-1).path, endpoint);
    if (moment === 1) assert.equal(f.calls.length, 1);
    if (moment < 3) assert.ok(!f.calls.some((x) => x.path === '/iserver/account/orders'));
  }
});
test('IBKR: PAPER-only stops if the portfolio listing has an extra account', async () => {
  const f = fixture(() => session, [{ id: accountId }, { id: other }]);
  await assert.rejects(f.provider.request('broker.snapshot', { accountId }), {
    code: 'ACCOUNT_UNAVAILABLE',
  });
  assert.deepEqual(
    f.calls.map((item) => item.path),
    [endpoint, '/portfolio/accounts'],
  );
});
test('IBKR: DUT preview uses exact identity, fixed contract, and only the what-if endpoint', async () => {
  const { gw, calls } = fixture();
  const p = await gw.preview(fields, 'preview-only');
  assert.equal(p.session.isPaper, true);
  assert.equal(p.session.accountId, accountId);
  assert.equal(p.position.position, 0);
  const posts = calls.filter((c) => c.method !== 'GET');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/iserver/account/' + accountId + '/orders/whatif');
  assert.equal(posts[0].body.orders[0].acctId, accountId);
  assert.equal(posts[0].body.orders[0].price, 10.25);
});
test('IBKR: masked DUT account cannot be substituted in a route, order, conversion or amendment', async () => {
  const calls = [];
  const transport = new IbkrPaperTransport(
    { ...execution, amendmentAccountIds: [accountId], conversionLimits: [fx] },
    {
      pacing: false,
      fetchImpl: async (url, init) => {
        calls.push([url.pathname, init.method]);
        return Response.json({});
      },
    },
  );
  const payload = fixture().gw.payload(fields, 'fixture');
  const send = '/iserver/account/' + accountId + '/orders';
  const edit = '/iserver/account/' + accountId + '/order/77';
  for (const [method, path, options] of [
    ['POST', send, { body: { orders: [{ ...payload, acctId: other }] } }],
    ['POST', send.replace(accountId, other), { body: { orders: [payload] } }],
    ['DELETE', edit.replace(accountId, other), {}],
    ['POST', edit, { body: { ...payload, acctId: other } }],
    ['GET', '/portfolio/' + other + '/ledger', {}],
    ['GET', '/portfolio/' + accountId + '/positions/0?extra=1', {}],
    ['POST', edit.replace('77', '077'), { body: payload }],
  ])
    await assert.rejects(transport.request(method, path, options));
  assert.equal(calls.length, 0);
  await transport.request('GET', '/portfolio/' + accountId + '/summary');
  await transport.request('GET', '/portfolio/' + accountId + '/ledger');
  await transport.request('GET', '/portfolio/' + accountId + '/positions/0');
  await transport.request('POST', edit, { body: payload });
  await transport.request('DELETE', edit);
  assert.deepEqual(
    calls.map((x) => x[1]),
    ['GET', 'GET', 'GET', 'POST', 'DELETE'],
  );
});

test('IBKR stock info accepts a null multiplier but a null option multiplier never establishes a contract', () => {
  const record = {
    symbol: 'TEST',
    con_id: 1001,
    instrument_type: 'STK',
    currency: 'USD',
    multiplier: null,
  };
  assert.ok(PaperInstrumentSchema.safeParse(record).success);
  assert.equal(
    PaperInstrumentSchema.safeParse({ ...record, instrument_type: 'OPT' }).success,
    false,
  );
  assert.equal(PaperInstrumentSchema.safeParse({ ...record, multiplier: {} }).success, false);
  assert.ok(
    PaperInstrumentSchema.safeParse({ ...record, instrument_type: 'OPT', multiplier: '100' })
      .success,
  );
});

test('IBKR: an empty non-snapshot receives one non-clearing recheck, unresolved coverage stays explicit', async () => {
  for (const reported of [true, false]) {
    const seen = [];
    const f = fixture(undefined, undefined, (url) => {
      seen.push(url.searchParams.get('force'));
      return { orders: [], snapshot: seen.length === 2 && reported };
    });
    const result = await f.provider.request('broker.snapshot', { accountId });
    const view = accountActivity(
      { ...result, accountId, immutable: true, id: 'sample-recheck', revision: 1 },
      { accountId, selectionRevision: 1, allowedScopes: ['broker', 'portfolio'] },
      { configuredIBKR: true, executionPolicy: 'READ_ONLY' },
      Date.now(),
    );
    assert.deepEqual(seen, [null, 'false']);
    assert.equal(view.warnings.includes('orders_not_confirmed_as_snapshot'), !reported);
    assert.equal(f.calls.filter((x) => x.path === '/iserver/account/trades').length, 1);
    assert.ok(f.calls.every((x) => x.method === 'GET'));
    assert.equal(f.calls.at(-1).path, endpoint);
  }
});
test('IBKR: a nonempty partial order and a confirmed empty snapshot are never replaced by a second read', async () => {
  for (const report of [
    { orders: [], snapshot: true },
    { orders: [{ account: accountId, orderId: '456', conid: 1001, side: 'BUY' }], snapshot: false },
  ]) {
    let count = 0;
    const f = fixture(undefined, undefined, () => {
      count++;
      return report;
    });
    await f.provider.request('broker.snapshot', { accountId });
    assert.equal(count, 1);
  }
});
