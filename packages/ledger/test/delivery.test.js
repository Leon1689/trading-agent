import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger, previewAssignment } from '../ledger.js';
function fixture(t, strategy = 'CC', shares = 200) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-delivery-'));
  const path = join(home, 'ledger.sqlite');
  const ledger = new Ledger(path);
  t.after(() => {
    ledger.close();
    rmSync(home, { recursive: true, force: true });
  });
  ledger.change({
    action: 'savePosition',
    revision: 0,
    data: {
      symbol: 'TEST',
      shares,
      nominalCost: shares ? 11000 : 0,
      openingNetPremium: 400,
      asOf: '2026-12-08',
    },
  });
  const trade = {
    id: 'delivery-trade',
    symbol: 'TEST',
    strategy,
    status: 'open',
    contracts: 1,
    openPremium: 110,
    buybackCost: 0,
    fees: 10,
    date: '2026-12-08',
  };
  ledger.change({ action: 'saveTrade', revision: 1, data: trade });
  const input = {
    revision: 2,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: trade.id,
    source: {
      kind: 'HUMAN_RECONCILED',
      accountId: 'DU1',
      eventId: 'synthetic-delivery-1',
      sourceRef: 'Explicit synthetic completed delivery statement',
    },
    asOf: '2026-12-09',
    strikeCents: 5400,
    stockFeesCents: 0,
    assignedNominalCostCents: strategy === 'CC' ? 550000 : null,
    multiplier: 100,
    standardDeliverableVerified: true,
  };
  const save = (preview) =>
    ledger.saveDelivery({
      ...preview.input,
      digest: preview.digest,
      humanReviewed: true,
      actualDeliveryConfirmed: true,
    });
  return { ledger, path, input, trade, save };
}
test('reviewed partial CC delivery preserves P, transfers only loss, shows stock cash and commits immutable evidence', (t) => {
  const f = fixture(t);
  const original = f.ledger.read();
  const preview = f.ledger.previewDelivery(f.input);
  assert.deepEqual(f.ledger.read(), original);
  assert.equal(preview.before.nominalCostCents, 1100000);
  assert.equal(preview.before.netOptionCashCents, 50000);
  assert.equal(preview.after.nominalCostCents, 560000);
  assert.equal(preview.after.shares, 100);
  assert.equal(preview.after.netOptionCashCents, 50000);
  assert.equal(preview.after.personalCostPerShare, 51);
  assert.equal(preview.cash.netStockCashCents, 540000);
  assert.equal(preview.cash.brokerBalanceChanged, false);
  const result = f.save(preview);
  assert.equal(result.revision, 3);
  assert.deepEqual(f.ledger.read().trades[0].assignment.deliveryEvidence, f.input.source);
  const event = f.ledger.readEvents({ after: 2 }).at(-1);
  assert.equal(event.payload.delivery.netStockCashCents, 540000);
  assert.equal(event.payload.delivery.previewDigest, preview.digest);
  assert.throws(() => f.save(preview), /已更新/);
  const reopened = new Ledger(f.path);
  try {
    assert.equal(reopened.view().rows[0].actualPerShare, 51);
    assert.deepEqual(reopened.read().trades[0].assignment.deliveryEvidence, f.input.source);
  } finally {
    reopened.close();
  }
});
test('stock fees remain outside CC loss max, profits are not transferred and full liquidation keeps P without C', (t) => {
  const f = fixture(t);
  const withFee = f.ledger.previewDelivery({ ...f.input, stockFeesCents: 5000 });
  assert.equal(withFee.after.nominalCostCents, 565000);
  assert.equal(withFee.after.personalCostPerShare, 51.5);
  assert.equal(withFee.cash.netStockCashCents, 535000);
  const profit = f.ledger.previewDelivery({ ...f.input, strikeCents: 6000, stockFeesCents: 5000 });
  assert.equal(profit.transferredLossCents, 0);
  assert.equal(profit.after.nominalCostCents, 555000);
  const all = f.ledger.previewDelivery({
    ...f.input,
    multiplier: 200,
    assignedNominalCostCents: 1100000,
    stockFeesCents: 5000,
  });
  assert.equal(all.after.shares, 0);
  assert.equal(all.after.nominalCostCents, 0);
  assert.equal(all.after.personalCostPerShare, null);
  assert.equal(all.after.netOptionCashCents, 50000);
  assert.equal(all.cash.netStockCashCents, 1075000);
});
test('CSP reviewed delivery increases N and Q once and shows an equal stock cash debit including fees', (t) => {
  const f = fixture(t, 'CSP');
  const p = f.ledger.previewDelivery({ ...f.input, strikeCents: 4000, stockFeesCents: 5000 });
  assert.equal(p.after.nominalCostCents - p.before.nominalCostCents, 405000);
  assert.equal(p.cash.netStockCashCents, -405000);
  assert.equal(p.after.shares, 300);
  assert.equal(p.after.netOptionCashCents, p.before.netOptionCashCents);
  assert.throws(
    () =>
      f.ledger.saveDelivery({
        ...p.input,
        digest: p.digest,
        humanReviewed: true,
        actualDeliveryConfirmed: false,
      }),
    /确已完成/,
  );
  assert.equal(f.ledger.read().positions.TEST.shares, 200);
  f.save(p);
  assert.equal(f.ledger.view().rows[0].actualPerShare, 48.5);
});
test('changed bytes, changed inputs, future and out-of-order dates, unknown deliverables and duplicate/cross-account events are rejected', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewDelivery(f.input);
  const original = f.ledger.db.prepare('SELECT body FROM ledger WHERE id=1').get().body;
  f.ledger.db
    .prepare(
      "UPDATE ledger SET body=json_set(body,'$.positions.TEST.note','changed without revision') WHERE id=1",
    )
    .run();
  assert.throws(() => f.save(p), /已变化/);
  f.ledger.db.prepare('UPDATE ledger SET body=? WHERE id=1').run(original);
  assert.throws(() => f.save({ ...p, input: { ...p.input, stockFeesCents: 1 } }), /已变化/);
  for (const patch of [
    { asOf: '2099-01-01' },
    { asOf: '2026-12-07' },
    { standardDeliverableVerified: false },
    { assignedNominalCostCents: null },
  ])
    assert.throws(() => f.ledger.previewDelivery({ ...f.input, ...patch }));
  f.save(p);
  f.ledger.change({ action: 'saveTrade', revision: 3, data: { ...f.trade, id: 'second' } });
  const next = { ...f.input, revision: 4, tradeId: 'second' };
  assert.throws(() => f.ledger.previewDelivery(next), /来源事件.*记录/);
  assert.throws(
    () =>
      f.ledger.previewDelivery({
        ...next,
        source: { ...next.source, accountId: 'DU2', eventId: 'different' },
      }),
    /另一账户/,
  );
  assert.equal(f.ledger.read().revision, 4);
});
test('delivery evidence survives exact export/import and a failed ledger commit rolls back position, trade and event together', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewDelivery(f.input);
  const before = f.ledger.read();
  const commit = f.ledger.repository.commit.bind(f.ledger.repository);
  f.ledger.repository.commit = (...args) => {
    commit(...args);
    throw new Error('synthetic commit failure');
  };
  assert.throws(() => f.save(p), /commit failure/);
  assert.deepEqual(f.ledger.read(), before);
  assert.equal(f.ledger.readEvents({}).length, 2);
  f.ledger.repository.commit = commit;
  f.save(p);
  const other = new Ledger(f.path + '.import');
  try {
    other.change({ action: 'import', revision: 0, data: f.ledger.read() });
    assert.deepEqual(other.read().trades[0].assignment.deliveryEvidence, f.input.source);
    assert.equal(other.view().rows[0].actualPerShare, 51);
  } finally {
    other.close();
  }
});
test('stock quantities retain exact microshares and refuse overflow or floating point loss in assignment', (t) => {
  const f = fixture(t, 'CSP');
  const state = f.ledger.read();
  state.positions.TEST.shares = 0.000001;
  assert.equal(
    previewAssignment(state, {
      tradeId: f.trade.id,
      strike: 1,
      stockFees: 0,
      multiplier: 100,
      asOf: '2026-12-09',
    }).record.afterShares,
    100.000001,
  );
  state.positions.TEST.shares = 1e12;
  assert.throws(
    () =>
      previewAssignment(state, {
        tradeId: f.trade.id,
        strike: 0,
        stockFees: 0,
        multiplier: 100,
        asOf: '2026-12-09',
      }),
    /股数超出/,
  );
});

