import test from 'node:test';
import assert from 'node:assert/strict';
import {
  trackingWork,
  dataPoint,
  startRequest,
  sign,
  grant,
  actor,
} from './funding-tracking-fixture.js';
import {
  TrackingReviewRequestSchema,
  TrackingChallengeSchema,
  TrackingConfirmSchema,
  TrackingStatusSchema,
} from '../../contracts/src/funding-tracking.ts';
import { createAllocationFunding } from '../../infrastructure/src/allocation-funding-adapter.ts';
import { budget, check } from './execution-protection-fixture.js';
import { trackingBalances } from '../../domain/src/funding-tracking.ts';

test('tracking is opt-in and shows a USD plan side by side with a dated independent observation', async (t) => {
  const f = trackingWork(t);
  assert.equal((await f.status()).phase, 'NOT_TRACKED');
  assert.deepEqual((await f.status()).issues, ['NO_READ']);
  assert.equal(f.state.read, 0);
  const v = await f.status(true);
  assert.equal(f.state.read, 1);
  const o = v.observation;
  assert.deepEqual(
    [o.netMinor, o.grossMinor, o.cashMinor, o.settledMinor, o.availableMinor, o.freeMinor],
    ['1000000', '100000', '900000', '895000', '700000', '700000'],
  );
  assert.equal(o.source, 'SYNTHETIC_FIXTURE');
  assert(!JSON.stringify(v).includes('PRIVATE'));
  const card = await f.review();
  const d = card.decision;
  assert.deepEqual(
    [d.action, d.capitalChangeMinor, d.beforeMinor, d.planNavMinor, d.requiredCashMinor],
    ['START', '100000', '0', '1000000', '110300'],
  );
  assert.equal(d.planWillPause, false);
  assert.equal(f.store.list('fundingDecision').length, 0);
  assert.equal(d.accountChanges, null);
  f.tick(250);
  const r = f.confirmCard(card);
  assert.equal(r.phase, 'ACTIVE');
  assert.equal(r.trackingRevision, 1);
  assert.equal(r.plan.revision, v.plan.revision);
  assert.equal(r.moneyTransferred || r.orderSubmitted || r.tradingAuthority, false);
  assert.throws(() => f.confirmCard(card), { code: 'TRACKING_CONFIRMATION' });
  assert.equal(f.state.read, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(f.calls.submit, 0);
  assert(!JSON.stringify(f.store.list('fundingDecision')).includes(card.challengeId));
});

test('a signed change reallocates integer cents, pauses the plan atomically and clears the old report and timers', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  const next = dataPoint();
  next.data.summary.availablefunds.amount = '6789.12';
  next.data.positions[0].marketValue = '1032.17';
  f.save(next);
  const card = await f.review('95003');
  const d = card.decision;
  assert.equal(d.action, 'ADJUST');
  assert.deepEqual(
    [d.beforeMinor, d.capitalMinor, d.capitalChangeMinor, d.unallocatedMinor],
    ['100000', '95003', '-4997', '1'],
  );
  assert.deepEqual(
    d.funds.map((x) => x.amountMinor),
    ['47501', '47501'],
  );
  assert.deepEqual(d.accountChanges, {
    cashMinor: '0',
    settledMinor: '0',
    netMinor: '3217',
    availableMinor: '-21088',
    freeMinor: '-21088',
  });
  assert.equal(d.planWillPause, true);
  assert.equal(f.store.require('strategyAllocation', d.planId).state, 'ACTIVE');
  const r = f.confirmCard(card);
  assert.equal(r.phase, 'REVIEW_REQUIRED');
  assert.equal(r.trackingRevision, 2);
  assert.equal(r.plan.revision, d.planRevision + 1);
  const row = f.store.require('strategyAllocation', d.planId);
  assert.deepEqual(
    [row.capitalMinor, row.state, row.nextRunAt, row.snapshot, row.lastReportId],
    ['95003', 'PAUSED', null, null, null],
  );
  assert.equal(f.store.list('strategyAllocationReport').length, 1);
  assert.throws(() => f.create());
  await assert.rejects(f.review(), { code: 'TRACKING_PLAN_STALE' });
  const arg = { ...f.arg(), expectedRevision: r.plan.revision };
  const saved = f.app.human.snapshot({ ...arg, snapshot: f.snapshot }, f.ctx);
  assert.equal((await f.status()).phase, 'REVIEW_REQUIRED');
  f.app.human.resume({ ...arg, expectedRevision: saved.revision }, f.ctx);
  assert.equal((await f.status()).phase, 'ACTIVE');
  assert.equal(f.calls.submit, 0);
});
test('pause is available with revoked reads and stale balances, and resuming needs fresh comparable evidence', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  f.state.ids = [];
  const denied = await f.status();
  assert.equal(denied.phase, 'REVIEW_REQUIRED');
  assert.equal(denied.observation, null);
  assert.deepEqual(denied.issues, ['SOURCE']);
  const paused = await f.approve(null);
  assert.equal(paused.phase, 'PAUSED');
  assert.equal(paused.plan.state, 'ACTIVE');
  assert.equal(paused.history[0].observation, null);
  await assert.rejects(f.review(null), { code: 'TRACKING_NOT_ACTIVE' });
  f.state.ids = ['DU1'];
  const resume = await f.approve();
  assert.equal(resume.lastDecision.action, 'RESUME');
  assert.equal(resume.lastDecision.accountChanges.cashMinor, '0');
  assert.equal(resume.phase, 'ACTIVE');
  f.tick(300000);
  assert.equal((await f.status()).phase, 'REVIEW_REQUIRED');
  assert.equal((await f.approve(null)).phase, 'PAUSED');
});

