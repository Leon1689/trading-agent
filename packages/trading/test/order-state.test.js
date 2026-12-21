import test from 'node:test';
import assert from 'node:assert/strict';
import { OrderApplication } from '../../application/src/orders.ts';
import { orderState, transitionOrder } from '../../domain/src/order-state.ts';
import { OrderStateSchema, OrderRecordSchema } from '../../contracts/src/orders.ts';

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
  conid: 100,
};
function fixture() {
  const records = new Map();
  let sequence = 0;
  const state = {
    now: Date.parse('2026-12-06T04:00:00.000Z'),
    enabled: true,
    sessionCalls: 0,
    submitCalls: 0,
    replyCalls: 0,
    cancelCalls: 0,
    response: [{ order_id: '101', order_status: 'Submitted' }],
    receipt: null,
    throwSubmit: false,
    preview: null,
  };
  const repository = {
    accountOrders(accountId) {
      return structuredClone(
        [...records.values()].filter((row) => row.fields.accountId === accountId),
      );
    },
    require(id) {
      const row = records.get(id);
      if (!row) throw Object.assign(new Error('Missing'), { code: 'NOT_FOUND' });
      return structuredClone(row);
    },
    listIds(chatId) {
      return [...records.values()]
        .filter((row) => chatId === undefined || row.chatId === chatId)
        .map((row) => row.id);
    },
    save(id, body, revision) {
      assert.equal(records.get(id)?.revision ?? 0, revision, 'optimistic revision must be current');
      const row = { ...structuredClone(body), id, revision: revision + 1 };
      records.set(id, row);
      return structuredClone(row);
    },
    pendingExcept(id) {
      return [...records.values()]
        .filter(
          (row) =>
            row.id !== id &&
            ['SUBMITTING', 'UNKNOWN', 'AWAITING_BROKER_REPLY'].includes(row.status),
        )
        .map((row) => row.id);
    },
    transaction(work) {
      return work();
    },
  };
  const gateway = {
    preview: async () => (state.preview ? state.preview() : { amount: '200 USD' }),
    session: async (accountId) => {
      state.sessionCalls++;
      state.onSession?.();
      assert.equal(accountId, 'DU1');
    },
    positionEffect: async () => {},
    submit: async () => {
      state.submitCalls++;
      if (state.throwSubmit) throw new Error('uncertain');
      return state.response;
    },
    reply: async () => {
      state.replyCalls++;
      return state.response;
    },
    cancel: async () => {
      state.cancelCalls++;
      return state.cancelResponse ?? { accepted: true };
    },
    find: async () => state.receipt,
  };
  const app = new OrderApplication({
    repository,
    gateway,
    ensureEnabled() {
      if (!state.enabled)
        throw Object.assign(new Error('disabled'), { code: 'EXECUTION_DISABLED' });
    },
    previewTtlMs: () => 300000,
    now: () => state.now,
    createId: () => `id-${++sequence}`,
    createClientId: () => `client-${++sequence}`,
    createToken: () => `token-${++sequence}`,
    hash: (value) => `hash:${typeof value === 'string' ? value : JSON.stringify(value)}`,
    analyzeWheel: () => ({ decision: 'ALLOW' }),
    createError: (code, message, status) => Object.assign(new Error(message), { code, status }),
  });
  const preview = async () => {
    const row = app.upsert({ fields }, { actor: 'model', chatId: 'chat-1' });
    return app.prepare({ id: row.id, revision: row.revision });
  };
  const review = (row, action = 'SUBMIT') =>
    app.human.review({ id: row.id, revision: row.revision, action });
  const confirm = (row) =>
    app.human.confirm({
      id: row.id,
      revision: row.revision,
      confirmationToken: row.confirmationToken,
    });
  return { app, state, records, preview, review, confirm };
}

test('typed application runs independently of SQLite, HTTP, framework and TradingService through a real complete lifecycle', async () => {
  const f = fixture();
  let row = f.app.upsert({ fields: { symbol: 'aapl' } }, { actor: 'model', chatId: 'chat-1' });
  assert.equal(row.state.kind, 'NEEDS_INPUT');
  assert.equal(row.fields.symbol, 'AAPL');
  row = f.app.upsert(
    { id: row.id, revision: row.revision, fields },
    { actor: 'model', chatId: 'chat-1' },
  );
  assert.equal(row.state.kind, 'READY');
  row = await f.app.prepare({ id: row.id, revision: row.revision });
  assert.equal(row.state.kind, 'PREVIEWED');
  row = f.review(row);
  assert.equal(row.state.kind, 'AWAITING_HUMAN');
  assert.equal(row.state.previous.kind, 'PREVIEWED');
  assert.equal(row.approval, undefined);
  row = await f.confirm(row);
  assert.equal(row.state.kind, 'ACKNOWLEDGED');
  assert.equal(row.executionResultIsFill, false);
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: '1',
    remainingQuantity: '1',
    snapshot: true,
  };
  row = await f.app.refresh({ id: row.id });
  assert.deepEqual(row.state, {
    kind: 'PARTIALLY_FILLED',
    filledQuantity: 1,
    remainingQuantity: 1,
  });
  assert.equal(row.status, 'ACKNOWLEDGED', 'legacy monitor status remains compatible');
  f.state.receipt = {
    orderId: '101',
    status: 'Filled',
    filledQuantity: '2',
    remainingQuantity: '0',
    snapshot: true,
  };
  row = await f.app.refresh({ id: row.id });
  assert.deepEqual(row.state, { kind: 'FILLED', filledQuantity: 2, remainingQuantity: 0 });
  assert.equal(row.executionResultIsFill, true);
  assert.equal(OrderStateSchema.safeParse(row.state).success, true);
  assert.equal(f.state.submitCalls, 1);
  assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' });
});

test('state machine prevents preview/unknown/filled records from bypassing human reservation or being edited', () => {
  assert.equal(transitionOrder({ kind: 'READY' }, { type: 'RESERVE' }), null);
  assert.equal(transitionOrder({ kind: 'PREVIEWED' }, { type: 'RESERVE' }), null);
  assert.equal(
    transitionOrder({ kind: 'UNKNOWN', action: 'SUBMIT' }, { type: 'EDIT', complete: true }),
    null,
  );
  assert.equal(
    transitionOrder({ kind: 'UNKNOWN', action: 'SUBMIT' }, { type: 'REVIEW', action: 'SUBMIT' }),
    null,
  );
  assert.equal(
    transitionOrder(
      { kind: 'FILLED', filledQuantity: 2, remainingQuantity: 0 },
      { type: 'REVIEW', action: 'CANCEL' },
    ),
    null,
  );
  assert.equal(
    transitionOrder(
      { kind: 'SUBMITTING', action: 'CANCEL' },
      { type: 'BROKER_RESPONSE', state: { kind: 'ACKNOWLEDGED' } },
    ),
    null,
  );
  assert.deepEqual(transitionOrder({ kind: 'PREVIEWED' }, { type: 'DISCARD' }), {
    kind: 'DISCARDED',
  });
});

