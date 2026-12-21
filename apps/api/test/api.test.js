import { HumanChallengeSchema } from '../../../packages/contracts/src/api.ts';
import { toPublicJson } from '../src/http.ts';
import { responseContracts } from '../src/response-contracts.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTradingApi } from '../src/app.ts';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';

const origin = 'http://127.0.0.1:3100';
const launchToken = 'isolated-test-launch-token-with-at-least-32-characters';
const token = 'a'.repeat(64);
const stock = {
  accountId: 'DU1',
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1,
};

function fixture(options = {}) {
  let now = Date.parse('2026-12-06T00:00:00Z');
  const calls = [];
  const record = {
    id: 'draft',
    revision: 1,
    status: 'PREVIEWED',
    state: { kind: 'PREVIEWED' },
    requiresHumanConfirmation: true,
    fields: stock,
    mode: 'IBKR_PAPER',
    preview: { amount: '100 USD' },
    expiresAt: new Date(now + 300000).toISOString(),
  };
  const call =
    (name, value) =>
    (...args) => {
      calls.push({ name, args });
      return typeof value === 'function' ? value(...args) : value;
    };
  const ports = {
    bootstrap: call('bootstrap', {
      capabilities: { liveTrading: false },
      runtime: {},
      settings: { revision: 0, language: 'zh', timezone: 'Asia/Shanghai' },
    }),
    chats: {
      list: call('chats.list', []),
      create: call('chats.create', ({ title }) => ({
        id: 'chat',
        revision: 1,
        title: title ?? '测试',
        status: 'IDLE',
      })),
      get: call('chats.get', { id: 'chat', messages: [] }),
      update: call('chats.update', { id: 'chat', revision: 2, title: '新标题', status: 'IDLE' }),
      send: call('chats.send', { id: 'chat', messages: [] }),
      recover: call('chats.recover', { id: 'chat', status: 'FAILED' }),
    },
    positions: {
      accounts: call('positions.accounts', []),
      brief: call('positions.brief', { available: false }),
    },
    inbox: { list: call('inbox.list', []), read: call('inbox.read', { read: true }) },
    settings: {
      get: call('settings.get', { language: 'zh' }),
      update: call('settings.update', { revision: 1 }),
    },
    orders: {
      list: call('orders.list', () => [record]),
      get: call('orders.get', () => record),
      create: call('orders.create', () => record),
      prepare: call('orders.prepare', () => record),
      update: call('orders.update', (_id, input) => {
        record.revision += 1;
        record.fields = { ...record.fields, ...input.fields };
        return record;
      }),
      discard: call('orders.discard', () => record),
      refresh: call('orders.refresh', () => record),
    },
    humanOrders: {
      review: call('human.review', (id, input) => {
        if (input.revision !== record.revision)
          throw Object.assign(new Error('private detail'), {
            code: 'VERSION_CONFLICT',
            status: 409,
          });
        record.revision += 1;
        return {
          ...record,
          id,
          state: { kind: 'AWAITING_HUMAN', action: input.action, previous: record.state },
          confirmationToken: token,
          confirmAction: input.action,
          confirmationExpiresAt: new Date(now + 120000).toISOString(),
        };
      }),
      release: call('human.release', (id, input) => ({
        id,
        revision: input.revision + 1,
        reviewReleased: true,
        orderSubmitted: false,
      })),
      confirm: call('human.confirm', (_id, input) => {
        if (input.revision !== record.revision)
          throw Object.assign(new Error('private detail'), {
            code: 'CONFIRMATION_REQUIRED',
            status: 403,
          });
        return { ...record, status: 'ACKNOWLEDGED', executionResultIsFill: false };
      }),
    },
    tasks: Object.fromEntries(
      TRADING_TASK_NAMES.map((name) => [
        name,
        call(`task.${name}`, {
          task: name,
          taskId: 'task-1',
          generatedAt: new Date(now).toISOString(),
          status: 'NEEDS_INPUT',
          data: null,
          sources: [],
          missing: [],
          warnings: [],
          nextActions: [],
          effects: [],
          submitted: false,
        }),
      ]),
    ),
  };
  options.configure?.(ports);
  const app = createTradingApi({
    ports,
    security: { origin, launchToken, now: () => now, ...options.security },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  async function login() {
    const result = await raw(`/auth?token=${launchToken}`);
    assert.equal(result.status, 303);
    const cookie = result.headers.get('set-cookie').split(';')[0];
    const session = await raw('/api/session', { headers: { cookie } });
    const csrf = (await session.json()).data.csrfToken;
    return {
      cookie,
      csrf,
      get: (path, headers = {}) => raw(path, { headers: { cookie, ...headers } }),
      post: (path, body = {}, headers = {}, method = 'POST') =>
        raw(path, {
          method,
          headers: {
            cookie,
            origin,
            'x-trading-csrf': csrf,
            'content-type': 'application/json',
            ...headers,
          },
          body: JSON.stringify(body),
        }),
    };
  }
  return {
    app,
    raw,
    login,
    calls,
    ports,
    record,
    advance: (amount) => {
      now += amount;
    },
  };
}

test('browser authentication, cookie flags, private no-store and explicit routes', async () => {
  const f = fixture();
  for (const path of [
    '/api/bootstrap',
    '/api/chats',
    '/api/inbox',
    '/api/accounts',
    '/api/orders/draft',
  ]) {
    assert.equal((await f.raw(path)).status, 401);
  }
  const invalid = await f.raw('/auth?token=invalid');
  assert.equal(invalid.status, 401);
  const login = await f.raw(`/auth?token=${launchToken}`);
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict; Path=\//);
  assert.equal(login.headers.get('referrer-policy'), 'no-referrer');
  const browser = await f.login();
  const result = await browser.get('/api/bootstrap');
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'no-store');
  assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(JSON.stringify(await result.json()).includes(launchToken), false);
  assert.equal((await browser.post('/api/operations', { operation: 'trade.confirm' })).status, 404);
  assert.equal(
    (await browser.post('/api/tasks/execute', { input: { operation: 'trade.confirm' } })).status,
    404,
  );
  assert.equal((await browser.post('/api/order-drafts/draft/confirm', {})).status, 404);
});

test('Host, Origin, fetch-site, duplicate cookie, CSRF and JSON boundaries reject before callbacks', async () => {
  const f = fixture();
  const browser = await f.login();
  const before = f.calls.length;
  for (const headers of [
    { host: 'attacker.example' },
    { origin: 'https://attacker.example' },
    { origin: '' },
    { 'x-trading-csrf': 'forged' },
    { 'content-type': 'text/plain' },
    { 'sec-fetch-site': 'cross-site' },
    { cookie: `${browser.cookie}; ${browser.cookie}` },
  ])
    assert.ok((await browser.post('/api/chats', {}, headers)).status >= 400);
  assert.equal(
    (
      await f.raw('/api/chats', {
        method: 'POST',
        headers: {
          cookie: browser.cookie,
          'x-trading-csrf': browser.csrf,
          'content-type': 'application/json',
        },
        body: '{}',
      })
    ).status,
    403,
  );
  assert.equal(f.calls.length, before);
});

test('strict resource schemas preserve supplied values and bind actor only on the server', async () => {
  const f = fixture();
  const browser = await f.login();
  assert.equal((await browser.post('/api/chats', { title: '研究', actor: 'human' })).status, 400);
  const create = await browser.post('/api/chats', { title: '研究' });
  assert.equal(create.status, 201);
  const called = f.calls.find((value) => value.name === 'chats.create');
  assert.deepEqual(called.args[0], { title: '研究' });
  assert.equal(called.args[1].actor, 'human');
  assert.equal(typeof called.args[1].humanSessionId, 'string');
  assert.equal(
    (await browser.post('/api/chats/chat', { revision: 1, title: '新标题' }, {}, 'PATCH')).status,
    200,
  );
  assert.equal((await browser.get('/api/chats?query=one&query=two')).status, 400);
  assert.equal((await browser.get('/api/chats?limit=0')).status, 400);
  assert.equal((await browser.get('/api/chats?arbitrary=1')).status, 400);
  assert.equal((await browser.get('/api/orders/bad%2Fid')).status, 400);
  assert.equal(
    (
      await browser.post(
        '/api/settings',
        { revision: 0, language: 'en', timezone: 'Not/AZone' },
        {},
        'PATCH',
      )
    ).status,
    400,
  );
});

test('declared and streamed body limits reject oversized or malformed JSON', async () => {
  const f = fixture({ security: { requestBytes: 64 } });
  const browser = await f.login();
  const headers = {
    host: '127.0.0.1:3100',
    cookie: browser.cookie,
    origin,
    'x-trading-csrf': browser.csrf,
    'content-type': 'application/json',
  };
  assert.equal((await browser.post('/api/chats', {}, { 'content-length': '1000' })).status, 413);
  assert.equal((await browser.post('/api/chats', {}, { 'content-length': '-1' })).status, 413);
  assert.equal(
    (await f.raw('/api/chats', { method: 'POST', headers, body: '{broken' })).status,
    400,
  );
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('x'.repeat(65)));
      controller.close();
    },
  });
  const response = await f.app.request(
    new Request(origin + '/api/chats', { method: 'POST', headers, body: stream, duplex: 'half' }),
  );
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, 'BODY_TOO_LARGE');
  assert.equal(f.calls.length, 0);
});

