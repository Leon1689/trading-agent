import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createOrderStudyAdapter } from '../../infrastructure/src/order-study-adapter.ts';
import { OrderStudyViewSchema, studyReplySchema } from '../../contracts/src/order-study.ts';
import {
  access,
  instant,
  iso,
  leg,
  option,
  stop,
  profit,
  oco,
  combo,
  cross,
  study,
  quote,
  optionQuote,
  refQuote,
  mutation,
  event,
} from './order-study-fixture.js';

const ctx = { actor: 'human', signal: new AbortController().signal };
const list = { ...access, offset: 0 };
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'study-order-'));
  const path = join(dir, 'test.sqlite');
  let clock = instant;
  let enabled = true;
  let store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(dir, { force: true, recursive: true });
  });
  const api = () =>
    createOrderStudyAdapter({
      store,
      now: () => clock,
      listed: (id) => enabled && id === 'DU1',
      configured: () => enabled,
    });
  return {
    get api() {
      return api();
    },
    get store() {
      return store;
    },
    create: (...args) => api().create(study(...args), ctx),
    check: (...args) => api().check(event(...args), ctx),
    advance: (ms) => (clock += ms),
    unlist: () => (enabled = false),
    restart: () => {
      store.close();
      store = new TradingStore(path);
    },
  };
}
test('order study matches both OCO directions at equality, suppresses the sibling even on a gap and never accesses orders', (t) => {
  const f = fixture(t);
  for (const [side, last, match, suppressed] of [
    ['SELL', '90', 'STOP', 'TAKE_PROFIT'],
    ['SELL', '110', 'TAKE_PROFIT', 'STOP'],
    ['BUY', '110', 'STOP', 'TAKE_PROFIT'],
    ['BUY', '90', 'TAKE_PROFIT', 'STOP'],
  ]) {
    const rule =
      side === 'SELL'
        ? oco
        : {
            ...oco,
            leg: { ...leg, side },
            stop: { trigger: '110', limit: '111' },
            profit: { trigger: '90', limit: '89' },
          };
    const row = f.create(rule, {}, side + last);
    const done = f.check(row, [{ ...quote, last, bid: '88.99', ask: '111.01' }]);
    assert.equal(done.effectiveState, 'MATCHED');
    assert.equal(done.record.last.match, match);
    assert.equal(done.record.last.suppressed, suppressed);
    assert.equal(done.record.last.limitSatisfied, false);
    assert.deepEqual(done.capability.reasons, ['NO_CONDITIONAL', 'NO_OCO', 'NO_APPROVAL_CONTRACT']);
    assert.equal(done.capability.splitAllowed, false);
    assert.equal(done.capability.authorizedLegs, 0);
    assert.throws(() => f.check(done, [quote], { eventId: 'q2' }), { code: 'STUDY_CLOSED' });
  }
  for (const k of ['order', 'tradeIntent', 'paperFill', 'reservation'])
    assert.deepEqual(f.store.list(k), []);
});
test('order study single stop and profit compare last independently from bid, ask, fee and quantity', (t) => {
  const f = fixture(t);
  const sale = f.check(f.create({ kind: 'STOP_LIMIT', leg, stop }));
  assert.equal(sale.record.last.limitSatisfied, true);
  assert.equal(sale.record.last.cashFlowAfterFeesMinor, '19875');
  const purchase = f.create(
    {
      kind: 'TAKE_PROFIT_LIMIT',
      leg: { ...leg, side: 'BUY' },
      profit: { ...profit, limit: '100.02' },
    },
    {},
    'two',
  );
  const buy = f.check(purchase);
  assert.equal(buy.record.last.cashFlowAfterFeesMinor, '-20129');
  assert.equal(buy.record.last.match, 'TAKE_PROFIT');
  assert.equal(buy.record.last.limitSatisfied, true);
});
test('order study atomic combo uses ratio, multiplier and all units, minimum credit and maximum debit to one cent', (t) => {
  const f = fixture(t);
  const row = f.create({ ...combo, netLimit: '99.99' });
  const nonmatch = f.check(row, [optionQuote, quote]);
  assert.equal(nonmatch.record.state, 'OPEN');
  assert.equal(nonmatch.record.last.priceNetMinor, '10000');
  assert.deepEqual(
    nonmatch.record.last.legs.map((l) => [l.quantity, l.signedAmountMinor]),
    [
      [6, '-60000'],
      [4, '80000'],
    ],
  );
  assert.equal(nonmatch.record.last.cashFlowAfterFeesMinor, '-20125');
  assert.deepEqual(nonmatch.capability.requires, ['paper.multileg']);
  const credit = { ...combo, netSide: 'MIN_CREDIT', netLimit: '100.00' };
  const yes = f.check(f.create(credit, {}, 'credit'), [
    { ...optionQuote, bid: '0.99', ask: '1' },
    quote,
  ]);
  assert.equal(yes.record.last.cashFlowAfterFeesMinor, '19875');
  assert.equal(yes.record.last.match, 'COMBO');
  assert.equal(yes.record.last.priceNetMinor, '-10000');
  assert.equal(yes.capability.orderSubmitted, false);
  const max = f.check(f.create({ ...combo, netLimit: '100' }, {}, 'equal'), [quote, optionQuote]);
  assert.equal(max.record.state, 'MATCHED');
  assert.equal(max.capability.approvalAvailable, false);
});
test('order study fixed-point net survives values beyond IEEE safe cents and never nets duplicate contracts', (t) => {
  const f = fixture(t);
  const huge = { ...option, ratio: 1, multiplier: 1000000 };
  const row = f.create({ ...combo, legs: [leg, huge] }, { units: 1000000 });
  const result = f.check(row, [quote, { ...optionQuote, ask: '9999999999.99' }]);
  assert.equal(
    result.record.last.cashFlowAfterFeesMinor,
    String(-(999999999999n * 1000000n - 10000n) * 1000000n - 125n),
  );
  for (const legs of [
    [leg, leg],
    [option, { ...option, conid: 12 }],
    [leg, { ...option, conid: 10 }],
    [leg],
    [leg, { ...option, multiplier: 0 }],
    [leg, { ...option, strike: '0' }],
    [leg, { ...option, expiration: '2026-12-11' }],
    Array(9).fill(leg),
  ]) {
    assert.throws(() => f.create({ ...combo, legs }, {}, 'other'), { code: 'INVALID_STUDY' });
  }
});
test('order study price condition requires the exact stock reference, including opposite-side comparisons', (t) => {
  const f = fixture(t);
  const row = f.create(cross);
  const first = f.check(row, [quote, { ...refQuote, last: '14.99' }]);
  assert.equal(first.record.last.match, 'NONE');
  assert.equal(first.record.last.priceNetMinor, null);
  assert.deepEqual(first.record.last.legs, []);
  f.advance(1);
  const match = f.check(first, [refQuote, quote], {
    eventId: 'q2',
    asOf: iso(1),
    authority: 'USER_REPORTED_UNVERIFIED',
  });
  assert.equal(match.record.last.match, 'CONDITION');
  assert.equal(match.record.last.limitSatisfied, true);
  const same = f.create(
    {
      ...cross,
      reference: { conid: 10, symbol: 'TEST', assetClass: 'STOCK' },
      operator: 'LTE',
      threshold: '90',
    },
    {},
    'same',
  );
  assert.equal(f.check(same).record.last.match, 'CONDITION');
});
test('order study blocks incomplete or crossed batches, wrong units, stale, future, duplicate, foreign or injected quotes', (t) => {
  const f = fixture(t);
  const row = f.create(combo);
  for (const prices of [
    [quote],
    [quote, optionQuote, refQuote],
    [quote, { ...optionQuote, unit: 'PER_SHARE' }],
    [quote, { ...optionQuote, symbol: 'BAD' }],
    [quote, { ...optionQuote, conid: 12 }],
    [quote, quote],
    [quote, { ...optionQuote, bid: '2.01' }],
    [quote, { ...optionQuote, ask: '1.234' }],
  ]) {
    assert.throws(() => f.check(row, prices));
  }
  for (const patch of [
    { asOf: iso(-300001) },
    { asOf: iso(1) },
    { currency: 'CAD' },
    { session: 'EXTENDED' },
    { authority: 'BROKER' },
    { allowSplit: true },
  ])
    assert.throws(() => f.check(row, [quote, optionQuote], patch));
  assert.equal(f.store.list('orderStudyObservation').length, 0);
  assert.equal(f.check(row, [quote, optionQuote], { asOf: iso(-300000) }).record.state, 'MATCHED');
});
test('order study creation and event replay survive restart and forbid changes to a repeated identifier', (t) => {
  const f = fixture(t);
  const row = f.create(combo);
  const hit = f.check(row, [optionQuote, quote]);
  f.restart();
  assert.deepEqual(f.create(combo), hit);
  assert.deepEqual(f.check(row, [quote, optionQuote]), hit);
  assert.throws(() => f.create(combo, { fees: '1.26' }), { code: 'STUDY_REQUEST_CONFLICT' });
  assert.throws(() => f.check(row, [quote, optionQuote], { source: 'different' }), {
    code: 'STUDY_EVENT_CONFLICT',
  });
  assert.throws(() => f.check(row, [quote, optionQuote], { eventId: 'q2' }), {
    code: 'VERSION_CONFLICT',
  });
  assert.equal(f.store.list('orderStudyObservation').length, 1);
  f.unlist();
  const stored = f.api.query(list, ctx).items[0];
  assert.deepEqual(stored.capability.reasons, [
    'PAPER_NOT_CONFIGURED',
    'ACCOUNT_NOT_LISTED',
    'NO_ATOMIC_COMBO',
    'NO_APPROVAL_CONTRACT',
  ]);
  for (const patch of [
    { splitAllowed: true },
    { orderSubmitted: true },
    { requires: ['paper.oco'] },
    { reasons: ['NO_APPROVAL_CONTRACT'] },
    { connectionVerified: true },
    { liveWritesAllowed: true },
  ]) {
    assert.equal(
      OrderStudyViewSchema.safeParse({ ...hit, capability: { ...hit.capability, ...patch } })
        .success,
      false,
    );
  }
});
test('order study separates expiry from a read and cancellation, rejects old events and changed or closed revisions', (t) => {
  const f = fixture(t);
  const row = f.create(oco, { expiresAt: iso(10) });
  const open = f.check(row, [{ ...quote, last: '100' }]);
  assert.throws(() => f.check(open, [quote], { eventId: 'q2' }), { code: 'STUDY_OUT_OF_ORDER' });
  f.advance(10);
  assert.equal(f.api.query(list, ctx).items[0].effectiveState, 'EXPIRED');
  assert.equal(f.store.list('orderStudy')[0].revision, 2);
  const expired = f.check(open, [quote], { eventId: 'q2', asOf: iso(10) });
  assert.equal(expired.record.state, 'EXPIRED');
  assert.equal(expired.record.observations, 1);
  assert.throws(() => f.create(oco, { expiresAt: iso(10) }, 'late'), { code: 'STUDY_EXPIRED' });
  const second = f.create(oco, {}, 'second');
  const cancel = f.api.cancel(mutation(second), ctx);
  assert.equal(cancel.record.state, 'CANCELLED');
  assert.deepEqual(f.api.cancel(mutation(second), ctx), cancel);
  assert.throws(() => f.check(cancel), { code: 'STUDY_CLOSED' });
});

