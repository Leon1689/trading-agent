import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ledger } from '../../ledger/ledger.js';
import { TradingStore } from '../storage.js';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
import { createLedgerEventProjector } from '../../infrastructure/src/ledger-event-projector.ts';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-outbox-'));
  const ledger = new Ledger(join(home, 'ledger.sqlite'));
  const store = new TradingStore(join(home, 'business.sqlite'));
  const events = createEventRepository({ database: store.db });
  t.after(() => {
    ledger.close();
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const change = (action, extra = {}) =>
    ledger.change({ action, revision: ledger.read().revision, ...extra });
  const position = {
    symbol: 'ABC',
    shares: 100,
    nominalCost: 5000,
    openingNetPremium: 100,
    asOf: '2026-12-06',
  };
  return { home, ledger, store, events, change, position };
}

test('ledger changes, immutable history and source outbox share a transaction, including unchanged retries', (t) => {
  const { ledger, change, position } = fixture(t);
  change('propose', { data: { action: 'savePosition', data: position, requestId: 'proposal-1' } });
  change('propose', { data: { action: 'savePosition', data: position, requestId: 'proposal-1' } });
  assert.equal(ledger.read().revision, 1);
  assert.equal(ledger.readEvents().length, 1);
  assert.equal(ledger.readEvents()[0].type, 'ledger.proposal.created');
  ledger.db.exec(
    "CREATE TRIGGER fail_event BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT,'outbox failure'); END;",
  );
  assert.throws(() => change('approve', { id: 'proposal-1' }), /outbox failure/);
  assert.equal(ledger.read().proposals[0].status, 'pending');
  assert.equal(ledger.read().positions.ABC, undefined);
  assert.equal(ledger.view().history.length, 1);
  ledger.db.exec('DROP TRIGGER fail_event');
  change('approve', { id: 'proposal-1' });
  assert.equal(ledger.readEvents()[1].type, 'ledger.proposal.confirmed');
  assert.equal(ledger.read().positions.ABC.shares, 100);
  assert.throws(() => ledger.readEvents({ after: -1 }));
});

test('separate ledger and business databases replay missing projections after failure without duplicating facts', (t) => {
  const { ledger, store, events, change, position } = fixture(t);
  change('savePosition', { data: position });
  change('propose', {
    data: { action: 'savePosition', data: { ...position, shares: 120 }, requestId: 'p-1' },
  });
  const projector = createLedgerEventProjector({ database: store.db, source: ledger, events });
  store.db.exec(
    "CREATE TRIGGER fail_projection BEFORE INSERT ON ledger_event_projection BEGIN SELECT RAISE(ABORT,'destination unavailable'); END;",
  );
  assert.throws(() => projector.flush(), /destination unavailable/);
  assert.equal(ledger.read().revision, 2, 'authoritative ledger transaction already committed');
  assert.equal(
    events.latestSequence(),
    0,
    'destination event and projection marker rolled back together',
  );
  store.db.exec('DROP TRIGGER fail_projection');
  assert.equal(projector.flush(1).projected, 1);
  const reopened = createLedgerEventProjector({ database: store.db, source: ledger, events });
  assert.equal(reopened.flush().projected, 1);
  assert.equal(reopened.flush().projected, 0);
  const projected = events.read({ allowedScopes: ['ledger'] }).events;
  assert.equal(projected.length, 2);
  assert.deepEqual(
    projected.map((event) => event.entityVersion),
    [1, 2],
  );
  assert.deepEqual(events.read({ allowedScopes: ['broker', 'trade'] }).events, []);
  assert.equal(projected[0].payload.sourceEventId, ledger.readEvents()[0].eventId);
});

test('older ledger migration preserves state and history without fabricating past event observations', (t) => {
  const { home, ledger, change, position } = fixture(t);
  change('savePosition', { data: position });
  const previous = JSON.stringify(ledger.read());
  ledger.db.exec('DROP TABLE ledger_events; DROP TABLE ledger_event_metadata;');
  const migrated = new Ledger(join(home, 'ledger.sqlite'));
  try {
    assert.equal(JSON.stringify(migrated.read()), previous);
    assert.equal(migrated.eventSource().startsAfterRevision, 1);
    assert.deepEqual(migrated.readEvents(), []);
    migrated.change({ action: 'savePosition', revision: 1, data: { ...position, shares: 120 } });
    assert.equal(migrated.readEvents()[0].revision, 2);
    assert.equal(migrated.view().history.length, 2);
  } finally {
    migrated.close();
  }
});
