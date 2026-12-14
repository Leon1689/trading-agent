import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createWheelRollAdapter } from '../../infrastructure/src/wheel-roll-adapter.ts';
import {
  observeRollLeg,
  rollProgress,
  estimateRoll,
  validRollPair,
} from '../../domain/src/wheel-roll.ts';
import { WheelRollCreateSchema, WheelRollViewSchema } from '../../contracts/src/wheel-roll.ts';

const oldFields = {
  accountId: 'DU1',
  symbol: 'SYN',
  assetClass: 'OPTION',
  right: 'CALL',
  side: 'BUY',
  positionEffect: 'CLOSE',
  quantity: 2,
  multiplier: 100,
  conid: 1,
  strike: '100',
  expiration: '2027-01-15',
  type: 'LIMIT',
  limitPrice: '1.25',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
};
const newFields = {
  ...oldFields,
  side: 'SELL',
  positionEffect: 'OPEN',
  conid: 2,
  strike: '105',
  expiration: '2027-02-19',
  limitPrice: '2.50',
};
const input = {
  accountId: 'DU1',
  closeOrderId: 'old',
  openOrderId: 'new',
  closeRevision: 1,
  openRevision: 1,
  closeEstimatedFeesCents: '125',
  openEstimatedFeesCents: '125',
};
const human = { authority: 'HUMAN_UI' };
function row(id, fields, filled = 0, remaining = 2, status = 'Submitted') {
  return {
    id,
    revision: 1,
    clientOrderId: id,
    brokerOrderId: id,
    status: 'ACKNOWLEDGED',
    fields,
    receipt: {
      orderId: id,
      snapshot: true,
      status,
      filledQuantity: filled,
      remainingQuantity: remaining,
    },
  };
}
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'roll-pair-'));
  const store = new TradingStore(join(directory, 'synthetic.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  let ledger = { revision: 0, rows: [] };
  let enabled = true;
  const make = () =>
    createWheelRollAdapter({
      store,
      readLedger: () => ledger,
      now: () => Date.parse('2026-12-11T00:00:00Z'),
      allowedAccountIds: () => ['DU1'],
      paperEnabled: () => enabled,
    });
  for (const [id, fields] of [
    ['old', oldFields],
    ['new', newFields],
  ])
    store.put('tradeIntent', id, row(id, fields), 0);
  return {
    store,
    make,
    service: make(),
    ledger: (value) => {
      ledger = value;
    },
    enabled: (value) => {
      enabled = value;
    },
    change: (id, patch) => {
      const current = store.require('tradeIntent', id);
      return store.put('tradeIntent', id, { ...current, ...patch }, current.revision);
    },
  };
}
test('roll leg observations preserve missing/conflicting quantities and independent cancel/unknown states', () => {
  const base = row('old', oldFields, 1, 1);
  assert.equal(observeRollLeg(base).filledQuantity, 1);
  for (const patch of [
    { snapshot: false },
    { orderId: 'other' },
    { filledQuantity: null },
    { remainingQuantity: undefined },
    { filledQuantity: '1.00000000000001' },
    { filledQuantity: 3 },
    { filledQuantity: 1, remainingQuantity: 2 },
    { status: 'Filled', filledQuantity: 1, remainingQuantity: 0 },
    { status: 'Cancelled', remainingQuantity: 1 },
  ]) {
    const result = observeRollLeg({ ...base, receipt: { ...base.receipt, ...patch } });
    assert.equal(result.completeSnapshot, false, JSON.stringify(patch));
    assert.equal(result.filledQuantity, null);
  }
  const cancelled = observeRollLeg({
    ...base,
    receipt: { ...base.receipt, status: 'Cancelled', remainingQuantity: 0 },
  });
  assert.equal(cancelled.filledQuantity, 1);
  assert.equal(cancelled.terminal, true);
  assert.equal(observeRollLeg({ ...base, status: 'CANCEL_PENDING' }).terminal, false);
  assert.equal(
    rollProgress(observeRollLeg({ ...base, status: 'UNKNOWN' }), cancelled),
    'UNRESOLVED',
  );
  const zero = observeRollLeg(row('new', newFields));
  assert.equal(rollProgress(cancelled, zero), 'CLOSE_ONLY');
  assert.equal(rollProgress(zero, cancelled), 'OPEN_ONLY');
  assert.equal(rollProgress(cancelled, cancelled), 'PARTIAL');
  assert.equal(rollProgress(zero, zero), 'NO_FILLS');
  assert.equal(
    rollProgress(
      observeRollLeg(row('old', oldFields, 2, 0, 'Filled')),
      observeRollLeg(row('new', newFields, 2, 0, 'Filled')),
    ),
    'BOTH_FILLED',
  );
});
test('roll estimates use exact cents and explicit fees without inventing actual proceeds', () => {
  assert.deepEqual(estimateRoll(oldFields, newFields, '125', '125'), {
    closeDebitCents: '25000',
    openCreditCents: '50000',
    feesCents: '250',
    netCreditCents: '24750',
  });
  assert.equal(estimateRoll(newFields, oldFields, '125', '125').netCreditCents, '-25250');
  assert.equal(
    estimateRoll(
      { ...oldFields, quantity: 1, multiplier: 1, limitPrice: '0.0001' },
      newFields,
      '0',
      '0',
    ).netCreditCents,
    null,
  );
  assert.equal(
    estimateRoll(oldFields, newFields, '900719925474099301', '0').netCreditCents,
    '-900719925474074301',
  );
  for (const patch of [
    { openEstimatedFeesCents: undefined },
    { closeEstimatedFeesCents: '1.2' },
    { closeEstimatedFeesCents: '-1' },
    { extra: true },
  ])
    assert.equal(WheelRollCreateSchema.safeParse({ ...input, ...patch }).success, false);
  for (const patch of [
    { accountId: 'DU2' },
    { right: 'PUT' },
    { side: 'BUY' },
    { quantity: 1 },
    { multiplier: 10 },
    { conid: 1 },
  ])
    assert.equal(validRollPair(oldFields, { ...newFields, ...patch }, 'DU1'), false);
});
test('human pair persists separate observations atomically, survives service recreation and is idempotent', (t) => {
  const f = fixture(t);
  const original = f.store.list('tradeIntent');
  const created = WheelRollViewSchema.parse(f.service.create(input, human));
  assert.equal(created.record.revision, 1);
  assert.equal(created.needsRecheck, false);
  assert.equal(created.actualNetCreditCents, null);
  assert.equal(created.ledgerUpdated, false);
  const events = f.store.events().filter((e) => e.operation === 'wheel.roll.leg.observed');
  assert.deepEqual(events.map((e) => e.role).sort(), ['close', 'open']);
  assert.ok(events.every((e) => e.posted === false));
  assert.deepEqual(f.make().list('DU1', human), [created]);
  assert.equal(f.make().create(input, human).record.revision, 1);
  assert.equal(f.store.events().filter((e) => e.operation === 'wheel.roll.leg.observed').length, 2);
  assert.deepEqual(f.store.list('tradeIntent'), original);
  assert.throws(() => f.service.create({ ...input, openEstimatedFeesCents: '0' }, human), {
    code: 'ROLL_FEES_CONFLICT',
  });
  f.store.put('tradeIntent', 'new2', row('new2', { ...newFields, conid: 3 }), 0);
  assert.throws(() => f.service.create({ ...input, openOrderId: 'new2' }, human), {
    code: 'ROLL_ALREADY_LINKED',
  });
});
test('partial fills and cost changes require exact current version/hash and retain both leg histories', (t) => {
  const f = fixture(t);
  const first = f.service.create(input, human);
  f.change('old', {
    receipt: {
      orderId: 'old',
      snapshot: true,
      status: 'Cancelled',
      filledQuantity: 1,
      remainingQuantity: 0,
    },
  });
  f.ledger({
    revision: 1,
    rows: [
      {
        symbol: 'SYN',
        shares: '200',
        nominalTotal: '20000',
        netPremium: '-125',
        positionKnown: true,
      },
    ],
  });
  const moved = f.service.list('DU1', human)[0];
  assert.equal(moved.progress, 'CLOSE_ONLY');
  assert.deepEqual(moved.changes, ['CLOSE_ORDER', 'LEDGER']);
  assert.throws(
    () =>
      f.service.recheck(
        first.record.id,
        { accountId: 'DU1', revision: 1, observationHash: first.observationHash },
        human,
      ),
    { code: 'REVISION_CONFLICT' },
  );
  const checked = f.service.recheck(
    first.record.id,
    { accountId: 'DU1', revision: 1, observationHash: moved.observationHash },
    human,
  );
  assert.equal(checked.record.revision, 2);
  assert.equal(checked.needsRecheck, false);
  assert.equal(checked.actualFeesCents, null);
  assert.equal(f.store.events().filter((e) => e.operation === 'wheel.roll.leg.observed').length, 4);
  assert.equal(
    f.service.recheck(
      first.record.id,
      { accountId: 'DU1', revision: 2, observationHash: checked.observationHash },
      human,
    ).record.revision,
    2,
  );
  f.change('new', { fields: { ...newFields, limitPrice: '3.00' } });
  const price = f.service.list('DU1', human)[0];
  assert.equal(price.needsRecheck, true);
  assert.equal(price.estimate.netCreditCents, '34750');
  f.change('new', { fields: { ...newFields, quantity: 1 } });
  const changed = f.service.list('DU1', human)[0];
  assert.equal(changed.identityValid, false);
  assert.equal(changed.estimate.netCreditCents, null);
  assert.throws(
    () =>
      f.service.recheck(
        first.record.id,
        { accountId: 'DU1', revision: 2, observationHash: changed.observationHash },
        human,
      ),
    { code: 'ROLL_IDENTITY_CHANGED' },
  );
});
test('roll tracking rejects cross-account/disabled/stale/tampered input and rolls back on audit failure', (t) => {
  const f = fixture(t);
  assert.throws(() => f.service.create({ ...input, closeRevision: 2 }, human), {
    code: 'REVISION_CONFLICT',
  });
  assert.throws(() => f.service.create(input, { authority: 'MODEL' }), {
    code: 'ROLL_ACCESS_DENIED',
  });
  assert.throws(() => f.service.create(input, { ...human, signal: AbortSignal.abort() }));
  f.enabled(false);
  assert.throws(() => f.service.create(input, human), { code: 'ROLL_ACCESS_DENIED' });
  f.enabled(true);
  const append = f.store.append.bind(f.store);
  let writes = 0;
  f.store.append = (event) => {
    if (event.operation === 'wheel.roll.leg.observed' && ++writes === 2)
      throw new Error('synthetic rollback');
    return append(event);
  };
  assert.throws(() => f.service.create(input, human), /synthetic rollback/);
  assert.equal(f.store.list('wheelRoll').length, 0);
  assert.equal(f.store.events().filter((e) => e.operation === 'wheel.roll.leg.observed').length, 0);
  f.store.append = append;
  const saved = f.service.create(input, human);
  f.change('new', { fields: { ...newFields, accountId: 'DU2' } });
  assert.throws(() => f.service.list('DU1', human), { code: 'ROLL_SOURCE_ACCOUNT' });
  f.change('new', { fields: newFields });
  const record = f.store.require('wheelRoll', saved.record.id);
  f.store.put('wheelRoll', record.id, { ...record, reviewedHash: 'a'.repeat(64) }, record.revision);
  assert.throws(() => f.service.list('DU1', human), { code: 'ROLL_RECORD_INVALID' });
});

test('a roll cannot capture a ledger binding whose stored symbol differs from the requested underlying', (t) => {
  const f = fixture(t);
  f.store.put(
    'ledgerAccountBinding',
    'SYN',
    {
      symbol: 'OTHER',
      authority: 'HUMAN_UI',
      status: 'BOUND',
      ledgerRevision: 0,
      accountId: 'DU1',
      currency: 'USD',
    },
    0,
  );
  const orders = f.store.list('tradeIntent');
  const bindings = f.store.list('ledgerAccountBinding');
  assert.throws(() => f.service.create(input, human), { code: 'ROLL_RECORD_INVALID' });
  assert.deepEqual(f.store.list('tradeIntent'), orders);
  assert.deepEqual(f.store.list('ledgerAccountBinding'), bindings);
  assert.equal(f.store.list('wheelRoll').length, 0);
});