test('cancel remains pending through partial observations and only a broker snapshot establishes cancellation', async () => {
  const f = fixture();
  let row = await f.confirm(f.review(await f.preview()));
  row = await f.confirm(f.review(row, 'CANCEL'));
  assert.equal(row.state.kind, 'CANCEL_PENDING');
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: 1,
    remainingQuantity: 1,
    snapshot: true,
  };
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'CANCEL_PENDING');
  f.state.receipt = { ...f.state.receipt, status: 'Cancelled', snapshot: false };
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'CANCEL_PENDING');
  f.state.receipt.snapshot = true;
  f.state.receipt.remainingQuantity = 0;
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'CANCELLED');
  assert.equal(row.executionResultIsFill, false);
  assert.equal(f.state.cancelCalls, 1);
});

test('unknown broker outcomes persist once and recovery only observes; another confirmation cannot resend', async () => {
  const f = fixture();
  f.state.throwSubmit = true;
  const approval = f.review(await f.preview());
  let row = await f.confirm(approval);
  assert.deepEqual(row.state, { kind: 'UNKNOWN', action: 'SUBMIT' });
  await assert.rejects(f.confirm(approval), { code: 'CONFIRMATION_REQUIRED' });
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'UNKNOWN');
  assert.equal(row.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: 0,
    remainingQuantity: 2,
    snapshot: true,
  };
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'ACKNOWLEDGED');
  assert.equal(f.state.submitCalls, 1);
});

test('each broker warning requires a new human capability; decline is a separate terminal transition', async () => {
  const f = fixture();
  f.state.response = [{ id: 'warning-1', message: ['Review terms'] }];
  let row = await f.confirm(f.review(await f.preview()));
  assert.equal(row.state.kind, 'AWAITING_BROKER_REPLY');
  assert.equal(Object.hasOwn(row, 'replyId'), false);
  assert.equal(f.records.get(row.id).replyId, 'warning-1');
  assert.equal(f.state.replyCalls, 0);
  assert.throws(() => f.review(row, 'SUBMIT'), { code: 'INTENT_STATE' });
  const approval = f.review(row, 'REPLY');
  f.state.response = [{ id: 'warning-2', message: ['Second warning'] }];
  row = await f.confirm(approval);
  assert.equal(row.state.kind, 'AWAITING_BROKER_REPLY');
  await assert.rejects(f.confirm(approval), { code: 'CONFIRMATION_REQUIRED' });
  f.state.response = [];
  row = await f.confirm(f.review(row, 'DECLINE'));
  assert.equal(row.state.kind, 'DECLINED');
  assert.equal(f.state.replyCalls, 2);
  assert.equal(f.state.submitCalls, 1);
});

test('review requires the same preview, terms and contract that were priced', async () => {
  for (const change of [
    (row) => {
      row.fields.limitPrice = '109.00';
    },
    (row) => {
      row.preview.amount = '999 USD';
    },
    (row) => {
      row.expiresAt = '2030-01-01T00:00:00Z';
    },
    (row) => {
      row.clientOrderId = 'other-preview';
    },
    (row) => {
      delete row.previewHash;
    },
    (row) => {
      row.preview = null;
    },
  ]) {
    const f = fixture();
    const original = await f.preview();
    change(f.records.get(original.id));
    assert.throws(() => f.review(original), { code: 'PREVIEW_EXPIRED' });
    assert.equal(f.records.get(original.id).approval, null);
    assert.equal(f.state.sessionCalls, 0);
    const updated = await f.app.prepare({ id: original.id, revision: original.revision });
    assert.equal(f.review(updated).state.kind, 'AWAITING_HUMAN');
  }
});

test('frozen terms must still match before session checks and inside the reservation', async () => {
  for (const change of [
    (row) => {
      row.fields.quantity++;
    },
    (row) => {
      row.preview.amount = '999 USD';
    },
    (row) => {
      row.clientOrderId = 'different-client-order';
    },
    (row) => {
      row.expiresAt = '2030-01-01T00:00:00Z';
    },
    (row) => {
      row.approval.expiresAt += 1000;
    },
    (row) => {
      row.approval.action = 'CANCEL';
    },
    (row) => {
      row.lookupGap = { since: row.expiresAt, detail: { kind: 'UNVERIFIED' } };
    },
  ]) {
    const f = fixture();
    const held = f.review(await f.preview());
    change(f.records.get(held.id));
    await assert.rejects(f.confirm(held), { code: 'CONFIRMATION_REQUIRED' });
    assert.equal(f.state.sessionCalls, 0);
    assert.equal(f.state.submitCalls + f.state.replyCalls + f.state.cancelCalls, 0);
  }
  const f = fixture();
  const held = f.review(await f.preview());
  f.state.onSession = () => {
    f.records.get(held.id).fields.limitPrice = '110.00';
  };
  await assert.rejects(f.confirm(held), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.sessionCalls, 1);
  assert.equal(f.state.submitCalls, 0);
  assert.equal(f.records.get(held.id).status, 'PREVIEWED');
});

test('a new session check cannot extend an expiring review or change its identity', async () => {
  const f = fixture();
  const card = f.review(await f.preview());
  f.state.onSession = () => {
    f.state.now = Date.parse(card.confirmationExpiresAt);
  };
  await assert.rejects(f.confirm(card), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.sessionCalls, 1);
  assert.equal(f.state.submitCalls, 0);
  assert.equal(f.records.get(card.id).status, 'PREVIEWED');
});