test('tracking rejects mismatched identities, incomplete scopes, malformed amounts and any request with financial authority', async (t) => {
  const f = trackingWork(t);
  f.save();
  const req = startRequest(await f.status());
  for (const key of grant.allowedScopes)
    assert.throws(
      () =>
        f.api.review(
          { ...req, allowedScopes: grant.allowedScopes.filter((x) => x !== key) },
          actor,
        ),
      { code: 'TRACKING_SCOPE' },
    );
  for (const patch of [
    { actor: 'model' },
    { actor: 'scheduler' },
    { selectedAccountId: 'DU2' },
    { humanSessionId: '' },
  ])
    assert.throws(() => f.api.review(req, { ...actor, ...patch }), { code: 'TRACKING_SCOPE' });
  for (const patch of [
    { currency: 'EUR' },
    { accountId: 'U123' },
    { environment: 'LIVE' },
    { tradingAuthority: true },
    { automaticOrders: true },
    { amount: 42 },
    { action: 'PAUSE' },
    { selectionRevision: 0 },
    ...['0', '-1', '01', '1.2', '1e8', '9'.repeat(17), 1].map((capitalMinor) => ({ capitalMinor })),
  ])
    assert(!TrackingReviewRequestSchema.safeParse({ ...req, ...patch }).success);
  const card = await f.review();
  for (const patch of [
    { humanConfirmed: false },
    { acknowledgeNoTransfer: false },
    { orderSubmitted: true },
    { challengeId: 'x' },
    { capitalMinor: '100000' },
  ])
    assert(!TrackingConfirmSchema.safeParse({ ...sign(card), ...patch }).success);
  const d = card.decision;
  for (const patch of [
    { accountId: 'DU2' },
    { environment: 'LIVE' },
    { moneyTransferred: true },
    { capitalChangeMinor: '10' },
    { funds: [] },
    { planWillPause: true },
    { requiredCashMinor: '900000' },
  ])
    assert(!TrackingChallengeSchema.safeParse({ ...card, decision: { ...d, ...patch } }).success);
  assert(
    !TrackingStatusSchema.safeParse({ ...(await f.status()), tradingAuthority: true }).success,
  );
  assert.equal(f.store.list('fundingTracking').length, 0);
});
test('one-time cards are session-bound, renewable, cancellable, expiring and lost on service restart', async (t) => {
  const f = trackingWork(t);
  f.save();
  const old = await f.review();
  assert.throws(() => f.api.confirm(sign(old), { ...actor, humanSessionId: 'other' }), {
    code: 'TRACKING_CONFIRMATION',
  });
  assert.throws(() => f.open().tracking.confirm(sign(old), actor), {
    code: 'TRACKING_CONFIRMATION',
  });
  const v = await f.review();
  assert.throws(() => f.confirmCard(old));
  const { accountId, selectionRevision } = grant;
  assert(
    f.api.release({ accountId, selectionRevision, challengeId: v.challengeId }, actor).released,
  );
  assert.throws(() => f.confirmCard(v));
  const changed = await f.review();
  assert.throws(
    () =>
      f.api.confirm({ ...sign(changed), allowedScopes: [...grant.allowedScopes, 'files'] }, actor),
    { code: 'TRACKING_SCOPE' },
  );
  assert.throws(() => f.confirmCard(changed));
  const expired = await f.review();
  f.tick(120000);
  assert.throws(() => f.confirmCard(expired), { code: 'TRACKING_CONFIRMATION' });
  assert.equal(f.store.list('fundingTracking').length, 0);
});
test('failed reads and snapshot expiry invalidate pending decisions', async (t) => {
  const f = trackingWork(t, { maxSnapshotAgeSeconds: 40 });
  f.save();
  const old = await f.review();
  f.state.pause = () => {
    throw Error('fixture failed');
  };
  await assert.rejects(f.status(true), { code: 'TRACKING_READ_FAILED' });
  assert.throws(() => f.confirmCard(old));
  const locked = await f
    .open(f.worker().store)
    .tracking.status({ ...grant, refresh: false }, actor);
  assert.deepEqual(locked.issues, ['TRACKING_READ_FAILED']);
  assert.equal(locked.observation, null);
  f.state.pause = null;
  await f.status(true);
  const card = await f.review();
  assert.equal(Date.parse(card.expiresAt), f.now() + 40000);
  f.tick(40000);
  assert.throws(() => f.confirmCard(card), { code: 'TRACKING_CONFIRMATION' });
  assert((await f.status()).issues.includes('TIME'));
});
test('pending or superseded funding reads fail closed across connections, including after a late snapshot is written', async (t) => {
  const f = trackingWork(t);
  const s = await f.status(true);
  const request = startRequest(s);
  const old = await f.review();
  const done = Promise.withResolvers();
  f.state.pause = () => done.promise;
  const pending = f.status(true);
  const b = f.open(f.worker().store).tracking;
  assert.deepEqual((await b.status({ ...grant, refresh: false }, actor)).issues, [
    'TRACKING_READ_PENDING',
  ]);
  assert.throws(() => b.review(request, actor), { code: 'TRACKING_READ_PENDING' });
  assert.throws(() => f.confirmCard(old));
  f.state.pause = null;
  assert((await f.status(true)).observation);
  done.resolve();
  await assert.rejects(pending, { code: 'TRACKING_READ_CHANGED' });
  assert.deepEqual((await f.status()).issues, ['TRACKING_READ_CHANGED']);
  await f.status(true);
  assert.equal((await f.approve()).phase, 'ACTIVE');
});
test('plan, snapshot, identity and read-policy changes invalidate every open card even when amounts agree', async (t) => {
  const f = trackingWork(t);
  f.save();
  const before = await f.review();
  f.save();
  assert.throws(() => f.confirmCard(before), { code: 'TRACKING_READ' });
  const second = await f.review();
  f.state.endpoints = ['changed', 'changed'];
  assert.throws(() => f.confirmCard(second), { code: 'TRACKING_CHANGED' });
  const third = await f.review();
  f.store.put('brokerReadConnection', 'ibkr-read', { enabled: true, observation: null }, 0);
  assert.throws(() => f.confirmCard(third), { code: 'TRACKING_CHANGED' });
  const last = await f.review();
  f.app.human.pause(f.arg(), f.ctx);
  assert.throws(() => f.confirmCard(last), { code: 'TRACKING_CHANGED' });
  assert.equal(f.store.list('fundingTracking').length, 0);
});

