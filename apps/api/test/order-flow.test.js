import { createHttpRequestAudit } from '../../../packages/infrastructure/src/http-request-audit.ts';
import { createEventRepository } from '../../../packages/infrastructure/src/event-repository.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTradingApi } from '../src/app.ts';
import { TradingStore } from '../../../packages/trading/storage.js';
import { TradeFlow } from '../../../packages/trading/trade-flow.js';
import { IbkrPaperGateway } from '../../../packages/trading/ibkr-execution.js';
import { resolveConfig } from '../../../packages/trading/config.js';
import { TRADING_TASK_NAMES } from '../../../packages/contracts/src/trading-tasks.ts';

const origin = 'http://127.0.0.1:3100';
const launchToken = 'test-only-launch-token-for-isolated-paper-flow';
const fields = {
  accountId: 'DU1',
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 2,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 265598,
};

async function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'hono-order-flow-'));
  const path = join(directory, 'synthetic.sqlite');
  let now = Date.parse('2026-12-06T00:00:00Z');
  const config = resolveConfig({
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
  });
  const state = {
    writes: [],
    replies: [],
    cancels: 0,
    orders: [],
    isPaper: true,
    throwSubmit: false,
    next: [{ order_id: '101', order_status: 'Submitted' }],
  };
  const gateway = new IbkrPaperGateway(config.execution.ibkr, {
    pacing: false,
    now: () => now,
    fetchImpl: async (url, init) => {
      const path = url.pathname.replace('/v1/api', '');
      let data;
      if (path === '/portfolio/accounts') data = [{ accountId: 'DU1' }];
      else if (path.includes('/positions/')) data = [];
      else if (path === '/iserver/accounts')
        data = { accounts: ['DU1'], selectedAccount: 'DU1', isPaper: state.isPaper };
      else if (path.includes('/info-and-rules'))
        data = {
          con_id: 265598,
          symbol: 'AAPL',
          currency: 'USD',
          instrument_type: 'STK',
          local_symbol: 'AAPL',
        };
      else if (path === '/iserver/marketdata/snapshot')
        data = [{ conid: 265598, 31: '100', 84: '99', 86: '101' }];
      else if (path.endsWith('/whatif'))
        data = {
          amount: { amount: '200 USD', commission: '1 USD' },
          warn: 'Synthetic test; no broker contacted',
        };
      else if (path === '/iserver/account/DU1/orders') {
        state.writes.push(JSON.parse(init.body));
        if (state.throwSubmit) throw new Error('Synthetic transport timeout');
        data = state.next;
      } else if (path.startsWith('/iserver/reply/')) {
        state.replies.push(JSON.parse(init.body));
        data = state.next;
      } else if (path === '/iserver/account/orders')
        data = { orders: state.orders, snapshot: true };
      else if (init.method === 'DELETE') {
        state.cancels += 1;
        data = { msg: 'Request was submitted' };
      } else throw new Error(`Unexpected synthetic endpoint ${path}`);
      return Response.json(data);
    },
  });
  const store = new TradingStore(path);
  const trades = new TradeFlow(store, config, { gateway, now: () => now });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const unavailable = () => {
    throw new Error('An unrelated port was invoked');
  };
  const ports = {
    requestAudit: createHttpRequestAudit(store),
    bootstrap: unavailable,
    chats: {
      list: unavailable,
      create: unavailable,
      get: unavailable,
      update: unavailable,
      send: unavailable,
      recover: unavailable,
    },
    positions: {
      accounts: async () => ({
        accounts: [{ accountId: 'DU1' }, { accountId: 'DU2' }],
        unavailable: null,
      }),
      brief: unavailable,
    },
    inbox: { list: unavailable, read: unavailable },
    settings: { get: unavailable, update: unavailable },
    tasks: Object.fromEntries(TRADING_TASK_NAMES.map((name) => [name, unavailable])),
    orders: {
      previewEdit: (id, input) => trades.previewEdit({ id, ...input }),
      list: (input) => trades.list(input),
      get: (id) => trades.get(id),
      create: (input, context) =>
        trades.upsert({ fields: input.fields }, { ...context, chatId: input.chatId }),
      update: (id, input, context) => trades.upsert({ id, ...input }, context),
      prepare: (id, revision, context) => trades.prepare({ id, revision }, context.signal),
      discard: (id, revision) => trades.discard({ id, revision }),
      refresh: (id, context) => trades.refresh({ id }, context.signal),
    },
    humanOrders: {
      planReplacement: (id, input) => trades.application.human.planReplacement(id, input),
      createReplacement: (id, revision) =>
        trades.application.human.createReplacement({ id, revision }),
      resources: (id, revision) => trades.application.human.resources({ id, revision }),
      review: (id, input) => trades.review({ id, ...input }),
      release: (id, input) => trades.application.human.release({ id, ...input }),
      confirm: (id, input, context) => trades.confirm({ id, ...input }, context.signal),
    },
  };
  const app = createTradingApi({ ports, security: { origin, launchToken, now: () => now } });
  const login = await app.request(`${origin}/auth?token=${launchToken}`, {
    headers: { host: '127.0.0.1:3100' },
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const get = (route) =>
    app.request(origin + route, { headers: { host: '127.0.0.1:3100', cookie } });
  const csrf = (await (await get('/api/session')).json()).data.csrfToken;
  const request = async (route, body, method = 'POST') => {
    const response = await app.request(origin + route, {
      method,
      headers: {
        host: '127.0.0.1:3100',
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    return {
      status: response.status,
      requestTaskId: response.headers.get('x-trading-request-id'),
      ...(await response.json()),
    };
  };
  const ready = async () => {
    const draft = await request('/api/order-drafts', { fields });
    assert.equal(draft.status, 201);
    const preview = await request(`/api/order-drafts/${draft.data.id}/preview`, {
      revision: draft.data.revision,
    });
    assert.equal(preview.status, 200);
    return preview.data;
  };
  const challenge = async (order, action = 'SUBMIT') => {
    const result = await request(`/api/human/order-drafts/${order.id}/challenge`, {
      revision: order.revision,
      action,
    });
    assert.equal(result.status, 200, JSON.stringify(result));
    return result.data;
  };
  const confirm = (review) =>
    request(`/api/human/order-drafts/${review.id}/confirm`, {
      revision: review.revision,
      challengeId: review.challengeId,
      accepted: true,
    });
  return {
    state,
    store,
    trades,
    request,
    get,
    ready,
    challenge,
    confirm,
    advance: (amount) => {
      now += amount;
    },
  };
}

test('real persistent TradeFlow keeps preview, frozen approval and one-shot submission behind Hono human routes', async (t) => {
  const f = await fixture(t);
  const partial = await f.request('/api/order-drafts', { fields: { symbol: 'AAPL' } });
  assert.equal(partial.data.status, 'NEEDS_INPUT');
  assert.equal(f.state.writes.length, 0);
  const preview = await f.ready();
  const review = await f.challenge(preview);
  const stored = f.store.require('tradeIntent', preview.id);
  assert.equal(stored.approval.previewHash, stored.previewHash);
  assert.equal(typeof stored.approval.tokenHash, 'string');
  assert.equal(review.order.confirmationToken, undefined);
  assert.equal(
    JSON.stringify(await (await f.get(`/api/orders/${preview.id}`)).json()).includes('tokenHash'),
    false,
  );
  assert.equal(f.state.writes.length, 0);
  const result = await f.confirm(review);
  assert.equal(result.status, 200);
  assert.equal(result.data.status, 'ACKNOWLEDGED');
  assert.equal(result.data.executionResultIsFill, false);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.store.require('tradeIntent', preview.id).approval, null);
  assert.equal((await f.confirm(review)).status, 403);
  assert.equal(f.state.writes.length, 1);
});

test('Hono consumes a stale UI challenge without submitting and requires a fresh review after account activity', async (t) => {
  const f = await fixture(t);
  const first = await f.challenge(await f.ready());
  const second = await f.challenge(await f.ready());
  assert.equal(second.order.accountResourceReview.scope, 'LOCAL_ORDER_RECORDS');
  assert.equal(second.order.accountResourceReview.otherSubmittedOrders, 0);
  assert.equal((await f.confirm(first)).status, 200);
  const before = f.store.require('tradeIntent', second.id);
  const rejected = await f.confirm(second);
  assert.equal(rejected.status, 409);
  assert.equal(rejected.error.code, 'ACCOUNT_RESOURCES_CHANGED');
  assert.match(rejected.error.message, /刷新现金、股份与全部义务/);
  assert.ok(rejected.traceId);
  assert.deepEqual(f.store.require('tradeIntent', second.id), before);
  assert.equal((await f.confirm(second)).status, 403);
  assert.equal(f.state.writes.length, 1);
  const renewed = await f.challenge(f.trades.get(second.id));
  assert.equal(renewed.order.accountResourceReview.otherSubmittedOrders, 1);
  assert.equal((await f.confirm(renewed)).status, 200);
  assert.equal(f.state.writes.length, 2);
});

test('a draft edit invalidates both the browser challenge and stored approval', async (t) => {
  const f = await fixture(t);
  const review = await f.challenge(await f.ready());
  const edit = await f.request(
    `/api/order-drafts/${review.id}`,
    { revision: review.revision, fields: { quantity: 3 } },
    'PATCH',
  );
  assert.equal(edit.status, 200);
  assert.equal(edit.data.status, 'READY');
  assert.equal(f.store.require('tradeIntent', review.id).approval, null);
  assert.equal((await f.confirm(review)).status, 403);
  assert.equal(f.state.writes.length, 0);
});

test('unknown submissions remain persisted and refresh only observes without replay', async (t) => {
  const f = await fixture(t);
  const review = await f.challenge(await f.ready());
  f.state.throwSubmit = true;
  const result = await f.confirm(review);
  assert.equal(result.data.status, 'UNKNOWN');
  assert.equal(f.store.require('tradeIntent', review.id).status, 'UNKNOWN');
  assert.equal((await f.confirm(review)).status, 403);
  const refresh = await f.request(`/api/orders/${review.id}/refresh`, {});
  assert.equal(refresh.data.status, 'UNKNOWN');
  assert.equal(refresh.data.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(f.state.writes.length, 1);
});

test('each broker warning and cancellation needs a new human challenge', async (t) => {
  const f = await fixture(t);
  f.state.next = [{ id: 'warning-1', message: ['Synthetic warning'] }];
  let result = await f.confirm(await f.challenge(await f.ready()));
  assert.equal(result.data.status, 'AWAITING_BROKER_REPLY');
  assert.equal(f.state.replies.length, 0);
  f.state.next = [{ order_id: '101', order_status: 'Submitted' }];
  result = await f.confirm(await f.challenge(result.data, 'REPLY'));
  assert.equal(result.data.status, 'ACKNOWLEDGED');
  assert.deepEqual(f.state.replies, [{ confirmed: true }]);
  const cancellation = await f.challenge(result.data, 'CANCEL');
  assert.equal(f.state.cancels, 0);
  result = await f.confirm(cancellation);
  assert.equal(result.data.status, 'CANCEL_PENDING');
  assert.equal(f.state.cancels, 1);
  assert.equal((await f.confirm(cancellation)).status, 403);
});

test('paper identity is checked again by the existing gateway at human submission', async (t) => {
  const f = await fixture(t);
  const review = await f.challenge(await f.ready());
  f.state.isPaper = false;
  const result = await f.confirm(review);
  assert.equal(result.status, 403);
  assert.equal(result.error.code, 'IBKR_PAPER_SESSION_REQUIRED');
  assert.equal(f.state.writes.length, 0);
});

test('saved draft changes retain exact before/after fields after readback and a new preview while old approval stays unusable', async (t) => {
  const f = await fixture(t);
  const original = await f.ready();
  const review = await f.challenge(original);
  const edited = await f.request(
    `/api/order-drafts/${original.id}`,
    { revision: review.revision, fields: { quantity: 3, limitPrice: '100.0001' } },
    'PATCH',
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.data.lastEdit.fromRevision, review.revision);
  assert.equal(edited.data.lastEdit.before.quantity, 2);
  assert.equal(edited.data.lastEdit.before.limitPrice, '100.00');
  assert.equal(edited.data.lastEdit.after.limitPrice, '100.0001');
  assert.equal(edited.data.preview, null);
  assert.equal(edited.data.state.kind, 'READY');
  assert.equal((await f.confirm(review)).status, 403);
  const current = f.store.require('tradeIntent', original.id);
  assert.equal(current.approval, null);
  const repreview = await f.request(`/api/order-drafts/${original.id}/preview`, {
    revision: edited.data.revision,
  });
  assert.equal(repreview.status, 200);
  assert.deepEqual(repreview.data.lastEdit, edited.data.lastEdit);
  assert.equal(f.state.writes.length, 0);
  assert.doesNotMatch(
    JSON.stringify(edited.data.lastEdit),
    /token|approval|previewHash|challengeId/,
  );
});

test('full form submission changing the symbol removes stale contract identity and remains incomplete until revalidated', async (t) => {
  const f = await fixture(t);
  const original = await f.ready();
  const review = await f.challenge(original);
  const edited = await f.request(
    `/api/order-drafts/${original.id}`,
    { revision: review.revision, fields: { ...fields, symbol: 'MSFT' } },
    'PATCH',
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.data.status, 'NEEDS_INPUT');
  assert.equal(edited.data.fields.conid, undefined);
  assert.equal(edited.data.lastEdit.before.conid, 265598);
  assert.equal(edited.data.lastEdit.after.conid, undefined);
  const refused = await f.request(`/api/order-drafts/${original.id}/preview`, {
    revision: edited.data.revision,
  });
  assert.equal(refused.status, 400);
  assert.equal(refused.error.code, 'INTENT_INCOMPLETE');
  assert.equal((await f.confirm(review)).status, 403);
  assert.equal(f.state.writes.length, 0);
});

test('clients cannot inject saved differences and persisted mismatch fails closed without rewriting order data', async (t) => {
  const f = await fixture(t);
  const original = await f.ready();
  const injection = await f.request(
    `/api/order-drafts/${original.id}`,
    { revision: original.revision, fields: { quantity: 3 }, lastEdit: { before: {}, after: {} } },
    'PATCH',
  );
  assert.equal(injection.status, 400);
  const edited = await f.request(
    `/api/order-drafts/${original.id}`,
    { revision: original.revision, fields: { quantity: 3 } },
    'PATCH',
  );
  assert.equal(edited.status, 200);
  const row = f.store.require('tradeIntent', original.id);
  row.lastEdit.after.quantity = 999;
  f.store.put('tradeIntent', row.id, row, row.revision);
  const response = await f.request(`/api/order-drafts/${original.id}/preview`, {
    revision: row.revision + 1,
  });
  assert.equal(response.status, 500);
  assert.equal(response.error.code, 'ORDER_RECORD_INVALID');
  assert.equal(f.store.require('tradeIntent', row.id).lastEdit.after.quantity, 999);
  assert.equal(f.state.writes.length, 0);
});

test('server edit preview is readonly, binds the revision and uses exactly the committed field normalization', async (t) => {
  const f = await fixture(t);
  const original = await f.ready();
  const review = await f.challenge(original);
  const before = f.store.require('tradeIntent', original.id);
  const proposal = {
    revision: review.revision,
    fields: { ...fields, symbol: 'BBB' },
    clear: ['limitPrice'],
  };
  const preview = await f.request(`/api/order-drafts/${original.id}/edit-preview`, proposal);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.id, original.id);
  assert.equal(preview.data.revision, review.revision);
  assert.equal(preview.data.after.conid, undefined);
  assert.deepEqual(f.store.require('tradeIntent', original.id), before);
  const saved = await f.request(`/api/order-drafts/${original.id}`, proposal, 'PATCH');
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.fields, preview.data.after);
  assert.equal(
    (await f.request(`/api/order-drafts/${original.id}/edit-preview`, proposal)).status,
    409,
  );
  assert.equal((await f.confirm(review)).status, 403);
  assert.equal(f.state.writes.length, 0);
});

test('edit preview rejects credential-shaped unknown input without issuing broker calls or mutating the draft', async (t) => {
  const f = await fixture(t);
  const original = await f.ready();
  const before = f.store.require('tradeIntent', original.id);
  const rejected = await f.request(`/api/order-drafts/${original.id}/edit-preview`, {
    revision: original.revision,
    fields: { quantity: 3 },
    actor: 'human',
    confirmationToken: 'synthetic',
  });
  assert.equal(rejected.status, 400);
  assert.deepEqual(f.store.require('tradeIntent', original.id), before);
  assert.equal(f.state.writes.length, 0);
});

test('account switching invalidates persisted TradeFlow approval at the HTTP boundary even after switching back', async (t) => {
  const f = await fixture(t);
  const preview = await f.ready();
  const old = await f.challenge(preview);
  assert.equal(
    (await f.request('/api/session/account-selection', { revision: 0, accountId: 'DU2' })).status,
    200,
  );
  assert.equal((await f.confirm(old)).error.code, 'ACCOUNT_SELECTION_CHANGED');
  assert.equal(f.state.writes.length, 0);
  assert.equal(
    (await f.request('/api/session/account-selection', { revision: 1, accountId: 'DU1' })).status,
    200,
  );
  assert.equal((await f.confirm(old)).status, 403);
  const current = f.trades.get(preview.id);
  const fresh = await f.challenge(current);
  assert.equal((await f.confirm(fresh)).status, 200);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.cancels, 0);
});

test('human resource endpoint reads strict versioned local data and rejects stale and cross-selection results', async (t) => {
  const f = await fixture(t);
  const fieldsOption = {
    ...fields,
    assetClass: 'OPTION',
    side: 'SELL',
    quantity: 1,
    right: 'CALL',
    strike: '110',
    multiplier: 100,
    expiration: '2026-12-18',
  };
  const draft = f.trades.upsert({ fields: fieldsOption });
  const active = f.store.put(
    'tradeIntent',
    'synthetic-active',
    {
      fields: fieldsOption,
      clientOrderId: 'synthetic-client',
      status: 'ACKNOWLEDGED',
      brokerOrderId: 'synthetic-broker',
      submissionStartedAt: '2026-12-06T00:00:00Z',
    },
    0,
  );
  const before = f.store.require('tradeIntent', draft.id);
  const endpoint = `/api/human/order-drafts/${draft.id}/resources`;
  const result = await f.request(endpoint, { revision: draft.revision });
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.equal(result.data.items[0].orderId, active.id);
  assert.equal(result.data.scope, 'LOCAL_ORDER_RECORDS');
  assert.deepEqual(f.store.require('tradeIntent', draft.id), before);
  assert.equal(
    (await f.request(endpoint, { revision: draft.revision + 1 })).error.code,
    'VERSION_CONFLICT',
  );
  assert.equal(
    (await f.request(endpoint, { revision: draft.revision, actor: 'human' })).status,
    400,
  );
  assert.equal(
    (await f.request('/api/session/account-selection', { revision: 0, accountId: 'DU2' })).status,
    200,
  );
  assert.equal(
    (await f.request(endpoint, { revision: draft.revision })).error.code,
    'ACCOUNT_SELECTION_MISMATCH',
  );
  assert.equal(f.state.writes.length, 0);
});

test('every human order transition links to its current HTTP request without changing client references or approval consumption', async (t) => {
  const f = await fixture(t);
  const events = createEventRepository({ database: f.store.db });
  const draft = await f.request('/api/order-drafts', { fields });
  const preview = await f.request(`/api/order-drafts/${draft.data.id}/preview`, {
    revision: draft.data.revision,
  });
  const review = await f.request(`/api/human/order-drafts/${draft.data.id}/challenge`, {
    revision: preview.data.revision,
    action: 'SUBMIT',
  });
  assert.equal(f.state.writes.length, 0);
  const confirmed = await f.confirm(review.data);
  assert.equal(confirmed.status, 200);
  assert.equal(f.state.writes.length, 1);
  const clientOrderId = f.store.require('tradeIntent', draft.data.id).clientOrderId;
  const rows = events.read({
    entityId: draft.data.id,
    allowedScopes: ['trade'],
    limit: 100,
  }).events;
  for (const response of [draft, preview, review, confirmed]) {
    assert(response.requestTaskId);
    const selected = rows.filter((row) => row.taskId === response.requestTaskId);
    assert(selected.length > 0, JSON.stringify({ response, rows }));
    assert(
      selected.every(
        (row) =>
          row.payload.traceId === response.traceId &&
          row.payload.requestTraceId === response.traceId &&
          row.payload.requestTaskId === response.requestTaskId,
      ),
    );
    assert(selected.every((row) => row.correlationId === clientOrderId));
  }
  assert.equal(rows.filter((row) => row.type === 'order.approval.consumed').length, 1);
  assert.equal((await f.confirm(review.data)).status, 403);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.store.requestDiagnostics(), null);
  assert.equal(f.store.operationCorrelation(), null);
});

