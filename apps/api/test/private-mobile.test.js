import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { createTradingApi } from '../src/app.ts';
import { createPhoneApp, phoneAssets, phoneService } from '../src/phone-listener.ts';
import { createApiPorts } from '../composition.js';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { RemoteSettingsSchema } from '../../../packages/contracts/src/private-mobile.ts';
import { PrivateMobileService } from '../../../packages/application/src/private-mobile.ts';
import { createPiSessionRunner } from '../../../packages/trading/pi-session-runtime.js';
import { createProviders } from '../../../packages/trading/providers.js';
import { readLatestFiling } from '../../../packages/infrastructure/src/sec-latest.ts';
import { filingSample, period } from '../../../packages/trading/test/filing-fixture.js';
import { deepSeekProfile } from '../../../scripts/deepseek-workbench.mjs';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
const settings = {
  origin: 'https://desk.example.ts.net',
  login: 'local@example.invalid',
  port: 4119,
};
const owner = { selection: { accountId: null, revision: 0 }, sessionId: 'owner' };
const sample = {
  selection: owner.selection,
  permissions: { research: true, costs: true },
  hours: 4,
  questions: 2,
};
const message = {
  requestId: randomUUID(),
  message: '帮我分析苹果年报',
  consent: 'ASK_MY_RESEARCH_AGENT',
};
const transportAssets = phoneAssets.map((route) => ({
  route,
  bytes: new Uint8Array([1]),
  mimeType: 'application/octet-stream',
}));