test('a human card cannot outlive the preview or option cutoff, but release and fresh review remain possible', async () => {
  const f = fixture();
  const row = await f.preview();
  f.state.now = Date.parse(row.expiresAt) - 1000;
  const held = f.review(row);
  assert.equal(held.confirmationExpiresAt, row.expiresAt);
  f.state.now += 1000;
  await assert.rejects(f.confirm(held), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.sessionCalls, 0);
  const released = f.app.human.release({
    id: held.id,
    revision: held.revision,
    confirmationToken: held.confirmationToken,
  });
  assert.throws(() => f.review(released), { code: 'PREVIEW_EXPIRED' });
  const fresh = f.review(await f.app.prepare({ id: row.id, revision: released.revision }));
  assert.equal((await f.confirm(fresh)).status, 'ACKNOWLEDGED');

  const g = fixture();
  g.state.now = Date.parse('2026-12-06T23:59:45Z');
  const option = g.app.upsert({
    fields: {
      ...fields,
      assetClass: 'OPTION',
      expiration: '2026-12-07',
      right: 'PUT',
      strike: '95.00',
      multiplier: 100,
    },
  });
  const card = g.review(await g.app.prepare({ id: option.id, revision: option.revision }));
  assert.equal(card.confirmationExpiresAt, '2026-12-07T00:00:00.000Z');
});

test('warnings, reply identity and cancellation target stay frozen even for non-submitting actions', async () => {
  for (const action of ['REPLY', 'DECLINE']) {
    for (const change of [
      (row) => {
        row.warnings = ['different warning'];
      },
      (row) => {
        row.replyId = 'other-reply';
      },
    ]) {
      const f = fixture();
      f.state.response = [{ id: 'warning-1', message: ['Review terms'] }];
      const warned = await f.confirm(f.review(await f.preview()));
      const held = f.review(warned, action);
      change(f.records.get(held.id));
      await assert.rejects(f.confirm(held), { code: 'CONFIRMATION_REQUIRED' });
      assert.equal(f.state.replyCalls, 0);
    }
  }
  const f = fixture();
  const active = await f.confirm(f.review(await f.preview()));
  f.state.now += 600000;
  const held = f.review(active, 'CANCEL');
  f.records.get(held.id).brokerOrderId = '102';
  await assert.rejects(f.confirm(held), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.cancelCalls, 0);
});

test('expired previews still allow explicit decline or cancellation, never positive replies', async () => {
  for (const action of ['DECLINE', 'CANCEL']) {
    const f = fixture();
    if (action === 'DECLINE') f.state.response = [{ id: 'w1', message: ['Review terms'] }];
    const submitted = await f.confirm(f.review(await f.preview()));
    f.state.now += 600000;
    if (action === 'DECLINE') {
      assert.throws(() => f.review(submitted, 'REPLY'), { code: 'PREVIEW_EXPIRED' });
      f.state.response = [];
    }
    const held = f.review(submitted, action);
    assert.equal(Date.parse(held.confirmationExpiresAt), f.state.now + 120000);
    assert.equal(
      (await f.confirm(held)).status,
      action === 'DECLINE' ? 'DECLINED' : 'CANCEL_PENDING',
    );
  }
});

test('old approval records remain readable and releasable, but require a new explicit review', async () => {
  const f = fixture();
  const old = f.review(await f.preview());
  const record = f.records.get(old.id);
  delete record.approval.termsHash;
  assert.equal(OrderRecordSchema.safeParse(record).success, true);
  await assert.rejects(f.confirm(old), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.sessionCalls, 0);
  const released = f.app.human.release({
    id: old.id,
    revision: old.revision,
    confirmationToken: old.confirmationToken,
  });
  assert.equal((await f.confirm(f.review(released))).status, 'ACKNOWLEDGED');
});

test('preview invalidation and actor/chat boundaries survive the typed migration', async () => {
  const f = fixture();
  let row = await f.preview();
  const approval = f.review(row);
  assert.throws(
    () =>
      f.app.upsert(
        { id: approval.id, revision: approval.revision, fields: { quantity: 3 } },
        { actor: 'model', chatId: 'other-chat' },
      ),
    { code: 'CHAT_MISMATCH' },
  );
  row = f.app.upsert(
    { id: approval.id, revision: approval.revision, fields: { quantity: 3 } },
    { actor: 'model', chatId: 'chat-1' },
  );
  assert.equal(row.state.kind, 'READY');
  assert.equal(row.preview, null);
  await assert.rejects(f.confirm(approval), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.submitCalls, 0);
});

test('legacy observations migrate to canonical state without destroying unknown metadata or trusting a status string as fill', () => {
  const f = fixture();
  const row = {
    id: 'legacy',
    revision: 1,
    fields,
    status: 'ACKNOWLEDGED',
    clientOrderId: 'legacy-client',
    brokerOrderId: '101',
    customLegacyMetadata: { retained: true },
    receipt: {
      orderId: '101',
      status: 'Filled',
      filledQuantity: 2,
      remainingQuantity: 0,
      snapshot: false,
    },
  };
  f.records.set(row.id, row);
  assert.equal(f.app.get(row.id).state.kind, 'ACKNOWLEDGED');
  assert.equal(f.app.get(row.id).executionResultIsFill, false);
  assert.deepEqual(f.app.get(row.id).customLegacyMetadata, { retained: true });
  assert.equal(orderState({ ...row, receipt: { ...row.receipt, snapshot: true } }).kind, 'FILLED');
});

test('late preview after cancellation does not mutate the immutable draft revision', async () => {
  const f = fixture();
  let release;
  let started;
  const ready = new Promise((resolve) => {
    started = resolve;
  });
  f.state.preview = () => {
    started();
    return new Promise((resolve) => {
      release = resolve;
    });
  };
  const draft = f.app.upsert({ fields }, { actor: 'model' });
  let stale = false;
  const pending = f.app.prepare({ id: draft.id, revision: draft.revision }, undefined, () => {
    if (stale) throw Object.assign(new Error('Stale'), { code: 'STALE_RUN' });
  });
  await ready;
  stale = true;
  release({ amount: '200 USD' });
  await assert.rejects(pending, { code: 'STALE_RUN' });
  assert.equal(f.app.get(draft.id).revision, draft.revision);
  assert.equal(f.app.get(draft.id).state.kind, 'READY');
});

