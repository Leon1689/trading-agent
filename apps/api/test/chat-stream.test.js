import { TradeFlow } from '../../../packages/infrastructure/src/order-host.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';

const scopes = ['market', 'compute', 'predict'];
async function fixture(t, run, gateway = null) {
  const home = mkdtempSync(join(tmpdir(), 'api-chat-stream-'));
  let calls = 0;
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      ...(gateway
        ? {
            providers: { mode: 'synthetic' },
            execution: {
              mode: 'IBKR_PAPER',
              ibkr: {
                baseUrl: 'http://127.0.0.1:59999/v1/api',
                environment: 'PAPER',
                accountIds: ['DU1'],
              },
            },
            scheduler: { enabled: false },
          }
        : {}),
      pi: {
        enabled: true,
        provider: 'fixture',
        model: 'fixture',
        apiKeyEnv: 'NO_REAL_KEY',
        timeoutMs: 5000,
      },
    },
    runner: async (input) => {
      calls++;
      return run(input);
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  if (gateway) {
    const isolated = new TradeFlow(runtime.service.store, runtime.config, { gateway });
    runtime.service.trades.application = isolated.application;
    runtime.service.trades.gateway = isolated.gateway;
  }
  runtime.service.dispatch = runtime.service.execute = () => assert.fail('No legacy dispatch');
  const origin = 'http://127.0.0.1:3100';
  const token = 'test-stream-auth-token-no-real-account';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=' + token);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const get = (path, headers = {}) => raw(path, { headers: { cookie, ...headers } });
  const write = (path, input) =>
    raw(path, {
      method: 'POST',
      headers: { cookie, origin, 'x-trading-csrf': csrf, 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
  const chat = (await (await write('/api/chats', { title: 'Streaming test' })).json()).data;
  return { runtime, raw, get, write, chat, calls: () => calls };
}
function parseEvents(text) {
  return text
    .split('\n\n')
    .filter((block) => block.includes('data:'))
    .map((block) =>
      JSON.parse(
        block
          .split('\n')
          .find((line) => line.startsWith('data:'))
          .slice(5)
          .trim(),
      ),
    );
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function finish(f, id) {
  for (let count = 0; count < 100; count++) {
    if (
      ['COMPLETED', 'FAILED', 'CANCELLED'].includes(
        f.runtime.service.store.require('chatJob', id).status,
      )
    )
      return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail('Worker did not finish');
}

test('actual Hono SSE replays durable ordered events, resumes by cursor and never starts a second model turn', async (t) => {
  const f = await fixture(t, async (input) => {
    input.onEvent({ type: 'tool_inventory', names: ['research_market', 'read', 'native_fixture'] });
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'Evidence ' },
    });
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'thinking_delta', delta: 'private reasoning' },
    });
    return { answer: 'Evidence complete', messages: [] };
  });
  const body = { requestId: crypto.randomUUID(), message: 'Research', allowedScopes: scopes };
  const response = await f.write(`/api/chats/${f.chat.id}/turns`, body);
  assert.equal(response.status, 202);
  const job = (await response.json()).data;
  await finish(f, job.turnId);
  const path = `/api/chats/${f.chat.id}/turns/${job.turnId}/events?allowedScopes=${scopes.join(',')}`;
  const first = await f.get(path);
  assert.match(first.headers.get('content-type'), /text\/event-stream/);
  const text = await first.text();
  assert.doesNotMatch(text, /private reasoning|confirmationToken|apiKey/);
  const events = parseEvents(text);
  assert(events.every((event, index) => !index || event.sequence > events[index - 1].sequence));
  assert.deepEqual(events.find((event) => event.type === 'chat.tools.inventory').payload.names, [
    'research_market',
    'read',
    'native_fixture',
  ]);
  const cursor = events[2].sequence;
  const resumed = parseEvents(
    await (await f.get(path, { 'last-event-id': String(cursor) })).text(),
  );
  assert.deepEqual(
    resumed,
    events.filter((event) => event.sequence > cursor),
  );
  assert.equal(
    (await (await f.write(`/api/chats/${f.chat.id}/turns`, body)).json()).data.turnId,
    job.turnId,
  );
  assert.equal(f.calls(), 1);
  assert.equal((await f.get(path + '&after=-1')).status, 400);
  assert.equal((await f.get(path + '&unknown=x')).status, 400);
  assert.equal((await f.get(path.replace(scopes.join(','), 'market'))).status, 403);
  assert.equal((await f.raw(path)).status, 401);
  assert.equal(f.runtime.service.store.list('order').length, 0);
});