async function replacementSource(f, targetTotalQuantity = 3) {
  const submitted = await f.confirm(await f.challenge(await f.ready()));
  assert.equal(submitted.status, 200);
  const planned = await f.request(`/api/human/orders/${submitted.data.id}/replacement/plan`, {
    revision: submitted.data.revision,
    targetTotalQuantity,
    limitPrice: '99.5001',
  });
  assert.equal(planned.status, 200, JSON.stringify(planned));
  assert.equal(planned.data.replacementDraftQuantity, null);
  return planned.data;
}
async function cancelledSource(f, source, filled = 1) {
  const cancelled = await f.confirm(await f.challenge(source, 'CANCEL'));
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.data.state.kind, 'CANCEL_PENDING');
  assert.equal(cancelled.data.replacementDraftQuantity, null);
  f.state.orders = [
    {
      account: 'DU1',
      orderId: '101',
      conid: fields.conid,
      side: 'BUY',
      totalSize: 2,
      status: 'Cancelled',
      filledQuantity: filled,
      remainingQuantity: 0,
    },
  ];
  const refreshed = await f.request(`/api/orders/${source.id}/refresh`, {});
  assert.equal(refreshed.status, 200, JSON.stringify(refreshed));
  assert.equal(
    refreshed.data.replacementDraftQuantity,
    Number.isSafeInteger(filled) && filled < source.replacementPlan.targetTotalQuantity
      ? source.replacementPlan.targetTotalQuantity - filled
      : null,
  );
  return refreshed.data;
}

