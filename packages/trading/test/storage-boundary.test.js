import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'trading-store-boundary-'));
  const path = join(directory, 'records.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    if (store.db.isOpen) store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, path };
}
test('typed SQLite read preserves historical JSON bytes and metadata; corrupt bodies fail without repair', (t) => {
  const { store, path } = fixture(t);
  const body = ' { "currency" : null, "legacyExtra" : [1,"two"] } ';
  store.db
    .prepare('INSERT INTO records VALUES(?,?,?,?,?)')
    .run('snapshot', 'old', 3, body, '2020-01-01T00:00:00.000Z');
  assert.equal(store.get('snapshot', 'old').currency, null);
  assert.equal(store.get('snapshot', 'old').revision, 3);
  assert.equal(store.db.prepare('SELECT body FROM records WHERE id=?').get('old').body, body);
  store.close();
  const reopened = new TradingStore(path);
  try {
    assert.deepEqual(reopened.get('snapshot', 'old').legacyExtra, [1, 'two']);
    reopened.db.prepare('UPDATE records SET body=? WHERE id=?').run('[1,2]', 'old');
    assert.throws(() => reopened.get('snapshot', 'old'), { code: 'INVALID_RECORD' });
    assert.equal(
      reopened.db.prepare('SELECT body FROM records WHERE id=?').get('old').body,
      '[1,2]',
    );
  } finally {
    reopened.close();
  }
});
test('writes reject invalid numbers, conflicting versions and metadata spoofing; audit sequence remains authoritative', (t) => {
  const { store } = fixture(t);
  assert.throws(() => store.put('item', 'x', { value: Infinity }, 0), { code: 'INVALID_RECORD' });
  assert.equal(store.get('item', 'x'), null);
  const first = store.put(
    'item',
    'x',
    { value: 1, id: 'spoof', revision: 900, updatedAt: 'fake', optional: undefined },
    0,
  );
  assert.equal(first.id, 'x');
  assert.equal(first.revision, 1);
  assert.equal('optional' in first, false);
  assert.throws(() => store.put('item', 'x', { value: 2 }, 0), { code: 'VERSION_CONFLICT' });
  assert.throws(() => store.put('item', 'x', { value: 2 }, Number.MAX_SAFE_INTEGER), {
    code: 'REVISION_REQUIRED',
  });
  store.append({ operation: 'test', seq: 999999, at: 'spoof' });
  assert.equal(store.events()[0].seq, 1);
  assert.notEqual(store.events()[0].at, 'spoof');
});
test('state and audit roll back together; asynchronous callbacks never start inside a transaction', (t) => {
  const { store } = fixture(t);
  let started = false;
  assert.throws(
    () =>
      store.transaction(async () => {
        started = true;
      }),
    { code: 'ASYNC_TRANSACTION' },
  );
  assert.equal(started, false);
  assert.equal(store.db.isTransaction, false);
  assert.throws(
    () =>
      store.transaction(() => {
        store.put('item', 'rollback', { value: 1 }, 0);
        store.append({ operation: 'rollback' });
        throw new Error('forced');
      }),
    /forced/,
  );
  assert.equal(store.get('item', 'rollback'), null);
  assert.deepEqual(store.events(), []);
  assert.throws(
    () =>
      store.transaction(() => {
        store.put('item', 'thenable', { value: 1 }, 0);
        return { then() {} };
      }),
    { code: 'ASYNC_TRANSACTION' },
  );
  assert.equal(store.get('item', 'thenable'), null);
  assert.throws(() => store.transaction(() => store.transaction(() => 1)), {
    code: 'NESTED_TRANSACTION',
  });
  assert.equal(store.db.isTransaction, false);
});
test('due records exclude malformed string times and search pagination counts before paging', (t) => {
  const { store } = fixture(t);
  store.put('brief', 'text', { enabled: true, nextRunAt: '1' }, 0);
  store.put('brief', 'number', { enabled: true, nextRunAt: 1 }, 0);
  assert.deepEqual(
    store.dueRecords('brief', 2, 10).map((row) => row.id),
    ['number'],
  );
  for (let i = 0; i < 3; i++)
    store.put('chat', String(i), { title: 'needle', messages: [], deleted: i === 2 }, 0);
  const result = store.searchChats({ query: 'needle', limit: 1, offset: 1 });
  assert.equal(result.total, 2);
  assert.equal(result.items.length, 1);
  assert.equal(result.hasMore, false);
});