function harness(app) {
  let cookie = '';
  const headers = {
    host: new URL(settings.origin).host,
    'tailscale-user-login': settings.login,
    'x-trading-mobile': '1',
    origin: settings.origin,
    'content-type': 'application/json',
    'sec-fetch-site': 'same-origin',
  };
  async function request(path, data = {}, extra = {}, expected = 200, method = 'POST') {
    const result = await app.request(settings.origin + path, {
      method,
      headers: { ...headers, cookie, ...extra },
      ...(method === 'POST'
        ? { body: typeof data === 'string' ? data : JSON.stringify(data) }
        : {}),
    });
    assert.equal(result.status, expected, path);
    if (result.headers.get('set-cookie')) {
      const value = result.headers.get('set-cookie');
      for (const label of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/'])
        assert.ok(value.includes(label));
      cookie = value.includes('Max-Age=0;') ? '' : value.split(';')[0];
    }
    if (expected === 200 && method === 'POST') {
      assert.match(result.headers.get('cache-control'), /no-store/);
      return result.json();
    }
    return result;
  }
  return request;
}
function sampleService(override = {}) {
  let now = 1234500000000;
  const rejected = () => assert.fail('unexpected downstream access');
  const app = new PrivateMobileService({
    now: () => now,
    createId: randomUUID,
    newCode: () => '00004455',
    origin: settings.origin,
    ledger: true,
    model: true,
    create: rejected,
    start: rejected,
    read: rejected,
    costs: rejected,
    ...override,
  });
  const ctl = new AbortController();
  const desktop = { ...owner, revoked: ctl.signal, expiresAt: now + 3600_000 };
  return {
    app,
    desktop,
    ctl,
    elapse: (ms) => {
      now += ms;
    },
  };
}
test('private mobile target allows only an exact HTTPS tailnet name, identity and independent loopback port', () => {
  assert.ok(RemoteSettingsSchema.safeParse(settings).success);
  for (const origin of [
    'https://desk.example.ts.net/a',
    'http://desk.example.ts.net',
    'https://desk.example.ts.net.example.invalid',
    'https://desk.ts.net',
    'https://127.0.0.1',
    'https://desk.example.ts.net?x=1',
    'https://name@desk.example.ts.net',
    'https://desk.example.ts.net:99999',
  ])
    assert.equal(RemoteSettingsSchema.safeParse({ ...settings, origin }).success, false);
  for (const invalid of [
    { port: 5001 },
    { port: 5000 },
    { login: '' },
    { login: 'name,second' },
    { proxy: '*' },
  ])
    assert.equal(RemoteSettingsSchema.safeParse({ ...settings, ...invalid }).success, false);
});
test('phone origin and owner required, no desktop, approval or account endpoints; unknown inputs and cross-site calls rejected', async (t) => {
  const { app } = sampleService();
  t.after(() => app.close());
  const api = createPhoneApp(settings, app, transportAssets);
  const phone = harness(api);
  for (const patch of [
    { host: 'other.example.ts.net' },
    { 'tailscale-user-login': '' },
    { 'tailscale-user-login': 'unrelated' },
    { origin: 'https://other.example.ts.net' },
    { 'sec-fetch-site': 'cross-site' },
    { 'x-trading-mobile': '' },
    { 'content-type': 'text/plain' },
    { 'x-forwarded-host': 'invalid' },
  ])
    await phone('/phone/request', {}, patch, 403);
  for (const route of [
    '/auth',
    '/api/bootstrap',
    '/api/human/mobile/link',
    '/api/human/stock-costs/save',
    '/api/orders',
    '/api/chats',
    '/api/human/notification-push/send',
    '/phone/approve',
    '/phone/submit',
    '/api/session',
    '/phone/ask',
  ])
    await phone(route, {}, {}, 404, 'GET');
  await phone('/phone/request?x=y', {}, {}, 403);
  for (const bad of [{ actor: 'human' }, '{', '{"x":3,"x":3}', { text: 'x'.repeat(37000) }])
    await phone('/phone/request', bad, {}, 400);
  assert.equal((await phone('/phone/state')).state, 'UNPAIRED');
  const pending = await phone('/phone/request');
  assert.equal(pending.state, 'PENDING');
  await phone('/phone/ask', message, {}, 403);
  assert.equal((await harness(api)('/phone/state')).state, 'UNPAIRED');
  await harness(api)('/phone/request', {}, {}, 409);
  await phone('/phone/disconnect');
  assert.equal((await phone('/phone/state')).state, 'UNPAIRED');
});
test('wrong codes, stale desktop account selection and expiry never grant a device access', (t) => {
  const { app, desktop, elapse } = sampleService();
  t.after(() => app.close());
  app.request('phone');
  for (let n = 0; n < 3; n++)
    assert.throws(() => app.approve({ ...sample, code: '00001111' }, desktop));
  assert.equal(app.status('phone').state, 'UNPAIRED');
  elapse(3001);
  const { code } = app.request('phone');
  assert.throws(() =>
    app.approve({ ...sample, code, selection: { accountId: 'DU1', revision: 1 } }, desktop),
  );
  elapse(180001);
  assert.throws(() => app.approve({ ...sample, code }, desktop));
  const current = app.request('phone');
  app.approve({ ...sample, code: current.code }, desktop);
  assert.equal(app.status('other').state, 'UNPAIRED');
  assert.equal(app.status('phone').state, 'LINKED');
  elapse(3600_001);
  assert.equal(app.status('phone').state, 'UNPAIRED');
});
test('costs, chat and revocation are independent. An in-flight ledger projection cannot survive a selection change', async (t) => {
  let resolve;
  const read = new Promise((done) => {
    resolve = done;
  });
  const { app, desktop, ctl } = sampleService({ costs: () => read });
  t.after(() => app.close());
  const { code } = app.request('phone');
  app.approve({ ...sample, code, permissions: { costs: true, research: false } }, desktop);
  await assert.rejects(app.ask('phone', message));
  await assert.rejects(app.costs('other', {}));
  const job = app.costs('phone', {});
  ctl.abort();
  resolve({ revision: 1, scope: 'LOCAL_ONLY', rows: [], selection: owner.selection });
  await assert.rejects(job);
  assert.equal(app.status('phone').state, 'UNPAIRED');
});
test('mobile projections reject other accounts, even when a provider returns a well-shaped cost report', async (t) => {
  const { app, desktop } = sampleService({
    costs: () => ({
      revision: 1,
      scope: 'ACCOUNT',
      rows: [],
      selection: { accountId: 'DU1', revision: 0 },
    }),
  });
  t.after(() => app.close());
  const { code } = app.request('phone');
  app.approve({ ...sample, code }, desktop);
  await assert.rejects(app.costs('phone', {}));
  const before = app.admin('owner');
  assert.throws(() => app.revoke(before.revision - 1, 'owner'));
  app.revoke(before.revision, 'owner');
  await assert.rejects(app.costs('phone', {}));
});
function transport(requests) {
  const list = [
    [
      {
        type: 'toolCall',
        id: 'sec-on-phone',
        name: 'research_market',
        arguments: { question: '苹果年报', companyBrief: { symbol: 'AAPL', view: 'ANNUAL' } },
      },
    ],
    '合成苹果年报已返回。',
    '继续上一轮合成讨论。',
  ];
  return (model, context) => {
    requests.push(structuredClone(context));
    const next = list.shift();
    assert.ok(next);
    const stream = createAssistantMessageEventStream();
    const answer = {
      role: 'assistant',
      model: model.id,
      provider: model.provider,
      api: model.api,
      timestamp: Date.now(),
      content: typeof next === 'string' ? [{ type: 'text', text: next }] : next,
      stopReason: typeof next === 'string' ? 'stop' : 'toolUse',
      usage: {
        input: 1,
        output: 1,
        totalTokens: 2,
        cacheRead: 0,
        cacheWrite: 0,
        cost: { input: 0, output: 0, total: 0, cacheRead: 0, cacheWrite: 0 },
      },
    };
    queueMicrotask(() => {
      stream.push({ type: 'start', partial: { ...answer, content: [] } });
      stream.push({ type: 'done', reason: answer.stopReason, message: answer });
      stream.end(answer);
    });
    return stream;
  };
}
const path = '/api/human/stock-costs/';
const local = 'PERSONAL-USD';
const syntheticRequest = {
  selection: { accountId: null, revision: 0 },
  allowedScopes: ['ledger'],
  symbol: 'AAPL',
};
const input = {
  revision: 0,
  symbol: 'AAPL',
  currency: 'USD',
  shares: '100',
  nominalCost: '20000',
  openingNetPremium: '445',
  asOf: '2025-01-02',
  throughDate: '2025-01-01',
  sourceRef: 'private synthetic basis reference',
};
const receipt = {
  revision: 1,
  bindingRevision: 1,
  symbol: 'AAPL',
  side: 'BUY_OPEN',
  contractRef: 'synthetic 2027 call',
  contracts: 2,
  grossCents: 30000,
  feesCents: 200,
  asOf: '2025-01-04',
  source: {
    kind: 'HUMAN_RECONCILED',
    accountId: local,
    eventId: 'unique-synthetic-1',
    sourceRef: 'private synthetic receipt',
  },
};
const write = {
  accountId: local,
  expectedBindingRevision: 1,
  allowedScopes: ['ledger', 'broker'],
  input: receipt,
};

async function journal(desktop) {
  const bind = (revision, version) =>
    desktop('/api/human/ledger-bindings', {
      symbol: 'AAPL',
      ledgerRevision: revision,
      expectedBindingRevision: version,
      currency: 'USD',
      accountId: local,
    });
  const p = await desktop(path + 'preview', input);
  await desktop(path + 'save', {
    ...input,
    humanReviewed: true,
    coverageConfirmed: true,
    digest: p.digest,
  });
  await bind(1, 0);
  const trade = async (entry, revision) => {
    const payload = { ...write, expectedBindingRevision: revision, input: entry };
    const preview = await desktop('/api/human/long-options/preview', payload);
    await desktop('/api/human/long-options/save', {
      ...payload,
      input: {
        ...entry,
        actualReceiptConfirmed: true,
        humanReviewed: true,
        digest: preview.digest,
      },
    });
  };
  return { bind, trade };
}
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'private-mobile-'));
  const requests = [];
  const operations = [];
  const config = deepSeekProfile();
  const runner = createPiSessionRunner(config.pi, {
    sessionDir: join(root, 'sessions'),
    cwd: root,
    env: { DEEPSEEK_API_KEY: 'local-dummy-test-key' },
    streamSimple: transport(requests),
  });
  const { index, facts } = filingSample({ ...period, symbol: 'AAPL', cik: '0000320193' });
  const runtime = await createStandaloneRuntime({
    config,
    runner,
    home: join(root, 'desk'),
    personalJournal: true,
    providers: {
      ...createProviders(config.providers, {
        env: {},
        fetchImpl: async () => {
          throw Error('No external access');
        },
      }),
      async request(op, input) {
        operations.push(op);
        if (op !== 'market.companyBrief')
          throw Object.assign(Error('unconfigured'), { code: 'UNCONFIGURED' });
        const row = await readLatestFiling(
          { get: async (_src, path) => (path.includes('submissions') ? index : facts) },
          input,
        );
        return { ...row, mode: 'synthetic', source: 'synthetic-sec' };
      },
    },
  });

  t.after(async () => {
    await runtime.close();
    rmSync(root, { recursive: true, force: true });
  });
  const ports = createApiPorts(runtime);
  const bridge = phoneService(settings, {
    chats: ports.chats,
    jobs: ports.chatJobs,
    stocks: ports.stockCosts,
    model: true,
    ledger: true,
  });
  t.after(() => bridge.close());
  const api = createPhoneApp(settings, bridge, transportAssets);
  const phone = harness(api);
  const origin = 'http://127.0.0.1:3100';
  const launchToken = randomUUID();
  const app = createTradingApi({
    ports: { ...ports, phone: bridge },
    security: { origin, launchToken },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const launch = await raw('/auth?token=' + launchToken);
  const cookie = launch.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const desktop = async (path, body, status = 200, headers = {}) => {
    const r = await raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(body),
    });
    const view = await r.json();
    assert.equal(r.status, status, path + ' ' + (view.error?.code ?? ''));
    return view.data;
  };
  const { code } = await phone('/phone/request');
  const input = { ...sample, code };
  await desktop('/api/human/mobile/link', input, 403, { 'x-trading-csrf': '' });
  await desktop('/api/human/mobile/link', { ...input, accountId: local }, 400);
  const linked = await desktop('/api/human/mobile/link', input);
  assert.equal(linked.linked, true);
  const state = await phone('/phone/state');
  assert.equal(state.canApprove, false);
  assert.equal(state.canTrade, false);
  assert.equal(state.remaining, 2);
  return { phone, desktop, operations, requests, bridge };
}
test('real local ledger flows reach the paired phone, including long option debits and credits; no private journal or credentials enter the model', async (t) => {
  const { phone, desktop, requests } = await fixture(t);
  const { bind, trade } = await journal(desktop);
  const costs = async (expected) => {
    const view = await phone('/phone/costs', { symbol: 'AAPL' });
    const desk = await desktop(path + 'view', syntheticRequest);
    assert.deepEqual(view.rows, desk.rows);
    assert.equal(view.rows[0].cost?.actualPerShare, expected);
    for (const secret of [
      local,
      'private synthetic',
      'accountId',
      'eventId',
      'contractRef',
      'sourceRef',
      'humanSessionId',
    ])
      assert.ok(!JSON.stringify(view).includes(secret));
  };
  await costs('195.55');
  await trade(receipt, 1);
  await costs(undefined);
  await bind(2, 1);
  await costs('198.57');
  await trade(
    {
      ...receipt,
      revision: 2,
      bindingRevision: 2,
      side: 'SELL_CLOSE',
      grossCents: 40000,
      feesCents: 300,
      asOf: '2025-01-05',
      source: { ...receipt.source, eventId: 'unique-synthetic-2' },
    },
    2,
  );
  await bind(3, 2);
  await costs('194.6');
  assert.equal(requests.length, 0);
  await phone('/phone/costs', { accountId: 'DU1' }, {}, 400);
  await phone('/phone/costs', { symbol: 'MSFT', raw: true }, {}, 400);
  await desktop('/api/logout', {});
  assert.equal((await phone('/phone/state')).state, 'UNPAIRED');
  await phone('/phone/costs', {}, {}, 403);
});
test('paired phone invokes Pi, a research tool and a follow-up, without desktop private messages, model resubmission, or order authority', async (t) => {
  const { phone, desktop, operations, requests } = await fixture(t);
  await journal(desktop);
  const first = await phone('/phone/ask', message);
  assert.equal(first.requestId, message.requestId);
  for (const extra of [
    { allowedScopes: ['trade'] },
    { accountId: 'DU1' },
    { actor: 'human' },
    { token: 'untrusted' },
    { attachments: [] },
    { confirm: true },
    { selection: owner.selection },
  ]) {
    await phone('/phone/ask', { ...message, ...extra }, {}, 400);
  }
  const read = async (requestId) => {
    let r;
    for (let i = 0; i < 200; i++) {
      r = await phone('/phone/result', { requestId });
      if (!['RUNNING', 'QUEUED'].includes(r.state)) break;
      await wait(50);
    }
    assert.equal(r.state, 'COMPLETED');
    return r;
  };
  const report = await read(message.requestId);
  assert.match(report.text, /合成苹果/);
  assert.deepEqual(report.symbols, ['AAPL']);
  assert.ok(report.tools.some((v) => v.task === 'research_market' && v.state === 'DONE'));
  assert.ok(report.sources.length > 0);
  assert.deepEqual(await phone('/phone/ask', message), report);
  await phone('/phone/ask', { ...message, message: 'different' }, {}, 409);
  assert.deepEqual(operations, ['market.companyBrief']);
  const next = { ...message, requestId: randomUUID(), message: '继续讨论该公司' };
  await phone('/phone/ask', next);
  assert.match((await read(next.requestId)).text, /上一轮/);
  assert.equal(requests.length, 3);
  assert.ok(JSON.stringify(requests.at(-1)).includes(message.message));
  for (const item of ['private synthetic', 'unique-synthetic-1', local, '195.55', '20000.00'])
    assert.ok(!JSON.stringify(requests).includes(item));
  await phone('/phone/ask', { ...next, requestId: randomUUID() }, {}, 409);
  assert.equal(requests.length, 3);
  await phone('/phone/disconnect');
  await phone('/phone/result', { requestId: next.requestId }, {}, 403);
});