test('service errors do not disclose messages, stacks or details; DTOs exclude credential fields', async () => {
  const f = fixture({
    configure(ports) {
      ports.chats.get = () => {
        throw Object.assign(new Error('private API_KEY=abc'), {
          code: 'VERSION_CONFLICT',
          status: 409,
          details: { authorization: 'secret' },
        });
      };
      ports.inbox.list = () => ({
        orders: [],
        reconciliations: [],
        notifications: [
          {
            id: 'notice',
            revision: 1,
            read: false,
            approval: { tokenHash: 'secret' },
            nested: { confirmationToken: 'secret', value: 1 },
          },
        ],
      });
      ports.positions.accounts = () => ({ cash: Infinity });
    },
  });
  const browser = await f.login();
  const error = await browser.get('/api/chats/chat');
  assert.equal(error.status, 409);
  const body = await error.json();
  assert.equal(body.error.code, 'VERSION_CONFLICT');
  assert.deepEqual(body.error.details, {});
  assert.doesNotMatch(JSON.stringify(body), /private|secret|API_KEY/);
  assert.deepEqual((await (await browser.get('/api/inbox')).json()).data, {
    orders: [],
    reconciliations: [],
    notifications: [{ id: 'notice', revision: 1, read: false, nested: { value: 1 } }],
  });
  assert.equal((await browser.get('/api/accounts')).status, 502);
});

test('aborting a stalled JSON upload cancels its pending read without calling a service', async () => {
  const f = fixture();
  const browser = await f.login();
  const controller = new AbortController();
  let cancelCount = 0;
  let markReading;
  const reading = new Promise((resolve) => {
    markReading = resolve;
  });
  const body = new ReadableStream({
    pull() {
      markReading();
    },
    cancel() {
      cancelCount++;
    },
  });
  const before = f.calls.length;
  const pending = f.raw('/api/chats', {
    method: 'POST',
    body,
    duplex: 'half',
    signal: controller.signal,
    headers: {
      cookie: browser.cookie,
      origin,
      'x-trading-csrf': browser.csrf,
      'content-type': 'application/json',
    },
  });
  await reading;
  controller.abort();
  const response = await pending;
  assert.equal(response.status, 499);
  assert.equal(cancelCount, 1);
  assert.equal(f.calls.length, before);
});

for (const reason of ['logout', 'shutdown']) {
  test(
    'a stalled authenticated upload is released on ' + reason + ' before its service can run',
    async () => {
      const lifetime = new AbortController();
      const f = fixture({ security: { signal: lifetime.signal } });
      const session = await f.login();
      const other = await f.login();
      const before = f.calls.length;
      let cancelled = 0;
      let stream;
      const pending = f.raw('/api/chats', {
        method: 'POST',
        headers: {
          cookie: session.cookie,
          origin,
          'x-trading-csrf': session.csrf,
          'content-type': 'application/json',
        },
        body: new ReadableStream({
          start(controller) {
            stream = controller;
            controller.enqueue(new TextEncoder().encode('{}'));
          },
          cancel() {
            cancelled++;
          },
        }),
        duplex: 'half',
      });
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(cancelled, 0);
      if (reason === 'logout') assert.equal((await session.post('/api/logout')).status, 200);
      else lifetime.abort();
      const result = await pending;
      assert.equal(result.status, 499);
      assert.equal((await result.json()).error.code, 'CANCELLED');
      assert.equal(cancelled, 1);
      assert.throws(() => stream.close(), TypeError);
      assert.equal(f.calls.length, before);
      assert.equal((await session.get('/api/session')).status, reason === 'logout' ? 401 : 503);
      assert.equal((await other.get('/api/session')).status, reason === 'logout' ? 200 : 503);
    },
  );
}