test('order study enforces explicit human scopes, account isolation, pagination, strict acknowledgement and invalid rules', (t) => {
  const f = fixture(t);
  for (const allowedScopes of access.allowedScopes.map((s) =>
    access.allowedScopes.filter((a) => a !== s),
  ))
    assert.throws(() => f.api.create({ ...study(), allowedScopes }, ctx), {
      code: 'PERMISSION_DENIED',
    });
  assert.throws(() => f.api.create(study(), { ...ctx, actor: 'assistant' }), {
    code: 'PERMISSION_DENIED',
  });
  assert.throws(() => f.api.create({ ...study(), acknowledgedStudyOnly: false }, ctx), {
    code: 'INVALID_STUDY',
  });
  for (const rule of [
    { ...oco, profit: stop },
    { ...oco, mutualExclusion: 'ON_FILL' },
    { ...oco, leg: { ...leg, positionEffect: 'OPEN' } },
    { ...combo, atomic: false },
    { ...cross, reference: { ...cross.reference, conid: 10 } },
  ])
    assert.throws(() => f.create(rule), { code: 'INVALID_STUDY' });
  for (const spec of [
    { units: '1' },
    { environment: 'LIVE' },
    { fees: '-0.00' },
    { startsAt: iso(3600000) },
    { session: 'ALL' },
    { orderSubmitted: true },
  ])
    assert.throws(() => f.create(oco, spec), { code: 'INVALID_STUDY' });
  const row = f.create();
  assert.throws(() => f.api.cancel({ ...mutation(row), accountId: 'DU2' }, ctx), {
    code: 'STUDY_NOT_FOUND',
  });
  for (let i = 0; i < 10; i++) f.create(oco, {}, 'extra' + i);
  assert.deepEqual(f.api.query({ ...list, accountId: 'DU2' }, ctx).items, []);
  const first = f.api.query({ ...list, allowedScopes: ['trade', 'compute', 'portfolio'] }, ctx);
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 10);
  assert.deepEqual(f.api.query({ ...list, offset: 10 }, ctx).items, [row]);
});
test('order study rolls back both records and audit on cancellation after a write and rejects altered receipts on read', (t) => {
  const f = fixture(t);
  const row = f.create();
  const controller = new AbortController();
  const append = f.store.append.bind(f.store);
  f.store.append = (value) => {
    append(value);
    controller.abort();
  };
  assert.throws(() => f.api.check(event(row), { ...ctx, signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.equal(f.store.list('orderStudyObservation').length, 0);
  assert.equal(f.store.list('orderStudy')[0].revision, 1);
  assert.equal(f.store.db.prepare('SELECT COUNT(*) n FROM events').get().n, 1);
  f.store.append = append;
  f.check(row);
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.outcome.cashFlowAfterFeesMinor','99') WHERE kind='orderStudyObservation'",
    )
    .run();
  assert.throws(() => f.api.query(list, ctx), { code: 'STUDY_EVIDENCE_INVALID' });
});

test('a selected study cannot change terms or replace its last quote while closing or expiring', (t) => {
  for (const action of ['check', 'cancel']) {
    const f = fixture(t);
    const initial = f.create(oco, { expiresAt: iso(5) });
    const first = event(initial, [{ ...quote, last: '100' }]);
    const open = f.api.check(first, ctx);
    assert.ok(studyReplySchema('check', first, initial.record).safeParse(open).success);
    const request = action === 'check' ? event(open, [quote], { eventId: 'next' }) : mutation(open);
    f.advance(action === 'check' ? 5 : 1);
    const closed = f.api[action](request, ctx);
    const reply = studyReplySchema(action, request, open.record);
    assert.ok(reply.safeParse(closed).success);
    for (const change of [
      (v) => {
        v.record.createdAt = iso(-1);
      },
      (v) => {
        v.record.spec.fees = '9.99';
      },
      (v) => {
        v.record.last.observation.source = 'other';
      },
      (v) => {
        v.record.last.observation.prices[0].last = '101';
      },
    ]) {
      const changed = structuredClone(closed);
      change(changed);
      assert.ok(OrderStudyViewSchema.safeParse(changed).success);
      assert.equal(reply.safeParse(changed).success, false, String(change));
    }
  }
});

test('an older study event must still reconcile when replayed after another observation and restart', (t) => {
  const f = fixture(t);
  const first = f.create({ ...combo, netLimit: '99.99' });
  const open = f.check(first, [optionQuote, quote]);
  assert.equal(open.record.state, 'OPEN');
  f.advance(1);
  const hit = f.check(open, [quote, { ...optionQuote, ask: '1.99', bid: '1.99' }], {
    eventId: 'q2',
    asOf: iso(1),
  });
  assert.equal(hit.record.state, 'MATCHED');
  f.restart();
  assert.deepEqual(f.check(first, [quote, optionQuote]), hit);
  const original = event(first, [optionQuote, quote]);
  const replay = studyReplySchema('check', original, first.record);
  assert.ok(replay.safeParse(open).success);
  assert.ok(replay.safeParse(hit).success);
  assert.equal(replay.safeParse(first).success, false);
  const old = f.store.list('orderStudyObservation').find((row) => row.eventRevision === 1);
  assert.ok(old);
  const alter = f.store.db.prepare(
    "UPDATE records SET body=json_set(body,'$.outcome',json(?)) WHERE kind='orderStudyObservation' AND id=?",
  );
  for (const patch of [
    { cashFlowAfterFeesMinor: '-20124' },
    { match: 'COMBO' },
    { checkedAt: iso(2) },
    { checkedAt: iso(-1) },
  ]) {
    alter.run(JSON.stringify({ ...old.outcome, ...patch }), old.id);
    assert.throws(() => f.check(first, [quote, optionQuote]), { code: 'STUDY_EVIDENCE_INVALID' });
  }
  assert.equal(f.store.list('orderStudyObservation').length, 2);
  assert.equal(f.store.list('orderStudy')[0].revision, 3);
  assert.equal(f.store.list('order').length, 0);
});
