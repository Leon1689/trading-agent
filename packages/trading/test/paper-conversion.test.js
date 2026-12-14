import test from 'node:test';
import assert from 'node:assert/strict';
import {
  setupFx,
  fxApproval,
  fxRelease,
  fxScopes,
  fxIntent,
  fxSelection,
  filled,
  partial,
  question,
  endpoints as e,
} from './paper-conversion-fixture.js';
import { paperHarness, observer, seedPaper } from './paper-amendment-fixture.js';
import { TradeFlow } from '../../infrastructure/src/order-host.ts';
import {
  ConversionChallengeSchema,
  ConversionStatusSchema,
} from '../../contracts/src/paper-conversion.ts';
import {
  conversionStage,
  conversionQuote,
  currencyUnits,
} from '../../domain/src/paper-conversion.ts';

test('a frozen USD debit reserves fees and cash, then requires an independent fill lookup', async (t) => {
  const f = setupFx(t);
  assert(f.status().canConvert);
  assert.deepEqual(f.state.calls, []);
  const card = await f.review();
  const b = card.basis;
  assert.equal(b.estimatedCreditMinor, '8000');
  assert.equal(b.estimate.feeMinor, '200');
  assert.equal(b.estimate.settledMinor, '1800012');
  assert.equal(b.requiredMinor, '30250');
  assert.equal(b.remaining24hMinor, '189750');
  assert.equal(f.state.actions.length, 0);
  assert.equal(b.creditGuaranteed, false);
  f.tick(500);
  const result = await f.confirm(card);
  assert.equal(result.latest.stage, 'ACKNOWLEDGED');
  assert.equal(result.latest.orderId, '191');
  assert.equal(result.canConvert, false);
  assert(result.canQuery);
  assert.equal(result.revision, 2);
  assert.equal(result.prior24hMinor, '10250');
  assert.equal(f.state.actions.length, 1);
  assert.deepEqual(f.state.actions[0].body, {
    orders: [
      {
        acctId: 'DU1',
        cOID: card.clientOrderId,
        conid: 12087792,
        ticker: 'EUR.USD',
        orderType: 'MKT',
        side: 'BUY',
        tif: 'DAY',
        isCcyConv: true,
        fxQty: 100,
      },
    ],
  });
  await assert.rejects(f.confirm(card), { code: 'CONVERSION_CONFIRMATION' });
  await assert.rejects(f.reconcile(), { code: 'CONVERSION_OBSERVATION' });
  f.state.observed = filled;
  const result2 = await f.open().reconcile();
  assert.equal(result2.latest.stage, 'FILLED');
  assert.equal(result2.latest.settled, false);
  assert.equal(result2.latest.observation.average, '1.25');
  assert.equal(result2.revision, 3);
  assert.equal(result2.prior24hMinor, '10250');
  assert.equal(f.state.actions.length, 1);
  assert.equal(f.store.list('paperConversionEvent').length, 3);
  assert(!JSON.stringify(result2).includes(card.challengeId));
  assert.equal(f.store.list('tradeIntent').length, 0);
});
test('each warning needs a distinct review, never a silent acknowledgement or an additional market order', async (t) => {
  const f = setupFx(t);
  f.state.first = question;
  const first = await f.confirm(await f.review());
  assert(first.canAccept && first.canDecline && !first.canConvert);
  assert(!JSON.stringify(first).includes('private-message'));
  const card = await f.decide('ACCEPT');
  assert.deepEqual(card.warnings, question[0].message);
  f.state.answers.push([{ id: 'second-message', message: ['Second question'] }]);
  const second = await f.confirm(card);
  assert.deepEqual(second.latest.warnings, ['Second question']);
  await assert.rejects(f.confirm(card));
  const decline = await f.decide('DECLINE');
  assert.deepEqual(decline.warnings, ['Second question']);
  const last = await f.confirm(decline);
  assert.equal(last.latest.stage, 'DECLINED');
  assert.equal(last.prior24hMinor, '0');
  assert.deepEqual(
    f.state.actions.map((r) => [r.path, r.body.confirmed]),
    [
      [e.submit, undefined],
      [e.reply + 'private-message', true],
      [e.reply + 'second-message', false],
    ],
  );
});
test('partial fills require a fresh explicit cancel and a later terminal observation', async (t) => {
  const f = setupFx(t);
  await f.confirm(await f.review());
  await assert.rejects(f.decide('CANCEL'));
  f.state.observed = partial;
  const s = await f.reconcile();
  assert.equal(s.latest.stage, 'PARTIAL');
  assert(s.canCancel);
  const card = await f.decide('CANCEL');
  assert.equal(card.observation.filled, '12.50');
  const result = await f.confirm(card);
  assert.equal(result.latest.stage, 'CANCEL_PENDING');
  assert.equal(f.state.actions.at(-1).method, 'DELETE');
  await assert.rejects(f.decide('CANCEL'));
  assert.equal((await f.reconcile()).latest.stage, 'CANCEL_PENDING');
  f.state.observed = { ...partial, status: 'Cancelled', remainingQuantity: '0' };
  const closed = await f.reconcile();
  assert.equal(closed.latest.stage, 'CANCELLED');
  assert.equal(closed.prior24hMinor, '10250');
  assert.equal(f.state.actions.length, 2);
});

