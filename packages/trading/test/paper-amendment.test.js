import test from 'node:test';
import assert from 'node:assert/strict';
import { setupPaper, bind, observer, approveCard, seedPaper } from './paper-amendment-fixture.js';
import {
  AmendmentConfirmSchema,
  AmendmentReviewRequestSchema,
  AmendmentChallengeSchema,
} from '../../contracts/src/paper-amendment.ts';
import { priceNotional, transitionAmendment } from '../../domain/src/paper-amendment.ts';

test('price review locks exact economic terms and keeps the old allocation until the working order is observed', async (t) => {
  const f = await setupPaper(t, { budget: true });
  assert.equal(f.status().canAmend, true);
  const card = await f.review('99.9981');
  assert.equal(card.basis.approvedLimitMinor, '30000');
  assert.equal(card.basis.proposedLimitMinor, '30000');
  assert.equal(card.basis.feeCeilingMinor, '100');
  assert.equal(card.basis.observed.filledQuantity, 0);
  assert.equal(f.state.writes.length, 0);
  assert(!JSON.stringify(f.row()).includes(card.challengeId));
  f.tick(1000);
  const sent = await f.confirm(card);
  assert.equal(sent.amendment.stage, 'ACKNOWLEDGED');
  assert.equal(sent.canAmend, false);
  assert(sent.canReconcile);
  assert.equal(f.row().budgetCommitment.cashMinor, '30100');
  await assert.rejects(f.reconcile(), { code: 'AMENDMENT_UNPROVEN' });
  await assert.rejects(f.confirm(card), { code: 'AMENDMENT_CONFIRMATION' });
  assert.equal(f.row().fields.limitPrice, '100.00');
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.submits, 1);
  assert.equal(f.state.writes[0].clientOrderId, f.original.clientOrderId);
  f.server.limitPrice = '99.9981';
  const seen = await f.reconcile();
  assert.equal(seen.amendment.stage, 'OBSERVED');
  assert.deepEqual(f.row().fields, { ...f.original.fields, limitPrice: '99.9981' });
  assert.equal(f.row().brokerOrderId, f.original.brokerOrderId);
  assert.equal(f.row().preview, null);
  assert.equal(f.row().budgetSubmittedAt, f.original.budgetSubmittedAt);
  assert.equal(f.store.list('orderAmendment').length, 3);
  await f.confirm(await f.review('90.01'));
  f.server.limitPrice = '90.010';
  assert.equal((await f.reconcile()).amendment.stage, 'OBSERVED');
  assert.equal(f.row().budgetCommitment.cashMinor, '27103');
  assert.equal(f.state.submits, 1);
  assert.equal(f.store.list('tradeIntent').length, 1);
});
test('each broker warning requires a new human card with the same terms, never a second submission', async (t) => {
  const f = await setupPaper(t);
  f.state.response = [{ id: 'opaque-warning', message: ['Review price'] }];
  const result = await f.confirm(await f.review());
  assert.equal(result.amendment.stage, 'AWAITING_REPLY');
  assert(result.canReply);
  assert(!JSON.stringify({ result, row: f.row() }).includes('opaque-warning'));
  assert.equal(f.state.reply.length, 0);
  await assert.rejects(f.review());
  const card = await f.review(null, 'ACCEPT');
  assert.deepEqual(card.warningMessages, ['Review price']);
  f.state.answer = [{ id: 'second-warning', message: ['Review session'] }];
  const result2 = await f.confirm(card);
  assert.deepEqual(result2.amendment.warnings, ['Review session']);
  await assert.rejects(f.confirm(card));
  assert.deepEqual(f.state.reply, [['opaque-warning', true]]);
  const decline = await f.review(null, 'DECLINE');
  assert.equal((await f.confirm(decline)).amendment.stage, 'DECLINED');
  assert.deepEqual(f.state.reply, [
    ['opaque-warning', true],
    ['second-warning', false],
  ]);
  assert.equal(f.row().fields.limitPrice, '100.00');
  assert.equal(f.state.writes.length, 1);
  assert.equal(f.state.submits, 1);
});
test('unknown result survives restart, cannot be resubmitted, and heals by independently reading the changed limit', async (t) => {
  const f = await setupPaper(t);
  f.state.error = true;
  const card = await f.review();
  const pending = await f.confirm(card);
  assert.equal(pending.amendment.stage, 'UNKNOWN');
  const next = f.open();
  assert.equal(next.api.status(f.req(), observer).issue, 'UNCERTAIN');
  await assert.rejects(
    next.api.review({ ...f.req(), targetLimit: '90.00', action: 'MODIFY' }, observer),
  );
  await assert.rejects(next.api.confirm(approveCard(card), observer));
  f.server.limitPrice = '99.99';
  const ok = await next.api.reconcile(f.req(), observer);
  assert.equal(ok.amendment.stage, 'OBSERVED');
  assert.equal(f.state.writes.length, 1);
});

