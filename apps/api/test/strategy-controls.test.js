import test from 'node:test';
import { createProviders } from '../../../packages/infrastructure/src/read-providers.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

async function fixture(t, config = {}, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'monitor-api-'));
  const runtime = await createStandaloneRuntime({ home, config, ...options });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = runtime.service.dispatch = () =>
    assert.fail('No legacy string dispatcher');
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: 'local-monitor-fixture-token-no-real-account' },
  });
  const raw = (path, options = {}) =>
    app.request(origin + path, {
      ...options,
      headers: { host: '127.0.0.1:3100', ...options.headers },
    });
  const login = await raw('/auth?token=local-monitor-fixture-token-no-real-account');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const request = async (path, input, expected = 200) => {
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
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    return result.data ?? result.error;
  };
  const scopes = ['portfolio', 'compute'];
  const dates = ['2026-01-02', '2026-01-05', '2026-01-06'];
  const data = {
    source: 'Synthetic API integration fixture',
    currency: 'USD',
    asOf: '2026-01-06T21:30:00Z',
    calendar: 'XNYS',
    timezone: 'America/New_York',
    calendarComplete: true,
    sessions: dates.map((date) => ({
      date,
      openAt: `${date}T14:30:00Z`,
      closeAt: `${date}T21:00:00Z`,
    })),
    bars: {
      TEST: dates.map((date, index) => ({
        date,
        open: 100 + index,
        high: 101 + index,
        low: 99 + index,
        close: 100 + index,
      })),
    },
    priceBasis: 'SPLIT_AND_DIVIDEND_ADJUSTED_OHLC',
    events: [],
    eventsComplete: true,
    shareMode: 'WHOLE',
    endPosition: 'MARK_TO_MARKET',
  };
  const answers = {
    name: 'API rule',
    objective: 'Research',
    budget: 10000,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    horizonMonths: 12,
    maxPositionWeight: 0.1,
    rulePlan: {
      templateId: 'BREAKOUT_HIGH',
      symbol: 'TEST',
      tradeSymbol: 'TEST',
      direction: 'LONG',
      lookbackSessions: 2,
      positionNotional: 1000,
      maxPositionNotional: 1000,
      schedule: {
        calendar: 'XNYS',
        timezone: 'America/New_York',
        frequency: 'DAILY',
        signalAt: 'SESSION_CLOSE',
        executeAt: 'NEXT_SESSION_OPEN',
      },
      risk: {
        takeProfitFraction: null,
        stopLossFraction: null,
        exitAt: 'SESSION_CLOSE',
        intrabarPolicy: null,
        maxHoldingSessions: null,
        pauseDrawdownFraction: null,
        pauseAction: 'BLOCK_NEW_ENTRIES',
        resume: 'MANUAL',
        earningsExclusionSessions: 0,
      },
      missingData: 'SKIP',
    },
  };
  const create = async () => {
    const strategy = await request('/api/tasks/design_strategy', {
      input: {
        intent: 'Use these exact inputs',
        answers,
        parameterSources: Object.fromEntries(Object.keys(answers).map((key) => [key, 'USER'])),
        previewOnly: false,
      },
      allowedScopes: [...scopes, 'researchWrite'],
    });
    assert.equal(strategy.data.strategy.status, 'READY');
    const snapshot = await request(
      '/api/strategy-data',
      { input: { name: 'fixture.json', data }, allowedScopes: scopes },
      201,
    );
    const input = {
      strategyVersionId: strategy.data.strategy.id,
      mode: 'LOCAL_MONITOR',
      intervalSeconds: 30,
      startDate: dates[0],
      costs: { costBps: 10, annualRiskFreeRate: 0, periodsPerYear: 252 },
      source: { kind: 'UPLOADED_SNAPSHOT', snapshotId: snapshot.id },
    };
    return { strategy: strategy.data.strategy, snapshot, input };
  };
  const send = (path, input, token = csrf) =>
    raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-trading-csrf': token },
      body: JSON.stringify(input),
    });
  return { request, raw, runtime, create, scopes, send };
}