test('broker-reported expiry/rejection are terminal only with an authoritative snapshot and cannot gain new approval', async () => {
  const f = fixture();
  let row = await f.confirm(f.review(await f.preview()));
  f.state.receipt = { orderId: '101', status: 'Expired', snapshot: false };
  row = await f.app.refresh({ id: row.id });
  assert.equal(row.state.kind, 'ACKNOWLEDGED');
  f.state.receipt = {
    ...f.state.receipt,
    snapshot: true,
    filledQuantity: '0',
    remainingQuantity: '0',
  };
  row = await f.app.refresh({ id: row.id });
  assert.deepEqual(row.state, { kind: 'EXPIRED', reason: 'BROKER_REPORTED' });
  assert.equal(OrderStateSchema.safeParse(row.state).success, true);
  assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' });
  assert.throws(() => f.review(row, 'SUBMIT'), { code: 'INTENT_STATE' });
  const g = fixture();
  let rejected = await g.confirm(g.review(await g.preview()));
  g.state.receipt = {
    orderId: '101',
    status: 'Rejected',
    snapshot: true,
    filledQuantity: '0',
    remainingQuantity: '0',
  };
  rejected = await g.app.refresh({ id: rejected.id });
  assert.equal(rejected.state.kind, 'REJECTED');
  assert.equal(g.state.submitCalls, 1);
});

test('late snapshots cannot reopen completed orders or erase already observed partial fills', () => {
  const observed = (receipt) => ({
    type: 'OBSERVE',
    quantity: 2,
    receipt: { snapshot: true, ...receipt },
  });
  const full = { kind: 'FILLED', filledQuantity: 2, remainingQuantity: 0 };
  const partial = { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 1 };
  assert.equal(
    transitionOrder(
      full,
      observed({ status: 'Submitted', filledQuantity: 0, remainingQuantity: 2 }),
    ),
    null,
  );
  assert.equal(
    transitionOrder(
      partial,
      observed({ status: 'Submitted', filledQuantity: 0.5, remainingQuantity: 1.5 }),
    ),
    null,
  );
  assert.equal(
    transitionOrder(
      { kind: 'CANCELLED' },
      observed({ status: 'Submitted', filledQuantity: 0, remainingQuantity: 2 }),
    ),
    null,
  );
  assert.deepEqual(
    transitionOrder(
      { kind: 'CANCELLED' },
      observed({ status: 'Filled', filledQuantity: 2, remainingQuantity: 0 }),
    ),
    full,
  );
  assert.equal(
    transitionOrder(full, observed({ status: 'Filled', filledQuantity: 2, remainingQuantity: 0 }))
      .kind,
    'FILLED',
  );
});

test('invalid final snapshots cannot overwrite prior receipt, state, revision or approval; later valid observation recovers', async () => {
  const f = fixture();
  const row = await f.confirm(f.review(await f.preview()));
  const original = structuredClone(f.records.get(row.id));
  for (const receipt of [
    { status: 'Cancelled', filledQuantity: '0', remainingQuantity: '3' },
    { status: 'Expired' },
    { status: 'Rejected', filledQuantity: '-1', remainingQuantity: '0' },
    { status: 'Filled', filledQuantity: '2', remainingQuantity: null },
    { status: 'Submitted', filledQuantity: '0.0000001', remainingQuantity: '1.9999999' },
  ]) {
    f.state.receipt = { orderId: '101', snapshot: true, ...receipt };
    await assert.rejects(f.app.refresh({ id: row.id }), { code: 'ORDER_OBSERVATION_INVALID' });
    assert.deepEqual(f.records.get(row.id), original);
  }
  f.state.receipt = {
    orderId: '101',
    status: 'Cancelled',
    filledQuantity: '0.000000',
    remainingQuantity: '0.000000',
    snapshot: true,
  };
  const recovered = await f.app.refresh({ id: row.id });
  assert.equal(recovered.state.kind, 'CANCELLED');
  assert.equal(recovered.executionResultIsFill, false);
  assert.equal(f.state.submitCalls, 1);
  assert.equal(f.state.cancelCalls, 0);
  assert.equal(f.state.replyCalls, 0);
});

test('legacy malformed observations stay lossless and unknown; option fractions never establish final execution', async () => {
  const f = fixture();
  const row = await f.confirm(f.review(await f.preview()));
  const stored = f.records.get(row.id);
  stored.fields.assetClass = 'OPTION';
  stored.receipt = {
    orderId: '101',
    status: 'Cancelled',
    snapshot: true,
    filledQuantity: '0.5',
    remainingQuantity: '0',
  };
  stored.legacy = { source: 'unchanged' };
  const before = structuredClone(stored);
  const unknown = f.app.get(row.id);
  assert.deepEqual(unknown.state, { kind: 'UNKNOWN', action: null });
  assert.equal(unknown.executionResultIsFill, false);
  assert.deepEqual(f.records.get(row.id), before);
  assert.throws(() => f.review(unknown, 'CANCEL'), { code: 'INTENT_STATE' });
  assert.throws(() => f.review(unknown, 'SUBMIT'), { code: 'INTENT_STATE' });
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    snapshot: true,
    filledQuantity: '1',
    remainingQuantity: '1',
  };
  const recovered = await f.app.refresh({ id: row.id });
  assert.equal(recovered.state.kind, 'PARTIALLY_FILLED');
  assert.deepEqual(recovered.legacy, before.legacy);
});

test('complete partial cancellations retain known fills and exact stock fractions without tolerance-based fill claims', () => {
  const partial = { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 1 };
  const observe = (filledQuantity) => ({
    type: 'OBSERVE',
    quantity: 2,
    assetClass: 'STOCK',
    receipt: { status: 'Cancelled', snapshot: true, filledQuantity, remainingQuantity: 0 },
  });
  assert.equal(transitionOrder(partial, observe(0)), null);
  assert.deepEqual(transitionOrder(partial, observe(1)), { kind: 'CANCELLED' });
  const base = {
    id: 'stock',
    revision: 1,
    clientOrderId: 'stock',
    status: 'ACKNOWLEDGED',
    fields: { quantity: 1, assetClass: 'STOCK' },
    receipt: {
      status: 'Submitted',
      snapshot: true,
      filledQuantity: '0.1',
      remainingQuantity: '0.9',
    },
  };
  assert.deepEqual(orderState(base), {
    kind: 'PARTIALLY_FILLED',
    filledQuantity: 0.1,
    remainingQuantity: 0.9,
  });
  assert.equal(
    orderState({ ...base, receipt: { ...base.receipt, remainingQuantity: '0.900000001' } }).kind,
    'UNKNOWN',
  );
  assert.equal(
    orderState({ ...base, fields: { ...base.fields, assetClass: 'OPTION' } }).kind,
    'UNKNOWN',
  );
});