test('one-use reviews require a human browser, an unchanged selection, current revision and exact input grammar', async (t) => {
  const f = await setupPaper(t);
  const req = { ...f.req(), targetLimit: '98.76', action: 'MODIFY' };
  for (const patch of [
    { selectionRevision: 0 },
    { revision: 0 },
    { accountId: 'U1' },
    { environment: 'LIVE' },
    { quantity: 1 },
    { newOrder: true },
    { action: 'ACCEPT' },
    { action: 'CANCEL' },
    { actor: 'human' },
    ...['0', '-1', '1.12345', '1e3', '1,000', '12 USD', 1].map((targetLimit) => ({ targetLimit })),
  ])
    assert(!AmendmentReviewRequestSchema.safeParse({ ...req, ...patch }).success);
  for (const actor of ['model', 'monitor', 'scheduler'])
    await assert.rejects(f.api.review(req, { ...observer, actor }), { code: 'AMENDMENT_SCOPE' });
  for (const patch of [{ humanSessionId: '' }, { selectedAccountId: 'DU2' }])
    await assert.rejects(f.api.review(req, { ...observer, ...patch }), { code: 'AMENDMENT_SCOPE' });
  assert.equal(f.state.estimates, 0);
  const card = await f.review();
  assert(!AmendmentChallengeSchema.safeParse({ ...card, changesQuantity: true }).success);
  const confirm = approveCard(card);
  for (const patch of [
    { accountId: 'U1' },
    { acknowledgeWorkingOrder: false },
    { humanConfirmed: 'yes' },
    { targetLimit: '90.99' },
    { challengeId: 'fake' },
  ])
    assert(!AmendmentConfirmSchema.safeParse({ ...confirm, ...patch }).success);
  await assert.rejects(f.confirm(card, { ...observer, humanSessionId: 'other' }), {
    code: 'AMENDMENT_CONFIRMATION',
  });
  await assert.rejects(f.api.confirm({ ...confirm, selectionRevision: 2 }, observer));
  await assert.rejects(f.confirm(card));
  const unused = await f.review();
  const next = await f.review();
  await assert.rejects(f.confirm(unused));
  const { humanConfirmed: _h, acknowledgeWorkingOrder: _a, ...release } = approveCard(next);
  assert.equal(f.api.release(release, observer).released, true);
  await assert.rejects(f.confirm(next));
  const expired = await f.review();
  f.tick(120000);
  await assert.rejects(f.confirm(expired));
  assert.equal(f.state.writes.length, 0);
});
test('only unfilled stock limits with no strategy or replacement binding may receive a price review', async (t) => {
  const f = await setupPaper(t);
  for (const price of ['100.00', '100.0000', '100.0001'])
    await assert.rejects(f.review(price), { code: 'AMENDMENT_TERMS' });
  for (const patch of [
    { filledQuantity: 1, remainingQuantity: 2 },
    { filledQuantity: 0, remainingQuantity: 0 },
    { editable: false },
    { status: 'PendingCancel' },
    { limitPrice: '99.01' },
    { clientOrderId: 'other' },
    { brokerOrderId: '999' },
    { accountId: 'DU2' },
    { isPaper: false },
    { observedAt: '2025-01-01T00:00:00.000Z' },
  ]) {
    f.state.patch = patch;
    await assert.rejects(f.review(), { code: 'AMENDMENT_OBSERVATION' });
  }
  f.state.patch = {};
  f.store.put('strategyAllocationOrigin', f.original.id, { accountId: 'DU1' }, 0);
  assert.equal(f.status().issue, 'LINKED');
  await assert.rejects(f.review());
  const g = await setupPaper(t);
  g.orders.human.planReplacement(g.original.id, {
    revision: g.original.revision,
    targetTotalQuantity: 2,
    limitPrice: '100.00',
  });
  assert.equal(g.status().issue, 'LINKED');
  await assert.rejects(g.review());
  assert.equal(f.state.writes.length + g.state.writes.length, 0);
});
test('sell close repricing needs shares, a higher limit and room for the commission', async (t) => {
  const f = await setupPaper(t, { fields: { side: 'SELL', positionEffect: 'CLOSE' } });
  await assert.rejects(f.review('99'), { code: 'AMENDMENT_TERMS' });
  f.state.position = 2;
  await assert.rejects(f.review('103.00'), { code: 'AMENDMENT_POSITION' });
  f.state.position = 3;
  f.state.fee = '101';
  await assert.rejects(f.review('103.00'), { code: 'AMENDMENT_FEES' });
  f.state.fee = '99';
  const c = await f.review('103.00');
  assert.equal(c.basis.estimate.feeMinor, '99');
  f.state.warning = 'new warning';
  await assert.rejects(f.confirm(c), { code: 'AMENDMENT_CHANGED' });
  assert.equal(f.state.writes.length, 0);
});
test('changes to budget, sibling orders, source or configuration invalidate frozen terms before dispatch', async (t) => {
  const f = await setupPaper(t, { budget: true });
  const frozen = await f.review();
  f.allocate({ status: 'PAUSED', revision: 1 });
  await assert.rejects(f.confirm(frozen), { code: 'AMENDMENT_BUDGET' });
  f.allocate({ status: 'ACTIVE', revision: 2 });
  const newOrder = await f.review();
  f.orders.upsert({ fields: { accountId: 'DU1', symbol: 'TEST' } }, { actor: 'human' });
  await assert.rejects(f.confirm(newOrder), { code: 'AMENDMENT_CHANGED' });
  const p = await f.review();
  f.config.execution.ibkr.baseUrl = 'http://127.0.0.1:59998/v1/api';
  await assert.rejects(f.confirm(p), { code: 'AMENDMENT_CHANGED' });
  const q = await f.review();
  f.config.execution.ibkr.amendmentAccountIds = [];
  await assert.rejects(f.confirm(q), { code: 'AMENDMENT_DISABLED' });
  f.config.execution.ibkr.amendmentAccountIds = ['DU1'];
  f.config.execution.ibkr.environment = 'LIVE';
  assert.equal(f.status().issue, 'DISABLED');
  await assert.rejects(f.review());
  assert.equal(f.state.writes.length, 0);
});
test('transaction refuses a read-to-write race, missing receipt and approval conflicts', async (t) => {
  const f = await setupPaper(t);
  const card = await f.review();
  f.state.waitInspect = async () => {
    f.server.limitPrice = '98';
  };
  await assert.rejects(f.confirm(card), { code: 'AMENDMENT_OBSERVATION' });
  f.state.waitInspect = undefined;
  f.server.limitPrice = '100';
  const other = await f.review();
  f.orders.human.review({ id: f.original.id, revision: f.original.revision, action: 'CANCEL' });
  await assert.rejects(f.confirm(other));
  const g = await setupPaper(t);
  g.state.patch = { remainingQuantity: undefined };
  await assert.rejects(g.review());
  assert.equal(f.state.writes.length + g.state.writes.length, 0);
});
test('two independent connections, in-flight cancellation and new submission cannot race a reserved amendment', async (t) => {
  const f = await setupPaper(t);
  const g = f.open();
  const a = await f.review();
  const b = await g.api.review({ ...f.req(), action: 'MODIFY', targetLimit: '98.99' }, observer);
  const enter = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.state.waitWrite = () => {
    enter.resolve();
    return release.promise;
  };
  const pending = f.confirm(a);
  await enter.promise;
  assert.equal(f.row().amendment.stage, 'SUBMITTING');
  assert.equal(g.api.status(f.req(), observer).canReconcile, false);
  await assert.rejects(g.api.confirm(approveCard(b), observer));
  assert.throws(
    () => g.orders.human.review({ id: f.row().id, revision: f.row().revision, action: 'CANCEL' }),
    { code: 'AMENDMENT_PENDING' },
  );
  await assert.rejects(g.orders.refresh({ id: f.row().id }), { code: 'BROKER_BUSY' });
  await assert.rejects(seedPaper(g.orders, { symbol: 'OTHER', conid: 1010 }), {
    code: 'BROKER_PENDING',
  });
  release.resolve();
  assert.equal((await pending).amendment.stage, 'ACKNOWLEDGED');
  assert.equal(f.state.submits, 1);
  assert.equal(f.state.writes.length, 1);
});
test('failed local reservation never writes and a rejected amendment leaves the original order working', async (t) => {
  const f = await setupPaper(t);
  const card = await f.review();
  f.store.db.exec(
    "CREATE TRIGGER amend_failure BEFORE INSERT ON records WHEN NEW.kind='orderAmendment' BEGIN SELECT RAISE(ABORT,'test rollback'); END;",
  );
  await assert.rejects(f.confirm(card), /test rollback/);
  await assert.rejects(f.confirm(card), { code: 'AMENDMENT_CONFIRMATION' });
  assert.equal(f.state.writes.length, 0);
  assert.equal(f.row().revision, f.original.revision);
  assert.equal(f.row().amendment, undefined);
  const g = await setupPaper(t);
  g.state.response = { error: 'No changes' };
  const rejected = await g.confirm(await g.review());
  assert.equal(rejected.amendment.stage, 'REJECTED');
  assert.equal(g.row().fields.limitPrice, '100.00');
  assert.equal(g.row().status, 'ACKNOWLEDGED');
});
test('partial fill while repricing retains observed quantity, does not infer a fill and subsequently requires replacement', async (t) => {
  const f = await setupPaper(t);
  f.state.response = [{ order_id: '901', order_status: 'Filled' }];
  await f.confirm(await f.review());
  assert.equal(f.row().executionResultIsFill, false);
  Object.assign(f.server, {
    limitPrice: '99.99',
    filledQuantity: 1,
    remainingQuantity: 2,
    status: 'PartiallyFilled',
  });
  const v = await f.reconcile();
  assert.equal(v.amendment.stage, 'OBSERVED');
  assert.equal(v.canAmend, false);
  assert.equal(f.row().state.kind, 'PARTIALLY_FILLED');
  assert.equal(f.row().receipt.filledQuantity, 1);
  await assert.rejects(f.review('90'));
});
test('terminal old terms can close an unresolved request without altering execution economics', async (t) => {
  const f = await setupPaper(t);
  f.state.response = [{ order_id: '888', order_status: 'Submitted' }];
  const uncertain = await f.confirm(await f.review());
  assert.equal(uncertain.amendment.stage, 'UNKNOWN');
  Object.assign(f.server, { status: 'Cancelled', remainingQuantity: 0 });
  const closed = await f.reconcile();
  assert.equal(closed.amendment.stage, 'CLOSED');
  assert.equal(f.row().state.kind, 'CANCELLED');
  assert.equal(f.row().fields.limitPrice, f.original.fields.limitPrice);
});
test('expired warnings may be declined but never accepted and missing private history locks further review', async (t) => {
  const f = await setupPaper(t);
  f.state.response = [{ id: 'warning-id', message: ['manual'] }];
  await f.confirm(await f.review());
  f.tick(121000);
  const state = f.status();
  assert.equal(state.issue, 'EXPIRED');
  assert(!state.canReply);
  assert(state.canDecline);
  await assert.rejects(f.review(null, 'ACCEPT'));
  const next = f.open();
  const card = await next.api.review({ ...f.req(), action: 'DECLINE' }, observer);
  assert.equal((await next.api.confirm(approveCard(card), observer)).amendment.stage, 'DECLINED');
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.journal.hash',?) WHERE kind='orderAmendment'",
    )
    .run('0'.repeat(64));
  assert.throws(() => f.status(), { code: 'AMENDMENT_RECORD' });
});
test('invalid broker replies remain unknown, and an aborted client cannot reuse an approval', async (t) => {
  for (const value of [
    null,
    {},
    [],
    [{ id: 'bad key', message: ['x'] }],
    [{ order_id: '901', order_status: 'Submitted', error: 'conflict' }],
    [{ order_id: 901, order_status: 'PendingCancel' }],
    [{ order_id: 901, order_status: 'Filled' }, { id: 'other' }],
  ]) {
    const f = await setupPaper(t);
    f.state.response = value;
    assert.equal((await f.confirm(await f.review())).amendment.stage, 'UNKNOWN');
    assert.equal(f.state.writes.length, 1);
  }
  const f = await setupPaper(t);
  const c = await f.review();
  const controller = new AbortController();
  f.state.waitInspect = () => controller.abort();
  await assert.rejects(f.confirm(c, { ...observer, signal: controller.signal }));
  await assert.rejects(f.confirm(c), { code: 'AMENDMENT_CONFIRMATION' });
  assert.equal(f.state.writes.length, 0);
});
test('price arithmetic and transition rules reject stale times, invalid events and forged eligibility', async (t) => {
  assert.equal(priceNotional('0.0001', 1), '1');
  assert.equal(priceNotional('99999999.9999', 1000000), '9999999999990000');
  assert.throws(() => priceNotional('1.09999', 1));
  assert.throws(() =>
    transitionAmendment(
      undefined,
      { kind: 'OBSERVE', limitPrice: '50', terminal: false, brokerStatus: 'Submitted' },
      new Date().toISOString(),
    ),
  );
  const f = await setupPaper(t);
  await f.confirm(await f.review());
  assert.throws(() =>
    transitionAmendment(
      f.row().amendment,
      { kind: 'RESULT', stage: 'UNKNOWN' },
      '1970-01-01T00:00:00.000Z',
    ),
  );
  assert.equal(f.store.list('tradeIntent').length, 1);
  assert.deepEqual(bind(f.row()), f.req());
});

