import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
import { BUSINESS_EVENT_TYPES } from '../../domain/src/events.ts';
import { BusinessEventTypeSchema } from '../../contracts/src/events.ts';

const input = (overrides = {}) => ({
  taskId: 'task-1',
  chatId: 'chat-1',
  entityId: 'order-1',
  entityVersion: 1,
  correlationId: 'request-1',
  causationId: null,
  type: 'order.state.changed',
  payload: { status: 'AWAITING_HUMAN' },
  requiredScopes: ['trade'],
  ...overrides,
});
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'business-events-'));
  const path = join(dir, 'events.sqlite');
  let db = new DatabaseSync(path);
  let clock = Date.parse('2026-12-06T00:00:00Z');
  let repo = createEventRepository({ database: db, now: () => clock });
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get db() {
      return db;
    },
    get repo() {
      return repo;
    },
    advance: (value) => {
      clock += value;
    },
    reopen: () => {
      db.close();
      db = new DatabaseSync(path);
      repo = createEventRepository({ database: db });
    },
  };
}

test('one durable sequence orders all event families across clock rollback and restart', (t) => {
  const f = fixture(t);
  const first = f.repo.append(input());
  f.advance(-1000);
  const second = f.repo.append(
    input({ type: 'chat.turn.delta', entityVersion: null, payload: { text: 'delta' } }),
  );
  assert.ok(first.sequence < second.sequence);
  assert.ok(first.createdAt > second.createdAt);
  f.reopen();
  const page = f.repo.read({ after: first.sequence, allowedScopes: ['trade'] });
  assert.deepEqual(
    page.events.map((event) => event.eventId),
    [second.eventId],
  );
  assert.equal(page.nextCursor, second.sequence);
  assert.equal(f.repo.latestSequence(), second.sequence);
  assert.deepEqual(BusinessEventTypeSchema.options, [...BUSINESS_EVENT_TYPES]);
});

test('business facts and their event commit or roll back together, including nested transactions', (t) => {
  const f = fixture(t);
  f.db.exec('CREATE TABLE facts (id TEXT PRIMARY KEY, state TEXT NOT NULL)');
  assert.throws(
    () =>
      f.repo.transaction(() => {
        f.db.prepare('INSERT INTO facts VALUES (?,?)').run('order-1', 'SUBMITTING');
        f.repo.append(input({ type: 'order.approval.consumed' }));
        throw new Error('failed before commit');
      }),
    /failed before commit/,
  );
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM facts').get().n, 0);
  assert.equal(f.repo.latestSequence(), 0);
  f.db.exec('BEGIN IMMEDIATE');
  f.repo.transaction(() => {
    f.db.prepare('INSERT INTO facts VALUES (?,?)').run('order-1', 'SUBMITTING');
    f.repo.append(input());
  });
  f.db.exec('ROLLBACK');
  assert.equal(f.repo.latestSequence(), 0);
  f.repo.transaction(() => {
    f.db.prepare('INSERT INTO facts VALUES (?,?)').run('order-1', 'SUBMITTING');
    f.repo.append(input());
  });
  assert.equal(f.db.prepare('SELECT state FROM facts').get().state, 'SUBMITTING');
  assert.equal(f.repo.read({ allowedScopes: ['trade'] }).events.length, 1);
});

test('scope and entity filters apply before pagination; empty pages do not advance an unseen cursor', (t) => {
  const f = fixture(t);
  for (let i = 0; i < 25; i++)
    f.repo.append(input({ chatId: 'other', requiredScopes: ['broker'] }));
  const visible = f.repo.append(input({ payload: { status: 'READY' } }));
  const page = f.repo.read({ chatId: 'chat-1', allowedScopes: ['trade'], limit: 1 });
  assert.equal(page.events[0].eventId, visible.eventId);
  assert.equal(page.hasMore, false);
  const denied = f.repo.read({ after: 10, allowedScopes: [] });
  assert.deepEqual(denied.events, []);
  assert.equal(denied.nextCursor, 10);
  assert.equal(f.repo.read({ taskId: 'missing', allowedScopes: ['trade'] }).events.length, 0);
  assert.equal(f.repo.read({ allowedScopes: ['broker'], limit: 2 }).hasMore, true);
});