test('task endpoints use the shared ten-task contracts and validate both boundaries', async () => {
  const f = fixture();
  const browser = await f.login();
  const response = await browser.post('/api/tasks/research_market', {
    input: { question: 'Calculate only' },
    allowedScopes: ['compute'],
  });
  assert.equal(response.status, 200);
  const call = f.calls.find((value) => value.name === 'task.research_market');
  assert.deepEqual(call.args[1].allowedScopes, ['compute']);
  assert.equal(call.args[1].actor, undefined);
  assert.equal(
    (
      await browser.post('/api/tasks/research_market', {
        input: { question: 'Do it', operation: 'trade.confirm' },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await browser.post('/api/tasks/draft_order', {
        input: { actor: 'human', confirmationToken: token },
      })
    ).status,
    400,
  );
  f.ports.tasks.research_market = async () => ({
    task: 'other',
    data: { confirmationToken: token },
  });
  assert.equal(
    (await browser.post('/api/tasks/research_market', { input: { question: 'Research' } })).status,
    502,
  );
  assert.equal(TRADING_TASK_NAMES.length, 10);
});

test('human challenge is session-bound, opaque and consumed before concurrent confirmations', async () => {
  const f = fixture();
  const browser = await f.login();
  const other = await f.login();
  const review = await browser.post('/api/human/order-drafts/draft/challenge', {
    revision: 1,
    action: 'SUBMIT',
  });
  assert.equal(review.status, 200);
  const data = (await review.json()).data;
  assert.equal(data.order.fields.accountId, 'DU1');
  assert.deepEqual(data.triggerScope, {
    orderType: 'LIMIT',
    maxLegs: 1,
    brokerTriggers: 'NONE',
    automaticOrders: 0,
    canRestUntilExpiry: true,
  });
  assert.equal(data.action, 'SUBMIT');
  assert.doesNotMatch(JSON.stringify(data), new RegExp(token));
  assert.equal(data.order.confirmationToken, undefined);
  const input = { revision: data.revision, challengeId: data.challengeId, accepted: true };
  assert.equal((await other.post('/api/human/order-drafts/draft/confirm', input)).status, 403);
  assert.equal((await browser.post('/api/human/order-drafts/other/confirm', input)).status, 403);
  assert.equal(
    (await browser.post('/api/human/order-drafts/draft/confirm', { ...input, actor: 'human' }))
      .status,
    400,
  );
  assert.equal(
    (await browser.post('/api/human/order-drafts/draft/confirm', { ...input, accepted: false }))
      .status,
    400,
  );
  const results = await Promise.all([
    browser.post('/api/human/order-drafts/draft/confirm', input),
    browser.post('/api/human/order-drafts/draft/confirm', input),
  ]);
  assert.deepEqual(results.map((result) => result.status).sort(), [200, 403]);
  assert.equal(f.calls.filter((value) => value.name === 'human.confirm').length, 1);
  assert.equal(
    f.calls.find((value) => value.name === 'human.confirm').args[1].confirmationToken,
    token,
  );
});

test('expired, edited and restarted human challenges cannot reach confirmation', async () => {
  for (const action of ['expire', 'edit', 'restart']) {
    const f = fixture();
    const browser = await f.login();
    const challenge = (
      await (
        await browser.post('/api/human/order-drafts/draft/challenge', {
          revision: 1,
          action: 'SUBMIT',
        })
      ).json()
    ).data;
    const input = {
      revision: challenge.revision,
      challengeId: challenge.challengeId,
      accepted: true,
    };
    if (action === 'expire') f.advance(120001);
    if (action === 'edit')
      assert.equal(
        (
          await browser.post(
            '/api/order-drafts/draft',
            { revision: challenge.revision, fields: { quantity: 2 } },
            {},
            'PATCH',
          )
        ).status,
        200,
      );
    const response =
      action === 'restart'
        ? await (await fixture().login()).post('/api/human/order-drafts/draft/confirm', input)
        : await browser.post('/api/human/order-drafts/draft/confirm', input);
    assert.equal(response.status, 403, action);
    assert.equal(f.calls.filter((value) => value.name === 'human.confirm').length, 0);
  }
});

test('human challenges bind their action, effective state, identity and expiry to the displayed order', async () => {
  const f = fixture();
  const browser = await f.login();
  const response = await browser.post('/api/human/order-drafts/draft/challenge', {
    revision: 1,
    action: 'SUBMIT',
  });
  const { data } = await response.json();
  assert.equal(response.status, 200);
  assert.equal(HumanChallengeSchema.safeParse(data).success, true);
  for (const change of [
    (c) => {
      c.id = 'other';
    },
    (c) => {
      c.revision++;
    },
    (c) => {
      c.action = 'REPLY';
    },
    (c) => {
      c.challengeId = 'short';
    },
    (c) => {
      c.triggerScope.canRestUntilExpiry = false;
    },
    (c) => {
      c.triggerScope.brokerTriggers = 'OCO';
    },
    (c) => {
      c.triggerScope.maxLegs = 2;
    },
    (c) => {
      c.triggerScope.automaticOrders = 1;
    },
    (c) => {
      c.order.mode = 'LIVE';
    },
    (c) => {
      c.order.confirmAction = 'CANCEL';
    },
    (c) => {
      c.order.state.previous.kind = 'ACKNOWLEDGED';
    },
    (c) => {
      c.order.status = 'AWAITING_BROKER_REPLY';
    },
    (c) => {
      c.order.requiresHumanConfirmation = false;
    },
    (c) => {
      c.order.approval = {};
    },
    (c) => {
      c.order.confirmationToken = token;
    },
    (c) => {
      c.order.fields.limitPrice = undefined;
    },
    (c) => {
      c.order.fields.assetClass = 'OPTION';
    },
    (c) => {
      c.order.fields.right = 'PUT';
    },
    (c) => {
      c.order.fields.type = 'STOP';
    },
    (c) => {
      c.order.lookupGap = {};
    },
    (c) => {
      c.order.preview = null;
    },
    (c) => {
      c.order.expiresAt = '2026-12-06T00:00:05Z';
    },
    (c) => {
      c.expiresAt = '2026-12-06T00:02:01Z';
    },
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.equal(HumanChallengeSchema.safeParse(altered).success, false, String(change));
  }
  assert.equal(f.calls.filter((x) => x.name === 'human.confirm').length, 0);
});

test('a warning or cancellation card cannot omit the target and may outlive the preview only to decline or cancel', async () => {
  for (const action of ['REPLY', 'DECLINE', 'CANCEL']) {
    const f = fixture();
    const cancel = action === 'CANCEL';
    const status = cancel ? 'ACKNOWLEDGED' : 'AWAITING_BROKER_REPLY';
    Object.assign(f.record, {
      status,
      state: cancel
        ? { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 1 }
        : { kind: status },
      ...(cancel
        ? { fields: { ...stock, quantity: 2 }, brokerOrderId: '101' }
        : { warnings: ['Synthetic warning'] }),
      ...(action !== 'REPLY' ? { expiresAt: '2000-01-01T00:00:00Z' } : {}),
    });
    const browser = await f.login();
    const response = await browser.post('/api/human/order-drafts/draft/challenge', {
      revision: 1,
      action,
    });
    assert.equal(response.status, 200, action);
    const { data } = await response.json();
    assert.equal(data.triggerScope.canRestUntilExpiry, action === 'REPLY');
    assert.ok(HumanChallengeSchema.safeParse(data).success);
    if (cancel) delete data.order.brokerOrderId;
    else data.order.warnings = ['  '];
    assert.equal(HumanChallengeSchema.safeParse(data).success, false);
    assert.equal(f.calls.filter((x) => x.name === 'human.confirm').length, 0);
  }
});

test('a different valid set of order terms cannot be substituted while issuing a challenge', async () => {
  for (const change of [
    (order) => {
      order.revision--;
    },
    (order) => {
      order.revision++;
    },
    (order) => {
      order.fields.accountId = 'DU2';
    },
    (order) => {
      order.fields.limitPrice = '110.00';
    },
    (order) => {
      order.fields.side = 'SELL';
    },
    (order) => {
      order.fields.conid = 999;
    },
    (order) => {
      order.fields.timeInForce = 'GTC';
    },
    (order) => {
      order.preview.amount = '200 USD';
    },
    (order) => {
      order.expiresAt = '2026-12-06T00:10:00Z';
    },
  ]) {
    const f = fixture({
      configure(ports) {
        const review = ports.humanOrders.review;
        ports.humanOrders.review = async (...args) => {
          const order = structuredClone(await review(...args));
          change(order);
          return order;
        };
      },
    });
    const browser = await f.login();
    const response = await browser.post('/api/human/order-drafts/draft/challenge', {
      revision: 1,
      action: 'SUBMIT',
    });
    assert.equal(response.status, 502, String(change));
    assert.equal((await response.json()).error.code, 'INVALID_RESPONSE');
    assert.equal(f.calls.filter((x) => x.name === 'human.confirm').length, 0);
  }
});

test('a mismatched account or stale revision cannot even freeze a review', async () => {
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
    },
  });
  const browser = await f.login();
  const path = '/api/human/order-drafts/draft/challenge';
  assert.equal((await browser.post(path, { revision: 2, action: 'SUBMIT' })).status, 409);
  const switched = await browser.post('/api/session/account-selection', {
    revision: 0,
    accountId: 'DU2',
  });
  assert.equal(switched.status, 200);
  assert.equal((await browser.post(path, { revision: 1, action: 'SUBMIT' })).status, 403);
  assert.equal(f.calls.filter((x) => x.name === 'human.review').length, 0);
  assert.equal(f.record.revision, 1);
});

