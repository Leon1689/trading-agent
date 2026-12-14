import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
import { reviewedOptionOpen } from '../../domain/src/ledger-option-open.ts';
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'option-open-'));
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
      shares: 300,
      nominalCost: '15000',
      openingNetPremium: '400',
      asOf: '2026-12-08',
      openingCoverage: {
        throughDate: '2026-12-07',
        scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
        sourceRef: 'explicit synthetic cutoff',
      },
    },
  });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'old',
      symbol: 'TEST',
      strategy: 'CC',
      status: 'open',
      contracts: 3,
      openPremium: '300.01',
      buybackCost: '0',
      fees: '3.01',
      date: '2026-12-08',
      note: 'original raw source',
    },
  });
  const input = {
    revision: 2,
    bindingRevision: 1,
    symbol: 'TEST',
    strategy: 'CC',
    source: {
      kind: 'HUMAN_RECONCILED',
      accountId: 'DU1',
      eventId: 'synthetic-open-1',
      sourceRef: 'explicit synthetic completed opening 原文',
    },
    asOf: '2026-12-09',
    contracts: 2,
    grossCents: 12345,
    feesCents: 201,
    contractRef: 'TEST call 2026-12-18 55 source 原文',
    relatedTradeId: 'old',
    note: 'new raw note',
  };
  const save = (p) =>
    ledger.saveOptionOpen({
      ...p.input,
      digest: p.digest,
      humanReviewed: true,
      actualOpeningConfirmed: true,
    });
  return { ledger, path, input, save };
}
test('actual opening records independent cash and provenance while a related old leg remains open', (t) => {
  const f = fixture(t);
  const before = f.ledger.read();
  const p = f.ledger.previewOptionOpen(f.input);
  assert.equal(p.cash.netOptionCashCents, 12144);
  assert.equal(p.before.netOptionCashCents, 69700);
  assert.equal(p.after.netOptionCashCents, 81844);
  assert.deepEqual(f.ledger.read(), before);
  const result = f.save(p);
  assert.equal(result.revision, 3);
  const after = f.ledger.read();
  assert.deepEqual(after.positions, before.positions);
  assert.deepEqual(after.trades[0], before.trades[0]);
  assert.equal(after.trades[1].status, 'open');
  assert.equal(after.trades[1].buybackCents, 0);
  assert.deepEqual(after.trades[1].openEvidence.source, f.input.source);
  assert.equal(after.trades[1].openEvidence.relatedTradeId, 'old');
  const event = f.ledger.readEvents({ after: 2 })[0].payload.optionOpen;
  assert.equal(event.tradeId, result.tradeId);
  assert.equal(event.netOptionCashCents, 12144);
  assert.equal(event.relatedTradeId, 'old');
  const reopened = new Ledger(f.path);
  try {
    assert.deepEqual(reopened.read(), after);
  } finally {
    reopened.close();
  }
});
test('explicit zero and fee-dominated CSP income are exact and do not borrow existing CC identity', (t) => {
  const f = fixture(t);
  for (const [gross, fees, net] of [
    [0, 0, 0],
    [0, 101, -101],
    [90000000000001, 90000000000000, 1],
  ]) {
    const input = {
      ...f.input,
      strategy: 'CSP',
      relatedTradeId: null,
      grossCents: gross,
      feesCents: fees,
    };
    const result = reviewedOptionOpen(f.ledger.read(), input, 'new-csp');
    assert.equal(result.cash.netOptionCashCents, net);
    assert.equal(result.after.netOptionCashCents, 69700 + net);
    assert.equal(result.state.trades[1].strategy, 'CSP');
  }
  assert.throws(() => f.ledger.previewOptionOpen({ ...f.input, strategy: 'CSP' }), /关联/);
});
test('opening rejects unknown coverage, overlap, future dates, bad identity and missing facts without writes', (t) => {
  const f = fixture(t);
  const before = f.ledger.read();
  const events = f.ledger.readEvents();
  for (const patch of [
    { contracts: 0 },
    { contracts: 1.2 },
    { grossCents: null },
    { feesCents: undefined },
    { feesCents: -1 },
    { asOf: '2026-12-07' },
    { asOf: '2099-01-01' },
    { contractRef: ' ' },
    { relatedTradeId: 'missing' },
    { strategy: 'OTHER' },
    { symbol: 'OTHER' },
    { unknown: true },
  ])
    assert.throws(() => f.ledger.previewOptionOpen({ ...f.input, ...patch }));
  const unknown = structuredClone(before);
  delete unknown.positions.TEST.openingCoverage;
  assert.throws(() => reviewedOptionOpen(unknown, f.input, 'new'), /期初/);
  const conflict = structuredClone(before);
  conflict.trades[0].openEvidence = {
    source: { ...f.input.source, accountId: 'DU2', eventId: 'other' },
    asOf: '2026-12-08',
    contracts: 3,
    grossCents: 30001,
    feesCents: 301,
    contractRef: 'old',
    relatedTradeId: null,
  };
  assert.throws(() => reviewedOptionOpen(conflict, f.input, 'new'), /另一账户/);
  assert.deepEqual(f.ledger.read(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
});
test('tampering, stale previews, missing confirmation and forged model proposals cannot post an opening', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewOptionOpen(f.input);
  const before = f.ledger.read();
  for (const patch of [
    { grossCents: 12346 },
    { digest: 'a'.repeat(64) },
    { humanReviewed: false },
    { actualOpeningConfirmed: false },
    { revision: 1 },
  ])
    assert.throws(() =>
      f.ledger.saveOptionOpen({
        ...p.input,
        digest: p.digest,
        humanReviewed: true,
        actualOpeningConfirmed: true,
        ...patch,
      }),
    );
  assert.throws(() =>
    f.ledger.change({
      action: 'propose',
      revision: 2,
      data: { action: 'applyOptionOpen', requestId: 'forged', data: f.input },
    }),
  );
  assert.deepEqual(f.ledger.read(), before);
  f.save(p);
  assert.throws(() => f.save(p));
  assert.equal(f.ledger.read().revision, 3);
});
test('opening source deduplication survives undo and prevents reuse as a buyback', (t) => {
  const f = fixture(t);
  f.save(f.ledger.previewOptionOpen(f.input));
  const close = {
    revision: 3,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: 'old',
    source: f.input.source,
    asOf: '2026-12-10',
    contracts: 1,
    openingGrossCents: 10000,
    openingFeesCents: 100,
    buybackCents: 4001,
    closingFeesCents: 101,
  };
  assert.throws(() => f.ledger.previewOptionClose(close), /已.*记录/);
  f.ledger.change({ action: 'undo', revision: 3 });
  assert.throws(() => f.ledger.previewOptionOpen({ ...f.input, revision: 4 }), /不可变历史/);
  assert.throws(() => f.ledger.previewOptionClose({ ...close, revision: 4 }), /不可变历史/);
});
test('opening outbox failure rolls back cash, new record, source and history', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewOptionOpen(f.input);
  const before = f.ledger.view();
  const events = f.ledger.readEvents();
  f.ledger.db.exec(
    "CREATE TRIGGER reject_open BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT,'synthetic open failure'); END",
  );
  assert.throws(() => f.save(p), /synthetic open failure/);
  assert.deepEqual(f.ledger.view(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
  f.ledger.db.exec('DROP TRIGGER reject_open');
  assert.equal(f.save(p).revision, 3);
});
test('opening evidence survives partial buyback and v2 import; old saveTrade cannot forge or erase it', (t) => {
  const f = fixture(t);
  const result = f.save(f.ledger.previewOptionOpen(f.input));
  const close = {
    revision: 3,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: result.tradeId,
    source: { ...f.input.source, eventId: 'synthetic-close-2' },
    asOf: '2026-12-10',
    contracts: 1,
    openingGrossCents: 6000,
    openingFeesCents: 100,
    buybackCents: 3000,
    closingFeesCents: 100,
  };
  assert.throws(
    () => f.ledger.previewOptionClose({ ...close, source: { ...close.source, accountId: 'DU2' } }),
    /另一账户/,
  );
  const p = f.ledger.previewOptionClose(close);
  f.ledger.saveOptionClose({
    ...p.input,
    digest: p.digest,
    humanReviewed: true,
    actualBuybackConfirmed: true,
  });
  const original = f.ledger.read();
  assert.equal(original.trades[1].contracts, 1);
  assert.equal(original.trades[1].openEvidence.contracts, 2);
  assert.equal(original.trades[2].openEvidence, undefined);
  assert.equal(original.trades[2].closeEvidence.sourceTradeId, result.tradeId);
  const target = new Ledger(join(f.path + '-import.sqlite'));
  t.after(() => target.close());
  target.change({ action: 'import', revision: 0, data: original });
  assert.deepEqual(target.read().trades, original.trades);
  assert.throws(() => target.previewOptionOpen({ ...f.input, revision: 1 }), /已.*记录/);
  const row = original.trades[1];
  for (const data of [
    { ...row, id: 'forged', openPremium: '63.45', buybackCost: '0', fees: '1.01' },
    { ...row, openPremium: '63.46', buybackCost: '0', fees: '1.01' },
  ])
    assert.throws(
      () => target.change({ action: 'saveTrade', revision: 1, data }),
      /专用预览|人工更正/,
    );
  const context = target.optionOpenContext({ symbol: 'TEST', limit: 1, offset: 1 });
  assert.equal(context.total, 3);
  assert.equal(context.nextOffset, 2);
  assert.deepEqual(context.trades[0].openEvidence, row.openEvidence);
});
