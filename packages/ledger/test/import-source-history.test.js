import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../ledger.js';
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-import-source-'));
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
      shares: 200,
      nominalCost: '11000',
      openingNetPremium: '500',
      asOf: '2026-12-08',
      openingCoverage: {
        throughDate: '2026-12-07',
        scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
        sourceRef: 'synthetic cutoff',
      },
    },
  });
  ledger.change({
    action: 'saveTrade',
    revision: 1,
    data: {
      id: 'original',
      symbol: 'TEST',
      strategy: 'CC',
      status: 'open',
      contracts: 1,
      openPremium: '200',
      buybackCost: '0',
      fees: '1',
      date: '2026-12-08',
      note: 'original raw note',
    },
  });
  const source = {
    kind: 'HUMAN_RECONCILED',
    accountId: 'DU1',
    eventId: 'imported-event',
    sourceRef: 'synthetic imported opening 原文',
  };
  const open = {
    revision: 2,
    bindingRevision: 1,
    symbol: 'TEST',
    strategy: 'CC',
    source,
    asOf: '2026-12-09',
    contracts: 1,
    grossCents: 12300,
    feesCents: 100,
    contractRef: 'TEST synthetic CALL',
    relatedTradeId: null,
    note: 'raw note',
  };
  const row = {
    id: 'imported',
    symbol: 'TEST',
    strategy: 'CC',
    status: 'open',
    contracts: 1,
    grossCents: 12300,
    buybackCents: 0,
    feesCents: 100,
    date: '2026-12-09',
    note: 'raw note',
    openEvidence: {
      source,
      asOf: open.asOf,
      contracts: 1,
      grossCents: 12300,
      feesCents: 100,
      contractRef: open.contractRef,
      relatedTradeId: null,
    },
  };
  const data = { version: 2, positions: {}, trades: [row] };
  const change = (action, rest = {}) =>
    ledger.change({ action, revision: ledger.read().revision, ...rest });
  const delivery = {
    revision: 2,
    bindingRevision: 1,
    symbol: 'TEST',
    tradeId: 'original',
    source,
    asOf: '2026-12-10',
    strikeCents: 5000,
    stockFeesCents: 100,
    assignedNominalCostCents: 550000,
    multiplier: 100,
    standardDeliverableVerified: true,
  };
  return { ledger, path, open, row, data, change, delivery };
}
function unchanged(ledger, action, pattern = /来源.*(记录|重复)/) {
  const before = ledger.read();
  const events = ledger.readEvents({ limit: 500 });
  assert.throws(action, pattern);
  assert.deepEqual(ledger.read(), before);
  assert.deepEqual(ledger.readEvents({ limit: 500 }), events);
}
test('import then undo retains opening source across restart and all three actual receipt entry points', (t) => {
  const f = fixture(t);
  f.change('import', { data: f.data });
  f.change('undo');
  const reopened = new Ledger(f.path);
  t.after(() => reopened.close());
  const revision = reopened.read().revision;
  unchanged(reopened, () => reopened.previewOptionOpen({ ...f.open, revision }));
  unchanged(reopened, () => reopened.previewDelivery({ ...f.delivery, revision }));
  unchanged(reopened, () =>
    reopened.previewOptionClose({
      revision,
      bindingRevision: 1,
      symbol: 'TEST',
      tradeId: 'original',
      source: f.open.source,
      asOf: '2026-12-10',
      contracts: 1,
      openingGrossCents: 20000,
      openingFeesCents: 100,
      buybackCents: 4000,
      closingFeesCents: 100,
    }),
  );
  const valid = reopened.previewOptionOpen({
    ...f.open,
    revision,
    source: { ...f.open.source, eventId: 'distinct' },
  });
  assert.equal(valid.cash.netOptionCashCents, 12200);
  assert.equal(valid.after.netOptionCashCents, 82100);
  assert.equal(reopened.readEvents().filter((e) => e.payload.action === 'import').length, 1);
});
test('identical receipt reimport is a no-op; rename, deletion and undo cannot register the source again', (t) => {
  const f = fixture(t);
  f.change('import', { data: f.data });
  const before = f.ledger.read();
  const events = f.ledger.readEvents();
  f.change('import', { data: f.data });
  assert.deepEqual(f.ledger.read(), before);
  assert.deepEqual(f.ledger.readEvents(), events);
  unchanged(f.ledger, () =>
    f.change('import', { data: { ...f.data, trades: [{ ...f.row, id: 'renamed' }] } }),
  );
  f.change('removeTrade', { id: 'imported' });
  unchanged(f.ledger, () => f.change('import', { data: f.data }));
  unchanged(f.ledger, () => f.ledger.previewOptionOpen({ ...f.open, revision: 4 }));
});
test('duplicate sources within a batch and conflicting account facts roll back all imported rows', (t) => {
  const f = fixture(t);
  unchanged(f.ledger, () =>
    f.change('import', { data: { ...f.data, trades: [f.row, { ...f.row, id: 'second' }] } }),
  );
  const other = structuredClone(f.row);
  other.id = 'foreign';
  other.openEvidence.source.accountId = 'DU2';
  unchanged(
    f.ledger,
    () => f.change('import', { data: { ...f.data, trades: [f.row, other] } }),
    /账户/,
  );
  assert.equal(f.ledger.read().revision, 2);
});
test('imported close and delivery evidence also survive undo without rewriting the source history', (t) => {
  for (const kind of ['close', 'delivery']) {
    const f = fixture(t);
    let preview;
    if (kind === 'close') {
      preview = f.ledger.previewOptionClose({
        revision: 2,
        bindingRevision: 1,
        symbol: 'TEST',
        tradeId: 'original',
        source: f.open.source,
        asOf: '2026-12-10',
        contracts: 1,
        openingGrossCents: 20000,
        openingFeesCents: 100,
        buybackCents: 4000,
        closingFeesCents: 100,
      });
      f.ledger.saveOptionClose({
        ...preview.input,
        digest: preview.digest,
        humanReviewed: true,
        actualBuybackConfirmed: true,
      });
    } else {
      preview = f.ledger.previewDelivery(f.delivery);
      f.ledger.saveDelivery({
        ...preview.input,
        digest: preview.digest,
        humanReviewed: true,
        actualDeliveryConfirmed: true,
      });
    }
    const target = new Ledger(f.path + '-import');
    t.after(() => target.close());
    target.change({ action: 'import', revision: 0, data: f.ledger.read() });
    const importEvent = target.readEvents()[0];
    target.change({ action: 'undo', revision: 1 });
    target.change({
      action: 'savePosition',
      revision: 2,
      data: {
        symbol: 'TEST',
        shares: 200,
        nominalCost: '11000',
        openingNetPremium: '500',
        asOf: '2026-12-08',
        openingCoverage: {
          throughDate: '2026-12-07',
          scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
          sourceRef: 'cutoff',
        },
      },
    });
    unchanged(target, () => target.previewOptionOpen({ ...f.open, revision: 3 }));
    assert.deepEqual(target.readEvents()[0], importEvent);
  }
});
test('missing or changed imported snapshots block new receipts instead of silently assuming no source', (t) => {
  const f = fixture(t);
  f.change('import', { data: f.data });
  f.change('undo');
  const original = f.ledger.repository.stateAfter.bind(f.ledger.repository);
  try {
    f.ledger.repository.stateAfter = () => null;
    unchanged(f.ledger, () => f.ledger.previewOptionOpen({ ...f.open, revision: 4 }), /固定状态/);
    f.ledger.repository.stateAfter = (revision) => {
      const state = original(revision);
      state.trades.at(-1).note = 'tampered';
      return state;
    };
    unchanged(f.ledger, () => f.ledger.previewOptionOpen({ ...f.open, revision: 4 }), /摘要/);
  } finally {
    f.ledger.repository.stateAfter = original;
  }
});
test('historical baseline receipts from before outbox installation remain reserved after removal', (t) => {
  const f = fixture(t);
  f.change('import', { data: f.data });
  // Simulate an existing pre-outbox database; this fixture does not touch any user database.
  f.ledger.db.exec('DELETE FROM ledger_events; DELETE FROM ledger_event_metadata;');
  const legacy = new Ledger(f.path);
  t.after(() => legacy.close());
  assert.equal(legacy.eventSource().startsAfterRevision, 3);
  legacy.change({ action: 'removeTrade', revision: 3, id: 'imported' });
  unchanged(legacy, () => legacy.previewOptionOpen({ ...f.open, revision: 4 }));
  assert.equal(
    legacy.previewOptionOpen({
      ...f.open,
      revision: 4,
      source: { ...f.open.source, eventId: 'new' },
    }).cash.netOptionCashCents,
    12200,
  );
});
test('gaps in the immutable source event sequence fail closed', (t) => {
  const f = fixture(t);
  f.change('import', { data: f.data });
  f.change('undo');
  const original = f.ledger.repository.readEvents.bind(f.ledger.repository);
  try {
    f.ledger.repository.readEvents = (input) => original(input).filter((e) => e.revision !== 3);
    unchanged(
      f.ledger,
      () => f.ledger.previewOptionOpen({ ...f.open, revision: 4 }),
      /历史.*(游标|完整)/,
    );
  } finally {
    f.ledger.repository.readEvents = original;
  }
});

test('failed import outbox transaction does not reserve sources or retain partial rows', (t) => {
  const f = fixture(t);
  f.ledger.db.exec(
    "CREATE TRIGGER reject_import BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT, 'synthetic outbox failure'); END;",
  );
  unchanged(f.ledger, () => f.change('import', { data: f.data }), /synthetic outbox failure/);
  f.ledger.db.exec('DROP TRIGGER reject_import');
  assert.equal(f.ledger.previewOptionOpen(f.open).cash.netOptionCashCents, 12200);
  f.change('import', { data: f.data });
  assert.equal(f.ledger.read().revision, 3);
  assert.equal(f.ledger.read().trades.length, 2);
});