test('no live-account draft or malformed review can issue a confirmation', async () => {
  const f = fixture({
    configure(ports) {
      ports.humanOrders.review = () => ({
        id: 'draft',
        revision: 2,
        mode: 'LIVE',
        fields: { accountId: 'U1' },
        confirmationToken: token,
        confirmAction: 'SUBMIT',
        confirmationExpiresAt: '2030-01-01T00:00:00Z',
      });
    },
  });
  const browser = await f.login();
  assert.equal(
    (await browser.post('/api/order-drafts', { fields: { ...stock, accountId: 'U1' } })).status,
    400,
  );
  assert.equal(
    (
      await browser.post('/api/human/order-drafts/draft/challenge', {
        revision: 1,
        action: 'SUBMIT',
      })
    ).status,
    502,
  );
  assert.equal(f.calls.filter((value) => value.name === 'human.confirm').length, 0);
});

test('chat cancellation reaches only its own running turn and does not cancel an order', async () => {
  let started;
  const ready = new Promise((resolve) => {
    started = resolve;
  });
  const f = fixture({
    configure(ports) {
      ports.chats.send = async (_id, _input, context) => {
        started();
        return new Promise((_resolve, reject) =>
          context.signal.addEventListener('abort', () => reject(context.signal.reason), {
            once: true,
          }),
        );
      };
    },
  });
  const browser = await f.login();
  const other = await f.login();
  const running = browser.post('/api/chats/chat/messages', { message: 'Research' });
  await ready;
  assert.equal(
    (await browser.post('/api/chats/chat/messages', { message: 'Duplicate' })).status,
    409,
  );
  assert.equal((await other.post('/api/chats/chat/cancel')).status, 403);
  const cancel = await browser.post('/api/chats/chat/cancel');
  assert.equal(cancel.status, 200);
  assert.equal((await cancel.json()).data.orderCancellation, false);
  assert.equal((await running).status, 499);
  assert.equal((await browser.post('/api/chats/chat/cancel')).status, 409);
  assert.equal(
    f.calls.some((call) => call.name === 'human.confirm'),
    false,
  );
});

test('logout and session expiry revoke subsequent requests without touching data', async () => {
  const f = fixture({ security: { sessionTtlMs: 1000 } });
  const browser = await f.login();
  assert.equal((await browser.post('/api/logout')).status, 200);
  assert.equal((await browser.get('/api/chats')).status, 401);
  const other = await f.login();
  f.advance(1001);
  assert.equal((await other.get('/api/chats')).status, 401);
  assert.equal(f.calls.length, 0);
});

test('task route propagates server trace, ignores spoofed headers and rejects inconsistent diagnostics', async () => {
  const { createTradingTasks } = await import('../../../packages/application/src/trading-tasks.ts');
  const core = createTradingTasks({ now: () => 0, createId: () => 'task-http-test' });
  const f = fixture({
    configure(ports) {
      ports.tasks = core;
    },
  });
  const client = await f.login();
  const response = await client.post(
    '/api/tasks/assess_position',
    { input: { symbol: 'AAA' }, allowedScopes: [] },
    { 'x-trace-id': 'forged-header' },
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.diagnostics.traceId, body.traceId);
  assert.notEqual(body.traceId, 'forged-header');
  assert.equal(body.data.taskId, 'task-http-test');
  const forged = await client.post('/api/tasks/assess_position', {
    input: { symbol: 'AAA' },
    allowedScopes: [],
    traceId: 'forged-body',
  });
  assert.equal(forged.status, 400);
  f.ports.tasks.assess_position = async () => ({
    ...body.data,
    diagnostics: { traceId: 'wrong-request', accounts: [] },
  });
  const mismatch = await client.post('/api/tasks/assess_position', {
    input: { symbol: 'AAA' },
    allowedScopes: [],
  });
  assert.equal(mismatch.status, 502);
  assert.equal((await mismatch.json()).error.code, 'INVALID_RESPONSE');
});

const accountCatalogue = async () => ({
  accounts: [{ accountId: 'DU1' }, { accountId: 'DU2' }],
  unavailable: null,
});