test('actual delivery source stays consumed after undo and restart, with no second delivery event', (t) => {
  const f = fixture(t);
  f.save(f.ledger.previewDelivery(f.input));
  f.ledger.change({ action: 'undo', revision: 3 });
  const original = f.ledger.read();
  const events = f.ledger.readEvents();
  const reopened = new Ledger(f.path);
  try {
    assert.throws(() => reopened.previewDelivery({ ...f.input, revision: 4 }), /不可变历史/);
    assert.deepEqual(reopened.read(), original);
    assert.deepEqual(reopened.readEvents(), events);
    assert.equal(events.filter((e) => e.payload.delivery).length, 1);
  } finally {
    reopened.close();
  }
});
function actualOpening(f) {
  f.ledger.change({
    action: 'savePosition',
    revision: 2,
    data: {
      symbol: 'TEST',
      shares: 200,
      nominalCost: 11000,
      openingNetPremium: 400,
      asOf: '2026-12-08',
      openingCoverage: {
        throughDate: '2026-12-07',
        scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
        sourceRef: 'synthetic source cutoff',
      },
    },
  });
  const input = {
    revision: 3,
    bindingRevision: 1,
    symbol: 'TEST',
    strategy: 'CC',
    source: { ...f.input.source, eventId: 'synthetic-opening' },
    asOf: '2026-12-09',
    contracts: 1,
    grossCents: 10000,
    feesCents: 100,
    contractRef: 'synthetic CALL identifier',
    relatedTradeId: f.input.tradeId,
    note: 'raw source',
  };
  const p = f.ledger.previewOptionOpen(input);
  return f.ledger.saveOptionOpen({
    ...p.input,
    digest: p.digest,
    humanReviewed: true,
    actualOpeningConfirmed: true,
  });
}
test('opening and buyback sources cannot be reused as delivery, including an undone buyback', (t) => {
  const f = fixture(t);
  const opened = actualOpening(f);
  assert.throws(
    () =>
      f.ledger.previewDelivery({
        ...f.input,
        revision: 4,
        source: { ...f.input.source, eventId: 'synthetic-opening' },
      }),
    /已.*记录/,
  );
  const input = {
    revision: 4,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: opened.tradeId,
    source: { ...f.input.source, eventId: 'synthetic-buyback' },
    asOf: '2026-12-09',
    contracts: 1,
    openingGrossCents: 10000,
    openingFeesCents: 100,
    buybackCents: 5000,
    closingFeesCents: 0,
  };
  const p = f.ledger.previewOptionClose(input);
  f.ledger.saveOptionClose({
    ...p.input,
    digest: p.digest,
    humanReviewed: true,
    actualBuybackConfirmed: true,
  });
  assert.throws(
    () => f.ledger.previewDelivery({ ...f.input, revision: 5, source: input.source }),
    /已.*记录/,
  );
  f.ledger.change({ action: 'undo', revision: 5 });
  assert.throws(
    () => f.ledger.previewDelivery({ ...f.input, revision: 6, source: input.source }),
    /不可变历史/,
  );
  assert.equal(f.ledger.read().revision, 6);
});
test('imported opening evidence blocks source reuse and foreign-account delivery while a distinct local source remains valid', (t) => {
  const f = fixture(t);
  actualOpening(f);
  const target = new Ledger(join(f.path + '-import.sqlite'));
  t.after(() => target.close());
  target.change({ action: 'import', revision: 0, data: f.ledger.read() });
  const before = target.read();
  const events = target.readEvents();
  assert.throws(
    () =>
      target.previewDelivery({
        ...f.input,
        revision: 1,
        source: { ...f.input.source, eventId: 'synthetic-opening' },
      }),
    /已.*记录/,
  );
  assert.throws(
    () =>
      target.previewDelivery({
        ...f.input,
        revision: 1,
        source: { ...f.input.source, accountId: 'DU2', eventId: 'distinct' },
      }),
    /另一账户/,
  );
  const p = target.previewDelivery({
    ...f.input,
    revision: 1,
    source: { ...f.input.source, eventId: 'distinct' },
  });
  assert.equal(p.cash.netStockCashCents, 540000);
  assert.equal(p.after.shares, 100);
  assert.equal(p.after.netOptionCashCents, 59900);
  assert.deepEqual(target.read(), before);
  assert.deepEqual(target.readEvents(), events);
});
test('delivery refuses a non-advancing or incomplete bounded source history rather than treating it as no duplicate', (t) => {
  const f = fixture(t);
  const before = f.ledger.read();
  const original = f.ledger.repository.readEvents.bind(f.ledger.repository);
  const template = original({ after: 0, limit: 1 })[0];
  try {
    f.ledger.repository.readEvents = ({ after }) =>
      Array.from({ length: 500 }, () => ({ ...template, revision: after }));
    assert.throws(() => f.ledger.previewDelivery(f.input), /游标.*无效/);
    f.ledger.repository.readEvents = ({ after }) =>
      Array.from({ length: 500 }, (_, i) => {
        const revision = after + i + 1;
        return {
          ...template,
          revision,
          eventId: `${template.sourceId}:${revision}`,
          payload: { ...template.payload, revision },
        };
      });
    assert.throws(() => f.ledger.previewDelivery(f.input), /超过核对上限/);
    assert.deepEqual(f.ledger.read(), before);
  } finally {
    f.ledger.repository.readEvents = original;
  }
});