test('PAPER replacement waits for final cancellation, subtracts intervening fills, and needs a separate one-shot approval', async (t) => {
  const f = await fixture(t);
  const source = await replacementSource(f);
  const early = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: source.revision,
  });
  assert.equal(early.error.code, 'REPLACEMENT_CONFLICT');
  assert.equal(f.state.cancels, 0);
  assert.equal(f.state.writes.length, 1);
  const cancelled = await cancelledSource(f, source);
  const replacement = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: cancelled.revision,
  });
  assert.equal(replacement.status, 200, JSON.stringify(replacement));
  const draft = replacement.data;
  assert.equal(draft.fields.quantity, 2);
  assert.equal(draft.fields.limitPrice, '99.5001');
  assert.equal(draft.state.kind, 'READY');
  assert.equal(draft.status, 'READY');
  assert.notEqual(draft.clientOrderId, source.clientOrderId);
  assert.equal(draft.replacementOrigin.filledQuantity, 1);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.cancels, 1);
  const original = f.trades.get(source.id);
  const duplicate = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: original.revision,
  });
  assert.equal(duplicate.data.id, draft.id);
  const preview = await f.request(`/api/order-drafts/${draft.id}/preview`, {
    revision: draft.revision,
  });
  assert.equal(preview.status, 200, JSON.stringify(preview));
  f.state.next = [{ order_id: '102', order_status: 'Submitted' }];
  const approval = await f.challenge(preview.data);
  assert.equal((await f.confirm(approval)).status, 200);
  assert.equal((await f.confirm(approval)).status, 403);
  assert.equal(f.state.writes.length, 2);
  assert.equal(f.state.writes[1].orders[0].quantity, 2);
});