test('account selection is authenticated, strictly validated, session-bound and invalidates old confirmation', async () => {
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
    },
  });
  assert.equal((await f.raw('/api/session/account-selection')).status, 401);
  const browser = await f.login();
  const other = await f.login();
  const read = async (b) => (await (await b.get('/api/session/account-selection')).json()).data;
  assert.deepEqual(await read(browser), { revision: 0, accountId: null });
  assert.equal((await browser.get('/api/session/account-selection?actor=human')).status, 400);
  assert.equal(
    (
      await browser.post('/api/session/account-selection', {
        revision: 0,
        accountId: 'DU1',
        actor: 'human',
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await browser.post(
        '/api/session/account-selection',
        { revision: 0, accountId: 'DU1' },
        { 'x-trading-csrf': 'forged' },
      )
    ).status,
    403,
  );
  const review = (
    await (
      await browser.post('/api/human/order-drafts/draft/challenge', {
        revision: 1,
        action: 'SUBMIT',
      })
    ).json()
  ).data;
  const select = await browser.post('/api/session/account-selection', {
    revision: 0,
    accountId: 'DU2',
  });
  assert.equal(select.status, 200);
  assert.deepEqual(await read(browser), { revision: 1, accountId: 'DU2' });
  assert.deepEqual(await read(other), { revision: 0, accountId: null });
  assert.equal(
    (await browser.post('/api/session/account-selection', { revision: 0, accountId: 'DU1' }))
      .status,
    409,
  );
  const rejected = await browser.post('/api/human/order-drafts/draft/confirm', {
    revision: review.revision,
    challengeId: review.challengeId,
    accepted: true,
  });
  assert.equal(rejected.status, 409);
  assert.equal((await rejected.json()).error.code, 'ACCOUNT_SELECTION_CHANGED');
  assert.equal(f.calls.filter((call) => call.name === 'human.confirm').length, 0);
  assert.equal(
    (
      await browser.post('/api/human/order-drafts/draft/challenge', {
        revision: f.record.revision,
        action: 'SUBMIT',
      })
    ).status,
    403,
  );
  await browser.post('/api/session/account-selection', { revision: 1, accountId: 'DU1' });
  const fresh = await browser.post('/api/human/order-drafts/draft/challenge', {
    revision: f.record.revision,
    action: 'SUBMIT',
  });
  assert.equal(fresh.status, 200);
  const data = (await fresh.json()).data;
  assert.equal(
    (
      await browser.post('/api/human/order-drafts/draft/confirm', {
        revision: data.revision,
        challengeId: data.challengeId,
        accepted: true,
      })
    ).status,
    200,
  );
  assert.equal(f.calls.filter((call) => call.name === 'human.confirm').length, 1);
});

test('an account change during review cannot publish a usable late challenge', async () => {
  let release;
  let entered;
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
      const review = ports.humanOrders.review;
      ports.humanOrders.review = async (...args) => {
        entered();
        await new Promise((resolve) => {
          release = resolve;
        });
        return review(...args);
      };
    },
  });
  const browser = await f.login();
  const pending = browser.post('/api/human/order-drafts/draft/challenge', {
    revision: 1,
    action: 'SUBMIT',
  });
  await waiting;
  await browser.post('/api/session/account-selection', { revision: 0, accountId: 'DU2' });
  release();
  const response = await pending;
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'ACCOUNT_SELECTION_CHANGED');
  assert.equal(f.calls.filter((call) => call.name === 'human.confirm').length, 0);
});

test('switching during an already confirmed request signals cancellation and never grants a second submission', async () => {
  let entered;
  let release;
  let confirmationSignal;
  const waiting = new Promise((resolve) => {
    entered = resolve;
  });
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
      ports.humanOrders.confirm = async (_id, _input, context) => {
        confirmationSignal = context.signal;
        entered();
        await new Promise((resolve) => {
          release = resolve;
        });
        context.signal.throwIfAborted();
        return {};
      };
    },
  });
  const browser = await f.login();
  const review = (
    await (
      await browser.post('/api/human/order-drafts/draft/challenge', {
        revision: 1,
        action: 'SUBMIT',
      })
    ).json()
  ).data;
  const body = { revision: review.revision, challengeId: review.challengeId, accepted: true };
  const pending = browser.post('/api/human/order-drafts/draft/confirm', body);
  await waiting;
  await browser.post('/api/session/account-selection', { revision: 0, accountId: 'DU2' });
  assert.equal(confirmationSignal.aborted, true);
  release();
  assert.notEqual((await pending).status, 200);
  assert.equal((await browser.post('/api/human/order-drafts/draft/confirm', body)).status, 403);
});

function allRoutesFixture() {
  const reached = [];
  const missing = (name) =>
    new Proxy(
      {},
      {
        get: (_port, key) => () => {
          reached.push(name + '.' + String(key));
          throw new Error('A business port was called before validation');
        },
      },
    );
  const f = fixture({
    configure(ports) {
      for (const name of [
        'wheelRolls',
        'ledgerDelivery',
        'stockCosts',
        'longOption',
        'ledgerOptionOpen',
        'ledgerOptionClose',
        'brokerReadConnection',
        'personalData',
        'personalRecords',
        'ledgerCorrections',
        'ledgerOpening',
        'reconciliation',
        'strategyAllocation',
        'executionBudgets',
        'fundingTracking',
        'paperAmendments',
        'paperConversions',
        'strategyArena',
        'personalCapabilities',
        'researchMemory',
        'watchlist',
        'localPaper',
        'orderStudies',
        'conditionalWorkspace',
        'strategyControls',
        'chatJobs',
        'notificationRetention',
        'notificationPush',
        'library',
        'monitoring',
        'profile',
        'ledgerBindings',
        'workspace',
        'search',
        'shares',
        'researchFollow',
      ])
        ports[name] = missing(name);
      ports.inbox.notifications = missing('inbox').notifications;
    },
  });
  const routes = f.app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/'));
  return { f, routes, reached };
}
function renderPath(path) {
  return path.replace(/:[A-Za-z0-9_]+/g, 'item');
}