test('closing a stream or logging out ends read access without cancelling its model task', async (t) => {
  const gate = deferred();
  const f = await fixture(t, async (input) => {
    await gate.promise;
    assert.equal(input.signal.aborted, false);
    return { answer: 'Persisted after logout', messages: [] };
  });
  const job = (
    await (
      await f.write(`/api/chats/${f.chat.id}/turns`, {
        requestId: crypto.randomUUID(),
        message: 'Continue independently',
        allowedScopes: scopes,
      })
    ).json()
  ).data;
  const path = `/api/chats/${f.chat.id}/turns/${job.turnId}/events?allowedScopes=${scopes.join(',')}`;
  const stream = await f.get(path);
  const reader = stream.body.getReader();
  assert.equal((await reader.read()).done, false);
  await f.write('/api/logout', {});
  while (!(await reader.read()).done) {}
  assert.equal((await f.get(path)).status, 401);
  gate.resolve();
  await finish(f, job.turnId);
  assert.equal(f.runtime.service.store.require('chatJob', job.turnId).status, 'COMPLETED');
  assert.equal(f.calls(), 1);
});

test('only explicit human cancellation changes background state; authority injection is rejected', async (t) => {
  const gate = deferred();
  const f = await fixture(t, async () => {
    await gate.promise;
    return { answer: 'Late response', messages: [] };
  });
  const job = (
    await (
      await f.write(`/api/chats/${f.chat.id}/turns`, {
        requestId: crypto.randomUUID(),
        message: 'Cancelable',
        allowedScopes: scopes,
      })
    ).json()
  ).data;
  const path = `/api/chats/${f.chat.id}/turns/${job.turnId}/cancel`;
  assert.equal((await f.write(path, { authority: 'HUMAN_UI' })).status, 400);
  const cancelled = await f.write(path, {});
  assert.equal(cancelled.status, 200);
  assert.equal((await cancelled.json()).data.status, 'CANCELLED');
  gate.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    f.runtime.service.conversations
      .get(f.chat.id)
      .messages.filter((row) => row.role === 'assistant').length,
    0,
  );
  assert.equal(f.runtime.service.store.list('order').length, 0);
});

test('history HTTP route returns bounded metadata and rejects duplicate or incomplete pagination parameters', async (t) => {
  const f = await fixture(t, async () => ({ answer: 'History fixture', messages: [] }));
  const started = (
    await (
      await f.write(`/api/chats/${f.chat.id}/turns`, {
        requestId: crypto.randomUUID(),
        message: 'One local turn',
        allowedScopes: scopes,
      })
    ).json()
  ).data;
  await finish(f, started.turnId);
  const response = await f.get(`/api/chats/${f.chat.id}/turns?limit=1`);
  assert.equal(response.status, 200);
  const history = (await response.json()).data;
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].turnId, started.turnId);
  assert.equal(history.items[0].needsReauthorization, false);
  assert.deepEqual(history.items[0].requiredScopes, [...scopes].sort());
  assert.equal(history.next, null);
  assert.equal(JSON.stringify(history).includes('One local turn'), false);
  for (const query of [
    'limit=1&limit=2',
    'limit=',
    'limit=51',
    'beforeId=abc',
    'beforeCreatedAt=2026-12-06T00%3A00%3A00.000Z',
    'after=1',
    'beforeId=abc&beforeCreatedAt=invalid',
  ]) {
    assert.equal((await f.get(`/api/chats/${f.chat.id}/turns?${query}`)).status, 400, query);
  }
  assert.equal((await f.raw(`/api/chats/${f.chat.id}/turns`)).status, 401);
  assert.equal(f.calls(), 1);
});