test('replacement remains blocked by unknown cancellation quantities, account changes, extra body fields and already met targets', async (t) => {
  const f = await fixture(t);
  const source = await replacementSource(f, 1);
  const injected = await f.request(`/api/human/orders/${source.id}/replacement/plan`, {
    revision: source.revision,
    targetTotalQuantity: 3,
    limitPrice: '99',
    accountId: 'DU2',
  });
  assert.equal(injected.status, 400);
  const cancelled = await cancelledSource(f, source, 1);
  const met = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: cancelled.revision,
  });
  assert.equal(met.error.code, 'REPLACEMENT_CONFLICT');
  assert.equal(
    f.store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='tradeIntent'").get().n,
    1,
  );
  await f.request('/api/session/account-selection', { revision: 0, accountId: 'DU2' });
  const wrong = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: cancelled.revision,
  });
  assert.equal(wrong.status, 403);
  assert.equal(f.state.writes.length, 1);
});

test('new source fills invalidate replacement previews, frozen confirmations and edits without writing to broker', async (t) => {
  const f = await fixture(t);
  const source = await cancelledSource(f, await replacementSource(f));
  const result = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: source.revision,
  });
  const draft = result.data;
  const preview = await f.request(`/api/order-drafts/${draft.id}/preview`, {
    revision: draft.revision,
  });
  const approval = await f.challenge(preview.data);
  f.state.orders[0].filledQuantity = 2;
  assert.equal((await f.request(`/api/orders/${source.id}/refresh`, {})).status, 200);
  const confirm = await f.confirm(approval);
  assert.equal(confirm.status, 409);
  assert.equal(f.state.writes.length, 1);
  const repreview = await f.request(`/api/order-drafts/${draft.id}/preview`, {
    revision: approval.revision,
  });
  assert.equal(repreview.error.code, 'REPLACEMENT_CONFLICT');
  const edit = await f.request(
    `/api/order-drafts/${draft.id}`,
    { revision: approval.revision, fields: { limitPrice: '98' } },
    'PATCH',
  );
  assert.equal(edit.error.code, 'REPLACEMENT_CONFLICT');
  assert.equal(f.trades.get(draft.id).revision, approval.revision);
});