test('every installed private route rejects unknown queries, broken path segments and unknown write fields before a business call', async (t) => {
  const { routes, reached, f } = allRoutesFixture();
  const user = await f.login();
  assert.deepEqual(
    [...responseContracts.keys()].sort(),
    routes.map((r) => r.method + ' ' + r.path).sort(),
  );
  const checks = { query: 0, parameter: 0, body: 0 };
  for (const { method, path } of routes) {
    const send = (url, body) =>
      method === 'GET' ? user.get(url) : user.post(url, body, {}, method);
    const assertInvalid = async (kind, url, body) => {
      const response = await send(url, body);
      const value = await response.json();
      assert.equal(response.status, 400, [method, path, kind, value.error?.code].join(' '));
      assert.equal(value.ok, false);
      assert.match(value.error.code, /^[A-Z][A-Z0-9_]+$/);
      assert.ok(value.traceId);
      assert.doesNotMatch(JSON.stringify(value), /untrusted_marker/);
      checks[kind]++;
    };
    await assertInvalid('query', renderPath(path) + '?unknown=untrusted_marker', {});
    if (path.includes(':'))
      await assertInvalid('parameter', path.replace(/:[A-Za-z]+/g, '%2F'), {});
    if (method !== 'GET')
      await assertInvalid('body', renderPath(path), { unknown: 'untrusted_marker' });
  }
  t.diagnostic(JSON.stringify(checks));
  assert.ok(checks.query >= 172 && checks.parameter >= 60 && checks.body >= 130);
  assert.deepEqual(reached, []);
  assert.deepEqual(f.calls, []);
});

test('malformed request bytes, escaped duplicate names and ambiguous nested objects are rejected without forwarding', async () => {
  const f = fixture();
  const user = await f.login();
  for (const body of [
    '{"title":"a","t\\u0069tle":"b"}',
    '{"title":1e999}',
    '{"unknown":{"x":1,"x":2}}',
    '['.repeat(129) + '0' + ']'.repeat(129),
    Uint8Array.from([123, 34, 116, 105, 116, 108, 101, 34, 58, 34, 255, 34, 125]),
  ]) {
    const result = await f.raw('/api/chats', {
      method: 'POST',
      body,
      headers: {
        cookie: user.cookie,
        origin,
        'x-trading-csrf': user.csrf,
        'content-type': 'application/json',
      },
    });
    assert.equal(result.status, 400);
    assert.equal((await result.json()).error.code, 'INVALID_JSON');
  }
  assert.deepEqual(f.calls, []);
});

test('query grammar rejects signed, decimal, exponential, non-UTF8, duplicate and out-of-range parameters before reads', async () => {
  const { f, reached } = allRoutesFixture();
  const user = await f.login();
  for (const path of [
    '/api/inbox?offset=-0',
    '/api/inbox?offset=1e2',
    '/api/inbox?limit=1.0',
    '/api/inbox?offset=1000001',
    '/api/inbox?limit=%FF',
    '/api/inbox?limit=1&%6Cimit=2',
    '/api/chats?q=%00',
    '/api/chats/%5Cbad',
    '/api/chats/%FF',
    '/api/positions/brief?accountId=A_B',
    '/api/accounts?accountId=DU%201',
    '/api/watchlist?limit=+3',
    '/api/strategies?offset=0x02',
    '/api/strategy-allocations?allowedScopes=market,market',
    '/api/strategy-monitors?allowedScopes=broker,',
    '/api/chats/item/turns/current?allowedScopes=market,market',
    '/api/chats/item/turns/turn/events?after=9007199254740992',
  ]) {
    const response = await user.get(path);
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).ok, false);
  }
  assert.deepEqual(reached, []);
  assert.deepEqual(f.calls, []);
  const ok = await user.get('/api/chats?offset=0&limit=200');
  assert.equal(ok.status, 200);
  assert.equal(f.calls[0].args[0].limit, 200);
});

const turnEvent = (sequence, overrides = {}) => ({
  schemaVersion: 1,
  eventId: 'e' + sequence,
  sequence,
  createdAt: '2026-12-06T00:00:00Z',
  taskId: 'turn',
  chatId: 'chat',
  entityId: 'turn',
  entityVersion: 1,
  correlationId: 'source-trace',
  causationId: null,
  type: 'chat.turn.completed',
  payload: {},
  requiredScopes: ['market'],
  ...overrides,
});
const turnPage = (events, overrides = {}) => ({
  events,
  status: 'COMPLETED',
  lastEventId: 2,
  hasMore: false,
  resumed: true,
  ...overrides,
});
test('the first SSE page must progress and match the owner, scope, sequence and high-water mark before headers are emitted', async () => {
  let page;
  const f = fixture({
    configure(ports) {
      ports.chatJobs = { read: () => page };
    },
  });
  const user = await f.login();
  for (page of [
    turnPage([turnEvent(2, { chatId: 'other' })]),
    turnPage([turnEvent(2, { taskId: 'other' })]),
    turnPage([turnEvent(2, { requiredScopes: ['trade'] })]),
    turnPage([turnEvent(2), turnEvent(2)]),
    turnPage([turnEvent(3)]),
    turnPage([turnEvent(1)]),
    turnPage([], { hasMore: true }),
    turnPage([turnEvent(2)], { hasMore: true }),
    turnPage([], { lastEventId: 0 }),
  ]) {
    const response = await user.get(
      '/api/chats/chat/turns/turn/events?after=1&allowedScopes=market',
    );
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error.code, 'INVALID_RESPONSE');
  }
  assert.deepEqual(f.calls, []);
});

test('a regressing event page after headers signals an interruption without emitting its body or calling a job twice', async () => {
  const calls = [];
  const f = fixture({
    configure(ports) {
      ports.chatJobs = {
        read: ({ after }) => {
          calls.push(after);
          return after === 0
            ? turnPage(
                [turnEvent(1, { type: 'chat.turn.running', payload: { status: 'RUNNING' } })],
                { lastEventId: 4, hasMore: true },
              )
            : turnPage([turnEvent(2, { payload: { text: 'must-not-emit' } })]);
        },
      };
    },
  });
  const user = await f.login();
  const response = await user.get('/api/chats/chat/turns/turn/events?after=0&allowedScopes=market');
  assert.equal(response.status, 200);
  const stream = await response.text();
  assert.match(stream, /chat.turn.running/);
  assert.match(stream, /stream.error/);
  assert.doesNotMatch(stream, /must-not-emit/);
  assert.deepEqual(calls, [0, 1]);
  assert.deepEqual(f.calls, []);
});

test('all registered JSON response contracts reject non-record or malformed roots, and service mismatches carry a trace without the bad body', async () => {
  for (const [name, schema] of responseContracts) {
    for (const invalid of [true, 123, 'bad', { untrusted_marker: 'hidden' }])
      assert.equal(schema.safeParse(invalid).success, false, name);
  }
  const f = fixture({
    configure(ports) {
      ports.settings.get = () => ({ revision: 0, timezone: 'not-a-timezone', language: 'en' });
      ports.positions.accounts = () => ({
        accounts: [{ accountId: 'DU1' }, { accountId: 'DU1' }],
        snapshots: [],
        unavailable: null,
      });
      ports.chats.get = () => ({
        id: 'chat',
        revision: 1,
        title: 'untrusted_marker',
        status: 'IDLE',
        messages: [{ role: 'user', content: 'secret', createdAt: '2026-02-30T00:00:00Z' }],
      });
      ports.orders.get = () => ({ id: 'draft', revision: 1, status: 'INVALID', fields: stock });
      ports.inbox.list = () => ({
        notifications: [{ id: 'n1', read: 1, revision: 0 }],
        orders: [],
        reconciliations: [],
      });
    },
  });
  const user = await f.login();
  for (const path of [
    '/api/settings',
    '/api/accounts',
    '/api/chats/chat',
    '/api/orders/draft',
    '/api/inbox',
  ]) {
    const response = await user.get(path);
    const data = await response.json();
    assert.equal(response.status, 502, path);
    assert.equal(data.error.code, 'INVALID_RESPONSE');
    assert.ok(data.traceId);
    assert.doesNotMatch(JSON.stringify(data), /untrusted_marker|secret|not-a-timezone|DU1/);
  }
});