test('two connections can review concurrently but exactly one can change the frozen revision', async (t) => {
  const f = trackingWork(t);
  f.save();
  const b = f.open(f.worker().store).tracking;
  const first = await f.review();
  const other = b.review(startRequest(await f.status()), actor);
  f.confirmCard(first);
  assert.throws(() => b.confirm(sign(other), actor), { code: 'TRACKING_CHANGED' });
  const seen = await b.status({ ...grant, refresh: false }, actor);
  assert.equal(seen.history.length, 1);
  assert.equal(seen.phase, 'ACTIVE');
});
test('transaction failure after changing a plan rolls back the change and the receipt together', async (t) => {
  const f = trackingWork(t);
  f.save();
  const card = await f.review('200000');
  f.store.db.exec(
    "CREATE TRIGGER tracking_failure BEFORE INSERT ON records WHEN NEW.kind='fundingTracking' BEGIN SELECT RAISE(ABORT,'isolated fail'); END;",
  );
  assert.throws(() => f.confirmCard(card), /isolated fail/);
  assert.throws(() => f.confirmCard(card), { code: 'TRACKING_CONFIRMATION' });
  assert.equal((await f.status()).plan.state, 'ACTIVE');
  assert.equal(f.store.list('fundingDecision').length, 0);
  assert.equal(f.store.require('strategyAllocation', f.plan.id).capitalMinor, '100000');
});
test('a changed cash balance, inventory, obligations or reserve rejects SET without blocking a smaller covered proposal', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  for (const [mutate, code] of [
    [
      (d) => {
        d.cash[0].cash = '8800';
        d.cash[0].settledCash = '8700';
      },
      'TRACKING_BALANCE',
    ],
    [
      (d) => {
        d.positions[0].quantity = '9';
      },
      'TRACKING_HOLDINGS',
    ],
    [
      (d) => {
        d.summary.availablefunds.amount = '401';
      },
      'TRACKING_LIMIT',
    ],
  ]) {
    const x = dataPoint();
    mutate(x.data);
    f.save(x);
    const current = await f.status();
    assert.equal(current.phase, 'REVIEW_REQUIRED');
    assert(current.issues.includes(code), current.issues.join(','));
    await assert.rejects(f.review(), { code });
  }
  const smaller = await f.review('20000');
  assert.equal(smaller.decision.capitalMinor, '20000');
  f.save();
  await assert.rejects(f.review('850000'), { code: 'TRACKING_LIMIT' });
  await assert.rejects(f.review('1000001'), { code: 'ALLOCATION_FUNDING' });
  assert.equal(f.store.list('fundingDecision').length, 1);
});
test('history returns the last 30 revisions with gaps and modified receipts detected', async (t) => {
  const f = trackingWork(t);
  f.save();
  for (let i = 0; i < 31; i++) await f.approve();
  const r = await f.status();
  assert.equal(r.historyTruncated, true);
  assert.equal(r.history.length, 30);
  assert.equal(r.history.at(-1).revision, 2);
  assert.equal(r.lastDecision.action, 'REVIEW');
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.value.decision.capitalMinor','2') WHERE kind='fundingDecision' AND id=?",
    )
    .run('DU1:0000000000000015');
  await assert.rejects(f.status(), { code: 'TRACKING_RECORD' });
});
test('source quality enforces immutable matching snapshots, complete USD coverage, and valid observation times', async (t) => {
  const f = trackingWork(t);
  const row = { ...dataPoint(), revision: 1, id: 'independent-test' };
  assert.equal(trackingBalances(row, f.configuration, [], f.now()).observation.netMinor, '1000000');
  for (const patch of [
    { environment: 'LIVE' },
    { immutable: false },
    { revision: 2 },
    { accountId: 'DU2' },
    { inputAuthority: 'UNKNOWN' },
    { mode: 'unknown' },
    { receivedAt: '2099-01-01T00:00:00Z' },
    { data: { ...row.data, cash: [] } },
    { data: { ...row.data, orders: [{ status: 'Submitted' }] } },
    { data: { ...row.data, coverage: {} } },
  ]) {
    const result = trackingBalances({ ...row, ...patch }, f.configuration, [], f.now());
    assert(result.issues.length);
  }
  f.save({ ...row, environment: 'LIVE' });
  assert.equal((await f.status()).observation, null);
});
test('tracking does not grant order approval and changing tracking after a human order review blocks submit', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  const row = await f.prepare();
  const before = f.service.require(row);
  assert(before);
  const order = f.orders.human.review({ ...f.version(row), action: 'SUBMIT' });
  assert.equal(f.calls.submit, 0);
  await f.approve(null);
  assert.throws(() => f.service.require(row), { code: 'TRACKING_PAUSED' });
  await assert.rejects(f.confirm(order));
  assert.equal(f.calls.submit, 0);
  await f.approve();
  assert.notEqual(f.service.require(row), before);
});
test('a tracked approval cannot follow a replacement chain or switch to another source', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  const order = await f.prepare();
  const next = { ...order, id: 'different', replacementOrigin: { sourceOrderId: order.id } };
  assert.throws(() => f.service.require(next), { code: 'TRACKING_REPLACEMENT' });
  f.state.endpoints = ['new', 'new'];
  assert.throws(() => f.service.require(order), { code: 'TRACKING_SOURCE_CHANGED' });
  assert.equal(f.calls.submit, 0);
});