test('session, account selection, permissions, exact action and revision are mandatory for one-use cards', async (t) => {
  const f = setupFx(t);
  for (const k of fxScopes)
    assert.throws(
      () =>
        f.api.status({ ...fxSelection, allowedScopes: fxScopes.filter((v) => v !== k) }, observer),
      { code: 'CONVERSION_SCOPE' },
    );
  for (const actor of ['agent', 'background', 'tool'])
    await assert.rejects(f.review({}, { ...observer, actor }), { code: 'CONVERSION_SCOPE' });
  for (const patch of [
    { target: 'JPY' },
    { target: 'AUD' },
    { source: 'EUR' },
    { debitMinor: '0' },
    { debitMinor: 100 },
    { debitMinor: '1.5' },
    { debitMinor: '0001' },
    { conid: 23 },
    { revision: 3 },
    { action: 'ACCEPT' },
    { accountId: 'U1' },
    { accountId: 'DU2' },
    { humanConfirmed: true },
    { limitPrice: '1' },
  ])
    await assert.rejects(f.review(patch));
  assert.equal(f.state.calls.length, 0);
  const first = await f.review();
  const stranger = { ...observer, humanSessionId: 'another' };
  await assert.rejects(f.confirm(first, stranger), { code: 'CONVERSION_CONFIRMATION' });
  assert.throws(() => f.api.release(fxRelease(first), stranger));
  assert(f.api.release(fxRelease(first), observer).released);
  await assert.rejects(f.confirm(first), { code: 'CONVERSION_CONFIRMATION' });
  const next = await f.review();
  const final = await f.review();
  await assert.rejects(f.confirm(next));
  for (const patch of [
    { acknowledgeMarket: false },
    { humanConfirmed: false },
    { target: 'GBP' },
    { debitMinor: '1000' },
    { action: 'CANCEL' },
  ])
    await assert.rejects(f.api.confirm({ ...fxApproval(final), ...patch }, observer));
  await assert.rejects(f.api.confirm({ ...fxApproval(final), selectionRevision: 2 }, observer));
  await assert.rejects(f.confirm(final));
  assert.equal(f.state.actions.length, 0);
});
test('changing reviewed fields on an in-process return value cannot mutate the server-held terms', async (t) => {
  const f = setupFx(t);
  const card = await f.review();
  card.basis.estimate.instrument.debitMinor = '5';
  card.basis.estimate.instrument.target = 'GBP';
  card.action = 'CANCEL';
  const r = await f.confirm(card);
  assert.equal(r.latest.action, 'CONVERT');
  assert.equal(r.latest.basis.estimate.instrument.debitMinor, '10000');
  assert.equal(f.state.actions[0].body.orders[0].ticker, 'EUR.USD');
  assert(!ConversionChallengeSchema.safeParse(card).success);
});
test('only the same read source and DU paper allowlists can prepare, confirm and look up a conversion', async (t) => {
  const f = setupFx(t);
  const c = f.config;
  const disabled = () => {
    assert.equal(f.status().issue, 'DISABLED');
    assert.equal(f.status().limit, null);
  };
  c.execution.mode = 'LOCAL_PAPER';
  disabled();
  c.execution.mode = 'IBKR_PAPER';
  c.execution.ibkr.environment = 'LIVE';
  disabled();
  c.execution.ibkr.environment = 'PAPER';
  c.providers.mode = 'synthetic';
  disabled();
  c.providers.mode = 'live';
  c.providers.ibkr.accountIds = ['DU2'];
  disabled();
  c.providers.ibkr.accountIds = ['DU1'];
  c.providers.ibkr.baseUrl = 'http://127.0.0.1:50000/v1/api';
  disabled();
  c.providers.ibkr.baseUrl = c.execution.ibkr.baseUrl;
  f.state.denied = true;
  disabled();
  f.state.denied = false;
  assert.equal(f.state.calls.length, 0);
  const r = await f.review();
  c.execution.ibkr.conversionLimits[0].maxDailyDebitMinor = '250000';
  await assert.rejects(f.confirm(r), { code: 'CONVERSION_CHANGED' });
  const second = await f.review();
  f.state.denied = true;
  await assert.rejects(f.confirm(second), { code: 'CONVERSION_DISABLED' });
  assert.equal(f.state.actions.length, 0);
});
test('a missing or changed quote, commission, balance, stale ledger or newly working order forces review before sending', async (t) => {
  const table = [
    [(v) => (v[e.quote][0]['86'] = '1.26'), 'CONVERSION_CHANGED'],
    [(v) => (v[e.quote][0]['6509'] = 'DpB'), 'CONVERSION_QUOTE'],
    [(v) => (v[e.estimate].amount.commission = '2.12 USD'), 'CONVERSION_CHANGED'],
    [(v) => (v[e.ledger].USD.settledcash = 1234), 'CONVERSION_CHANGED'],
    [(v) => (v[e.ledger].USD.timestamp -= 60), 'CONVERSION_STALE'],
    [(v) => (v[e.summary].availablefunds.amount = 100), 'CONVERSION_CASH'],
    [
      (v) => v[e.book].orders.push({ orderId: 187, account: 'DU1', status: 'Submitted' }),
      'CONVERSION_BUSY',
    ],
    [(v) => (v[e.positions][0].position = -2), 'CONVERSION_HOLDINGS'],
    [(v) => (v[e.session].isPaper = false), 'IBKR_PAPER_SESSION_REQUIRED'],
    [(v) => (v[e.pairs].EUR[0].symbol = 'USD.EUR'), 'CONVERSION_PAIR'],
  ];
  for (const [patch, code] of table) {
    const f = setupFx(t);
    const card = await f.review();
    f.state.patch = patch;
    await assert.rejects(f.confirm(card), { code });
    await assert.rejects(f.confirm(card), { code: 'CONVERSION_CONFIRMATION' });
    assert.equal(f.state.actions.length, 0);
    assert.equal(f.status().revision, 0);
  }
});
test('a market quote expires after 30 seconds and an old warning can only be explicitly declined or checked', async (t) => {
  const f = setupFx(t);
  const card = await f.review();
  f.tick(30000);
  await assert.rejects(f.confirm(card), { code: 'CONVERSION_CONFIRMATION' });
  f.state.first = question;
  await f.confirm(await f.review());
  f.tick(120000);
  assert.equal(f.status().issue, 'EXPIRED');
  assert(!f.status().canAccept);
  await assert.rejects(f.decide('ACCEPT'));
  assert.equal((await f.confirm(await f.decide('DECLINE'))).latest.stage, 'DECLINED');
  assert.equal(f.state.actions.length, 2);
});
test('rolling 24 hour usage includes reserved fees and survives reopen, without treating expected proceeds as cash', async (t) => {
  const f = setupFx(t);
  await assert.rejects(f.review({ debitMinor: '199751' }), { code: 'CONVERSION_LIMIT' });
  assert.equal(f.state.calls.length, 0);
  await f.confirm(await f.review({ debitMinor: '199750' }));
  f.state.observed = filled;
  assert.equal((await f.reconcile()).issue, 'LIMIT');
  const g = f.open();
  f.tick(86399999);
  assert.equal(g.status().prior24hMinor, '200000');
  await assert.rejects(g.review(), { code: 'CONVERSION_LIMIT' });
  f.tick(1);
  assert.equal(g.status().prior24hMinor, '0');
  f.state.observed = null;
  const restored = await g.review();
  assert.equal(restored.basis.remaining24hMinor, '189750');
  assert.equal(f.state.actions.length, 1);
});
test('a lost response is never retried, and only the matching client reference can recover the order', async (t) => {
  const f = setupFx(t);
  const card = await f.review();
  f.state.patch = (_v, q) => {
    if (q.path === e.submit) throw Error('Synthetic socket closed');
  };
  const lost = await f.confirm(card);
  assert.equal(lost.latest.stage, 'UNKNOWN');
  assert(!lost.canConvert);
  const g = f.open();
  await assert.rejects(g.review(), { code: 'CONVERSION_BUSY' });
  f.state.observed = { order_ref: 'different' };
  await assert.rejects(g.reconcile(), { code: 'CONVERSION_OBSERVATION' });
  f.state.observed = filled;
  const healed = await g.reconcile();
  assert.equal(healed.latest.stage, 'FILLED');
  assert.equal(healed.latest.clientOrderId, card.clientOrderId);
  assert.equal(f.state.actions.length, 1);
});
test('two independent writers and an ordinary stock approval cannot race the reserved currency order', async (t) => {
  const f = setupFx(t);
  const g = f.open();
  const first = await f.review();
  const second = await g.review();
  const enter = Promise.withResolvers();
  const release = Promise.withResolvers();
  f.state.patch = async (v, q) => {
    if (q.path === e.submit) {
      enter.resolve();
      await release.promise;
    }
  };
  const request = f.confirm(first);
  await enter.promise;
  try {
    assert.equal(g.status().latest.stage, 'SUBMITTING');
    assert(!g.status().canQuery);
    await assert.rejects(g.confirm(second));
    const { gateway, state } = paperHarness(f.now);
    const orders = new TradeFlow(g.store, f.config, { gateway, now: f.now }).application;
    await assert.rejects(seedPaper(orders), { code: 'BROKER_PENDING' });
    assert.equal(state.submits, 0);
  } finally {
    release.resolve();
  }
  assert.equal((await request).latest.stage, 'ACKNOWLEDGED');
  assert.equal(f.state.actions.length, 1);
});
test('a gate closed during pacing blocks the last write and restores the warning or marks a proven abort', async (t) => {
  for (const reply of [false, true]) {
    const f = setupFx(t);
    let card = await f.review();
    if (reply) {
      f.state.first = question;
      await f.confirm(card);
      card = await f.decide('ACCEPT');
    }
    const k = reply ? 'reply' : 'submit';
    const send = f.gateway.conversion[k];
    f.gateway.conversion[k] = (...params) => {
      f.tick(31000);
      return send(...params);
    };
    const stopped = await f.confirm(card);
    assert.equal(stopped.latest.stage, reply ? 'AWAITING_REPLY' : 'ABORTED');
    assert.equal(f.state.actions.length, reply ? 1 : 0);
    if (reply) assert.deepEqual(stopped.latest.warnings, question[0].message);
  }
});
test('a failed reservation rolls back, and missing acknowledgement persistence leaves a query-only submission after restart', async (t) => {
  for (const failAt of [1, 2]) {
    const f = setupFx(t);
    const put = f.store.put.bind(f.store);
    let n = 0;
    const card = await f.review();
    f.store.put = (kind, ...args) => {
      if (kind === 'paperConversionHead' && ++n === failAt) throw Error('Failed commit');
      return put(kind, ...args);
    };
    await assert.rejects(f.confirm(card), /Failed commit/);
    assert.equal(f.store.list('paperConversionEvent').length, failAt - 1);
    assert.equal(f.state.actions.length, failAt - 1);
    const g = f.open();
    if (failAt === 1) {
      assert.equal(g.status().revision, 0);
      continue;
    }
    assert.equal(g.status().latest.stage, 'SUBMITTING');
    assert(!g.status().canQuery);
    f.tick(60000);
    assert(g.status().canQuery);
    f.state.observed = filled;
    assert.equal((await g.reconcile()).latest.stage, 'FILLED');
    assert.equal(f.state.actions.length, 1);
  }
});
test('a deleted or altered history entry closes the approval path instead of resetting the daily amount', async (t) => {
  const f = setupFx(t);
  await f.confirm(await f.review());
  const entry = f.store.list('paperConversionEvent')[0];
  const card = f.store.list('paperConversionHead')[0];
  assert.equal(card.revision, 2);
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.entry.record.basis.estimate.instrument.debitMinor','1') WHERE kind='paperConversionEvent' AND id=?",
    )
    .run(entry.id);
  assert.throws(() => f.status(), { code: 'CONVERSION_RECORD' });
  await assert.rejects(f.api.review({ ...fxSelection, revision: 2, ...fxIntent }, observer), {
    code: 'CONVERSION_RECORD',
  });
  assert.equal(f.state.actions.length, 1);
});