test('DTO projection rejects unsupported objects instead of returning an empty object', () => {
  for (const value of [new Date(), new Map(), new Set(), new Uint8Array([1]), NaN, Infinity]) {
    assert.throws(() => toPublicJson({ nested: [value] }), {
      code: 'INVALID_RESPONSE',
      status: 502,
    });
  }
  assert.deepEqual(
    toPublicJson({ status: 'ok', password: 'masked', nested: [{ apiKey: 'private', value: 1 }] }),
    { status: 'ok', nested: [{ value: 1 }] },
  );
});

test('session-specific review release cannot affect a different order, consume another browser card or race confirmation twice', async () => {
  const f = fixture();
  const owner = await f.login();
  const other = await f.login();
  const root = '/api/human/order-drafts/draft/';
  const card = (
    await (await owner.post(root + 'challenge', { revision: 1, action: 'SUBMIT' })).json()
  ).data;
  const input = { revision: card.revision, challengeId: card.challengeId };
  assert.equal((await other.post(root + 'release', input)).status, 403);
  assert.equal((await owner.post('/api/human/order-drafts/other/release', input)).status, 403);
  assert.equal(
    (await owner.post(root + 'release', input, { 'x-trading-csrf': 'wrong' })).status,
    403,
  );
  assert.equal(
    (await owner.post(root + 'release', { ...input, confirmationToken: 'private' })).status,
    400,
  );
  const results = await Promise.all([
    owner.post(root + 'release', input),
    owner.post(root + 'confirm', { ...input, accepted: true }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 403]);
  assert.equal(
    f.calls.filter((c) => ['human.release', 'human.confirm'].includes(c.name)).length,
    1,
  );
  assert.equal((await owner.post(root + 'confirm', { ...input, accepted: true })).status, 403);
});
test('an inconsistent review-release acknowledgement is rejected and cannot rearm the browser confirmation', async () => {
  const f = fixture({
    configure: (ports) => {
      ports.humanOrders.release = () => ({
        id: 'another',
        revision: 3,
        reviewReleased: true,
        orderSubmitted: false,
      });
    },
  });
  const browser = await f.login();
  const root = '/api/human/order-drafts/draft/';
  const card = (
    await (await browser.post(root + 'challenge', { revision: 1, action: 'SUBMIT' })).json()
  ).data;
  const input = { revision: card.revision, challengeId: card.challengeId };
  assert.equal((await browser.post(root + 'release', input)).status, 502);
  assert.equal((await browser.post(root + 'confirm', { ...input, accepted: true })).status, 403);
});

async function selectedOrders() {
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
    },
  });
  const b = await f.login();
  const choose = async (accountId, revision) => {
    const response = await b.post('/api/session/account-selection', { accountId, revision });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const rows = [
    f.record,
    { ...f.record, id: 'other', fields: { ...stock, accountId: 'DU2' } },
    { ...f.record, id: 'unbound', fields: { symbol: 'TEST' } },
  ];
  f.ports.orders.list = () => rows;
  f.ports.inbox.list = () => ({ orders: rows, notifications: [], reconciliations: [] });
  return { ...f, b, choose };
}
test('order selections filter server-returned lists, inbox orders and detail routes without changing other browser sessions', async () => {
  const { b, choose, login } = await selectedOrders();
  const other = await login();
  await choose('DU2', 0);
  for (const path of ['/api/order-drafts', '/api/inbox']) {
    const ids = async (browser) => {
      const response = await browser.get(path);
      assert.equal(response.status, 200);
      const { data } = await response.json();
      return (data.orders ?? data).map((o) => o.id);
    };
    assert.deepEqual(await ids(b), ['other']);
    assert.deepEqual(await ids(other), ['draft', 'other', 'unbound']);
  }
  for (const path of ['/api/order-drafts/draft', '/api/orders/draft']) {
    const blocked = await b.get(path);
    assert.equal(blocked.status, 403);
    assert.doesNotMatch(await blocked.text(), /DU1|AAPL/);
    assert.equal((await other.get(path)).status, 200);
  }
  await choose('DU1', 1);
  assert.equal((await b.get('/api/orders/draft')).status, 200);
  await choose(null, 2);
  const restored = await (await b.get('/api/order-drafts')).json();
  assert.equal(restored.data.length, 3);
});
test('order selections prevent mismatched editing, preview, refresh and discard before any invalidation or business call', async () => {
  const { b, choose, calls } = await selectedOrders();
  await choose('DU2', 0);
  const requests = [
    ['/api/order-drafts', { fields: stock }],
    ['/api/order-drafts/draft/edit-preview', { fields: { quantity: 3 }, revision: 1 }],
    ['/api/order-drafts/draft', { fields: { quantity: 3 }, revision: 1 }, 'PATCH'],
    ['/api/order-drafts/draft/preview', { revision: 1 }],
    ['/api/order-drafts/draft/discard', { revision: 1 }],
    ['/api/orders/draft/refresh', {}],
  ];
  for (const [path, body, method] of requests) {
    const res = await b.post(path, body, {}, method);
    assert.equal(res.status, 403, path);
    assert.equal((await res.json()).error.code, 'ACCOUNT_SELECTION_MISMATCH');
  }
  await choose('DU1', 1);
  for (const input of [{ fields: { accountId: 'DU2' } }, { fields: {}, clear: ['accountId'] }]) {
    const res = await b.post('/api/order-drafts/draft', { revision: 1, ...input }, {}, 'PATCH');
    assert.equal(res.status, 403);
  }
  assert.equal(
    calls.filter((c) => c.name.startsWith('orders.') && c.name !== 'orders.get').length,
    0,
  );
  const ok = await b.post(
    '/api/order-drafts/draft',
    { fields: { quantity: 3 }, revision: 1 },
    {},
    'PATCH',
  );
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).data.fields.quantity, 3);
});
test('order selections abort late order results across switches and validate returned ownership', async () => {
  const { b, choose, ports, record } = await selectedOrders();
  await choose('DU1', 0);
  let entered;
  let release;
  const ready = new Promise((r) => {
    entered = r;
  });
  const gate = new Promise((r) => {
    release = r;
  });
  let signal;
  ports.orders.refresh = async (_id, human) => {
    signal = human.signal;
    entered();
    await gate;
    return record;
  };
  const delayed = b.post('/api/orders/draft/refresh');
  await ready;
  await choose('DU2', 1);
  await choose('DU1', 2);
  release();
  const response = await delayed;
  assert.equal(signal.aborted, true);
  assert.equal(response.status, 409);
  assert.doesNotMatch(await response.text(), /AAPL|DU1/);
  ports.orders.refresh = () => ({ ...record, fields: { ...stock, accountId: 'DU2' } });
  assert.equal((await b.post('/api/orders/draft/refresh')).status, 403);
  ports.orders.previewEdit = () => ({
    id: 'draft',
    revision: 1,
    before: stock,
    after: { ...stock, accountId: 'DU2' },
  });
  assert.equal(
    (await b.post('/api/order-drafts/draft/edit-preview', { fields: { quantity: 3 }, revision: 1 }))
      .status,
    403,
  );
});