test('approved capital does not skip either submission or a later broker warning, and pause can still veto the reply', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  const draft = await f.prepare();
  f.calls.warning = true;
  assert.equal(f.calls.submit, 0);
  const review = (row, action) => f.orders.human.review({ ...f.version(row), action });
  const warning = await f.confirm(review(draft, 'SUBMIT'));
  assert.equal(warning.status, 'AWAITING_BROKER_REPLY');
  assert.equal(f.calls.submit, 1);
  assert.equal(f.calls.reply, 0);
  const reply = review(warning, 'REPLY');
  const current = await f.status();
  assert(current.issues.includes('LOCAL_ORDERS'));
  assert.equal((await f.approve(null)).phase, 'PAUSED');
  await assert.rejects(f.confirm(reply));
  assert.equal(f.calls.reply, 0);
});
test('IBKR-shaped reads require the same gateway, matching paper identity and an independently dated USD valuation', async (t) => {
  const f = trackingWork(t);
  const allowed = () => ['DU1'];
  const source = {
    readAccounts: allowed,
    liveAccounts: allowed,
    allowFixture: false,
    connectionIdentity: () => f.state.endpoints,
  };
  const app = createAllocationFunding({
    store: f.store,
    now: f.now,
    readAccounts: allowed,
    executionAccounts: allowed,
    liveAccounts: allowed,
    trackingSource: source,
    fixture: false,
  }).tracking;
  const status = () => app.status({ ...grant, refresh: false }, actor);
  const s = dataPoint();
  Object.assign(s, {
    mode: 'live',
    inputAuthority: 'BROKER_REPORTED',
    source: 'ibkr',
    accessMode: 'READ_ONLY',
    asOf: null,
    environment: 'PAPER',
    missing: ['non_atomic_snapshot', 'order_visibility_limited_to_current_brokerage_session'],
  });
  s.data.coverage.accountAtomic = false;
  s.data.cash[0].netLiquidation = '10000';
  s.data.brokerSession = {
    source: 'IBKR_ISERVER_ACCOUNTS',
    accountId: 'DU1',
    listed: true,
    selected: true,
    isPaper: true,
    observedAt: s.receivedAt,
  };
  f.save(s);
  assert.deepEqual((await status()).issues, ['SOURCE']);
  f.state.endpoints = ['a', 'b'];
  assert.deepEqual((await status()).issues, ['SOURCE']);
  f.state.endpoints = ['a', 'a'];
  const current = await status();
  assert.equal(current.observation.source, 'IBKR_PAPER_READ');
  const card = app.review(startRequest(current), actor);
  assert.equal(app.confirm(sign(card), actor).phase, 'ACTIVE');
  s.data.cash[0].netLiquidation = '10000.01';
  f.save(s);
  assert.deepEqual((await status()).issues, ['NET_VALUE']);
  s.data.cash[0].netLiquidation = '10000';
  s.data.brokerSession.isPaper = false;
  f.save(s);
  assert.deepEqual((await status()).issues, ['SOURCE']);
  s.data.brokerSession.isPaper = true;
  s.environment = 'LIVE';
  f.save(s);
  assert.deepEqual((await status()).issues, ['SOURCE']);
  f.save();
  assert.deepEqual((await status()).issues, ['SOURCE']);
  assert.equal(f.calls.submit, 0);
});
test('tracking cannot go back to a snapshot older than the last comparable decision', async (t) => {
  const f = trackingWork(t);
  f.tick(10000);
  f.save();
  await f.approve();
  f.save(dataPoint());
  const v = await f.status();
  assert.deepEqual(v.issues, ['TRACKING_READ_CHANGED']);
  assert.equal(v.phase, 'REVIEW_REQUIRED');
  await assert.rejects(f.review(), { code: 'TRACKING_READ' });
  assert.equal(f.store.list('fundingDecision').length, 1);
});