test('cost display shares the same revision across searches and refuses delayed replays after a newer read', async (t) => {
  let release;
  const late = new Promise((resolve) => {
    release = resolve;
  });
  const snap = (revision) => ({
    scope: 'LOCAL_ONLY',
    revision,
    selection: owner.selection,
    rows: [],
  });
  const reports = [
    late,
    snap(17),
    snap(16),
    { ...snap(null), scope: 'NOT_SELECTED' },
    snap(17),
    snap(18),
  ];
  const { app, desktop } = sampleService({ costs: () => reports.shift() });
  t.after(() => app.close());
  const { code } = app.request('phone');
  app.approve({ ...sample, code }, desktop);
  const older = app.costs('phone', { symbol: 'AAPL' });
  assert.equal((await app.costs('phone', {})).revision, 17);
  release(snap(13));
  await assert.rejects(older, { code: 'MOBILE_SCOPE_CHANGED' });
  await assert.rejects(app.costs('phone', { symbol: 'AAPL' }), { code: 'MOBILE_SCOPE_CHANGED' });
  await assert.rejects(app.costs('phone', {}), { code: 'MOBILE_SCOPE_CHANGED' });
  assert.equal((await app.costs('phone', { symbol: 'MSFT' })).revision, 17);
  assert.equal((await app.costs('phone', { symbol: 'AAPL' })).revision, 18);
});