test('IBKR option reads require matching session selection and keep identity outside tool arguments', async () => {
  const f = fixture({
    configure: (ports) => {
      ports.positions.accounts = accountCatalogue;
    },
  });
  const b = await f.login();
  const select = async (accountId, revision) => {
    const response = await b.post('/api/session/account-selection', { accountId, revision });
    assert.equal(response.status, 200);
    return (await response.json()).data;
  };
  const chosen = await select('DU1', 0);
  const input = { question: 'Option months', ibkrOptions: { symbol: 'AAPL' } };
  const body = { input, allowedScopes: ['broker', 'market', 'compute'] };
  const url = '/api/tasks/research_market';
  const run = (args) => b.post(url, args);
  const calls = () => f.calls.filter((c) => c.name === 'task.research_market');
  assert.equal((await run(body)).status, 400);
  assert.equal(
    (await run({ ...body, selection: chosen, input: { question: 'Plain research' } })).status,
    400,
  );
  assert.equal(
    (
      await run({
        ...body,
        selection: chosen,
        input: { ...input, ibkrOptions: { ...input.ibkrOptions, accountId: 'DU2' } },
      })
    ).status,
    400,
  );
  assert.equal(calls().length, 0);
  assert.equal((await run({ ...body, selection: chosen })).status, 200);
  const [params, meta] = calls()[0].args;
  assert.equal(meta.selectedAccountId, 'DU1');
  assert.deepEqual(meta.allowedScopes, body.allowedScopes);
  assert.equal(params.ibkrOptions.symbol, 'AAPL');
  assert.ok(!JSON.stringify(params).includes('DU1'));
  await select('DU2', chosen.revision);
  assert.equal((await run({ ...body, selection: chosen })).status, 409);
  assert.equal(calls().length, 1);
});

test('activity clues are bound to the human order route and cannot be requested for an unselected or stale account', async () => {
  const calls = [];
  const observation = {
    state: 'EMPTY',
    orderSubmitted: false,
    orderStatusVerified: false,
    checkedAt: '2026-12-06T00:00:00.000Z',
    from: '2026-11-30T00:00:00.000Z',
    to: '2026-12-06T00:00:00.000Z',
    includesRealTime: false,
  };
  const f = fixture({
    configure(ports) {
      ports.positions.accounts = accountCatalogue;
      ports.humanOrders.inspectHistory = (id, request, context) => {
        calls.push([id, request.revision, context.actor, context.selectedAccountId]);
        return observation;
      };
    },
  });
  const b = await f.login();
  const path = '/api/human/orders/draft/history';
  const input = {
    selection: { accountId: 'DU1', revision: 1 },
    revision: 5,
    consent: 'READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK',
  };
  assert.equal((await f.raw(path)).status, 401);
  assert.equal((await b.post(path, input)).status, 409);
  assert.equal(
    (await b.post('/api/session/account-selection', { accountId: 'DU1', revision: 0 })).status,
    200,
  );
  for (const extra of [
    { actor: 'human' },
    { accountId: 'DU1' },
    { limitPrice: '12' },
    { days: 25 },
    { conid: 101 },
    { consent: '' },
  ]) {
    assert.equal((await b.post(path, { ...input, ...extra })).status, 400);
  }
  assert.equal((await b.post(path, input, { 'x-trading-csrf': 'invalid' })).status, 403);
  assert.equal((await b.post('/api/orders/draft/history', input)).status, 404);
  assert.equal(calls.length, 0);
  const read = await b.post(path, input);
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).data, {
    id: 'draft',
    revision: 5,
    selectionRevision: 1,
    observation,
  });
  assert.deepEqual(calls, [['draft', 5, 'human', 'DU1']]);
  assert.equal(
    (await b.post('/api/session/account-selection', { accountId: 'DU2', revision: 1 })).status,
    200,
  );
  assert.equal((await b.post(path, input)).status, 409);
  assert.equal(calls.length, 1);
});
test('a late historical clue is discarded on switching accounts, and unexpected broker fields do not pass the response schema', async () => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const f = fixture({
    configure(ports) {
      ports.positions.accounts = accountCatalogue;
      ports.humanOrders.inspectHistory = async (_id, input, context) => {
        if (input.selection.revision === 1) {
          started.resolve(context.signal);
          await release.promise;
        }
        return {
          state: 'NOT_VERIFIED',
          reason: 'SERVICE',
          checkedAt: '2026-12-06T00:00:00Z',
          orderStatusVerified: false,
          orderSubmitted: false,
          ...(input.selection.revision === 2 ? { private: 'not-for-reply' } : {}),
        };
      };
    },
  });
  const b = await f.login();
  const path = '/api/human/orders/draft/history';
  const body = (accountId, revision) => ({
    selection: { accountId, revision },
    revision: 1,
    consent: 'READ_SEVEN_DAY_ACTIVITY_FOR_THIS_STOCK',
  });
  assert.equal(
    (await b.post('/api/session/account-selection', { accountId: 'DU1', revision: 0 })).status,
    200,
  );
  const pending = b.post(path, body('DU1', 1));
  const signal = await started.promise;
  assert.equal(
    (await b.post('/api/session/account-selection', { accountId: 'DU2', revision: 1 })).status,
    200,
  );
  assert.equal(signal.aborted, true);
  release.resolve();
  const first = await pending;
  assert.ok(!first.ok);
  assert.doesNotMatch(await first.text(), /NOT_VERIFIED|checkedAt/);
  const invalid = await b.post(path, body('DU2', 2));
  assert.equal(invalid.status, 502);
  assert.doesNotMatch(await invalid.text(), /not-for-reply/);
});