test('replacement quantity and identity cannot be detached by edits, while price edits retain provenance', async (t) => {
  const f = await fixture(t);
  const source = await cancelledSource(f, await replacementSource(f));
  const result = await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
    revision: source.revision,
  });
  const draft = result.data;
  for (const patch of [{ quantity: 3 }, { accountId: 'DU2' }, { side: 'SELL' }, { conid: 111 }]) {
    const edit = await f.request(
      `/api/order-drafts/${draft.id}`,
      { revision: draft.revision, fields: patch },
      'PATCH',
    );
    assert.equal(edit.error.code, 'REPLACEMENT_CONFLICT');
  }
  const changed = await f.request(
    `/api/order-drafts/${draft.id}`,
    { revision: draft.revision, fields: { limitPrice: '98' } },
    'PATCH',
  );
  assert.equal(changed.status, 200);
  assert.deepEqual(changed.data.replacementOrigin, draft.replacementOrigin);
  const duplicatePlan = await f.request(`/api/human/orders/${source.id}/replacement/plan`, {
    revision: f.trades.get(source.id).revision,
    targetTotalQuantity: 5,
    limitPrice: '97',
  });
  assert.equal(duplicatePlan.status, 409);
});

test('replacement draft and origin link roll back together when source persistence fails', async (t) => {
  const f = await fixture(t);
  const source = await cancelledSource(f, await replacementSource(f));
  const before = f.store.db.prepare('SELECT count(*) AS n FROM business_events').get().n;
  const originalPut = f.store.put.bind(f.store);
  f.store.put = (kind, id, body, revision) => {
    if (kind === 'tradeIntent' && id === source.id && body.replacementPlan?.replacementOrderId)
      throw new Error('Synthetic link storage failure');
    return originalPut(kind, id, body, revision);
  };
  assert.throws(
    () =>
      f.trades.application.human.createReplacement({ id: source.id, revision: source.revision }),
    /Synthetic link storage failure/,
  );
  f.store.put = originalPut;
  assert.equal(
    f.store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='tradeIntent'").get().n,
    1,
  );
  assert.equal(f.store.db.prepare('SELECT count(*) AS n FROM business_events').get().n, before);
  assert.equal(f.trades.get(source.id).revision, source.revision);
  assert.equal(f.state.writes.length, 1);
});