async function checkedWork(t, seconds = 300) {
  const f = trackingWork(t);
  await f.status(true);
  const saved = await f.approve();
  f.budgets.save(
    { ...budget, protection: { ...budget.protection, maxAgeSeconds: seconds } },
    'HUMAN_UI',
  );
  const protect = () =>
    f.budgets.reviewProtection(check, 'HUMAN_UI', actor.signal, actor.humanSessionId);
  f.tick(500);
  const risk = await protect();
  assert.equal(risk.status, 'CHECKED');
  const status = await f.status();
  const request = { ...grant, refresh: false, useProtection: status.protectionOffer };
  assert.ok(request.useProtection);
  const adopt = (api = f.api) => api.status(request, actor);
  return { ...f, protect, request, risk, adopt, saved };
}

test('shared protection only replaces the read, and independent tracking, funding, submit and warning approvals remain mandatory', async (t) => {
  const f = await checkedWork(t);
  const other = f.open(f.worker().store).tracking;
  assert.equal((await other.status({ ...grant, refresh: false }, actor)).phase, 'REVIEW_REQUIRED');
  assert.throws(() => f.api.review(startRequest(f.saved), actor), {
    code: 'TRACKING_READ_CHANGED',
  });
  const next = await f.adopt(other);
  assert.equal(next.phase, 'ACTIVE');
  assert.equal(next.trackingRevision, f.saved.trackingRevision);
  assert.deepEqual(next.lastDecision, f.saved.lastDecision);
  await assert.rejects(f.adopt(), { code: 'TRACKING_READ_CHANGED' });
  assert.equal(f.state.read, 2);
  assert.equal(f.calls.submit, 0);
  const draft = await f.prepare();
  assert.ok(f.service.require(draft));
  f.calls.warning = true;
  const review = (row, action) => f.orders.human.review({ ...f.version(row), action });
  const card = review(draft, 'SUBMIT');
  assert.equal(card.budgetAssessment.protection.receivedAt, next.observation.receivedAt);
  assert.equal(f.calls.submit, 0);
  const warning = await f.confirm(card);
  assert.equal(warning.status, 'AWAITING_BROKER_REPLY');
  assert.equal(f.calls.submit, 1);
  const reply = review(warning, 'REPLY');
  assert.equal(f.calls.reply, 0);
  assert.equal((await f.approve(null)).phase, 'PAUSED');
  await assert.rejects(f.confirm(reply));
  assert.equal(f.calls.reply, 0);
});