test('event boundary refuses nonfinite payloads, secret capabilities and invalid cursor contracts without writes', (t) => {
  const f = fixture(t);
  for (const payload of [
    { apiKey: 'test' },
    { nested: [{ confirmationToken: 'never store' }] },
    { price: Infinity },
  ]) {
    assert.throws(() => f.repo.append(input({ payload })));
  }
  assert.throws(() => f.repo.read({ after: -1, allowedScopes: ['trade'] }));
  assert.throws(() => f.repo.read({ allowedScopes: ['human-confirm'] }));
  assert.equal(f.repo.latestSequence(), 0);
});

test('duplicate event IDs fail atomically and asynchronous transaction callbacks are rejected', (t) => {
  const f = fixture(t);
  const repo = createEventRepository({ database: f.db, createId: () => 'one-event-id' });
  repo.append(input());
  assert.throws(() => repo.transaction(() => repo.append(input())));
  assert.equal(repo.latestSequence(), 1);
  assert.throws(() => repo.transaction(() => Promise.resolve('invalid')), /async work/);
  assert.equal(repo.latestSequence(), 1);
});

test('event read compares indexed identity and permissions to stored envelopes after restart', (t) => {
  for (const [field, contents] of [
    ['required_scopes', '[]'],
    ['chat_id', 'other'],
    ['task_id', 'other'],
    ['entity_id', 'other'],
    ['event_id', 'other'],
    ['created_at', '2026-01-01T00:00:00Z'],
  ]) {
    const f = fixture(t);
    const event = f.repo.append(input());
    f.db
      .prepare('UPDATE business_events SET ' + field + '=? WHERE sequence=?')
      .run(contents, event.sequence);
    f.reopen();
    assert.throws(
      () => f.repo.read({ allowedScopes: field === 'required_scopes' ? [] : ['trade'] }),
      /indexed fields/,
    );
    assert.equal(f.repo.latestSequence(), event.sequence);
  }
});
test('durable event bodies cannot inject duplicate keys, a second sequence or nonfinite values', (t) => {
  for (const suffix of ['"sequence":100', '"taskId":"other"', '"extra":1e999']) {
    const f = fixture(t);
    f.repo.append(input());
    const body = f.db.prepare('SELECT body FROM business_events').get().body;
    f.db.prepare('UPDATE business_events SET body=?').run(body.slice(0, -1) + ',' + suffix + '}');
    assert.throws(() => f.repo.read({ allowedScopes: ['trade'] }));
  }
});

test('SQLite reads reject contradictory metadata, conflicting identities and overflow in stored record bodies', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'trading-metadata-'));
  const store = new TradingStore(join(dir, 'trading.sqlite'));
  t.after(() => {
    store.db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const record = store.put('example', 'first', { value: 1 }, 0);
  const update = store.db.prepare("UPDATE records SET body=? WHERE kind='example' AND id='first'");
  for (const body of [
    '{"id":"other"}',
    '{"revision":2}',
    '{"updatedAt":"2021-02-03T00:00:00Z"}',
    '{"value":0,"val\\u0075e":1}',
    '{"value":1e999}',
  ]) {
    update.run(body);
    assert.throws(() => store.require('example', 'first'), { code: 'INVALID_RECORD' });
    assert.throws(() => store.list('example'), { code: 'INVALID_RECORD' });
  }
  update.run(JSON.stringify(record));
  assert.deepEqual(store.require('example', 'first'), record);
  update.run('{"value":1}');
  assert.deepEqual(store.require('example', 'first'), record);
});