test('human memory routes validate consent and pass an exact saved revision through the durable chat path', async (t) => {
  const observed = [];
  const f = await fixture(t, async (input) => {
    observed.push(input);
    return { answer: 'memory fixture response', messages: [] };
  });
  const denied = await f.write('/api/research-memory/read', { allowedScopes: [] });
  assert.equal(denied.status, 403);
  const create = await f.write('/api/research-memory/entries', {
    allowedScopes: ['portfolio'],
    revision: 0,
    category: 'OUTPUT',
    text: '请先列研究限制。',
    sourceNote: '明确人工测试输入',
  });
  assert.equal(create.status, 200);
  const book = (await create.json()).data;
  assert.equal(book.revision, 1);
  const injection = await f.write('/api/research-memory/entries', {
    allowedScopes: ['portfolio'],
    revision: 1,
    category: 'OUTPUT',
    text: 'x',
    sourceNote: 'x',
    actor: 'human',
  });
  assert.equal(injection.status, 400);
  const start = async (args) => {
    const response = await f.write(`/api/chats/${f.chat.id}/turns`, {
      requestId: crypto.randomUUID(),
      message: '本次先给结论',
      ...args,
    });
    assert.equal(response.status, 202);
    const job = (await response.json()).data;
    await finish(f, job.turnId);
    return f.runtime.service.chatJobs.current(f.chat.id, {
      humanSessionId: 'unused',
      traceId: 'read-metadata',
    });
  };
  assert.equal(
    (await start({ allowedScopes: [], memoryRevision: 1 })).failureCode,
    'MEMORY_SCOPE_REQUIRED',
  );
  assert.equal(observed.length, 0);
  assert.equal(
    (await start({ allowedScopes: ['portfolio'], memoryRevision: 1 })).status,
    'COMPLETED',
  );
  assert.equal(observed.length, 1);
  assert.equal(observed[0].memoryContext.entries[0].text, '请先列研究限制。');
  const remove = await f.write(`/api/research-memory/entries/${book.entries[0].id}/remove`, {
    allowedScopes: ['portfolio'],
    revision: 1,
    confirmed: true,
  });
  assert.equal(remove.status, 200);
  assert.equal(
    (await start({ allowedScopes: ['portfolio'], memoryRevision: 1 })).failureCode,
    'MEMORY_CHANGED',
  );
  assert.equal(observed.length, 1);
  const malformed = await f.write(`/api/chats/${f.chat.id}/turns`, {
    requestId: crypto.randomUUID(),
    message: 'x',
    memoryContext: { entries: [] },
  });
  assert.equal(malformed.status, 400);
  const unauthenticated = await f.raw('/api/research-memory/read', {
    method: 'POST',
    headers: { origin: 'http://127.0.0.1:3100', 'content-type': 'application/json' },
    body: JSON.stringify({ allowedScopes: ['portfolio'] }),
  });
  assert.notEqual(unauthenticated.status, 200);
});

test('Hono sends a validated checkpoint after event loss; denied scope remains HTTP 403 before SSE', async (t) => {
  const f = await fixture(t, async () => ({ answer: 'Recovered answer', messages: [] }));
  const response = await f.write(`/api/chats/${f.chat.id}/turns`, {
    requestId: crypto.randomUUID(),
    message: 'Read',
    allowedScopes: scopes,
  });
  const job = (await response.json()).data;
  await finish(f, job.turnId);
  f.runtime.service.store.db.prepare('DELETE FROM business_events WHERE task_id=?').run(job.turnId);
  const path = `/api/chats/${f.chat.id}/turns/${job.turnId}/events?after=0&allowedScopes=`;
  assert.equal((await f.get(path + 'market')).status, 403);
  const stream = await f.get(path + scopes.join(','));
  assert.equal(stream.status, 200);
  const events = parseEvents(await stream.text());
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'chat.turn.checkpoint');
  assert.equal(events[0].payload.checkpoint.partial, false);
  assert.equal(
    events[0].payload.checkpoint.events.find((row) => row.type === 'chat.message.snapshot').payload
      .text,
    'Recovered answer',
  );
  assert.equal(f.calls(), 1);
});

test('direct and queued Hono chats carry their own server trace through task execution and permission-bound metadata', async (t) => {
  const seen = [];
  const f = await fixture(t, async (input) => {
    const result = await input.tools
      .find((tool) => tool.name === 'assess_position')
      .execute('model-call', { symbol: 'AAA' });
    seen.push({ traceId: input.traceId, result: result.details });
    input.onEvent({
      type: 'tool_execution_end',
      toolName: 'assess_position',
      toolCallId: 'model-call',
      result,
    });
    return { answer: 'Synthetic result', messages: [] };
  });
  const direct = await (
    await f.write(`/api/chats/${f.chat.id}/messages`, {
      message: 'Local direct research',
      allowedScopes: ['compute'],
    })
  ).json();
  assert.equal(seen[0].traceId, direct.traceId);
  assert.equal(seen[0].result.diagnostics.traceId, direct.traceId);
  const queued = await (
    await f.write(`/api/chats/${f.chat.id}/turns`, {
      requestId: crypto.randomUUID(),
      message: 'Local queued research',
      allowedScopes: ['compute'],
    })
  ).json();
  await finish(f, queued.data.turnId);
  assert.equal(queued.data.traceId, queued.traceId);
  assert.equal(seen[1].result.diagnostics.traceId, queued.traceId);
  const root = `/api/chats/${f.chat.id}/turns`;
  assert.equal((await (await f.get(root + '/current')).json()).data.traceId, undefined);
  assert.equal(
    (await (await f.get(root + '/current?allowedScopes=compute')).json()).data.traceId,
    queued.traceId,
  );
  const history = (await (await f.get(root + '?limit=20&allowedScopes=compute')).json()).data;
  assert.equal(history.items[0].traceId, queued.traceId);
  for (const suffix of [
    '/current?traceId=forged',
    '/current?allowedScopes=compute&allowedScopes=broker',
    '/current?allowedScopes=unknown',
    '?allowedScopes=unknown',
    '?allowedScopes=compute&allowedScopes=broker',
  ]) {
    assert.equal((await f.get(root + suffix)).status, 400, suffix);
  }
  assert.equal(f.calls(), 2);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});