test('releasing the exact review restores each previous state and leaves no path to reserve', async () => {
  const f = fixture();
  const frozen = f.review(await f.preview());
  const arg = {
    id: frozen.id,
    revision: frozen.revision,
    confirmationToken: frozen.confirmationToken,
  };
  assert.throws(() => f.app.human.release({ ...arg, confirmationToken: 'wrong' }), {
    code: 'CONFIRMATION_REQUIRED',
  });
  assert.throws(() => f.app.human.release({ ...arg, revision: arg.revision - 1 }), {
    code: 'CONFIRMATION_REQUIRED',
  });
  assert.throws(() => f.app.human.release({ ...arg, accepted: true }), { code: 'INVALID_INPUT' });
  const out = f.app.human.release(arg);
  assert.deepEqual(out, {
    id: frozen.id,
    revision: arg.revision + 1,
    reviewReleased: true,
    orderSubmitted: false,
  });
  const restored = f.records.get(frozen.id);
  assert.equal(restored.approval, null);
  assert.equal(restored.previewHash, frozen.previewHash);
  assert.equal(restored.status, 'PREVIEWED');
  assert.equal(restored.expiresAt, frozen.expiresAt);
  assert.throws(() => f.app.human.release(arg), { code: 'CONFIRMATION_REQUIRED' });
  await assert.rejects(f.confirm(frozen), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.state.submitCalls, 0);
  const another = f.review(f.app.get(frozen.id));
  assert.throws(() => f.app.human.release(arg), { code: 'CONFIRMATION_REQUIRED' });
  assert.equal(f.records.get(frozen.id).revision, another.revision);
  assert.equal((await f.confirm(another)).status, 'ACKNOWLEDGED');
});
test('release transition cannot rewind an order that was already reserved or submitted', () => {
  for (const [previous, action] of [
    [{ kind: 'PREVIEWED' }, 'SUBMIT'],
    [{ kind: 'AWAITING_BROKER_REPLY' }, 'REPLY'],
    [{ kind: 'AWAITING_BROKER_REPLY' }, 'DECLINE'],
    [{ kind: 'ACKNOWLEDGED' }, 'CANCEL'],
    [{ kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 1 }, 'CANCEL'],
  ]) {
    const frozen = transitionOrder(previous, { type: 'REVIEW', action });
    assert.deepEqual(transitionOrder(frozen, { type: 'RELEASE_REVIEW' }), previous);
    assert.equal(transitionOrder(previous, { type: 'RELEASE_REVIEW' }), null);
    const pending = transitionOrder(frozen, { type: 'RESERVE' });
    assert.equal(transitionOrder(pending, { type: 'RELEASE_REVIEW' }), null);
  }
});

test('IBKR: a rejected or ambiguous cancel keeps the original order and requires read-only reconciliation', async () => {
  for (const response of [
    { error: 'No such order' },
    [{ error: 'No such order' }],
    {},
    [],
    { accepted: false },
    { msg: 'rejected' },
    { msg: 'Request was submitted', order_id: 102 },
    { msg: 'Request was submitted', account: 'DU2' },
    { msg: 'Request was submitted', conid: 99 },
    { msg: 'Request was submitted', order_id: 101, conid: -1, account: 'DU1' },
  ]) {
    const f = fixture();
    const original = await f.confirm(f.review(await f.preview()));
    f.state.cancelResponse = response;
    const card = f.review(original, 'CANCEL');
    const row = await f.confirm(card);
    assert.deepEqual(row.state, { kind: 'UNKNOWN', action: 'CANCEL' });
    assert.equal(row.brokerOrderId, '101');
    assert.equal(row.receipt.status, 'Submitted');
    assert.equal(row.receipt.cancellationRequested, undefined);
    await assert.rejects(f.confirm(card), { code: 'CONFIRMATION_REQUIRED' });
    assert.equal(f.state.cancelCalls, 1);
    f.state.receipt = {
      orderId: '101',
      status: 'Submitted',
      filledQuantity: 0,
      remainingQuantity: 2,
      snapshot: true,
    };
    const seen = await f.app.refresh({ id: row.id });
    assert.equal(seen.state.kind, 'ACKNOWLEDGED');
    assert.equal(f.state.cancelCalls, 1);
  }
});
test('IBKR: a cancellation request acknowledgment still requires an independent terminal snapshot', async () => {
  for (const response of [
    { msg: 'Request was submitted', order_id: 101, conid: 100, account: 'DU1' },
    { msg: 'Request was submitted', order_id: '101', conid: -1, account: null },
  ]) {
    const f = fixture();
    const original = await f.confirm(f.review(await f.preview()));
    f.state.cancelResponse = response;
    const row = await f.confirm(f.review(original, 'CANCEL'));
    assert.equal(row.state.kind, 'CANCEL_PENDING');
    assert.equal(row.receipt.cancellationRequested, true);
    assert.equal(row.receipt.status, 'Submitted');
    f.state.receipt = {
      orderId: '101',
      status: 'Cancelled',
      filledQuantity: 0,
      remainingQuantity: 0,
      snapshot: true,
    };
    assert.equal((await f.app.refresh({ id: row.id })).state.kind, 'CANCELLED');
  }
});
test('IBKR: the order state machine cannot turn a failed cancellation request into rejection of its original order', () => {
  assert.equal(
    transitionOrder(
      { kind: 'SUBMITTING', action: 'CANCEL' },
      { type: 'BROKER_RESPONSE', state: { kind: 'REJECTED' } },
    ),
    null,
  );
});

