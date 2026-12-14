import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Ledger, LedgerError, previewAssignment } from '../ledger.js';

const position = {
  symbol: 'TEST',
  shares: 200,
  nominalCost: 11000,
  openingNetPremium: 0,
  asOf: '2026-10-12',
  note: 'synthetic',
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'typed-ledger-'));
  const path = join(home, 'ledger.sqlite');
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const ledger = new Ledger(path);
  t.after(() => ledger.close());
  return {
    ledger,
    path,
    change: (action, data) => ledger.change({ action, data, revision: ledger.read().revision }),
  };
}
const sha = (value) => createHash('sha256').update(value).digest('hex');

test('stored metadata and JSON order survive reopening, no-op requests and future audited changes', (t) => {
  const { ledger, path, change } = fixture(t);
  change('savePosition', position);
  const state = ledger.read();
  const extended = { annotation: { nested: ['keep', 7] }, ...state };
  extended.positions.TEST.externalMemo = { id: 'legacy-note' };
  const original = JSON.stringify(extended, null, 2);
  ledger.db.prepare('UPDATE ledger SET body=?').run(original);
  const history = ledger.db.prepare('SELECT * FROM history').all();
  const events = ledger.db.prepare('SELECT * FROM ledger_events').all();
  const reopened = new Ledger(path);
  try {
    assert.equal(JSON.stringify(reopened.read()), JSON.stringify(extended));
    assert.equal(reopened.db.prepare('SELECT body FROM ledger').get().body, original);
    assert.deepEqual(reopened.db.prepare('SELECT * FROM history').all(), history);
    assert.deepEqual(reopened.db.prepare('SELECT * FROM ledger_events').all(), events);
    // An unrelated symbol changes without dropping unknown metadata on the original row/root.
    reopened.change({
      action: 'savePosition',
      revision: 1,
      data: { ...position, symbol: 'OTHER' },
    });
    assert.deepEqual(reopened.read().annotation, extended.annotation);
    assert.deepEqual(reopened.read().positions.TEST.externalMemo, { id: 'legacy-note' });
    assert.equal(reopened.readEvents().at(-1).payload.beforeHash, sha(JSON.stringify(extended)));
    const before = JSON.stringify(reopened.read());
    reopened.change({
      action: 'savePosition',
      revision: 2,
      data: { ...position, symbol: 'OTHER' },
    });
    assert.equal(JSON.stringify(reopened.read()), before);
    assert.equal(reopened.readEvents().length, 2);
  } finally {
    reopened.close();
  }
});

test('corrupt or unsupported persisted ledgers are refused without erasing their original body', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'invalid-ledger-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const valid = { version: 2, revision: 0, positions: {}, trades: [], proposals: [] };
  const bodies = [
    'broken-json',
    JSON.stringify({ ...valid, version: 3 }),
    JSON.stringify({ ...valid, revision: 0.5 }),
    JSON.stringify({
      ...valid,
      positions: {
        TEST: {
          symbol: 'OTHER',
          shares: 100,
          nominalCostCents: 100,
          openingNetCents: 0,
          asOf: '2026-10-12',
          note: '',
        },
      },
    }),
  ];
  for (const [index, body] of bodies.entries()) {
    const path = join(home, `${index}.sqlite`);
    let db = new DatabaseSync(path);
    db.exec('CREATE TABLE ledger(id INTEGER PRIMARY KEY,body TEXT NOT NULL)');
    db.prepare('INSERT INTO ledger VALUES(1,?)').run(body);
    db.close();
    assert.throws(
      () => new Ledger(path),
      (error) => error instanceof LedgerError && error.status === 409,
    );
    db = new DatabaseSync(path);
    assert.equal(db.prepare('SELECT body FROM ledger').get().body, body);
    assert.equal(
      db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='ledger_events'").get().n,
      0,
    );
    db.close();
  }
});

test('invalid stored undo state cannot replace a valid current ledger or append an event', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  const before = ledger.read();
  const events = ledger.readEvents();
  ledger.db.prepare('UPDATE history SET before_json=? WHERE revision=1').run('{"version":2}');
  assert.throws(() => change('undo'), LedgerError);
  assert.deepEqual(ledger.read(), before);
  assert.deepEqual(ledger.readEvents(), events);
});

test('command discriminants, revision bounds and import entries fail before any accounting write', (t) => {
  const { ledger, change } = fixture(t);
  for (const command of [
    null,
    [],
    { action: 'approve', revision: 0, id: 7 },
    { action: 'savePosition', revision: 0.5, data: position },
    { action: 'savePosition', revision: -1, data: position },
    { action: 'propose', revision: 0, data: { requestId: 'x', action: 'approve', data: {} } },
    { action: 'submitOrder', revision: 0 },
  ])
    assert.throws(() => ledger.change(command), LedgerError);
  assert.throws(() => change('import', { version: 2, positions: {}, trades: [null] }), LedgerError);
  assert.equal(ledger.read().revision, 0);
  assert.deepEqual(ledger.readEvents(), []);
});

test('typed assignment keeps exact Wheel loss transfer, fees and same-symbol premium through undo/reopen', (t) => {
  const { ledger, path, change } = fixture(t);
  change('savePosition', position);
  change('saveTrade', {
    id: 'cc',
    symbol: 'TEST',
    strategy: 'CC',
    status: 'open',
    contracts: 1,
    openPremium: 500,
    buybackCost: 0,
    fees: 2,
    date: '2026-10-12',
  });
  const assignment = {
    tradeId: 'cc',
    strike: 54,
    multiplier: 100,
    stockFees: 1,
    assignedNominalCost: 5500,
    asOf: '2026-10-13',
  };
  const before = ledger.read();
  const preview = previewAssignment(before, assignment);
  assert.equal(preview.record.lossTransferredCents, 10000);
  assert.equal(preview.record.afterNominalCents, 560100);
  assert.deepEqual(ledger.read(), before, 'preview cannot mutate');
  change('assign', assignment);
  const second = new Ledger(path);
  try {
    const row = second.view().rows[0];
    assert.equal(row.shares, 100);
    assert.equal(row.nominalTotal, 5601);
    assert.equal(row.netPremium, 498);
    assert.equal(row.actualPerShare, 51.03);
  } finally {
    second.close();
  }
  change('undo');
  assert.deepEqual(ledger.read().positions, before.positions);
  assert.deepEqual(ledger.read().trades, before.trades);
});

test('persisted event corruption is not exposed as a valid projector input', (t) => {
  const { ledger, change } = fixture(t);
  change('savePosition', position);
  const body = ledger.db.prepare('SELECT body FROM ledger_events').get().body;
  ledger.db
    .prepare('UPDATE ledger_events SET body=?')
    .run(JSON.stringify({ ...JSON.parse(body), revision: '1' }));
  assert.throws(() => ledger.readEvents());
  assert.equal(ledger.read().revision, 1);
});
