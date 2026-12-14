import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { personalCapabilities } from '../../../packages/application/src/personal-capabilities.ts';

async function fixture(t, config = {}) {
  const home = mkdtempSync(join(tmpdir(), 'personal-capabilities-'));
  let calls = 0;
  const runtime = await createStandaloneRuntime({
    home,
    config,
    runner: async () => {
      calls++;
      throw new Error('No model request allowed');
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.execute = runtime.service.compatibility.execute = () =>
    assert.fail('No generic dispatcher');
  const ports = createApiPorts(runtime);
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports,
    security: { origin, launchToken: 'capability-local-fixture-token-not-a-real-account' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=capability-local-fixture-token-not-a-real-account');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  return {
    runtime,
    ports,
    calls: () => calls,
    raw,
    get: (path) => raw(path, { headers: { cookie } }),
  };
}
test('personal capability report is available without model or subscription and has no business side effects', async (t) => {
  const f = await fixture(t);
  const before = f.runtime.service.store
    .events()
    .filter((event) => event.operation !== 'http.request');
  const response = await f.get('/api/capabilities/personal');
  assert.equal(response.status, 200);
  const report = (await response.json()).data;
  assert.equal(report.edition, 'PERSONAL');
  assert.equal(report.paywall, false);
  assert.equal(report.billingManagedHere, false);
  assert.equal(report.model.enabled, false);
  assert.equal(report.execution, 'READ_ONLY');
  assert.equal(report.liveAllowed, false);
  assert.equal(report.monitoring.maxActiveMonitors, 10);
  assert.equal(report.tradingTaskCount, 10);
  assert.equal(report.externalConnectionsVerified, false);
  assert.deepEqual(
    f.runtime.service.store.events().filter((event) => event.operation !== 'http.request'),
    before,
  );
  assert(
    f.runtime.service.store
      .events()
      .some((event) => event.operation === 'http.request' && event.phase === 'RESPONSE_READY'),
  );
  assert.equal(f.calls(), 0);
  assert.notEqual((await f.raw('/api/capabilities/personal')).status, 200);
  assert.equal((await f.get('/api/capabilities/personal?accountId=DU1')).status, 400);
});
test('reported limits come from loaded configuration and omit credentials, endpoint paths and account identifiers', async (t) => {
  const f = await fixture(t, {
    pi: {
      enabled: true,
      provider: 'fixture',
      model: 'fixture',
      apiKeyEnv: 'PRIVATE_REFERENCE_ONLY',
      maxModelCalls: 3,
      maxToolCalls: 7,
      maxTokens: 500,
      maxMessages: 80,
      timeoutMs: 12345,
    },
    strategyMonitoring: { enabled: false, maxActiveMonitors: 12, pollMs: 4321 },
    limits: { requestBytes: 999999, textFileBytes: 44444, imageBytes: 55555 },
    providers: {
      fmp: { apiKeyEnv: 'PRIVATE_MARKET_REFERENCE' },
      ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU987654321'] },
    },
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: {
        baseUrl: 'http://127.0.0.1:5001/v1/api',
        environment: 'PAPER',
        accountIds: ['DU987654321'],
      },
    },
  });
  const response = await f.get('/api/capabilities/personal');
  assert.equal(response.status, 200);
  const body = await response.json();
  const report = body.data;
  assert.deepEqual(report.model, {
    enabled: true,
    runnerAvailable: true,
    maxModelCalls: 3,
    maxToolCalls: 7,
    maxTokens: 500,
    maxMessages: 80,
    timeoutMs: 12345,
  });
  assert.deepEqual(report.monitoring, { enabled: false, maxActiveMonitors: 12, pollMs: 4321 });
  assert.deepEqual(report.uploads, {
    requestBytes: 999999,
    textFileBytes: 44444,
    imageBytes: 55555,
  });
  assert.equal(report.dataSources.fmp, true);
  assert.equal(report.dataSources.ibkrRead, true);
  assert.equal(report.execution, 'IBKR_PAPER');
  assert.equal(report.humanConfirmationRequired, true);
  assert.equal(report.externalConnectionsVerified, false);
  assert.equal(report.liveAllowed, false);
  const serialized = JSON.stringify(body);
  for (const secret of [
    'PRIVATE_REFERENCE_ONLY',
    'PRIVATE_MARKET_REFERENCE',
    'DU987654321',
    '127.0.0.1',
    'accountIds',
    'apiKeyEnv',
  ])
    assert.ok(!serialized.includes(secret));
  assert.equal(f.calls(), 0);
  report.monitoring.maxActiveMonitors = 1;
  assert.equal(
    (await (await f.get('/api/capabilities/personal')).json()).data.monitoring.maxActiveMonitors,
    12,
  );
});
test('strict reporting contracts reject unrecognized fields and invalid internal output without exposing it', async (t) => {
  const f = await fixture(t);
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  const {
    edition,
    paywall,
    billingManagedHere,
    externalConnectionsVerified,
    humanConfirmationRequired,
    liveAllowed,
    ...configuration
  } = report;
  assert.equal(personalCapabilities(configuration).paywall, false);
  assert.throws(() => personalCapabilities({ ...configuration, apiKey: 'REJECT_THIS_FIELD' }));
  assert.throws(() =>
    personalCapabilities({
      ...configuration,
      monitoring: { ...configuration.monitoring, maxActiveMonitors: NaN },
    }),
  );
  f.ports.personalCapabilities.read = () => ({ ...report, accountIds: ['DO_NOT_EXPOSE'] });
  const bad = await f.get('/api/capabilities/personal');
  assert.equal(bad.status, 500);
  assert.ok(!(await bad.text()).includes('DO_NOT_EXPOSE'));
  assert.equal(f.calls(), 0);
});
test('integration report distinguishes read config from independently authorized PAPER and is free of connection probes', async (t) => {
  const f = await fixture(t, {
    providers: { ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU123'] } },
  });
  const before = f.runtime.service.store
    .events()
    .filter((event) => event.operation !== 'http.request');
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  assert.equal(report.integrations.find((row) => row.id === 'ibkr-read').configured, true);
  assert.equal(report.integrations.find((row) => row.id === 'ibkr-paper').configured, false);
  assert(
    report.integrations.every(
      (row) => row.connectionVerified === false && row.liveAllowed === false,
    ),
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
  assert.equal(f.calls(), 0);
});
test('malformed capability rows cannot escape the Hono output boundary as verified connections', async (t) => {
  const f = await fixture(t);
  const report = (await (await f.get('/api/capabilities/personal')).json()).data;
  f.ports.personalCapabilities.read = () => ({
    ...report,
    integrations: report.integrations.map((row) => ({ ...row, connectionVerified: true })),
  });
  const response = await f.get('/api/capabilities/personal');
  assert.equal(response.status, 500);
  assert.equal((await response.text()).includes('"connectionVerified":true'), false);
});