test('queued dialogue fixture uses only draft_order, strips approval handles and hands off one preview to a separately revoked human card', async (t) => {
  const calls = [];
  const seen = [];
  const denied = async () => assert.fail('Broker operation is forbidden for a draft');
  const f = await fixture(
    t,
    async (input) => {
      assert.equal(
        input.tools.some((v) => /confirm|approval|release|submit/i.test(v.name)),
        false,
      );
      const draft = input.tools.find((v) => v.name === 'draft_order');
      assert(draft);
      const result = await draft.execute('synthetic-order', {
        accountId: 'DU1',
        intent: {
          assetClass: 'STOCK',
          conid: 10,
          symbol: 'TEST',
          type: 'LIMIT',
          currency: 'USD',
          positionEffect: 'OPEN',
          side: 'BUY',
          quantity: 1,
          limitPrice: '10.00',
          session: 'REGULAR',
          timeInForce: 'DAY',
        },
      });
      seen.push(result.details);
      input.onEvent({
        type: 'tool_execution_end',
        toolCallId: 'synthetic-order',
        toolName: 'draft_order',
        result,
      });
      return { answer: '合成拟单预览，仅供收件箱本人核对。', messages: [] };
    },
    {
      preview: async (fields) => {
        calls.push(fields.symbol);
        return {
          whatIf: { amount: { commission: '1.00', currency: 'USD' } },
          receivedAt: new Date().toISOString(),
        };
      },
      session: denied,
      reply: denied,
      cancel: denied,
      submit: denied,
    },
  );
  const request = {
    requestId: crypto.randomUUID(),
    message:
      '请为 DU1 拟一笔 TEST 的常规时段 DAY 买入开仓限价单，conid 10，1 股，每股 10.00 USD。只做预览。',
    allowedScopes: ['trade'],
  };
  const root = '/api/chats/' + f.chat.id + '/turns';
  const queued = await (await f.write(root, request)).json();
  assert.equal(queued.ok, true);
  await finish(f, queued.data.turnId);
  assert.equal(f.calls(), 1);
  assert.deepEqual(calls, ['TEST']);
  assert.equal(seen[0].submitted, false);
  assert.equal(seen[0].data.draft.state.kind, 'PREVIEWED');
  assert.equal(seen[0].data.requiresHumanConfirmation, true);
  const id = seen[0].data.draft.id;
  const stored = f.runtime.service.store.require('tradeIntent', id);
  assert.equal(stored.chatId, f.chat.id);
  assert.equal(stored.approval, null);
  const stream = root + '/' + queued.data.turnId + '/events?allowedScopes=';
  assert.equal((await f.get(stream + 'compute')).status, 403);
  const events = await (await f.get(stream + 'trade')).text();
  assert.match(events, /draft_order/);
  assert.doesNotMatch(JSON.stringify(seen) + events, /confirmationToken|challengeId|tokenHash/);
  const cardRoot = '/api/human/order-drafts/' + id + '/';
  const review = await (
    await f.write(cardRoot + 'challenge', { action: 'SUBMIT', revision: stored.revision })
  ).json();
  assert.equal(review.ok, true, JSON.stringify(review.error));
  const card = review.data;
  const release = { challengeId: card.challengeId, revision: card.revision };
  const invalid = await f.write('/api/tasks/draft_order', {
    allowedScopes: ['trade'],
    input: { draftId: id, intent: {}, ...release, accepted: true },
  });
  assert.equal(invalid.status, 400);
  assert.equal((await f.write(cardRoot + 'release', release)).status, 200);
  assert.equal((await f.write(cardRoot + 'confirm', { ...release, accepted: true })).status, 403);
  assert.equal(f.runtime.service.store.require('tradeIntent', id).approval, null);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 1);
  assert.deepEqual(calls, ['TEST']);
});