test('IBKR: conflicting submission IDs or echoed fields never bind a different order to the approved draft', async () => {
  const ok = { order_id: '101', order_status: 'Submitted' };
  for (const body of [
    { ...ok, local_order_id: 'unrelated' },
    { ...ok, order_ref: 'other' },
    { ...ok, cOID: 'other' },
    { ...ok, acctId: 'DU2' },
    { ...ok, account: 'DU1', accountId: 'DU2' },
    { ...ok, conid: 200 },
    { ...ok, order_id: Number.MAX_SAFE_INTEGER + 1 },
    { ...ok, order_id: ['101'] },
    { ...ok, order_status: '' },
    { ...ok, error: 'Submission result conflicts with the ID' },
    { ...ok, id: 'reply-1', message: ['Warning'] },
  ]) {
    const f = fixture();
    f.state.response = [body];
    const review = f.review(await f.preview());
    const row = await f.confirm(review);
    assert.deepEqual(row.state, { kind: 'UNKNOWN', action: 'SUBMIT' });
    assert.equal(row.brokerOrderId, undefined);
    assert.equal(f.state.submitCalls, 1);
    assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' });
    await assert.rejects(f.confirm(review), { code: 'CONFIRMATION_REQUIRED' });
    const unmatched = await f.app.refresh({ id: row.id });
    assert.equal(unmatched.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
    assert.equal(f.state.submitCalls, 1);
  }
});

test('IBKR: a single matching acknowledgment preserves exact numeric or string IDs and never proves a fill', async () => {
  for (const id of [101, '9876543210123456789012']) {
    const f = fixture();
    const original = await f.preview();
    const ref = f.records.get(original.id).clientOrderId;
    f.state.response = [
      {
        order_id: id,
        order_status: 'Submitted',
        local_order_id: ref,
        order_ref: ref,
        account: fields.accountId,
        acctId: fields.accountId,
        conid: String(fields.conid),
        encrypt_message: '1',
        warning_message: 'Review this notice',
      },
    ];
    const row = await f.confirm(f.review(original));
    assert.equal(row.state.kind, 'ACKNOWLEDGED');
    assert.equal(row.brokerOrderId, String(id));
    assert.equal(row.executionResultIsFill, false);
    assert.deepEqual(row.warnings, ['Review this notice']);
    assert.equal(f.state.submitCalls, 1);
  }
});

test('IBKR: mixed, suppressed, repeated or incomplete warnings stay uncertain and cannot be answered again', async () => {
  const warning = { id: 'prompt-a', message: ['Review limit'] };
  for (const answer of [
    [{ ...warning, isSuppressed: true }],
    [{ ...warning, message: [' '] }],
    [{ ...warning, id: 'invalid reply' }],
    [{ ...warning, message: ['A'.repeat(4001)] }],
    [{ ...warning, local_order_id: 'another' }],
    [{ error: 'first' }, { ...warning }],
    { error: 'unclear', order_id: '999' },
  ]) {
    const f = fixture();
    f.state.response = answer;
    const row = await f.confirm(f.review(await f.preview()));
    assert.equal(row.state.kind, 'UNKNOWN');
    assert.throws(() => f.review(row, 'REPLY'), { code: 'INTENT_STATE' });
    assert.equal(f.state.replyCalls, 0);
  }
  for (const next of [
    [warning],
    [{ order_id: '888', order_status: 'Submitted', local_order_id: 'other' }],
    { error: 'expired' },
  ]) {
    const f = fixture();
    f.state.response = [warning];
    const prior = await f.confirm(f.review(await f.preview()));
    f.state.response = next;
    const row = await f.confirm(f.review(prior, 'REPLY'));
    assert.deepEqual(row.state, { kind: 'UNKNOWN', action: 'REPLY' });
    assert.throws(() => f.review(row, 'REPLY'), { code: 'INTENT_STATE' });
    assert.equal(f.state.replyCalls, 1);
    assert.equal(f.state.submitCalls, 1);
  }
});

test('IBKR: a contradictory reply to a decline is not evidence of a final rejection or a released commitment', async () => {
  for (const response of [
    [{ order_id: '101', order_status: 'Submitted' }],
    [{ id: 'warning-2', message: ['Review again'] }],
    { error: 'reply expired' },
    {},
    { accepted: true },
  ]) {
    const f = fixture();
    f.state.response = [{ id: 'warning-1', message: ['Confirm terms'] }];
    const prior = await f.confirm(f.review(await f.preview()));
    f.state.response = response;
    const row = await f.confirm(f.review(prior, 'DECLINE'));
    assert.deepEqual(row.state, { kind: 'UNKNOWN', action: 'DECLINE' });
    assert.equal(f.state.replyCalls, 1);
    assert.equal(f.state.submitCalls, 1);
    assert.equal((await f.app.refresh({ id: row.id })).state.kind, 'UNKNOWN');
  }
});

test('IBKR: only an unambiguous initial rejection closes the draft; an uncertain response recovers by lookup', async () => {
  for (const response of [{ error: 'Rejected by broker' }, [{ error: 'Rejected by broker' }]]) {
    const f = fixture();
    f.state.response = response;
    assert.equal((await f.confirm(f.review(await f.preview()))).state.kind, 'REJECTED');
  }
  const f = fixture();
  f.state.response = [
    { order_id: '808', order_status: 'Submitted', local_order_id: 'other-draft' },
  ];
  const row = await f.confirm(f.review(await f.preview()));
  assert.equal(row.state.kind, 'UNKNOWN');
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: 0,
    remainingQuantity: 2,
    snapshot: true,
  };
  const found = await f.app.refresh({ id: row.id });
  assert.equal(found.state.kind, 'ACKNOWLEDGED');
  assert.equal(found.brokerOrderId, '101');
  assert.equal(f.state.submitCalls, 1);
});

test('IBKR: cancellation acknowledgments with competing identities or contrary signals remain unresolved', async () => {
  for (const extra of [
    { orderId: 999 },
    { acctId: 'DU2' },
    { local_order_id: 'different' },
    { error: '' },
    { order_status: 'Rejected' },
  ]) {
    const f = fixture();
    const initial = await f.confirm(f.review(await f.preview()));
    f.state.cancelResponse = { order_id: '101', msg: 'Request was submitted', ...extra };
    const updated = await f.confirm(f.review(initial, 'CANCEL'));
    assert.deepEqual(updated.state, { kind: 'UNKNOWN', action: 'CANCEL' });
    assert.equal(updated.brokerOrderId, initial.brokerOrderId);
    assert.deepEqual(updated.receipt, initial.receipt);
    assert.equal(f.state.cancelCalls, 1);
  }
});