test('the earlier of protection, valuation and plan expiry binds the offer, confirmation and every order', async (t) => {
  const f = await checkedWork(t, 12);
  const expires = f.risk.expiresAt;
  assert.equal(f.request.useProtection.expiresAt, expires);
  assert.equal((await f.adopt()).observation.expiresAt, expires);
  const card = await f.review();
  assert.equal(card.expiresAt, expires);
  const draft = await f.prepare();
  const order = f.orders.human.review({ ...f.version(draft), action: 'SUBMIT' });
  f.tick(12000);
  assert.throws(() => f.confirmCard(card), { code: 'TRACKING_CONFIRMATION' });
  assert.equal((await f.status()).observation, null);
  await assert.rejects(f.confirm(order));
  assert.equal(f.calls.submit, 0);
  const second = await checkedWork(t);
  assert.equal(Date.parse(second.request.useProtection.expiresAt), second.now() + 299500);
  second.tick(299500);
  await assert.rejects(second.adopt(), { code: 'TRACKING_READ_CHANGED' });
});

test('failed and outstanding protection reads immediately revoke an adopted sample across workers; tracking pause remains separate', async (t) => {
  const f = await checkedWork(t);
  await f.adopt();
  const card = await f.review();
  const other = f.open(f.worker().store).tracking;
  const local = () => other.status({ ...grant, refresh: false }, actor);
  const request = Promise.withResolvers();
  f.state.pause = () => request.promise;
  const pending = f.protect();
  assert.equal((await local()).observation, null);
  assert.throws(() => f.confirmCard(card), { code: 'TRACKING_READ_CHANGED' });
  request.reject(Error('fixture unavailable'));
  await assert.rejects(pending, { code: 'PROTECTION_READ_FAILED' });
  assert.equal((await local()).protectionOffer, undefined);
  assert.equal((await f.approve(null)).phase, 'PAUSED');
  f.state.pause = null;
  await f.protect();
  const next = await local();
  assert.ok(next.protectionOffer);
  const adopted = await other.status(
    { ...grant, refresh: false, useProtection: next.protectionOffer },
    actor,
  );
  assert.equal(adopted.phase, 'PAUSED');
  assert.equal((await f.approve()).lastDecision.action, 'RESUME');
  assert.equal(f.calls.submit, 0);
});