test('replacement does not infer cancellation from a request, missing order or incomplete snapshot', async (t) => {
  const f = await fixture(t);
  const source = await replacementSource(f);
  const cancel = await f.confirm(await f.challenge(source, 'CANCEL'));
  const absent = await f.request(`/api/orders/${source.id}/refresh`, {});
  assert.equal(absent.data.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(
    (
      await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
        revision: cancel.data.revision,
      })
    ).status,
    409,
  );
  for (const filled of [undefined, null, '0.5']) {
    f.state.orders = [
      {
        account: 'DU1',
        orderId: '101',
        conid: fields.conid,
        side: 'BUY',
        totalSize: 2,
        status: 'Cancelled',
        filledQuantity: filled,
        remainingQuantity: 0,
      },
    ];
    const before = f.store.require('tradeIntent', source.id);
    const snapshot = await f.request(`/api/orders/${source.id}/refresh`, {});
    assert.equal(snapshot.status, filled == null ? 502 : 200);
    if (filled == null) {
      assert.equal(snapshot.error.code, 'ORDER_OBSERVATION_INVALID');
      assert.deepEqual(f.store.require('tradeIntent', source.id), before);
    }
    assert.equal(
      (
        await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
          revision: f.store.require('tradeIntent', source.id).revision,
        })
      ).status,
      409,
    );
  }
  assert.equal(f.state.writes.length, 1);
  assert.equal(
    f.store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='tradeIntent'").get().n,
    1,
  );
});

