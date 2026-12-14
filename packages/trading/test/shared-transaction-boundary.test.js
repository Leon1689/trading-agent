import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { SqliteOptionsLedgerRepository } from '../../infrastructure/src/options-ledger-sqlite.ts';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';

function fixture(t, kind) {
  const dir = mkdtempSync(join(tmpdir(), 'sync-transaction-'));
  const owner =
    kind === 'ledger'
      ? new SqliteOptionsLedgerRepository(join(dir, 'ledger.sqlite'))
      : new TradingStore(join(dir, 'state.sqlite'));
  const database = owner.db;
  database.exec('CREATE TABLE transaction_probe (value TEXT NOT NULL)');
  const repository = kind === 'events' ? createEventRepository({ database }) : owner;
  t.after(() => {
    owner.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    transaction: (work) => repository.transaction(work),
    database,
    write: () => database.prepare('INSERT INTO transaction_probe VALUES (?)').run('fixture'),
    count: () => database.prepare('SELECT count(*) AS n FROM transaction_probe').get().n,
  };
}
for (const kind of ['records', 'ledger', 'events']) {
  test(`${kind}: async, bound async and generator callbacks never start or open a transaction`, (t) => {
    const f = fixture(t, kind);
    let started = 0;
    const asyncWork = async () => {
      started++;
      f.write();
    };
    function* generator() {
      started++;
      f.write();
      yield 1;
    }
    async function* asyncGenerator() {
      started++;
      f.write();
      yield 1;
    }
    for (const work of [asyncWork, asyncWork.bind(null), generator, asyncGenerator])
      assert.throws(() => f.transaction(work));
    assert.equal(started, 0);
    assert.equal(f.count(), 0);
    assert.equal(f.database.isTransaction, false);
  });
  test(`${kind}: promise protocols roll back local writes without invoking then or poisoning the next transaction`, (t) => {
    const f = fixture(t, kind);
    let invoked = 0;
    const callable = () => {};
    callable.then = () => {
      invoked++;
    };
    const throwing = Object.defineProperty({}, 'then', {
      get() {
        throw new Error('broken then property');
      },
    });
    const inherited = Object.create({
      then() {
        invoked++;
      },
    });
    for (const result of [
      Promise.resolve(1),
      runInNewContext('Promise.resolve(1)'),
      {
        then() {
          invoked++;
        },
      },
      callable,
      inherited,
      throwing,
    ]) {
      assert.throws(() =>
        f.transaction(() => {
          f.write();
          return result;
        }),
      );
      assert.equal(f.count(), 0);
      assert.equal(f.database.isTransaction, false);
    }
    assert.equal(invoked, 0);
    assert.equal(
      f.transaction(() => {
        f.write();
        return 'committed';
      }),
      'committed',
    );
    assert.equal(f.count(), 1);
  });
}
test('event savepoint rejection preserves the enclosing records transaction and its rollback authority', (t) => {
  const f = fixture(t, 'records');
  const events = createEventRepository({ database: f.database });
  f.transaction(() => {
    f.write();
    assert.throws(() =>
      events.transaction(() => {
        f.write();
        return { then() {} };
      }),
    );
    assert.equal(f.database.isTransaction, true);
    assert.equal(f.count(), 1);
  });
  assert.equal(f.count(), 1);
  assert.throws(
    () =>
      f.transaction(() => {
        events.transaction(() => {
          f.write();
        });
        throw new Error('outer rollback');
      }),
    /outer rollback/,
  );
  assert.equal(f.count(), 1);
});
test('ledger nested rejection cannot accidentally commit or roll back its caller transaction', (t) => {
  const f = fixture(t, 'ledger');
  f.transaction(() => {
    f.write();
    assert.throws(() => f.transaction(() => f.write()));
    assert.equal(f.database.isTransaction, true);
  });
  assert.equal(f.count(), 1);
  assert.throws(
    () =>
      f.transaction(() => {
        f.write();
        throw new Error('outer failure');
      }),
    /outer failure/,
  );
  assert.equal(f.count(), 1);
});