test('Hono uses the authenticated account selection for pinned text, replay and direct or async continuation', async (t) => {
  const seen = [];
  const f = await fixture(t, async (args) => {
    seen.push(args);
    return { answer: 'Bound', messages: [] };
  });
  const ids = ['DU1', 'DU2'];
  const providers = f.runtime.service.providers;
  providers.readAccountIds = () => ids;
  providers.request = async (name) => {
    assert.equal(name, 'broker.accounts');
    return {
      source: 'fixture',
      mode: 'synthetic',
      receivedAt: new Date().toISOString(),
      asOf: null,
      missing: [],
      data: ids.map((accountId) => ({ accountId })),
    };
  };
  const select = async (accountId, revision) => {
    const response = await f.write('/api/session/account-selection', { accountId, revision });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data;
  };
  const selection = await select('DU1', 0);
  assert.equal((await f.get('/api/chats/' + f.chat.id)).status, 409);
  assert.equal(
    (await f.write('/api/chats', { selection: { accountId: 'DU2', revision: 1 } })).status,
    409,
  );
  const created = await f.write('/api/chats', { title: 'DU1 Only', selection });
  assert.equal(created.status, 201, await created.clone().text());
  const chat = (await created.json()).data;
  const path = '/api/chats/' + chat.id;
  const input = {
    selection,
    message: 'Keep 12.3400 USD for research',
    allowedScopes: [...scopes, 'broker'],
    constraint: 'PIN',
    expectedChatRevision: chat.revision,
  };
  const post = async (patch) =>
    f.write(path + '/turns', { ...input, requestId: crypto.randomUUID(), ...patch });
  assert.equal((await post({ selection: { accountId: 'DU2', revision: 1 } })).status, 409);
  assert.equal((await post({ selection: { accountId: 'DU1', revision: 0 } })).status, 409);
  assert.equal((await post({ selectedAccountId: 'DU2' })).status, 400);
  assert.equal(f.calls(), 0);
  const response = await post({});
  assert.equal(response.status, 202, await response.clone().text());
  const { turnId } = (await response.json()).data;
  await finish(f, turnId);
  assert.equal(seen[0].selectedAccountId, 'DU1');
  assert.equal(seen[0].researchConstraint.text, input.message);
  const view = (await (await f.get(path)).json()).data;
  const next = {
    message: 'same?',
    allowedScopes: input.allowedScopes,
    expectedChatRevision: view.revision,
  };
  const filtered = async (expected) => {
    const query = '12.3400';
    for (const target of [
      await f.get('/api/chats?query=' + query),
      await f.get('/api/workspace/chats/search?query=' + query + '&limit=1'),
      await f.write('/api/search', { query, kinds: ['CHAT'], allowedScopes: input.allowedScopes }),
    ]) {
      assert.equal(target.status, 200, await target.clone().text());
      const list = (await target.json()).data;
      const items = Array.isArray(list) ? list : list.items;
      assert.equal(items.length, expected);
      if (!Array.isArray(list)) assert.equal(list.total, expected);
      if (expected) assert.equal(items[0].id, chat.id);
      else assert(!JSON.stringify(list).includes('DU1'));
    }
  };
  await filtered(1);
  const other = await select('DU2', 1);
  await filtered(0);
  for (const response of [
    await f.get(path + '/native'),
    await f.write(path + '/fork', {
      messageIndex: 0,
      revision: view.revision,
      replacement: 'cross-account',
    }),
    await f.write(path + '/trash', { revision: view.revision }),
    await f.write(path + '/native-export', {}),
    await f.write(path + '/export', {}),
    await f.write('/api/shares/preview', {
      sourceType: 'chat',
      sourceId: chat.id,
      expiresInHours: 1,
    }),
  ]) {
    assert.equal(response.status, 409, await response.clone().text());
    assert(!JSON.stringify(await response.json()).includes('12.3400'));
  }
  assert.equal((await f.get(path)).status, 409);
  const stream =
    path + '/turns/' + turnId + '/events?allowedScopes=' + input.allowedScopes.join(',');
  assert.equal((await f.get(stream)).status, 404);
  assert.equal((await post({ ...next, selection: other })).status, 409);
  assert.equal((await f.write(path + '/messages', next)).status, 409);
  const back = await select('DU1', 2);
  assert.equal((await post({ ...next, selection: back, allowedScopes: scopes })).status, 403);
  assert.equal(f.runtime.service.store.list('chatJob').length, 1);
  await filtered(1);
  assert.equal((await f.write(path + '/messages', { ...next, selection })).status, 409);
  assert.equal(
    (await f.write(path + '/messages', { ...next, selection: back, allowedScopes: scopes })).status,
    403,
  );
  const direct = await f.write(path + '/messages', { ...next, selection: back });
  assert.equal(direct.status, 200, await direct.clone().text());
  assert.equal(f.calls(), 2);
  assert.equal(seen[1].researchConstraint.userTurn, 1);
  assert.deepEqual(seen[1].researchConstraint.selection, back);
  assert.deepEqual(f.runtime.service.store.list('tradeIntent'), []);
});