test('IBKR: Inactive preserves an uncertain original, disallows review, and can be refreshed into a working order', async () => {
  const f = fixture();
  f.state.throwSubmit = true;
  const pending = await f.confirm(f.review(await f.preview()));
  assert.equal(pending.state.kind, 'UNKNOWN');
  f.state.receipt = {
    orderId: '101',
    status: 'Inactive',
    filledQuantity: 0,
    remainingQuantity: 2,
    snapshot: true,
  };
  const row = await f.app.refresh({ id: pending.id });
  assert.deepEqual(row.state, { kind: 'INACTIVE' });
  assert.equal(row.status, 'ACKNOWLEDGED');
  assert.equal(row.executionResultIsFill, false);
  assert.equal(OrderStateSchema.parse(row.state).kind, 'INACTIVE');
  assert.equal(orderState(f.records.get(row.id)).kind, 'INACTIVE');
  for (const action of ['SUBMIT', 'REPLY', 'DECLINE', 'CANCEL'])
    assert.throws(() => f.review(row, action), { code: 'INTENT_STATE' });
  assert.equal(f.state.cancelCalls, 0);
  assert.equal(f.state.submitCalls, 1);
  f.state.receipt = {
    ...f.state.receipt,
    inactiveDetail: {
      kind: 'MATCHED',
      notSubmitted: true,
      cannotCancel: true,
      listTif: 'CLOSE',
      detailTif: 'DAY',
    },
  };
  const detail = await f.app.refresh({ id: row.id });
  assert.equal(detail.state.kind, 'INACTIVE');
  assert.equal(detail.revision, row.revision + 1);
  assert.equal(detail.receipt.inactiveDetail.cannotCancel, true);
  assert.equal((await f.app.refresh({ id: row.id })).revision, detail.revision);
  for (const other of [
    { status: 'Submitted', snapshot: false },
    { status: 'PendingSubmit', snapshot: true },
    { status: 'Submitted', snapshot: true, filledQuantity: null, remainingQuantity: null },
  ]) {
    assert.equal(
      transitionOrder(row.state, {
        type: 'OBSERVE',
        quantity: 2,
        receipt: { ...f.state.receipt, ...other },
      }),
      null,
    );
  }
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    filledQuantity: 0,
    remainingQuantity: 2,
    snapshot: true,
  };
  const working = await f.app.refresh({ id: row.id });
  assert.equal(working.state.kind, 'ACKNOWLEDGED');
  assert.equal(working.receipt.inactiveDetail, undefined);
  assert.equal(f.review(working, 'CANCEL').state.kind, 'AWAITING_HUMAN');
  assert.equal(f.state.cancelCalls, 0);
  assert.equal(f.state.submitCalls, 1);
});

test('IBKR: an immediate Inactive acknowledgement cannot be cancelled or mistaken for a final outcome', async () => {
  const f = fixture();
  f.state.response = [{ order_id: '101', order_status: 'Inactive' }];
  const row = await f.confirm(f.review(await f.preview()));
  assert.equal(row.state.kind, 'INACTIVE');
  assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' });
  assert.equal(transitionOrder(row.state, { type: 'REVIEW', action: 'CANCEL' }), null);
  f.state.receipt = {
    orderId: '101',
    status: 'Cancelled',
    filledQuantity: 0,
    remainingQuantity: 0,
    snapshot: true,
  };
  const done = await f.app.refresh({ id: row.id });
  assert.equal(done.state.kind, 'CANCELLED');
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR: an inactive local original blocks a stale preview and a new duplicate even if broker lookup goes empty', async () => {
  const f = fixture();
  const stale = await f.preview();
  f.state.response = [{ order_id: '101', order_status: 'Inactive' }];
  const original = await f.confirm(f.review(await f.preview()));
  assert.equal(
    (await f.app.refresh({ id: original.id })).reconciliation,
    'NOT_FOUND_NOT_PROOF_OF_FAILURE',
  );
  let previews = 0;
  f.state.preview = () => {
    previews++;
    return { amount: '200 USD' };
  };
  await assert.rejects(f.preview(), { code: 'POSITION_ORDER_CONFLICT' });
  assert.throws(() => f.review(stale), { code: 'POSITION_ORDER_CONFLICT' });
  assert.equal(previews, 0);
  const other = f.app.upsert(
    { fields: { ...fields, conid: 200, symbol: 'TEST' } },
    { actor: 'model' },
  );
  assert.equal(
    (await f.app.prepare({ id: other.id, revision: other.revision })).state.kind,
    'PREVIEWED',
  );
  f.state.receipt = {
    orderId: '101',
    status: 'Cancelled',
    filledQuantity: 0,
    remainingQuantity: 0,
    snapshot: true,
  };
  assert.equal((await f.app.refresh({ id: original.id })).state.kind, 'CANCELLED');
  assert.equal((await f.preview()).state.kind, 'PREVIEWED');
  assert.equal(previews, 2);
  assert.equal(f.state.submitCalls, 1);
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR: a partial fill on an inactive original keeps its quantity and cannot be released by a contradictory update', async () => {
  const f = fixture();
  const order = await f.confirm(f.review(await f.preview()));
  const read = (status, filledQuantity, remainingQuantity) => {
    f.state.receipt = { orderId: '101', status, filledQuantity, remainingQuantity, snapshot: true };
    return f.app.refresh({ id: order.id });
  };
  const partial = await read('Inactive', 1, 1);
  assert.equal(partial.state.kind, 'INACTIVE');
  assert.throws(() => f.review(partial, 'CANCEL'), { code: 'INTENT_STATE' });
  await assert.rejects(read('Cancelled', 0, 0), { code: 'ORDER_FILL_REGRESSION' });
  await assert.rejects(read('Inactive', 1, 0), { code: 'ORDER_OBSERVATION_INVALID' });
  assert.equal(f.records.get(order.id).revision, partial.revision);
  const filled = await read('Filled', 2, 0);
  assert.equal(filled.state.kind, 'FILLED');
  await assert.rejects(read('Inactive', 2, 0), { code: 'INTENT_STATE' });
  assert.equal(f.state.submitCalls, 1);
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR reconnect: a missing inactive order stays marked across reads until an identical full observation returns', async () => {
  const f = fixture();
  const original = await f.confirm(f.review(await f.preview()));
  const previous = {
    orderId: '101',
    status: 'Inactive',
    snapshot: true,
    filledQuantity: '0',
    remainingQuantity: '2',
  };
  f.state.receipt = previous;
  const inactive = await f.app.refresh({ id: original.id });
  f.state.receipt = { lookupMiss: { kind: 'UNAVAILABLE' } };
  const missing = await f.app.refresh({ id: original.id });
  assert.equal(missing.state.kind, 'UNMATCHED');
  assert.equal(missing.reconciliation, 'NOT_FOUND_NOT_PROOF_OF_FAILURE');
  assert.equal(missing.lookupGap.detail.kind, 'UNAVAILABLE');
  assert.equal(missing.lookupGap.since, new Date(f.state.now).toISOString());
  assert.deepEqual(missing.receipt, previous);
  assert.deepEqual(f.app.get(original.id), missing);
  assert.equal(missing.revision, inactive.revision + 1);
  assert.equal(OrderStateSchema.parse(missing.state).kind, 'UNMATCHED');
  assert.equal(orderState(f.records.get(original.id)).kind, 'UNMATCHED');
  f.state.now += 1000;
  assert.equal((await f.app.refresh({ id: original.id })).revision, missing.revision);
  assert.throws(() => f.review(missing, 'CANCEL'), { code: 'INTENT_STATE' });
  f.state.receipt = previous;
  const again = await f.app.refresh({ id: original.id });
  assert.equal(again.state.kind, 'INACTIVE');
  assert.equal(again.reconciliation, undefined);
  assert.equal(again.lookupGap, undefined);
  assert.equal(again.revision, missing.revision + 1);
  assert.equal(f.state.submitCalls, 1);
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR reconnect: an empty lookup cancels a stale review and blocks duplicate previews until fresh working evidence', async () => {
  const f = fixture();
  const original = await f.confirm(f.review(await f.preview()));
  const previous = {
    orderId: '101',
    status: 'Submitted',
    snapshot: true,
    filledQuantity: 0,
    remainingQuantity: 2,
  };
  f.state.receipt = previous;
  const row = await f.app.refresh({ id: original.id });
  const approval = f.review(row, 'CANCEL');
  f.state.receipt = null;
  const gap = await f.app.refresh({ id: row.id });
  assert.equal(gap.state.kind, 'UNMATCHED');
  assert.equal(f.records.get(gap.id).approval, null);
  await assert.rejects(f.confirm(approval), { code: 'CONFIRMATION_REQUIRED' });
  await assert.rejects(f.preview(), { code: 'POSITION_ORDER_CONFLICT' });
  for (const patch of [
    { status: 'PendingSubmit' },
    { snapshot: false },
    { filledQuantity: null, remainingQuantity: null },
    { status: 'Inactive', snapshot: false },
    { status: 'Submitted', remainingQuantity: 0, filledQuantity: 2 },
  ]) {
    f.state.receipt = { ...previous, ...patch };
    await assert.rejects(f.app.refresh({ id: row.id }), { code: 'INTENT_STATE' });
    assert.equal(f.app.get(row.id).state.kind, 'UNMATCHED');
  }
  f.state.receipt = previous;
  const restored = await f.app.refresh({ id: row.id });
  assert.equal(restored.state.kind, 'ACKNOWLEDGED');
  assert.equal(f.review(restored, 'CANCEL').state.kind, 'AWAITING_HUMAN');
  assert.equal(f.state.submitCalls, 1);
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR reconnect: missing lists and detail-only results never release a partial fill or confirm cancellation', async () => {
  const f = fixture();
  const row = await f.confirm(f.review(await f.preview()));
  f.state.receipt = {
    orderId: '101',
    status: 'Submitted',
    snapshot: true,
    filledQuantity: 1,
    remainingQuantity: 1,
  };
  const partial = await f.app.refresh({ id: row.id });
  f.state.receipt = { lookupMiss: { kind: 'DETAIL_ONLY', status: 'Cancelled' } };
  const gap = await f.app.refresh({ id: row.id });
  assert.equal(gap.state.kind, 'UNMATCHED');
  assert.equal(gap.lookupGap.detail.status, 'Cancelled');
  assert.deepEqual(gap.receipt, partial.receipt);
  assert.equal(gap.executionResultIsFill, false);
  f.state.receipt = {
    ...partial.receipt,
    status: 'Cancelled',
    filledQuantity: 0,
    remainingQuantity: 0,
  };
  await assert.rejects(f.app.refresh({ id: row.id }), { code: 'ORDER_FILL_REGRESSION' });
  f.state.receipt = { ...partial.receipt, status: 'Cancelled', remainingQuantity: 0 };
  const last = await f.app.refresh({ id: row.id });
  assert.equal(last.state.kind, 'CANCELLED');
  assert.equal(last.lookupGap, undefined);
  assert.equal(last.receipt.filledQuantity, 1);
  assert.equal(f.state.cancelCalls, 0);
});