for (const state of ['FAILED', 'CANCELLED']) {
  test(
    'private phone can explicitly begin a new isolated chat after ' +
      state +
      ' without replay or additional quota',
    async (t) => {
      const starts = [];
      let count = 0;
      let status = 'RUNNING';
      const { app, desktop } = sampleService({
        create: () => ({
          id: 'chat-' + ++count,
          title: 'synthetic phone',
          status: 'IDLE',
          revision: 1,
          messages: [],
        }),
        start: (chatId, cmd) => {
          starts.push({ chatId, cmd });
          return {
            chatId,
            revision: 1,
            turnId: randomUUID(),
            status: 'QUEUED',
            lastEventId: 0,
            leaseUntil: 0,
            failureCode: null,
          };
        },
        read: () => ({ events: [], status, lastEventId: 0, hasMore: false, resumed: true }),
      });
      t.after(() => app.close());
      const { code } = app.request('phone');
      app.approve({ ...sample, code }, desktop);
      const first = { ...message, requestId: randomUUID() };
      const second = {
        ...message,
        requestId: randomUUID(),
        message: '新的独立问题',
        restartAfter: first.requestId,
      };
      await assert.rejects(app.ask('phone', second));
      await app.ask('phone', first);
      assert.equal((await app.read('phone', first.requestId)).state, 'RUNNING');
      await assert.rejects(app.ask('phone', second));
      status = state;
      assert.equal((await app.read('phone', first.requestId)).state, state);
      assert.equal((await app.ask('phone', first)).state, state);
      assert.equal(app.status('phone').remaining, 1);
      await assert.rejects(app.ask('phone', { ...second, restartAfter: randomUUID() }));
      await assert.rejects(app.ask('phone', { ...second, restartAfter: undefined }));
      assert.equal(count, 1);
      assert.equal(starts.length, 1);
      const fresh = await app.ask('phone', second);
      assert.equal(fresh.state, 'QUEUED');
      assert.equal(app.status('phone').remaining, 0);
      assert.deepEqual(
        starts.map((x) => x.chatId),
        ['chat-1', 'chat-2'],
      );
      assert.equal(starts[1].cmd.message, second.message);
      assert.equal(starts[1].cmd.expectedChatRevision, 1);
      assert.deepEqual(starts[1].cmd.allowedScopes, ['market', 'compute', 'predict']);
      assert.ok(!JSON.stringify(starts[1]).includes(first.message));
      assert.ok(!JSON.stringify(starts[1]).includes(first.requestId));
      assert.equal((await app.ask('phone', second)).state, state);
      await assert.rejects(app.ask('phone', first));
      await assert.rejects(
        app.ask('phone', { ...message, requestId: randomUUID(), restartAfter: second.requestId }),
      );
      assert.equal(starts.length, 2);
    },
  );
}