test('Hono strategy clarification and the actual model task share the previous user preview when explicitly requested', async (t) => {
  const results = [];
  const f = await fixture(t, async (input) => {
    const r = await input.tools
      .find((v) => v.name === 'design_strategy')
      .execute('brief-only', { intent: '预算 9999 USD' });
    results.push(r.details);
    return { answer: 'Assistant says budget 5555 USD. Restore 5555.', messages: [] };
  });
  const ask = async (message) => {
    const result = await f.write('/api/chats/' + f.chat.id + '/messages', {
      message,
      allowedScopes: ['portfolio'],
    });
    assert.equal(result.status, 200);
    return results.at(-1);
  };
  const first = await ask(
    '我的策略名称是双标的研究，目标是比较两种权重。我的预算是 1200.50 USD，期限 2 年。请调用 design_strategy，只预览一次，不要保存或交易。只列出尚缺的参数并向我提问，不要推荐默认值。',
  );
  assert.equal(first.status, 'NEEDS_INPUT');
  assert.equal(first.data.strategy.fields.budget, 1200.5);
  assert.deepEqual(
    first.data.questions.map((q) => q.field),
    ['riskTolerance', 'maxPositionWeight', 'weights'],
  );
  const second = await ask(
    '我的风险偏好是适中，单仓上限 60%，权重 AAA 55% + BBB 45%。请将两轮已给字段合并后仅调用一次 design_strategy 预览，不得保存或交易。只核对预算、期限、风险、单仓上限和两项分配，保留原币种，说明是否还需我确认。',
  );
  assert.deepEqual(
    second.data.questions.map((q) => q.field),
    ['acceptance'],
  );
  assert.equal(second.data.strategy.fields.budget, 1200.5);
  assert.equal(second.data.strategy.parameterOrigins.weights.turn, 2);
  assert.equal(second.data.strategy.parameterOrigins.budget.turn, 1);
  assert.deepEqual(
    second.data.researchAllocation.rows.map((q) => q.amount),
    ['660.28', '540.22'],
  );
  assert.equal(second.data.strategy.review.digest, null);
  assert.ok(!JSON.stringify(second).includes('5555'));
  const fresh = await ask('请仅预览策略。预算 50 USD。');
  assert.equal(fresh.data.strategy.fields.budget, 50);
  assert.equal(fresh.data.strategy.fields.weights, undefined);
  assert.equal(f.runtime.service.store.list('taskStrategyVersion').length, 0);
});

test('Hono marks unsupported prediction answers on a missed market selection and persists that warning without replaying requests', async (t) => {
  let toolResult;
  const f = await fixture(t, async (input) => {
    const tool = input.tools.find((t) => t.name === 'research_prediction');
    toolResult = await tool.execute('wrong-request', {
      question: 'Read',
      platforms: ['kalshi'],
      detailsOnly: true,
      eventIds: [{ platform: 'kalshi', id: 'ID', outcomeIndex: 60, outcomeLabel: '60' }],
    });
    return {
      answer: 'Unsupported statement by the model',
      messages: [
        { role: 'user', content: input.message },
        {
          role: 'toolResult',
          toolName: 'research_prediction',
          details: toolResult.details,
          isError: toolResult.isError,
        },
      ],
    };
  });
  const path = '/api/chats/' + f.chat.id;
  const send = await f.write(path + '/messages', {
    message: '请只研究 Kalshi 市场 CASE-1-T60。不查盘口。',
    allowedScopes: ['predict'],
  });
  assert.equal(send.status, 200);
  assert.equal(toolResult.details.status, 'BLOCKED');
  assert.equal(toolResult.details.missing[0].field, 'PREDICTION_SELECTION_MISMATCH');
  const chat = (await send.json()).data;
  assert.equal(chat.messages.at(-1).predictionEvidence, 'UNAVAILABLE');
  assert.equal(chat.messages.at(-1).content, 'Unsupported statement by the model');
  const reloaded = await f.get(path);
  assert.equal(reloaded.status, 200);
  assert.equal((await reloaded.json()).data.messages.at(-1).predictionEvidence, 'UNAVAILABLE');
  assert.equal(f.calls(), 1);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});