test('a paused or expired request in the pacing queue is stopped before any broker mutation', async (t) => {
  for (const beforeSend of [
    (f) => f.allocate({ status: 'PAUSED', revision: 1 }),
    (f) => f.tick(30000),
    (f) => f.orders.upsert({ fields: { accountId: 'DU1', symbol: 'OTHER' } }, { actor: 'human' }),
  ]) {
    const f = await setupPaper(t, { budget: true });
    const card = await f.review();
    f.state.queue = () => beforeSend(f);
    const result = await f.confirm(card);
    assert.equal(result.amendment.stage, 'ABORTED');
    assert.equal(f.state.writes.length, 0);
    assert.equal(f.row().fields.limitPrice, '100.00');
    await assert.rejects(f.confirm(card));
  }
});
test('a stopped warning reply must preserve the question for a separate human decision', async (t) => {
  const f = await setupPaper(t, { budget: true });
  f.state.response = [{ id: 'warning-test', message: ['Question'] }];
  await f.confirm(await f.review());
  const card = await f.review(null, 'ACCEPT');
  f.state.queue = () => f.allocate({ status: 'PAUSED', revision: 1 });
  const stopped = await f.confirm(card);
  assert.equal(stopped.amendment.stage, 'AWAITING_REPLY');
  assert.deepEqual(stopped.amendment.warnings, ['Question']);
  assert.equal(f.state.reply.length, 0);
  await assert.rejects(f.review(null, 'ACCEPT'), { code: 'AMENDMENT_BUDGET' });
  f.state.queue = undefined;
  assert.equal((await f.confirm(await f.review(null, 'DECLINE'))).amendment.stage, 'DECLINED');
  assert.deepEqual(f.state.reply, [['warning-test', false]]);
});
test('prior verified fee ceiling survives a price change without a budget and malformed amounts fail closed', async (t) => {
  const f = await setupPaper(t);
  const card = await f.review();
  for (const patch of [
    { approvedLimitMinor: '1' },
    { proposedLimitMinor: '29996' },
    { terms: { ...card.basis.terms, targetLimit: 'a' } },
  ]) {
    assert.equal(
      AmendmentChallengeSchema.safeParse({ ...card, basis: { ...card.basis, ...patch } }).success,
      false,
    );
  }
  await f.confirm(card);
  f.server.limitPrice = '99.99';
  await f.reconcile();
  const next = await f.review('89');
  assert.equal(next.basis.feeCeilingMinor, card.basis.estimate.feeMinor);
  assert.equal(next.basis.approvedLimitMinor, '29997');
  assert.equal(f.state.writes.length, 1);
});

test('IBKR: contradictory stored working-order aliases cannot open a price review', async (t) => {
  const f = await setupPaper(t);
  const row = f.store.require('tradeIntent', f.row().id);
  const updated = f.store.put(
    'tradeIntent',
    row.id,
    { ...row, receipt: { ...row.receipt, order_status: 'Cancelled' } },
    row.revision,
  );
  assert.equal(f.status().canAmend, false);
  await assert.rejects(f.review('99.00'));
  assert.deepEqual(f.store.require('tradeIntent', row.id), updated);
  assert.equal(f.row().state.kind, 'UNKNOWN');
  assert.equal(f.state.writes.length, 0);
});