test('IBKR: a non-final closed or pending-cancel report cannot authorize another cancellation or replacement plan', async () => {
  for (const status of [
    'PendingCancel',
    'PreCancelled',
    'Filled',
    'Canceled',
    'Cancelled',
    'Rejected',
    'Expired',
  ]) {
    const f = fixture();
    f.state.response = [{ order_id: '101', order_status: status }];
    const row = await f.confirm(f.review(await f.preview()));
    assert.equal(row.state.kind, 'ACKNOWLEDGED');
    assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' }, status);
    assert.throws(
      () =>
        f.app.human.planReplacement(row.id, {
          revision: row.revision,
          targetTotalQuantity: 2,
          limitPrice: '9.00',
        }),
      { code: 'REPLACEMENT_CONFLICT' },
      status,
    );
    assert.equal(f.records.get(row.id).approval, null);
    assert.equal(f.state.cancelCalls, 0);
    f.state.receipt = {
      orderId: '101',
      status: 'Submitted',
      snapshot: true,
      filledQuantity: 1,
      remainingQuantity: 1,
    };
    const verified = await f.app.refresh({ id: row.id });
    const card = f.review(verified, 'CANCEL');
    assert.equal(card.state.kind, 'AWAITING_HUMAN');
    assert.equal(f.state.cancelCalls, 0);
    assert.equal((await f.confirm(card)).state.kind, 'CANCEL_PENDING');
    assert.equal(f.state.cancelCalls, 1);
  }
});

test('IBKR: zero remaining or an unknown status from a refresh cannot produce a fresh cancellation card', async () => {
  for (const patch of [
    { status: 'Submitted', filledQuantity: 2, remainingQuantity: 0 },
    { status: 'Unrecognized' },
  ]) {
    const f = fixture();
    const original = await f.confirm(f.review(await f.preview()));
    f.state.receipt = { orderId: '101', snapshot: true, ...patch };
    const row = await f.app.refresh({ id: original.id });
    assert.throws(() => f.review(row, 'CANCEL'), { code: 'INTENT_STATE' });
    assert.equal(f.state.cancelCalls, 0);
  }
});

test('IBKR: an old cancellation card cannot send another request once a pending cancellation is reported', async () => {
  const f = fixture();
  const original = await f.confirm(f.review(await f.preview()));
  const card = f.review(original, 'CANCEL');
  const old = f.records.get(original.id);
  const pending = { ...old, receipt: { ...old.receipt, status: 'PendingCancel' } };
  f.records.set(original.id, pending);
  await assert.rejects(f.confirm(card), { code: 'INTENT_STATE' });
  assert.deepEqual(f.records.get(original.id), pending);
  assert.equal(f.state.cancelCalls, 0);
});
