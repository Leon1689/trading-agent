import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTradingApi } from '../src/app.ts';
import { TradingStore } from '../../../packages/trading/storage.js';
import { TradingError, errorBody } from '../../../packages/trading/errors.js';
import { createFileService } from '../../../packages/infrastructure/src/file-adapters.ts';
import { createAlertService } from '../../../packages/infrastructure/src/alert-adapters.ts';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';
import { createWorkspaceFeatures } from '../../../packages/infrastructure/src/workspace-features-adapters.ts';
import { createChatFeedbackAdapter } from '../../../packages/infrastructure/src/chat-feedback-adapters.ts';
import { createWorkspaceSearchAdapter } from '../../../packages/infrastructure/src/workspace-search-adapters.ts';
import { createSharePreviewAdapter } from '../../../packages/infrastructure/src/share-preview-adapters.ts';

async function fixture(t, predictionDetail, marketNews) {
  const directory = mkdtempSync(join(tmpdir(), 'hono-library-test-'));
  const store = new TradingStore(join(directory, 'fixture.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const fail = (...args) => new TradingError(...args);
  const files = createFileService({
    store,
    limits: { imageBytes: 1024, textFileBytes: 4096 },
    fail,
  });
  const alerts = createAlertService({
    marketNews,
    store,
    active: new Set(),
    settings: { minIntervalMs: 60000, listLimit: 100, enabled: false },
    stockQuote: async () => ({
      asOf: '2026-12-06T00:00:00Z',
      source: 'TEST_OBSERVATION',
      data: [{ symbol: 'AAPL', price: '210.00' }],
    }),
    predictionDetail:
      predictionDetail ??
      (async () => {
        throw new Error('not used');
      }),
    now: () => Date.parse('2026-12-06T00:00:01Z'),
    fail,
    failure: errorBody,
  });
  const calls = [];
  const unavailable = () => {
    throw new Error('A forbidden unrelated port was invoked');
  };
  const workspace = createWorkspaceFeatures({
    store,
    fail,
    now: Date.now,
    limits: { imageBytes: 1024, textFileBytes: 4096, listLimit: 100 },
    scheduler: { minIntervalMs: 60000, enabled: false },
    sessions: {
      describe: (id) => ({ sessionId: id, persisted: true }),
      export: async () => '{"type":"session","id":"native"}\n',
    },
    researchBrief: async () => {
      throw new Error('No research here');
    },
  });
  const feedback = createChatFeedbackAdapter({ store, fail, now: Date.now });
  const search = createWorkspaceSearchAdapter({ store, fail });
  const shares = createSharePreviewAdapter({ store, fail, now: Date.now, maxTextBytes: 4096 });
  const ports = {
    bootstrap: unavailable,
    chats: {
      list: unavailable,
      create: unavailable,
      get: unavailable,
      update: unavailable,
      send: unavailable,
      recover: unavailable,
    },
    positions: { accounts: unavailable, brief: unavailable },
    inbox: { list: unavailable, read: unavailable },
    settings: { get: unavailable, update: unavailable },
    tasks: Object.fromEntries(TRADING_TASK_NAMES.map((name) => [name, unavailable])),
    orders: {
      list: unavailable,
      get: unavailable,
      create: unavailable,
      update: unavailable,
      prepare: unavailable,
      discard: unavailable,
      refresh: unavailable,
    },
    humanOrders: { review: unavailable, confirm: unavailable },
    workspace: {
      searchChats: (input) => workspace.searchChats(input),
      forkChat: (input) => workspace.forkChat(input),
      trashChat: (id, revision) => workspace.trashChat({ id, revision }),
      restoreChat: (id, revision) => workspace.restoreChat({ id, revision }),
      describeNative: (id) => workspace.describeNative({ id }),
      exportNative: (id) => workspace.exportNative({ id }),
      recordFeedback: (input) => feedback.record(input, { actor: 'human', authority: 'HUMAN_UI' }),
    },
    shares: {
      preview: (input) => shares.preview(input, { actor: 'human', authority: 'HUMAN_UI' }),
      create: (input) => shares.create(input, { actor: 'human', authority: 'HUMAN_UI' }),
      list: () => workspace.listShares(),
      revoke: (id, revision) => workspace.revokeShare({ id, revision }),
      readPublic: (token) => workspace.readShare(token),
    },
    search: { run: (input, context) => search.search(input, context) },
    library: {
      listFiles: () => files.list(),
      importFile: (input, context) => {
        assert.equal(context.actor, 'human');
        return files.import(input);
      },
      getFile: (id) => files.get(id),
      inspectFile: (id) => files.inspectEvents(id),
      exportChat: (id) => files.exportChat(id),
      listPortfolios: () => [],
      savePortfolio: unavailable,
      getPortfolio: unavailable,
      listStrategies: () => [],
      getStrategy: unavailable,
      listBacktests: () => [],
      getBacktest: unavailable,
    },
    monitoring: {
      status: () => ({ alerts: alerts.list(), jobs: [], watches: [] }),
      createAlert: (input) => alerts.create(input),
      updateAlert: (id, input) => alerts.update({ id, ...input }),
      evaluateAlert: (id, context) => alerts.evaluate(id, context.signal),
      watchOrder: (id, input) => {
        calls.push({ name: 'watch', id, input });
        return {
          id,
          ...input,
          revision: input.revision + 1,
          nextRunAt: 0,
          failures: 0,
          lastCheckedAt: null,
        };
      },
      configureJob: (input) => {
        calls.push({ name: 'configure', input });
        return { id: 'job', ...input };
      },
      updateJob: unavailable,
      runJob: unavailable,
    },
    profile: {
      get: () => ({ revision: 0, displayName: '本地', bio: '' }),
      update: (input) => {
        calls.push({ name: 'profile', input });
        return { ...input, revision: input.revision + 1 };
      },
    },
    ledgerBindings: {
      list: () => ({ ledgerRevision: 3, rows: [], allowedAccountIds: ['DU1'] }),
      bind: (input, context) => {
        assert.equal(context.actor, 'human');
        calls.push({ name: 'ledger.bind', input });
        return {
          symbol: input.symbol,
          shares: '100',
          nominalCost: '10000',
          netPremium: '500',
          positionKnown: true,
          ledgerRevision: input.ledgerRevision,
          bindingRevision: input.expectedBindingRevision + 1,
          status: 'BOUND',
          binding: {
            accountId: input.accountId,
            currency: input.currency,
            ledgerRevision: input.ledgerRevision,
            bindingRevision: input.expectedBindingRevision + 1,
            authority: 'HUMAN_UI',
          },
        };
      },
      unbind: (symbol, input, context) => {
        assert.equal(context.actor, 'human');
        calls.push({ name: 'ledger.unbind', symbol, input });
        return {
          symbol,
          shares: '100',
          nominalCost: '10000',
          netPremium: '500',
          positionKnown: true,
          ledgerRevision: input.ledgerRevision,
          bindingRevision: input.expectedBindingRevision + 1,
          status: 'UNBOUND',
          binding: null,
        };
      },
    },
  };
  const origin = 'http://127.0.0.1:3100';
  const launchToken = 'library-only-test-launch-token-32-characters';
  const app = createTradingApi({ ports, security: { origin, launchToken } });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw(`/auth?token=${launchToken}`);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  return {
    calls,
    store,
    raw,
    get: (path) => raw(path, { headers: { cookie } }),
    write: (path, input, method = 'POST', headers = {}) =>
      raw(path, {
        method,
        headers: {
          cookie,
          origin,
          'x-trading-csrf': csrf,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(input),
      }),
  };
}

test('file import persists original text, checks events without ledger writes, and rejects path or format confusion', async (t) => {
  const f = await fixture(t);
  const content = 'event_id,currency,amount\ne1,USD,100.00\ne1,USD,100.00\ne2,USD,-25.00\n';
  const saved = await f.write('/api/files', { name: 'events.csv', mimeType: 'text/csv', content });
  assert.equal(saved.status, 201);
  const file = (await saved.json()).data;
  const read = (await (await f.get(`/api/files/${file.id}`)).json()).data;
  assert.equal(read.content, content);
  const inspection = (await (await f.write(`/api/files/${file.id}/inspect-events`, {})).json())
    .data;
  assert.equal(inspection.duplicates, 1);
  assert.equal(inspection.totals.USD, '75.00');
  assert.equal(inspection.ledgerUpdated, false);
  assert.deepEqual(f.store.list('ledger'), []);
  const list = (await (await f.get('/api/files')).json()).data;
  assert.equal('content' in list[0], false);
  assert.equal((await f.write('/api/files', { name: '../escape.csv', content })).status, 400);
  assert.equal(
    (
      await f.write('/api/files', {
        name: 'fake.png',
        mimeType: 'image/png',
        dataBase64: 'ZmFrZQ==',
      })
    ).status,
    400,
  );
  assert.equal(
    (await f.write('/api/files', { name: 'events.csv', content, actor: 'model' })).status,
    400,
  );
});

test('price alert UI path creates only notifications, deduplicates crossings and preserves optimistic versions', async (t) => {
  const f = await fixture(t);
  const saved = await f.write('/api/monitoring/alerts', {
    name: 'AAPL threshold',
    sourceOperation: 'market.quote',
    sourceArgs: { symbol: 'AAPL' },
    field: 'data.0.price',
    comparator: 'gte',
    threshold: 200,
    intervalMs: 60000,
    maxAgeMs: 60000,
    once: false,
  });
  assert.equal(saved.status, 201);
  const alert = (await saved.json()).data;
  assert.equal((await f.write(`/api/monitoring/alerts/${alert.id}/evaluate`, {})).status, 200);
  assert.equal((await f.write(`/api/monitoring/alerts/${alert.id}/evaluate`, {})).status, 200);
  assert.equal(f.store.list('notification').length, 1);
  assert.equal(
    (
      await f.write(
        `/api/monitoring/alerts/${alert.id}`,
        { revision: alert.revision, enabled: false },
        'PATCH',
      )
    ).status,
    409,
  );
  assert.deepEqual(f.store.list('tradeIntent'), []);
  assert.deepEqual(f.store.list('order'), []);
});

test('monitoring and profile routes reject control injection and missing CSRF before callbacks', async (t) => {
  const f = await fixture(t);
  assert.equal(
    (
      await f.write('/api/monitoring/jobs', {
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU1',
        intervalMs: 60000,
        enabled: false,
        submitOrders: true,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await f.write(
        '/api/monitoring/orders/order1',
        { revision: 0, enabled: true, intervalMs: 60000, confirmationToken: 'hidden' },
        'PUT',
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await f.write('/api/profile', { revision: 0, displayName: '名字', bio: '' }, 'PATCH', {
        'x-trading-csrf': 'wrong',
      })
    ).status,
    403,
  );
  assert.equal(f.calls.length, 0);
  assert.equal(
    (
      await f.write(
        '/api/monitoring/orders/order1',
        { revision: 0, enabled: true, intervalMs: 60000 },
        'PUT',
      )
    ).status,
    200,
  );
  assert.deepEqual(f.calls[0], {
    name: 'watch',
    id: 'order1',
    input: { revision: 0, enabled: true, intervalMs: 60000 },
  });
  assert.equal(
    (await f.write('/api/profile', { revision: 0, displayName: '名字', bio: '个人研究' }, 'PATCH'))
      .status,
    200,
  );
});

test('ledger account ownership exists only on human routes with exact version and explicit currency', async (t) => {
  const f = await fixture(t);
  const input = {
    symbol: 'AAPL',
    ledgerRevision: 3,
    expectedBindingRevision: 0,
    accountId: 'DU1',
    currency: 'USD',
  };
  assert.equal((await f.write('/api/ledger-bindings', input)).status, 404);
  assert.equal((await f.write('/api/tasks/ledger_bind', { input })).status, 404);
  assert.equal(
    (
      await f.write('/api/human/ledger-bindings', {
        ...input,
        actor: 'human',
        authority: 'HUMAN_UI',
      })
    ).status,
    400,
  );
  assert.equal(
    (await f.write('/api/human/ledger-bindings', { ...input, currency: '' })).status,
    400,
  );
  assert.equal(
    (await f.write('/api/human/ledger-bindings', input, 'POST', { 'x-trading-csrf': 'wrong' }))
      .status,
    403,
  );
  assert.equal(f.calls.length, 0);
  assert.equal((await f.write('/api/human/ledger-bindings', input)).status, 200);
  assert.deepEqual(f.calls[0], { name: 'ledger.bind', input });
  assert.equal(
    (
      await f.write('/api/human/ledger-bindings/AAPL/unbind', {
        ledgerRevision: 3,
        expectedBindingRevision: 1,
      })
    ).status,
    200,
  );
  assert.equal(f.calls[1].name, 'ledger.unbind');
  assert.equal(f.calls[1].symbol, 'AAPL');
});

function seedChat(store, id = 'research-chat', overrides = {}) {
  return store.put(
    'chat',
    id,
    {
      title: 'Exact title Alpha',
      status: 'IDLE',
      pinned: false,
      archived: false,
      messages: [
        { role: 'user', content: 'Original question' },
        { role: 'assistant', content: 'Research answer' },
      ],
      piMessages: [],
      events: [],
      historyScopes: [],
      ...overrides,
    },
    0,
  );
}

test('workspace edits create a separate branch, trash can restore, and native export remains native data', async (t) => {
  const f = await fixture(t);
  const chat = seedChat(f.store);
  const branchResponse = await f.write(`/api/chats/${chat.id}/fork`, {
    revision: chat.revision,
    messageIndex: 0,
    replacement: 'A different question',
  });
  assert.equal(branchResponse.status, 201);
  const branch = (await branchResponse.json()).data;
  assert.notEqual(branch.id, chat.id);
  assert.equal(branch.draft, 'A different question');
  assert.equal(branch.messages.length, 0);
  assert.equal(f.store.require('chat', chat.id).messages[0].content, 'Original question');
  const trashed = (
    await (await f.write(`/api/chats/${chat.id}/trash`, { revision: chat.revision })).json()
  ).data;
  assert.equal(trashed.deleted, true);
  const hidden = (await (await f.get('/api/workspace/chats/search?query=Exact%20title')).json())
    .data;
  assert.equal(hidden.items.length, 1); // edited branch retains the original title prefix
  const all = (
    await (
      await f.get('/api/workspace/chats/search?query=Exact%20title&includeDeleted=true')
    ).json()
  ).data;
  assert.equal(all.items.length, 2);
  const restored = await f.write(`/api/chats/${chat.id}/restore`, { revision: trashed.revision });
  assert.equal(restored.status, 200);
  const exported = (await (await f.write(`/api/chats/${chat.id}/native-export`, {})).json()).data;
  assert.equal(exported.mimeType, 'application/x-ndjson');
  assert.match(exported.content, /"type":"session"/);
  assert.deepEqual(f.store.list('order'), []);
});

test('feedback targets only a version-matched finished assistant message and preserves original content', async (t) => {
  const f = await fixture(t);
  const chat = seedChat(f.store);
  const input = {
    chatRevision: chat.revision,
    messageIndex: 1,
    rating: 'good',
    note: 'Helpful evidence',
  };
  const response = await f.write(`/api/chats/${chat.id}/feedback`, input);
  assert.equal(response.status, 201);
  assert.equal(f.store.list('feedback').length, 1);
  assert.equal(f.store.events()[0].operation, 'chat.feedback');
  assert.equal(f.store.require('chat', chat.id).revision, chat.revision);
  assert.equal(
    (await f.write(`/api/chats/${chat.id}/feedback`, { ...input, messageIndex: 0 })).status,
    400,
  );
  assert.equal(
    (await f.write(`/api/chats/${chat.id}/feedback`, { ...input, chatRevision: 999 })).status,
    409,
  );
  assert.equal(
    (await f.write(`/api/chats/${chat.id}/feedback`, { ...input, authority: 'HUMAN_UI' })).status,
    400,
  );
  assert.equal(f.store.list('feedback').length, 1);
});

test('unified search filters private history before counts and pages, includes strategies and notifications, and observes renames', async (t) => {
  const f = await fixture(t);
  seedChat(f.store, 'visible', { title: 'needle public chat' });
  for (let index = 0; index < 40; index++)
    seedChat(f.store, `private-${index}`, {
      title: `needle private ${index}`,
      historyScopes: ['broker'],
    });
  f.store.put(
    'taskStrategyVersion',
    'strategy:v1',
    { fields: { name: 'needle strategy', objective: 'Research' }, requiredScopes: ['portfolio'] },
    0,
  );
  f.store.put(
    'notification',
    'notice',
    { title: 'needle notice', message: 'Price reminder', requiredScopes: [] },
    0,
  );
  const input = {
    query: 'needle',
    kinds: ['CHAT', 'STRATEGY', 'NOTIFICATION'],
    allowedScopes: [],
    limit: 1,
    offset: 0,
  };
  const publicResult = (await (await f.write('/api/search', input)).json()).data;
  assert.equal(publicResult.total, 2);
  assert.equal(publicResult.items.length, 1);
  assert.equal(publicResult.hasMore, true);
  assert.doesNotMatch(JSON.stringify(publicResult), /private|strategy/);
  const all = (
    await (
      await f.write('/api/search', { ...input, allowedScopes: ['broker', 'portfolio'], limit: 100 })
    ).json()
  ).data;
  assert.equal(all.total, 43);
  assert.ok(all.items.some((item) => item.kind === 'STRATEGY'));
  assert.ok(all.items.some((item) => item.kind === 'NOTIFICATION'));
  const row = f.store.require('chat', 'visible');
  f.store.put('chat', row.id, { ...row, title: 'Renamed exact title' }, row.revision);
  const renamed = (
    await (await f.write('/api/search', { ...input, query: 'Renamed exact title' })).json()
  ).data;
  assert.equal(renamed.total, 1);
  assert.equal(renamed.items[0].id, 'visible');
  assert.equal(
    (await f.write('/api/search', { ...input, allowedScopes: ['unknown'] })).status,
    400,
  );
});

test('sharing previews exact masked text before human confirmation and rejects stale hash or source version', async (t) => {
  const f = await fixture(t);
  const chat = seedChat(f.store, 'share-chat', {
    title: 'DU123 research',
    messages: [
      {
        role: 'assistant',
        content:
          'Account U456\nAPI_KEY=must-not-be-shared\n<script>alert(1)</script>\nDecision remains a proposal.',
      },
    ],
  });
  const input = { sourceType: 'chat', sourceId: chat.id, expiresInHours: 1 };
  const response = await f.write('/api/shares/preview', input);
  assert.equal(response.status, 200);
  const preview = (await response.json()).data;
  assert.deepEqual(f.store.list('share'), []);
  assert.deepEqual(preview.removed, { accountIdentifiers: 2, credentialLines: 1 });
  assert.doesNotMatch(preview.title + preview.content, /DU123|U456|must-not-be-shared/);
  const confirmation = {
    ...input,
    sourceRevision: preview.sourceRevision,
    previewHash: preview.previewHash,
    accepted: true,
  };
  assert.equal((await f.write('/api/shares', { ...confirmation, accepted: false })).status, 400);
  assert.equal(
    (await f.write('/api/shares', { ...confirmation, previewHash: 'a'.repeat(64) })).status,
    409,
  );
  assert.equal(
    (await f.write('/api/shares', { ...confirmation, authority: 'HUMAN_UI' })).status,
    400,
  );
  assert.equal(
    (await f.write('/api/shares', confirmation, 'POST', { 'x-trading-csrf': 'bad' })).status,
    403,
  );
  assert.deepEqual(f.store.list('share'), []);
  const created = await f.write('/api/shares', confirmation);
  assert.equal(created.status, 201);
  const share = (await created.json()).data;
  const stored = f.store.require('share', share.id);
  assert.equal(stored.content, preview.content);
  assert.equal(stored.previewHash, preview.previewHash);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(share.urlPath.slice(7)));
  const publicResponse = await f.raw(share.urlPath);
  assert.equal(publicResponse.status, 200);
  assert.match(publicResponse.headers.get('content-security-policy'), /default-src 'none'/);
  const html = await publicResponse.text();
  assert.doesNotMatch(html, /<script>|must-not-be-shared|DU123|U456/);
  assert.match(html, /&lt;script&gt;/);
  const current = f.store.require('chat', chat.id);
  f.store.put('chat', chat.id, { ...current, title: 'Changed' }, current.revision);
  assert.equal((await f.write('/api/shares', confirmation)).status, 409);
  assert.equal(
    (await f.write(`/api/shares/${share.id}/revoke`, { revision: share.revision })).status,
    200,
  );
  assert.equal((await f.raw(share.urlPath)).status, 404);
  assert.equal(f.store.list('share').length, 1);
  assert.deepEqual(f.store.list('order'), []);
});

test('Hono prediction reminders retain identity/timezone, deduplicate delivery and reject authority or unit injection', async (t) => {
  const stamp = '2026-12-06T00:00:00Z';
  const f = await fixture(t, async () => ({
    source: 'RECORDED_FIXTURE',
    mode: 'live',
    asOf: stamp,
    data: [
      {
        id: 'EVENT-X',
        platform: 'kalshi',
        asOf: stamp,
        outcomes: [{ label: 'Yes', price: '0.7' }],
      },
    ],
  }));
  const input = {
    name: 'HTTP prediction fixture',
    sourceOperation: 'predict.detail',
    sourceArgs: { platform: 'kalshi', id: 'EVENT-X' },
    field: 'data.0.outcomes.0.price',
    comparator: 'gte',
    threshold: 0.6,
    intervalMs: 60000,
    maxAgeMs: 300000,
    once: false,
    timezone: 'Asia/Shanghai',
    prediction: {
      platform: 'kalshi',
      marketId: 'EVENT-X',
      outcomeIndex: 0,
      outcomeLabel: 'Yes',
      quote: 'price',
    },
  };
  for (const patch of [{ threshold: 60 }, { actor: 'human' }, { timezone: 'Invalid/Zone' }])
    assert.equal((await f.write('/api/monitoring/alerts', { ...input, ...patch })).status, 400);
  const created = await f.write('/api/monitoring/alerts', input);
  assert.equal(created.status, 201);
  const alert = (await created.json()).data;
  for (let i = 0; i < 2; i++)
    assert.equal((await f.write(`/api/monitoring/alerts/${alert.id}/evaluate`, {})).status, 200);
  const notices = f.store.list('notification');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].prediction.marketId, 'EVENT-X');
  assert.equal(notices[0].unit, 'USD_PER_1_USD_PAYOUT');
  assert.equal(notices[0].timezone, 'Asia/Shanghai');
  assert.equal(f.store.list('order').length, 0);
});

test('Hono news alerts validate human input and CSRF before creation and deliver article evidence once', async (t) => {
  const stamp = '2026-12-06T00:00:00Z';
  const f = await fixture(t, undefined, async () => ({
    source: 'EXPLICIT_TEST_FIXTURE',
    mode: 'delayed',
    receivedAt: stamp,
    complete: true,
    data: [
      {
        symbol: 'AAA',
        title: 'Results fixture',
        url: 'https://example.test/results',
        publisher: null,
        publishedAt: stamp,
      },
    ],
  }));
  const input = {
    name: 'News HTTP fixture',
    sourceOperation: 'market.news',
    sourceArgs: { symbol: 'AAA', limit: 100 },
    field: 'events.newCount',
    comparator: 'gte',
    threshold: 1,
    intervalMs: 60000,
    maxAgeMs: 300000,
    once: false,
    timezone: 'Asia/Shanghai',
    event: {
      kind: 'NEWS',
      symbol: 'AAA',
      keyword: null,
      since: '2026-12-05T00:00:00Z',
      lookbackHours: 24,
    },
  };
  for (const patch of [
    { actor: 'human' },
    { event: undefined },
    { threshold: 1.2 },
    { sourceArgs: { symbol: 'BBB', limit: 100 } },
  ])
    assert.equal((await f.write('/api/monitoring/alerts', { ...input, ...patch })).status, 400);
  assert.equal(
    (await f.write('/api/monitoring/alerts', input, 'POST', { 'x-trading-csrf': '' })).status,
    403,
  );
  assert.equal(f.store.list('alert').length, 0);
  const saved = await f.write('/api/monitoring/alerts', input);
  assert.equal(saved.status, 201);
  const { id } = (await saved.json()).data;
  for (let i = 0; i < 2; i++)
    assert.equal((await f.write(`/api/monitoring/alerts/${id}/evaluate`, {})).status, 200);
  const notices = f.store.list('notification');
  assert.equal(notices.length, 1);
  assert.equal(notices[0].articles[0].url, 'https://example.test/results');
  assert.equal(f.calls.length, 0);
  assert.equal(f.store.list('order').length, 0);
});