test('cash, fee, precision and data consistency checks never substitute equity or rounded proceeds', async (t) => {
  const f = setupFx(t);
  const c = await f.review();
  const b = c.basis;
  assert.equal(currencyUnits('0.000001', 2, true), 1n);
  assert.equal(currencyUnits('111.999999', 2), 11199n);
  assert.throws(() => currencyUnits('1e3', 2));
  assert.throws(() => currencyUnits('-0.1', 2));
  assert.equal(
    conversionQuote({ ...b.estimate, ask: '1.3333333333' }, b.limit, '0').estimatedCreditMinor,
    '7500',
  );
  for (const key of ['cashMinor', 'settledMinor', 'availableMinor']) {
    assert.throws(() => conversionQuote({ ...b.estimate, [key]: '30249' }, b.limit, '0'), {
      code: 'CONVERSION_CASH',
    });
    assert.equal(
      conversionQuote({ ...b.estimate, [key]: '30250' }, b.limit, '0').requiredMinor,
      '30250',
    );
  }
  assert.throws(() => conversionQuote({ ...b.estimate, feeMinor: '251' }, b.limit, '0'), {
    code: 'CONVERSION_FEE',
  });
  assert.throws(() => conversionQuote({ ...b.estimate, bid: '2' }, b.limit, '0'), {
    code: 'CONVERSION_QUOTE',
  });
  for (const patch of [
    { requiredMinor: '30249' },
    { remaining24hMinor: '100' },
    { estimatedCreditMinor: '7999' },
    { estimatedCreditMinor: 'NaN' },
    { creditGuaranteed: true },
    { cashTransfer: true },
  ]) {
    assert(!ConversionChallengeSchema.safeParse({ ...c, basis: { ...c.basis, ...patch } }).success);
  }
  assert(!ConversionStatusSchema.safeParse({ ...f.status(), canAccept: true }).success);
});
test('unknown or contradictory receipts are retained for inspection, while an explicit rejection allows a new review', async (t) => {
  for (const first of [
    null,
    [],
    [{}],
    [{ order_id: 191, order_status: 'Submitted', local_order_id: 'another' }],
    [{ order_id: 191, order_status: 'Filled', error: 'mismatch' }],
    [{ id: 'invalid id', message: ['hidden'] }],
    { error: 'x', order_id: 191 },
  ]) {
    const f = setupFx(t);
    f.state.first = first;
    const answer = await f.confirm(await f.review());
    assert.equal(answer.latest.stage, 'UNKNOWN');
    assert(answer.canQuery && !answer.canConvert);
    assert.equal(f.state.actions.length, 1);
  }
  const f = setupFx(t);
  f.state.first = { error: 'Synthetic reject' };
  const r = await f.confirm(await f.review());
  assert.equal(r.latest.stage, 'REJECTED');
  assert(r.canConvert);
});
test('the original broker identity and sizes must agree even after a reported fill or a second query', async (t) => {
  const f = setupFx(t);
  f.state.first = [
    {
      order_id: 191,
      order_status: 'Filled',
      warning_message: '399',
      text: 'Trade notice',
      encrypt_message: '1',
    },
  ];
  const r = await f.confirm(await f.review());
  assert.equal(r.latest.stage, 'ACKNOWLEDGED');
  assert.deepEqual(r.latest.warnings, ['399', 'Trade notice']);
  f.state.observed = partial;
  await f.reconcile();
  for (const patch of [
    { orderId: 192 },
    { filledQuantity: 10, remainingQuantity: 70 },
    { totalSize: 88 },
    { status: 'Filled' },
    { ticker: 'GBP.USD' },
    { isCcyConv: false },
    { acct: 'DU2' },
    { conid: 123 },
    { secType: 'STK' },
    { cashCcy: 'JPY' },
    { order_ref: 'wrong' },
  ]) {
    f.state.observed = { ...partial, ...patch };
    await assert.rejects(f.reconcile());
    assert.equal(f.status().latest.stage, 'PARTIAL');
  }
  assert.throws(
    () => conversionStage({ filled: '0', remaining: '0', total: '100', status: 'Filled' }),
    { code: 'CONVERSION_OBSERVATION' },
  );
  f.state.observed = filled;
  assert.equal((await f.reconcile()).latest.stage, 'FILLED');
});
test('a changed fill at cancel time is never treated as the reviewed amount', async (t) => {
  const f = setupFx(t);
  await f.confirm(await f.review());
  f.state.observed = {};
  await f.reconcile();
  const card = await f.decide('CANCEL');
  f.state.observed = partial;
  await assert.rejects(f.confirm(card), { code: 'CONVERSION_OBSERVATION' });
  assert.equal(f.state.actions.length, 1);
});
test('cancellation reviews require an open, exactly balanced receipt from the original account, pair and contract', async (t) => {
  const f = setupFx(t);
  const start = await f.review();
  await f.confirm(start);
  f.state.observed = partial;
  const status = await f.reconcile();
  const card = await f.decide('CANCEL');
  const o = card.observation;
  const valid = (observation) =>
    ConversionChallengeSchema.safeParse({ ...card, observation }).success;
  assert(valid(o));
  assert(valid({ ...o, filled: '12.5000000001', remaining: '67.4999999999' }));
  for (const change of [
    { accountId: 'DU2' },
    { pair: 'GBP.USD' },
    { conid: 998 },
    { status: 'Cancelled' },
    { status: 'PendingCancel' },
    { status: 'Filled', filled: '80', remaining: '0' },
    { remaining: '67.4999999999' },
    { remaining: 'malformed' },
    { filled: '0', remaining: '80' },
  ]) {
    const observation = { ...o, ...change };
    assert.equal(valid(observation), false, JSON.stringify(change));
    assert.equal(
      ConversionStatusSchema.safeParse({ ...status, latest: { ...status.latest, observation } })
        .success,
      false,
    );
  }
  assert(!ConversionChallengeSchema.safeParse({ ...start, observation: o }).success);
  assert(
    !ConversionStatusSchema.safeParse({
      ...status,
      latest: { ...status.latest, stage: 'CANCEL_PENDING' },
    }).success,
  );
  assert.equal(f.state.actions.length, 1);
});
test('ambiguous warnings remain query-only, and a timed-out cancellation cannot be issued again', async (t) => {
  const f = setupFx(t);
  f.state.first = question;
  await f.confirm(await f.review());
  f.state.answers.push(question);
  assert.equal((await f.confirm(await f.decide('ACCEPT'))).latest.stage, 'UNKNOWN');
  await assert.rejects(f.decide('ACCEPT'));
  f.state.observed = {};
  await f.reconcile();
  f.state.patch = (data, q) => {
    if (q.method === 'DELETE') data[q.path].order_id = 777;
  };
  assert.equal((await f.confirm(await f.decide('CANCEL'))).latest.stage, 'UNKNOWN');
  assert.equal((await f.reconcile()).latest.stage, 'CANCEL_PENDING');
  await assert.rejects(f.decide('CANCEL'));
  assert.equal(f.state.actions.filter((x) => x.method === 'DELETE').length, 1);
});
test('active strategy funds and any local allocations prevent currency conversion', async (t) => {
  for (const kind of [
    'executionBudget',
    'fundingTracking',
    'strategyAllocation',
    'executionProtection',
  ]) {
    const f = setupFx(t);
    const card = await f.review();
    f.store.put(kind, kind === 'strategyAllocation' ? 'plan' : 'DU1', { accountId: 'DU1' }, 0);
    assert.equal(f.status().issue, 'ALLOCATED');
    await assert.rejects(f.confirm(card), { code: 'CONVERSION_BUSY' });
    assert.equal(f.state.actions.length, 0);
  }
});
test('clock reversal and loss of a session while rechecking a card invalidate dispatch', async (t) => {
  const f = setupFx(t);
  const card = await f.review();
  f.tick(-2000);
  await assert.rejects(f.confirm(card), { code: 'CONVERSION_STALE' });
  f.tick(3000);
  const review = await f.review();
  const stopper = new AbortController();
  f.state.patch = (_, q) => {
    if (q.path === e.estimate) stopper.abort();
  };
  await assert.rejects(f.confirm(review, { ...observer, signal: stopper.signal }));
  assert.equal(f.state.actions.length, 0);
  await assert.rejects(f.confirm(review));
});

