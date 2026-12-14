import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
import { reviewedOptionClose } from '../../domain/src/ledger-option-close.ts';
import {
  LedgerOptionClosePreviewSchema,
  LedgerOptionCloseResultSchema,
} from '../../contracts/src/ledger-option-close.ts';
function fixture(t, strategy = 'CC') {
  const home = mkdtempSync(join(tmpdir(), 'option-close-'));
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
    },
  });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'original',
      symbol: 'TEST',
      strategy,
      status: 'open',
      contracts: 3,
      openPremium: '300.01',
      buybackCost: '0',
      fees: '3.01',
      date: '2026-12-08',
      note: 'original source 原文',
    },
  });
  const input = {
    revision: 2,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: 'original',
    source: {
      kind: 'HUMAN_RECONCILED',
      accountId: 'DU1',
      eventId: 'synthetic-close-1',
      sourceRef: 'explicit synthetic completed buyback source',
    },
    asOf: '2026-12-09',
    contracts: 1,
    openingGrossCents: 10000,
    openingFeesCents: 100,
    buybackCents: 4001,
    closingFeesCents: 101,
  };
  const save = (preview) =>
    ledger.saveOptionClose({
      ...preview.input,
      digest: preview.digest,
      humanReviewed: true,
      actualBuybackConfirmed: true,
    });
  return { ledger, path, input, save };
}
test('partial buyback preserves N/Q and old opening cash exactly, debits only actual new costs, and persists two linked lots', (t) => {
  const f = fixture(t);
  const before = f.ledger.read();
  const original = structuredClone(before);
  original.trades[0].legacyMetadata = { keep: 'raw' };
  const direct = reviewedOptionClose(original, f.input, 'new-closed');
  assert.deepEqual(direct.state.trades[0].legacyMetadata, { keep: 'raw' });
  assert.equal(direct.state.trades[1].legacyMetadata, undefined);
  const preview = f.ledger.previewOptionClose(f.input);
  LedgerOptionClosePreviewSchema.parse(preview);
  assert.deepEqual(f.ledger.read(), before);
  assert.equal(preview.remainingContracts, 2);
  assert.equal(preview.before.netOptionCashCents, 69700);
  assert.equal(preview.after.netOptionCashCents, 65598);
  assert.equal(preview.cash.netOptionCashCents, -4102);
  assert.equal(preview.after.nominalCostCents, 1500000);
  assert.equal(preview.after.shares, 300);
  const result = f.save(preview);
  LedgerOptionCloseResultSchema.parse(result);
  assert.equal(result.revision, 3);
  const state = f.ledger.read();
  const [remaining, closed] = state.trades;
  assert.equal(remaining.id, 'original');
  assert.equal(remaining.contracts, 2);
  assert.equal(remaining.grossCents, 20001);
  assert.equal(remaining.feesCents, 201);
  assert.equal(remaining.status, 'open');
  assert.equal(closed.contracts, 1);
  assert.equal(closed.buybackCents, 4001);
  assert.equal(closed.feesCents, 201);
  assert.equal(closed.status, 'closed');
  assert.equal(closed.date, '2026-12-08');
  assert.equal(closed.closeEvidence.asOf, '2026-12-09');
  assert.equal(closed.closeEvidence.sourceTradeId, 'original');
  assert.deepEqual(closed.closeEvidence.source, f.input.source);
  assert.deepEqual(state.positions, before.positions);
  assert.equal(remaining.grossCents + closed.grossCents, 30001);
  assert.equal(remaining.feesCents + closed.feesCents, 402);
  const event = f.ledger.readEvents({ after: 2 })[0];
  assert.equal(event.payload.optionClose.closedTradeId, closed.id);
  assert.equal(event.payload.optionClose.netOptionCashCents, -4102);
  assert.equal(event.payload.optionClose.previewDigest, preview.digest);
  const reopened = new Ledger(f.path);
  try {
    assert.deepEqual(reopened.read(), state);
    assert.equal(reopened.optionCloseContext({ symbol: 'TEST' }).trades[1].eligible, false);
  } finally {
    reopened.close();
  }
});
test('full buyback retains the original record ID and repeated partial then full closure never double-counts opening cash', (t) => {
  const f = fixture(t, 'CSP');
  f.save(f.ledger.previewOptionClose(f.input));
  const next = {
    ...f.input,
    revision: 3,
    source: { ...f.input.source, eventId: 'synthetic-close-2' },
    contracts: 2,
    openingGrossCents: 20001,
    openingFeesCents: 201,
    buybackCents: 5000,
    closingFeesCents: 200,
  };
  const preview = f.ledger.previewOptionClose(next);
  assert.equal(preview.closedTradeId, 'original');
  assert.equal(preview.remainingContracts, 0);
  assert.equal(preview.cash.netOptionCashCents, -5200);
  f.save(preview);
  const state = f.ledger.read();
  assert.equal(state.trades.length, 2);
  assert(state.trades.every((row) => row.status === 'closed'));
  assert.equal(
    state.trades.reduce((sum, row) => sum + row.contracts, 0),
    3,
  );
  assert.equal(f.ledger.view().rows[0].netPremium, 603.98);
});
test('missing or fractional inputs, over-allocation, future dates and full-close allocation mismatch fail without writes', (t) => {
  const f = fixture(t);
  const before = f.ledger.read();
  const events = f.ledger.readEvents();
  for (const patch of [
    { contracts: 0 },
    { contracts: 0.5 },
    { contracts: 4 },
    { buybackCents: null },
    { closingFeesCents: undefined },
    { openingGrossCents: 30002 },
    { openingFeesCents: 302 },
    { contracts: 3 },
    { asOf: '2026-12-07' },
    { asOf: '2099-01-01' },
    { symbol: 'OTHER' },
    { source: { ...f.input.source, eventId: '' } },
    { unexpected: true },
  ])
    assert.throws(() => f.ledger.previewOptionClose({ ...f.input, ...patch }));
  assert.deepEqual(f.ledger.read(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
});
test('stale or tampered previews, unconfirmed facts and forged proposal actions cannot commit', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewOptionClose(f.input);
  const before = f.ledger.read();
  for (const patch of [
    { buybackCents: 4002 },
    { digest: 'a'.repeat(64) },
    { humanReviewed: false },
    { actualBuybackConfirmed: false },
    { revision: 1 },
  ])
    assert.throws(() =>
      f.ledger.saveOptionClose({
        ...preview.input,
        digest: preview.digest,
        humanReviewed: true,
        actualBuybackConfirmed: true,
        ...patch,
      }),
    );
  assert.throws(() =>
    f.ledger.change({
      action: 'propose',
      revision: 2,
      data: { action: 'applyOptionClose', requestId: 'forged', data: f.input },
    }),
  );
  assert.deepEqual(f.ledger.read(), before);
  f.save(preview);
  assert.throws(() => f.save(preview));
  assert.equal(f.ledger.read().revision, 3);
});
test('stable source deduplication survives undo and cannot be reassigned to another remaining lot', (t) => {
  const f = fixture(t);
  f.save(f.ledger.previewOptionClose(f.input));
  assert.throws(() => f.ledger.previewOptionClose({ ...f.input, revision: 3 }), /已.*记录/);
  f.ledger.change({ action: 'undo', revision: 3 });
  assert.equal(f.ledger.read().trades.length, 1);
  assert.throws(() => f.ledger.previewOptionClose({ ...f.input, revision: 4 }), /不可变历史/);
  assert.equal(f.ledger.read().revision, 4);
});
test('event append failure rolls back both lots, cash, history and source allocation', (t) => {
  const f = fixture(t);
  const preview = f.ledger.previewOptionClose(f.input);
  const before = f.ledger.read();
  const events = f.ledger.readEvents();
  const history = f.ledger.view().history;
  f.ledger.db.exec(
    "CREATE TRIGGER reject_option_close BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT, 'synthetic append failure'); END",
  );
  assert.throws(() => f.save(preview), /synthetic append failure/);
  assert.deepEqual(f.ledger.read(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
  assert.deepEqual(f.ledger.view().history, history);
  f.ledger.db.exec('DROP TRIGGER reject_option_close');
  assert.equal(f.save(preview).revision, 3);
});
test('explicit zero new costs remain valid, while registered close evidence cannot be erased through legacy saveTrade', (t) => {
  const f = fixture(t);
  const p = f.ledger.previewOptionClose({ ...f.input, buybackCents: 0, closingFeesCents: 0 });
  assert.equal(p.cash.netOptionCashCents, 0);
  assert.equal(p.before.netOptionCashCents, p.after.netOptionCashCents);
  f.save(p);
  const closed = f.ledger.read().trades[1];
  assert.throws(
    () =>
      f.ledger.change({
        action: 'saveTrade',
        revision: 3,
        data: {
          id: closed.id,
          symbol: 'TEST',
          strategy: 'CC',
          status: 'open',
          contracts: 1,
          openPremium: 100,
          buybackCost: 0,
          fees: 1,
          date: '2026-12-08',
        },
      }),
    /人工更正/,
  );
  const context = f.ledger.optionCloseContext({ symbol: 'TEST', limit: 1 });
  assert.equal(context.total, 2);
  assert.equal(context.nextOffset, 1);
  assert.equal(context.trades[0].eligible, true);
  assert.equal(
    f.ledger.optionCloseContext({ symbol: 'TEST', offset: 1 }).trades[0].closeEvidence.source
      .eventId,
    'synthetic-close-1',
  );
});

test('exported partial close evidence round-trips through explicit v2 import and cannot be forged through saveTrade', (t) => {
  const f = fixture(t);
  f.save(f.ledger.previewOptionClose(f.input));
  const original = f.ledger.read();
  const target = new Ledger(join(f.path + '-import.sqlite'));
  t.after(() => target.close());
  target.change({ action: 'import', revision: 0, data: original });
  assert.deepEqual(target.read().trades, original.trades);
  assert.deepEqual(target.read().positions, original.positions);
  assert.throws(() => target.previewOptionClose({ ...f.input, revision: 1 }), /已.*记录/);
  const closed = original.trades[1];
  assert.throws(
    () =>
      target.change({
        action: 'saveTrade',
        revision: 1,
        data: {
          ...closed,
          id: 'forged-source',
          openPremium: '100',
          buybackCost: '40.01',
          fees: '2.01',
        },
      }),
    /专用预览/,
  );
  assert.equal(target.read().revision, 1);
});