test('a lost start acknowledgement never permits the phone to replay a question or start a replacement', async (t) => {
  let starts = 0;
  const { app, desktop } = sampleService({
    create: () => ({
      id: 'chat-mobile-fixture',
      title: 'test',
      revision: 1,
      status: 'IDLE',
      messages: [],
    }),
    start: () => {
      starts++;
      throw new Error('delayed acknowledgement');
    },
  });
  t.after(() => app.close());
  const { code } = app.request('phone');
  app.approve({ ...sample, code }, desktop);
  const request = { ...message, requestId: randomUUID() };
  await assert.rejects(app.ask('phone', request), /delayed acknowledgement/);
  for (const attempt of [
    request,
    { ...message, requestId: randomUUID() },
    { ...message, requestId: randomUUID(), restartAfter: request.requestId },
  ]) {
    await assert.rejects(app.ask('phone', attempt), { code: 'MOBILE_TURN_UNKNOWN' });
  }
  assert.equal(app.status('phone').remaining, 1);
  assert.equal(starts, 1);
});

test('private receipt transport is opt-in and never confers mobile research, trading or send permissions', async (t) => {
  const { app } = sampleService();
  t.after(() => app.close());
  const invite = 'ta1.' + 'A'.repeat(22) + '.' + 'B'.repeat(87) + '.' + 'C'.repeat(87);
  const reply =
    'ta2.' + 'A'.repeat(22) + '.' + 'D'.repeat(87) + '.' + 'E'.repeat(16) + '.' + 'F'.repeat(180);
  const code = '001122334455';
  const receipt = '887766554433';
  const expiresAt = new Date(Date.now() + 300000).toISOString();
  const begin = '/phone/alerts/invite';
  const submit = '/phone/alerts/receipt';
  let peerId;
  let claims = 0;
  let replies = 0;
  const transfer = {
    claim(value, peer) {
      assert.equal(value, code);
      assert.match(peer, /^[a-f0-9]{64}$/);
      peerId = peer;
      claims++;
      return { invite, expiresAt };
    },
    deposit(value, peer) {
      assert.equal(peer, peerId);
      assert.equal(value, reply);
      replies++;
      return { code: receipt, expiresAt };
    },
  };
  const offline = harness(createPhoneApp(settings, app, transportAssets));
  await offline(begin, { code }, {}, 404);
  const api = createPhoneApp(settings, app, transportAssets, transfer);
  const owner = harness(api);
  for (const header of [
    { origin: 'https://elsewhere.invalid' },
    { 'tailscale-user-login': 'other' },
    { 'x-trading-mobile': '' },
    { 'sec-fetch-site': 'cross-site' },
  ]) {
    await owner(begin, { code }, header, 403);
    await owner(submit, { reply }, header, 403);
  }
  for (const data of [
    { code: receipt },
    { code: '000000' },
    { code: 1234 },
    { code, actor: 'human' },
    { code, reply },
  ])
    await owner(begin, data, {}, 400);
  assert.equal(claims, 0);
  assert.deepEqual(await owner(begin, { code }), { invite, expiresAt });
  assert.equal(claims, 1);
  await harness(api)(submit, { reply }, {}, 403);
  await owner(submit, { reply, consent: 'MY_PERSONAL_IPHONE' }, {}, 400);
  await owner(submit, { reply: 'https://example.invalid' }, {}, 400);
  assert.equal(replies, 0);
  assert.deepEqual(await owner(submit, { reply }), { code: receipt, expiresAt });
  assert.equal(replies, 1);
  await owner(submit, { reply }, {}, 403);
  assert.equal((await owner('/phone/state')).state, 'UNPAIRED');
  await owner('/phone/ask', message, {}, 403);
  for (const path of [
    '/phone/alerts/enroll',
    '/phone/alerts/send',
    '/api/human/iphone-alerts/enroll',
    '/phone/orders',
  ])
    await owner(path, { code: receipt }, {}, 404);
});