test('a disconnect and reconnect in another store invalidates the original conversion proof even with identical account data', async (t) => {
  const f = setupFx(t);
  const g = f.open();
  const before = await f.review();
  const write = (enabled, revision) =>
    g.store.put('brokerReadConnection', 'ibkr-read', { enabled, observation: null }, revision);
  write(false, 0);
  assert.equal(f.status().issue, 'DISABLED');
  write(true, 1);
  assert(f.status().canConvert);
  await assert.rejects(f.confirm(before), { code: 'CONVERSION_CHANGED' });
  const next = await f.review();
  const send = f.gateway.conversion.submit;
  f.gateway.conversion.submit = (...args) => {
    write(false, 2);
    write(true, 3);
    return send(...args);
  };
  assert.equal((await f.confirm(next)).latest.stage, 'ABORTED');
  assert.equal(f.state.actions.length, 0);
});

test('ordinary trading stays locked if a currency reservation pointer or event is removed', async (t) => {
  for (const kind of ['paperConversionHead', 'paperConversionEvent']) {
    const f = setupFx(t);
    await f.confirm(await f.review());
    f.store.db.prepare('DELETE FROM records WHERE kind=?').run(kind);
    assert.throws(() => f.status(), { code: 'CONVERSION_RECORD' });
    const { gateway, state } = paperHarness(f.now);
    const orders = new TradeFlow(f.store, f.config, { gateway, now: f.now }).application;
    await assert.rejects(seedPaper(orders), { code: 'BROKER_PENDING' });
    assert.equal(state.submits, 0);
  }
});