test('protection cannot recover a failed tracking read, a different gateway, a changed gate or a superseded offer', async (t) => {
  for (const change of [
    async (f) => {
      f.state.pause = () => {
        throw Error('down');
      };
      await assert.rejects(f.status(true));
      f.state.pause = null;
      await f.protect();
    },
    async (f) => {
      f.state.endpoints = ['different', 'different'];
    },
    async (f) => {
      f.store.put('brokerReadConnection', 'ibkr-read', { enabled: true, observation: null }, 0);
      await f.protect();
    },
    async (f) => {
      f.state.ids = [];
    },
    async (f) => {
      f.save();
    },
    async (f) => {
      f.budgets.save({ ...budget, revision: 1, status: 'PAUSED' }, 'HUMAN_UI');
    },
    async (f) => {
      f.app.human.pause(f.arg(), f.ctx);
    },
  ]) {
    const f = await checkedWork(t);
    await change(f);
    assert.equal((await f.status()).protectionOffer, undefined);
    await assert.rejects(f.adopt(), { code: 'TRACKING_READ_CHANGED' });
    assert.equal(f.store.list('fundingDecision').length, 1);
    assert.equal((await f.approve(null)).phase, 'PAUSED');
    assert.equal(f.calls.submit, 0);
  }
});

test('an unavailable budget record blocks protected reuse but never prevents a separate pause', async (t) => {
  const f = await checkedWork(t);
  await f.adopt();
  f.store.db
    .prepare(
      "UPDATE records SET body=json_remove(body,'$.protection') WHERE kind='executionBudget' AND id=?",
    )
    .run('DU1');
  const unavailable = await f.status();
  assert.equal(unavailable.phase, 'REVIEW_REQUIRED');
  assert.equal(unavailable.observation, null);
  assert.equal(unavailable.protectionOffer, undefined);
  assert.equal((await f.approve(null)).phase, 'PAUSED');
  assert.equal(f.calls.submit, 0);
});
