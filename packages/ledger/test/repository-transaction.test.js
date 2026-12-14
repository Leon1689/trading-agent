import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { SqliteOptionsLedgerRepository } from '../../infrastructure/src/options-ledger-sqlite.ts';
const hash = (text) => createHash('sha256').update(text).digest('hex');
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-commit-'));
  const repo = new SqliteOptionsLedgerRepository(join(dir, 'ledger.sqlite'));
  t.after(() => {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const original = repo.read();
  original.legacy = { preserve: ['unknown', 0.01] };
  const raw = JSON.stringify(original, null, 2);
  repo.db.prepare('UPDATE ledger SET body=?').run(raw);
  const before = JSON.stringify(repo.read());
  const state = { ...repo.read(), revision: 1 };
  const after = JSON.stringify(state);
  const source = repo.eventSource();
  const action = 'fixture';
  const event = {
    schemaVersion: 1,
    sourceId: source.sourceId,
    eventId: `${source.sourceId}:1`,
    revision: 1,
    createdAt: '2026-12-09T04:00:00Z',
    type: 'ledger.state.changed',
    entityId: source.sourceId,
    payload: {
      action,
      revision: 1,
      beforeHash: hash(before),
      afterHash: hash(after),
      requiresRefresh: true,
    },
  };
  return { repo, raw, before, state, after, event, action };
}
test('ledger repository refuses standalone writes and contradictory state/event identities without touching legacy bytes', (t) => {
  const f = fixture(t);
  assert.throws(() => f.repo.commit(f.state, f.before, f.after, f.action, f.event), /调用方事务/);
  const variants = [
    { state: { ...f.state, revision: 2 } },
    { before: f.raw },
    { after: JSON.stringify({ ...f.state, legacy: { changed: true } }) },
    { event: { ...f.event, revision: 2 } },
    { event: { ...f.event, sourceId: 'wrong' } },
    { event: { ...f.event, eventId: 'wrong:1' } },
    { event: { ...f.event, payload: { ...f.event.payload, revision: 2 } } },
    { event: { ...f.event, payload: { ...f.event.payload, action: 'other' } } },
    { event: { ...f.event, payload: { ...f.event.payload, beforeHash: '0'.repeat(64) } } },
    { event: { ...f.event, payload: { ...f.event.payload, afterHash: '0'.repeat(64) } } },
  ];
  for (const patch of variants) {
    const v = { ...f, ...patch };
    assert.throws(
      () => f.repo.transaction(() => f.repo.commit(v.state, v.before, v.after, v.action, v.event)),
      /不一致/,
    );
    assert.equal(f.repo.db.prepare('SELECT body FROM ledger').get().body, f.raw);
    assert.deepEqual(f.repo.history(), []);
    assert.deepEqual(f.repo.readEvents({ after: 0, limit: 100 }), []);
  }
});
test('ledger commit atomically retains history/metadata and rejects stale repeat, with trigger failure rolling back all three writes', (t) => {
  const f = fixture(t);
  const commit = () =>
    f.repo.transaction(() => f.repo.commit(f.state, f.before, f.after, f.action, f.event));
  f.repo.db.exec(
    "CREATE TRIGGER fail_outbox BEFORE INSERT ON ledger_events BEGIN SELECT RAISE(ABORT,'forced outbox failure'); END;",
  );
  assert.throws(commit, /forced outbox failure/);
  assert.equal(f.repo.db.prepare('SELECT body FROM ledger').get().body, f.raw);
  assert.deepEqual(f.repo.history(), []);
  f.repo.db.exec('DROP TRIGGER fail_outbox');
  commit();
  assert.deepEqual(f.repo.read().legacy, { preserve: ['unknown', 0.01] });
  assert.equal(f.repo.history().length, 1);
  assert.equal(f.repo.readEvents({ after: 0, limit: 100 })[0].eventId, f.event.eventId);
  assert.throws(commit, /不一致/);
  assert.equal(f.repo.read().revision, 1);
  assert.equal(f.repo.history().length, 1);
});