test('actual Hono monitor lifecycle runs through explicit services, background evaluation and archive without submitting', async (t) => {
  const { request, runtime, create, scopes } = await fixture(t);
  const { strategy, input } = await create();
  let monitor = await request('/api/strategy-monitors', { input, allowedScopes: scopes }, 201);
  await runtime.service.backgroundTick(new AbortController().signal);
  let status = await request('/api/strategy-monitors?allowedScopes=portfolio,compute');
  assert.equal(status.monitors[0].status, 'WAITING_DATA');
  assert.equal(status.limits.maxActiveMonitors, 10);
  assert.equal(runtime.service.trades.list().length, 0);
  assert.equal(
    (await request('/api/strategy-monitors?allowedScopes=compute', undefined, 403)).code,
    'SCOPE_DENIED',
  );
  monitor = status.monitors[0];
  monitor = await request('/api/strategy-monitors/pause', {
    input: { id: monitor.id, expectedRevision: monitor.revision },
    allowedScopes: scopes,
  });
  assert.equal(monitor.status, 'PAUSED');
  monitor = await request('/api/strategy-monitors/resume', {
    input: { id: monitor.id, expectedRevision: monitor.revision },
    allowedScopes: scopes,
  });
  assert.equal(monitor.status, 'RUNNING');
  monitor = await request('/api/strategy-monitors/end', {
    input: { id: monitor.id, expectedRevision: monitor.revision },
    allowedScopes: scopes,
  });
  assert.equal(monitor.status, 'ENDED');
  const archived = await request('/api/strategies/archive', {
    input: { strategyId: strategy.strategyId, expectedVersion: 1, confirmed: true },
    allowedScopes: scopes,
  });
  assert.equal(archived.ordersPreserved, true);
  assert.deepEqual(await request('/api/strategies'), []);
  assert.ok((await request(`/api/strategies/${strategy.id}`)).archivedAt);
  assert.equal(
    (await request('/api/strategy-monitors', { input, allowedScopes: scopes }, 409)).code,
    'STRATEGY_ARCHIVED',
  );
  status = await request('/api/strategy-monitors?allowedScopes=portfolio,compute');
  assert.equal(status.monitors[0].status, 'ENDED');
});

test('monitor API rejects model-style authority injection, live accounts and deployment-disabled starts', async (t) => {
  const { request, raw, create, scopes } = await fixture(t, {
    strategyMonitoring: { enabled: false, maxActiveMonitors: 12 },
  });
  const { input } = await create();
  assert.equal(
    (await request('/api/strategy-monitors', { input, allowedScopes: scopes }, 403)).code,
    'MONITORING_DISABLED',
  );
  await request(
    '/api/strategy-monitors',
    { input, allowedScopes: scopes, authority: 'HUMAN_UI' },
    400,
  );
  await request(
    '/api/strategy-monitors',
    {
      input: { ...input, mode: 'PAPER_DRAFT_ONLY', accountId: 'U123' },
      allowedScopes: [...scopes, 'trade'],
    },
    400,
  );
  assert.equal((await raw('/api/strategy-monitors?allowedScopes=portfolio')).status, 401);
  const status = await request('/api/strategy-monitors?allowedScopes=portfolio,compute');
  assert.equal(status.limits.maxActiveMonitors, 12);
  assert.equal(status.monitors.length, 0);
});