async function lookupFixture(t, run) {
  const state = { reads: [], writes: 0 };
  const reject = async () => {
    state.writes++;
    throw Error('Unexpected operation');
  };
  const f = await fixture(t, run ?? reject, {
    submit: reject,
    cancel: reject,
    session: reject,
    reply: reject,
    preview: reject,
    find: async (fields, client, id, signal) => {
      state.reads.push({ fields, client, id, signal });
      if (state.release) await state.release.promise;
      return state.receipt;
    },
  });
  f.runtime.service.providers.readAccountIds = () => ['DU1', 'DU2'];
  f.runtime.service.providers.request = async (name) => {
    assert.equal(name, 'broker.accounts');
    return {
      source: 'fixture',
      mode: 'synthetic',
      receivedAt: new Date().toISOString(),
      asOf: null,
      missing: [],
      data: [{ accountId: 'DU1' }, { accountId: 'DU2' }],
    };
  };
  const store = f.runtime.service.store;
  const fields = {
    accountId: 'DU1',
    symbol: 'TEST',
    assetClass: 'STOCK',
    currency: 'USD',
    side: 'BUY',
    positionEffect: 'OPEN',
    quantity: 3,
    type: 'LIMIT',
    limitPrice: '12.34',
    timeInForce: 'DAY',
    session: 'REGULAR',
    conid: 1001,
  };
  const receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: '0',
    remainingQuantity: '3',
    snapshot: true,
  };
  state.receipt = { ...receipt, filledQuantity: '1', remainingQuantity: '2' };
  const original = {
    fields,
    status: 'ACKNOWLEDGED',
    clientOrderId: 'synthetic-101',
    brokerOrderId: '101',
    receipt,
    approval: null,
    submissionStartedAt: new Date(Date.now() - 10000).toISOString(),
    sources: [],
  };
  store.put('tradeIntent', 'lookup-101', original, 0);
  const check = (input = {}, allowedScopes = ['trade']) =>
    f.write('/api/tasks/draft_order', {
      allowedScopes,
      input: { draftId: 'lookup-101', refreshExisting: true, ...input },
    });
  const select = async (accountId, revision) => {
    const res = await f.write('/api/session/account-selection', { accountId, revision });
    assert.equal(res.status, 200, await res.clone().text());
    return (await res.json()).data;
  };
  const order = () => store.require('tradeIntent', 'lookup-101');
  t.after(() => {
    assert.equal(state.writes, 0);
    assert.equal(f.calls(), run ? 1 : 0);
  });
  return { ...f, check, select, state, order };
}
test('direct status task reads one broker receipt, repeats idempotently and preserves it separately when a later session cannot locate the order', async (t) => {
  const { state, check, order } = await lookupFixture(t);
  const initial = order();
  const a = await (await check()).json();
  assert.equal(a.ok, true);
  assert.equal(a.data.status, 'COMPLETE');
  assert.equal(a.data.data.activity, 'STATUS');
  assert.equal(a.data.data.draft.state.kind, 'PARTIALLY_FILLED');
  const saved = order();
  assert.equal(saved.revision, initial.revision + 1);
  const again = await (await check({ accountId: 'DU1' })).json();
  assert.equal(again.data.data.draft.revision, saved.revision);
  state.receipt = null;
  const missing = await (await check()).json();
  assert.equal(missing.data.status, 'PARTIAL');
  assert.equal(missing.data.data.draft.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(missing.data.data.draft.receipt.filledQuantity, '1');
  const gap = order();
  assert.equal(missing.data.data.draft.state.kind, 'UNMATCHED');
  assert.equal(gap.lookupGap.detail.kind, 'NOT_REQUESTED');
  assert.equal(new Date(gap.lookupGap.since).toISOString(), gap.lookupGap.since);
  assert.ok(Date.parse(gap.updatedAt) >= Date.parse(gap.lookupGap.since));
  assert.deepEqual(gap, {
    ...saved,
    revision: saved.revision + 1,
    updatedAt: gap.updatedAt,
    lookupGap: { detail: { kind: 'NOT_REQUESTED' }, since: gap.lookupGap.since },
  });
  const repeated = await (await check()).json();
  assert.equal(repeated.data.status, 'PARTIAL');
  assert.equal(repeated.data.data.draft.revision, gap.revision);
  assert.deepEqual(order(), gap);
  state.receipt = {
    ...saved.receipt,
    status: 'Filled',
    filledQuantity: '3',
    remainingQuantity: '0',
  };
  const final = await (await check()).json();
  assert.equal(final.data.data.draft.state.kind, 'FILLED');
  assert.equal(final.data.data.draft.executionResultIsFill, true);
  assert.equal(final.data.submitted, false);
  assert.equal(order().lookupGap, undefined);
  assert.equal(order().revision, gap.revision + 1);
  assert.equal(state.reads.length, 5);
  for (const x of [a, again, missing, repeated, final]) {
    assert.deepEqual(x.data.effects, []);
    assert.doesNotMatch(JSON.stringify(x), /challengeId|tokenHash|confirmationToken/);
  }
});
test('direct order tasks enforce session selection even without chatId, and refuse mismatched identities before gateway reads', async (t) => {
  const { state, check, select, order, write, runtime } = await lookupFixture(t);
  const original = order();
  await select('DU2', 0);
  for (const req of [{}, { accountId: 'DU1' }, { accountId: 'DU2' }]) {
    const result = await (await check(req)).json();
    assert.equal(result.data.status, 'BLOCKED');
    assert.equal(result.data.data, null);
  }
  const draft = await (
    await write('/api/tasks/draft_order', {
      input: { accountId: 'DU1', intent: { symbol: 'TEST' }, prepare: false },
      allowedScopes: ['trade'],
    })
  ).json();
  assert.equal(draft.data.status, 'BLOCKED');
  assert.equal(runtime.service.store.list('tradeIntent').length, 1);
  assert.equal(state.reads.length, 0);
  await select('DU1', 1);
  const denied = await (await check({}, ['broker'])).json();
  assert.equal(denied.data.status, 'BLOCKED');
  assert.equal((await check({ actor: 'human' })).status, 400);
  assert.deepEqual(order(), original);
  const valid = await (await check({ expectedRevision: original.revision })).json();
  assert.equal(valid.data.status, 'COMPLETE');
  assert.equal(state.reads.length, 1);
});
test('a switch away and back during direct status lookup cancels the response and prevents a stale receipt write', async (t) => {
  const { check, order, state, select } = await lookupFixture(t);
  await select('DU1', 0);
  const original = order();
  state.release = deferred();
  const late = check();
  try {
    for (let i = 0; i < 100 && !state.reads.length; i++)
      await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(state.reads.length, 1);
    await select('DU2', 1);
    await select('DU1', 2);
  } finally {
    state.release.resolve();
  }
  const response = await late;
  assert.notEqual(response.status, 200);
  assert.equal(state.reads[0].signal.aborted, true);
  assert.doesNotMatch(await response.text(), /lookup-101|DU1|Submitted|filledQuantity/);
  assert.deepEqual(order(), original);
});
test('a changed broker ID and declining observed quantities cannot replace a previous status through the task endpoint', async (t) => {
  const { order, state, check } = await lookupFixture(t);
  await check();
  const saved = order();
  for (const receipt of [
    { ...state.receipt, orderId: '102' },
    { ...state.receipt, filledQuantity: '0', remainingQuantity: '3' },
  ]) {
    state.receipt = receipt;
    const body = await (await check()).json();
    assert.equal(body.data.status, 'BLOCKED');
    assert.equal(body.data.data, null);
    assert.deepEqual(order(), saved);
  }
});

test('single lookup streams only checked facts and keeps the raw assistant response private across replay', async (t) => {
  const fake = 'fabricated confirmation and 12 fills';
  const f = await lookupFixture(t, async (input) => {
    const delta = {
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: fake },
    };
    input.onEvent(delta);
    const result = await input.tools
      .find((v) => v.name === 'draft_order')
      .execute('lookup-t', { accountId: 'DU1', draftId: 'lookup-101', refreshExisting: true });
    input.onEvent({
      type: 'tool_execution_end',
      toolCallId: 'lookup-t',
      toolName: 'draft_order',
      result,
    });
    input.onEvent(delta);
    return {
      answer: fake,
      messages: [{ role: 'assistant', content: [{ type: 'text', text: fake }] }],
    };
  });
  const body = {
    requestId: crypto.randomUUID(),
    message: '请查询 DU1 订单 lookup-101 的最新状态。',
    allowedScopes: ['trade'],
  };
  const path = '/api/chats/' + f.chat.id + '/turns';
  const queued = await f.write(path, body);
  assert.equal(queued.status, 202);
  const { turnId } = (await queued.json()).data;
  await finish(f, turnId);
  const stream = path + '/' + turnId + '/events?allowedScopes=trade';
  for (let i = 0; i < 2; i++) {
    const wire = await (await f.get(stream)).text();
    assert.doesNotMatch(wire, /fabricated|chat.turn.delta|confirmationToken/);
    const events = parseEvents(wire);
    assert.equal(events.filter((v) => v.type === 'chat.task.result').length, 1);
    const snapshot = events.find((v) => v.type === 'chat.message.snapshot');
    assert.match(snapshot?.payload.text, /合成测试.*部分成交。累计成交 1 股，剩余 2 股/);
  }
  const stored = f.runtime.service.store.require('chat', f.chat.id);
  assert.match(stored.messages.at(-1).content, /部分成交/);
  assert.match(JSON.stringify(stored.piMessages), /fabricated/);
  assert.equal(stored.events.filter((v) => v.type === 'message_update').length, 2);
  assert.equal(f.state.reads.length, 1);
  const same = await f.write(path, body);
  assert.equal((await same.json()).data.turnId, turnId);
  assert.equal(f.state.reads.length, 1);
});
test('single lookup without trade grants refuses a claimed fill without starting an order read', async (t) => {
  const f = await lookupFixture(t, async (input) => {
    input.onEvent({
      type: 'message_update',
      assistantMessageEvent: { type: 'text_delta', delta: 'fabricated fill' },
    });
    return { answer: 'fabricated fill', messages: [] };
  });
  const path = '/api/chats/' + f.chat.id + '/turns';
  const queued = await f.write(path, {
    requestId: crypto.randomUUID(),
    message: 'Please answer in English. Check order lookup-101 for DU1.',
    allowedScopes: ['compute'],
  });
  const { turnId } = (await queued.json()).data;
  await finish(f, turnId);
  const text = await (await f.get(path + '/' + turnId + '/events?allowedScopes=compute')).text();
  assert.doesNotMatch(text, /fabricated|chat.turn.delta|chat.task.result/);
  assert.match(text, /order permissions/);
  assert.equal(f.state.reads.length, 0);
});