test('source movement during asynchronous replacement preview cannot save a stale preview', async (t) => {
  const f = await fixture(t);
  const source = await cancelledSource(f, await replacementSource(f));
  const draft = (
    await f.request(`/api/human/orders/${source.id}/replacement/draft`, {
      revision: source.revision,
    })
  ).data;
  const preview = f.trades.gateway.preview.bind(f.trades.gateway);
  f.trades.gateway.preview = async (...args) => {
    f.state.orders[0].filledQuantity = 2;
    await f.trades.refresh({ id: source.id });
    return preview(...args);
  };
  const result = await f.request(`/api/order-drafts/${draft.id}/preview`, {
    revision: draft.revision,
  });
  assert.equal(result.error.code, 'REPLACEMENT_CONFLICT');
  assert.equal(f.trades.get(draft.id).preview, null);
  assert.equal(f.trades.get(draft.id).revision, draft.revision);
  assert.equal(f.state.writes.length, 1);
});

test('replacement chains retain earlier cancellation provenance when an ancestor later changes', async (t) => {
  const f = await fixture(t);
  const ancestor = await cancelledSource(f, await replacementSource(f));
  let parent = (
    await f.request(`/api/human/orders/${ancestor.id}/replacement/draft`, {
      revision: ancestor.revision,
    })
  ).data;
  parent = (
    await f.request(`/api/order-drafts/${parent.id}/preview`, { revision: parent.revision })
  ).data;
  f.state.next = [{ order_id: '102', order_status: 'Submitted' }];
  parent = (await f.confirm(await f.challenge(parent))).data;
  parent = (
    await f.request(`/api/human/orders/${parent.id}/replacement/plan`, {
      revision: parent.revision,
      targetTotalQuantity: 2,
      limitPrice: '98',
    })
  ).data;
  const stored = f.store.require('tradeIntent', parent.id);
  f.store.put(
    'tradeIntent',
    parent.id,
    {
      ...stored,
      receipt: {
        orderId: '102',
        snapshot: true,
        status: 'Cancelled',
        filledQuantity: 0,
        remainingQuantity: 0,
      },
      pendingAction: null,
      approval: null,
    },
    stored.revision,
  );
  const child = (
    await f.request(`/api/human/orders/${parent.id}/replacement/draft`, {
      revision: stored.revision + 1,
    })
  ).data;
  assert.equal(child.fields.quantity, 2);
  f.state.orders[0].filledQuantity = 2;
  await f.request(`/api/orders/${ancestor.id}/refresh`, {});
  const result = await f.request(`/api/order-drafts/${child.id}/preview`, {
    revision: child.revision,
  });
  assert.equal(result.error.code, 'REPLACEMENT_CONFLICT');
  assert.equal(f.state.writes.length, 2);
});

const releaseCard = (f, card, patch = {}) =>
  f.request('/api/human/order-drafts/' + card.id + '/release', {
    revision: card.revision,
    challengeId: card.challengeId,
    ...patch,
  });