const check = '/api/strategy-monitors/session';
const select = '/api/session/account-selection';
const monitorApi = '/api/strategy-monitors';
const allowedScopes = ['portfolio', 'compute', 'trade', 'broker'];
const baseUrl = 'http://127.0.0.1:59999/v1/api';
const ids = ['DU1', 'DU2'];
async function paperMonitor(t, mode = 'live', options = {}) {
  const ibkr = { baseUrl, accountIds: ids };
  const accounts = ids.map((accountId) => ({ accountId, currency: 'USD' }));
  const state = {
    calls: [],
    reported: {
      accounts: ids,
      isPaper: true,
      selectedAccount: 'DU1',
      sessionId: 'SECRET',
      otherAccounts: ['U1111'],
    },
  };
  const config = {
    strategyMonitoring: { maxActiveMonitors: 1 },
    execution: { mode: 'IBKR_PAPER', ibkr: { ...ibkr, environment: 'PAPER' } },
    providers:
      mode === 'live' ? { mode, ibkr } : { mode, fixtures: { 'broker.accounts': accounts } },
  };
  const providers = createProviders(config.providers, {
    fetchImpl: async (url, init) => {
      assert.equal(init.method, 'GET');
      assert.equal(init.body, undefined);
      if (url.pathname === '/v1/api/portfolio/accounts') return Response.json(accounts);
      state.calls.push(url.pathname);
      assert.equal(url.pathname, '/v1/api/iserver/accounts');
      if (state.delayed) await state.delayed(init.signal);
      return Response.json(state.reported);
    },
  });
  const f = await fixture(t, config, { providers, ...options });
  const { input } = await f.create();
  const row = await f.request(
    monitorApi,
    { input: { ...input, mode: 'PAPER_DRAFT_ONLY', accountId: 'DU1' }, allowedScopes },
    201,
  );
  const body = {
    id: row.id,
    expectedRevision: row.revision,
    accountId: 'DU1',
    selectionRevision: 1,
    humanReviewed: true,
    allowedScopes,
  };
  const choose = (accountId = 'DU1', revision = 0) => f.request(select, { accountId, revision });
  return { ...f, body, choose, row, state };
}
test('monitor session HTTP requires CSRF, current explicit selection, draft mode and independent read scope before contact', async (t) => {
  const f = await paperMonitor(t);
  assert.equal((await f.raw(check, { method: 'POST' })).status, 401);
  assert.equal((await f.send(check, f.body, 'bad-token')).status, 403);
  await f.request(check, f.body, 409);
  await f.choose();
  for (const [value, status] of [
    [{ accountId: 'DU2' }, 403],
    [{ selectionRevision: 2 }, 409],
    [{ expectedRevision: 2 }, 409],
    [{ humanReviewed: false }, 400],
    [{ mode: 'IBKR_PAPER' }, 400],
    [{ approval: true }, 400],
    [{ accountId: 'U1' }, 400],
    [{ accountId: 'DU1', token: 'abc' }, 400],
    [{ id: 'unknown' }, 404],
  ]) {
    await f.request(check, { ...f.body, ...value }, status);
  }
  for (const scope of ['broker', 'trade', 'portfolio'])
    await f.request(
      check,
      { ...f.body, allowedScopes: allowedScopes.filter((k) => k !== scope) },
      403,
    );
  await f.request(check + '?accountId=DU1', f.body, 400);
  assert.equal(f.state.calls.length, 0);
  const result = await f.request(check, f.body);
  assert.equal(result.observation.status, 'PAPER_REPORTED');
  assert.equal(result.mode, 'PAPER_DRAFT_ONLY');
  assert.equal(result.submissionAuthorized, false);
  assert.equal(result.requiresHumanConfirmation, true);
  assert.doesNotMatch(JSON.stringify(result), /DU2|U1111|SECRET|sessionId/);
  assert.deepEqual(f.state.calls, ['/v1/api/iserver/accounts']);
  const status = await f.request(monitorApi + '?allowedScopes=' + allowedScopes.join(','));
  assert.deepEqual(status.monitors, [f.row]);
  assert.equal(f.runtime.service.trades.list().length, 0);
  assert.equal(f.runtime.service.modelTools(allowedScopes).length, 10);
});
test('a synthetic monitor reports no broker contact even after session review and returns no observation after ending', async (t) => {
  const f = await paperMonitor(t, 'synthetic');
  await f.choose();
  assert.deepEqual((await f.request(check, f.body)).observation, {
    source: 'LOCAL',
    status: 'SYNTHETIC',
    observedAt: null,
  });
  const end = await f.request(monitorApi + '/end', {
    input: { id: f.row.id, expectedRevision: f.row.revision },
    allowedScopes,
  });
  await f.request(check, { ...f.body, expectedRevision: end.revision }, 409);
  assert.deepEqual(f.state.calls, []);
  assert.deepEqual(f.runtime.service.trades.list(), []);
});
test('monitor session HTTP blocks local monitors and enforces capacity across distinct versions before and after a pause', async (t) => {
  const f = await paperMonitor(t);
  await f.choose();
  const { input } = await f.create();
  assert.equal((await f.request(monitorApi, { input, allowedScopes }, 409)).code, 'MONITOR_QUOTA');
  const command = (row, action, code = 200) =>
    f.request(
      monitorApi + '/' + action,
      { input: { id: row.id, expectedRevision: row.revision }, allowedScopes },
      code,
    );
  const paused = await command(f.row, 'pause');
  const local = await f.request(monitorApi, { input, allowedScopes }, 201);
  assert.equal((await command(paused, 'resume', 409)).code, 'MONITOR_QUOTA');
  await f.request(check, { ...f.body, id: local.id, expectedRevision: local.revision }, 403);
  await command(local, 'end');
  const resumed = await command(paused, 'resume');
  assert.equal(resumed.status, 'RUNNING');
  await f.request(check, f.body, 409);
  f.state.reported.isPaper = false;
  const report = await f.request(check, { ...f.body, expectedRevision: resumed.revision });
  assert.equal(report.observation.status, 'NOT_PAPER');
  assert.equal(report.submissionAuthorized, false);
  assert.deepEqual(f.state.calls, ['/v1/api/iserver/accounts']);
  assert.deepEqual(f.runtime.service.trades.list(), []);
});
test('selection, monitor pause or read disconnect while HTTP is in flight suppresses the former session result', async (t) => {
  for (const action of ['select', 'pause', 'disconnect']) {
    const f = await paperMonitor(t);
    await f.choose();
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    f.state.delayed = async (signal) => {
      started.resolve(signal);
      await release.promise;
    };
    const pending = f.send(check, f.body);
    const signal = await started.promise;
    try {
      if (action === 'select') await f.choose(null, 1);
      else if (action === 'disconnect')
        await f.request('/api/human/broker-read/disconnect', {
          revision: 0,
          humanReviewed: true,
          allowedScopes: ['broker'],
        });
      else
        await f.request(monitorApi + '/pause', {
          input: { id: f.row.id, expectedRevision: f.row.revision },
          allowedScopes,
        });
    } finally {
      release.resolve();
    }
    assert.equal(signal.aborted, action !== 'pause');
    const response = await pending;
    const body = await response.text();
    assert.equal(response.status, 409, body);
    assert.equal(
      JSON.parse(body).error.code,
      {
        pause: 'VERSION_CONFLICT',
        select: 'ACCOUNT_SELECTION_CHANGED',
        disconnect: 'BROKER_CONNECTION_CHANGED',
      }[action],
    );
    assert.doesNotMatch(body, /DU1|DU2|SECRET|PAPER_REPORTED/);
    if (action === 'disconnect') {
      assert.equal((await f.request(check, f.body, 409)).code, 'BROKER_READ_DISCONNECTED');
    }
    assert.equal(f.state.calls.length, 1);
    assert.deepEqual(f.runtime.service.trades.list(), []);
  }
});