test('Hono release consumes this review without submitting and emits a private atomic release event', async (t) => {
  const f = await fixture(t);
  const card = await f.challenge(await f.ready());
  const prior = f.store.require('tradeIntent', card.id);
  assert.equal((await releaseCard(f, card, { accepted: true })).status, 400);
  assert.equal((await releaseCard(f, card, { actor: 'human' })).status, 400);
  assert.equal((await releaseCard(f, card, { revision: card.revision + 1 })).status, 403);
  const result = await releaseCard(f, card);
  assert.equal(result.status, 200, JSON.stringify(result));
  assert.deepEqual(result.data, {
    id: card.id,
    revision: card.revision + 1,
    reviewReleased: true,
    orderSubmitted: false,
  });
  assert.equal((await f.confirm(card)).status, 403);
  assert.equal((await releaseCard(f, card)).status, 403);
  const current = f.store.require('tradeIntent', card.id);
  assert.deepEqual(current, {
    ...prior,
    approval: null,
    revision: card.revision + 1,
    updatedAt: current.updatedAt,
  });
  assert.equal(f.state.writes.length, 0);
  const events = createEventRepository({ database: f.store.db });
  const rows = events.read({ entityId: card.id, allowedScopes: ['trade'] }).events;
  const revoked = rows.filter((e) => e.type === 'order.review.released');
  assert.equal(revoked.length, 1);
  assert.equal(revoked[0].payload.action, 'SUBMIT');
  assert.equal(revoked[0].taskId, result.requestTaskId);
  assert.equal(
    rows.some((e) => e.type === 'order.approval.consumed'),
    false,
  );
  assert.equal(events.read({ entityId: card.id, allowedScopes: [] }).events.length, 0);
  assert.doesNotMatch(
    JSON.stringify([revoked, result.data]),
    /confirmationToken|tokenHash|challengeId/,
  );
  const next = await f.challenge(f.trades.get(card.id));
  assert.equal((await releaseCard(f, card)).status, 403);
  assert.equal((await f.confirm(next)).status, 200);
  assert.equal(f.state.writes.length, 1);
});
test('closing warning and cancellation reviews never replies, cancels or frees an existing order', async (t) => {
  const f = await fixture(t);
  f.state.next = [{ id: 'w01', message: ['Synthetic only'] }];
  const warning = (await f.confirm(await f.challenge(await f.ready()))).data;
  for (const choice of ['REPLY', 'DECLINE']) {
    const card = await f.challenge(f.trades.get(warning.id), choice);
    assert.equal(card.triggerScope.canRestUntilExpiry, choice === 'REPLY');
    const prior = f.store.require('tradeIntent', warning.id);
    assert.equal((await releaseCard(f, card)).status, 200);
    const now = f.store.require('tradeIntent', warning.id);
    assert.equal(now.status, 'AWAITING_BROKER_REPLY');
    assert.deepEqual(now.budgetCommitment, prior.budgetCommitment);
    assert.equal(now.replyId, prior.replyId);
    assert.equal((await f.confirm(card)).status, 403);
    assert.equal(f.state.replies.length, 0);
  }
  f.state.next = [{ order_id: '101', order_status: 'Submitted' }];
  const accepted = await f.confirm(await f.challenge(f.trades.get(warning.id), 'REPLY'));
  const cancel = await f.challenge(accepted.data, 'CANCEL');
  assert.equal(cancel.triggerScope.canRestUntilExpiry, false);
  assert.equal((await releaseCard(f, cancel)).status, 200);
  assert.equal((await f.confirm(cancel)).status, 403);
  assert.equal(f.trades.get(cancel.id).status, 'ACKNOWLEDGED');
  assert.equal(f.state.cancels, 0);
  assert.deepEqual(f.state.replies, [{ confirmed: true }]);
});
test('failed durable release rolls back the approval and event but the browser handle stays invalid', async (t) => {
  const f = await fixture(t);
  const card = await f.challenge(await f.ready());
  const original = f.store.require('tradeIntent', card.id);
  f.store.db.exec(
    "CREATE TRIGGER abort_release BEFORE INSERT ON business_events WHEN json_extract(NEW.body,'$.type')='order.review.released' BEGIN SELECT RAISE(ABORT,'test rollback'); END",
  );
  assert.equal((await releaseCard(f, card)).status, 500);
  assert.deepEqual(f.store.require('tradeIntent', card.id), original);
  assert.equal((await f.confirm(card)).status, 403);
  assert.equal(f.state.writes.length, 0);
});
test('an expired card can be closed without extending the preview, never confirmed', async (t) => {
  const f = await fixture(t);
  const card = await f.challenge(await f.ready());
  f.advance(120001);
  assert.equal((await releaseCard(f, card)).status, 200);
  assert.equal((await f.confirm(card)).status, 403);
  const stored = f.store.require('tradeIntent', card.id);
  assert.equal(stored.expiresAt, card.order.expiresAt);
  assert.equal(stored.approval, null);
  assert.equal(f.state.writes.length, 0);
});

test('IBKR reconnect: the persisted inbox rejects cancel and replacement actions after a lost working order', async (t) => {
  const f = await fixture(t);
  const accepted = (await f.confirm(await f.challenge(await f.ready()))).data;
  const listed = {
    account: 'DU1',
    orderId: '101',
    conid: fields.conid,
    side: 'BUY',
    totalSize: 2,
    status: 'Submitted',
    filledQuantity: 0,
    remainingQuantity: 2,
  };
  f.state.orders = [listed];
  const refresh = () => f.request('/api/orders/' + accepted.id + '/refresh', {});
  const observed = (await refresh()).data;
  assert.equal(observed.state.kind, 'ACKNOWLEDGED');
  const challenge = await f.challenge(observed, 'CANCEL');
  f.state.orders = [];
  const missing = (await refresh()).data;
  assert.equal(missing.state.kind, 'UNMATCHED');
  assert.deepEqual(missing.receipt, observed.receipt);
  assert.equal(f.trades.get(accepted.id).reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(f.store.require('tradeIntent', accepted.id).lookupGap.detail.kind, 'NOT_REQUESTED');
  assert.notEqual((await f.confirm(challenge)).status, 200);
  for (const [path, body] of [
    ['/api/human/order-drafts/' + accepted.id + '/challenge', { action: 'CANCEL' }],
    [
      '/api/human/orders/' + accepted.id + '/replacement/plan',
      { targetTotalQuantity: 2, limitPrice: '95' },
    ],
  ]) {
    assert.equal((await f.request(path, { ...body, revision: missing.revision })).status, 409);
  }
  assert.equal((await refresh()).data.revision, missing.revision);
  f.state.orders = [listed];
  const restored = (await refresh()).data;
  assert.equal(restored.state.kind, 'ACKNOWLEDGED');
  assert.equal(restored.reconciliation, undefined);
  assert.equal(restored.lookupGap, undefined);
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.cancels, 0);
});
