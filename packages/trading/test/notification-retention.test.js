import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createNotificationRetentionAdapter } from '../../infrastructure/src/notification-retention-adapters.ts';
const human = { actor: 'human', authority: 'HUMAN_UI' };
const day = 86400000;
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'notification-retention-'));
  const path = join(dir, 'state.sqlite');
  const store = new TradingStore(path);
  let clock = Date.parse('2026-12-06T12:00:00.000Z');
  const now = () => clock;
  const service = createNotificationRetentionAdapter(store, now);
  t.after(() => {
    if (store.db.isOpen) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const add = (id, age, extra = {}) => {
    store.put(
      'notification',
      id,
      {
        read: true,
        title: 'private title',
        message: 'private body',
        requiredScopes: ['broker'],
        source: { retained: true },
        ...extra,
      },
      0,
    );
    store.db
      .prepare("UPDATE records SET updated_at=? WHERE kind='notification' AND id=?")
      .run(new Date(clock - age).toISOString(), id);
    return store.require('notification', id);
  };
  const apply = (preview) =>
    service.apply(
      {
        policyRevision: preview.policyRevision,
        preparedAt: preview.preparedAt,
        items: preview.items.map(({ id, revision }) => ({ id, revision })),
      },
      human,
    );
  return { store, path, service, add, apply, now, advance: (ms) => (clock += ms) };
}

test('retention defaults to indefinite without writes; policies are strict, versioned and human-only', (t) => {
  const { store, service, add } = fixture(t);
  add('old', 90 * day);
  const before = JSON.stringify(store.require('notification', 'old'));
  assert.deepEqual(service.policy(human), { revision: 0, days: null });
  assert.deepEqual(service.preview(human).items, []);
  assert.equal(store.list('settings').length, 0);
  assert.equal(store.events().length, 0);
  for (const ctx of [
    { actor: 'model', authority: 'HUMAN_UI' },
    { actor: 'human', authority: 'MODEL' },
  ]) {
    assert.throws(() => service.policy(ctx), { code: 'HUMAN_REQUIRED' });
    assert.throws(() => service.configure({ revision: 0, days: 7 }, ctx), {
      code: 'HUMAN_REQUIRED',
    });
    assert.throws(() => service.list({}, ctx), { code: 'HUMAN_REQUIRED' });
  }
  for (const input of [
    { revision: 0, days: 1 },
    { revision: 0, days: '7' },
    { revision: 0, days: 7, actor: 'human' },
  ])
    assert.throws(() => service.configure(input, human), { code: 'INVALID_INPUT' });
  assert.deepEqual(service.configure({ revision: 0, days: 7 }, human), { revision: 1, days: 7 });
  assert.throws(() => service.configure({ revision: 0, days: 30 }, human), {
    code: 'VERSION_CONFLICT',
  });
  assert.equal(JSON.stringify(store.require('notification', 'old')), before);
  assert.equal(store.events().length, 1);
});

test('eligibility uses exact last-change cutoff, preserves unread/future/archived notices and ignores untrusted creation dates', (t) => {
  const { service, add } = fixture(t);
  add('edge', 7 * day, { createdAt: '2099-01-01T00:00:00Z' });
  add('old', 20 * day);
  add('new', 7 * day - 1, { createdAt: '2000-01-01T00:00:00Z' });
  add('unread', 30 * day, { read: false });
  add('future', -day);
  add('archived', 30 * day, { archivedAt: '2026-11-01T00:00:00Z' });
  service.configure({ revision: 0, days: 7 }, human);
  const preview = service.preview(human);
  assert.deepEqual(
    preview.items.map((n) => n.id),
    ['old', 'edge'],
  );
  assert.equal(preview.totalEligible, 2);
  assert.equal(JSON.stringify(preview).includes('private'), false);
  assert.equal(service.list({ filter: 'unread' }, human).total, 1);
  assert.equal(service.list({ view: 'archived' }, human).total, 1);
});

test('filtering precedes pagination and bounded preview never silently archives another batch', (t) => {
  const { service, add, apply } = fixture(t);
  for (let i = 0; i < 105; i++) add(`old-${String(i).padStart(3, '0')}`, 10 * day);
  for (let i = 0; i < 205; i++) add(`unread-${i}`, day, { read: false });
  service.configure({ revision: 0, days: 7 }, human);
  const page = service.list({ filter: 'read', limit: 50, offset: 100 }, human);
  assert.equal(page.total, 105);
  assert.equal(page.items.length, 5);
  assert.equal(page.hasMore, false);
  const preview = service.preview(human);
  assert.equal(preview.items.length, 100);
  assert.equal(preview.totalEligible, 105);
  assert.equal(preview.hasMore, true);
  assert.deepEqual(apply(preview), { archived: 100 });
  assert.equal(service.list({ view: 'archived' }, human).total, 100);
  assert.equal(service.list({ filter: 'unread' }, human).total, 205);
  assert.equal(service.preview(human).totalEligible, 5);
});

test('archive is reversible, preserves producer metadata and unrelated records, and replay is refused', (t) => {
  const { store, path, now, service, add, apply } = fixture(t);
  const old = add('old', 10 * day);
  store.put('order', 'unrelated', { status: 'UNKNOWN' }, 0);
  const order = store.require('order', 'unrelated');
  service.configure({ revision: 0, days: 7 }, human);
  const preview = service.preview(human);
  apply(preview);
  const archived = store.require('notification', 'old');
  assert.equal(archived.read, true);
  assert.deepEqual(archived.source, old.source);
  assert.deepEqual(archived.requiredScopes, ['broker']);
  assert.equal(archived.message, 'private body');
  assert.throws(() => apply(preview), { code: 'VERSION_CONFLICT' });
  const restored = service.restore({ id: 'old', revision: archived.revision }, human);
  assert.equal(restored.archivedAt, null);
  assert.equal(restored.message, old.message);
  assert.equal(service.list({}, human).total, 1);
  assert.equal(service.preview(human).totalEligible, 0);
  assert.deepEqual(store.require('order', 'unrelated'), order);
  assert.equal(store.events().length, 3);
  const second = new TradingStore(path);
  try {
    assert.equal(createNotificationRetentionAdapter(second, now).policy(human).days, 7);
    assert.equal(second.require('notification', 'old').archivedAt, null);
  } finally {
    second.close();
  }
});

test('expired, future, changed-policy and changed-record previews cannot apply even a partial batch', (t) => {
  const { service, store, add, apply, advance } = fixture(t);
  add('a', 10 * day);
  add('b', 10 * day);
  service.configure({ revision: 0, days: 7 }, human);
  let p = service.preview(human);
  assert.throws(() => apply({ ...p, preparedAt: '2027-01-01T00:00:00Z' }), {
    code: 'PREVIEW_EXPIRED',
  });
  advance(300001);
  assert.throws(() => apply(p), { code: 'PREVIEW_EXPIRED' });
  p = service.preview(human);
  service.configure({ revision: 1, days: 30 }, human);
  assert.throws(() => apply(p), { code: 'VERSION_CONFLICT' });
  service.configure({ revision: 2, days: 7 }, human);
  p = service.preview(human);
  store.put('notification', 'b', { ...store.require('notification', 'b'), read: false }, 1);
  assert.throws(() => apply(p), { code: 'VERSION_CONFLICT' });
  assert.equal(store.require('notification', 'a').archivedAt, undefined);
  assert.equal(service.list({ view: 'archived' }, human).total, 0);
  assert.throws(
    () =>
      service.apply(
        { policyRevision: 3, preparedAt: p.preparedAt, items: [p.items[0], p.items[0]] },
        human,
      ),
    { code: 'INVALID_INPUT' },
  );
});

test('audit persistence failure rolls back configuration, archive and restore together with their versions', (t) => {
  const { store, service, now, add } = fixture(t);
  add('a', 20 * day);
  add('b', 20 * day);
  const faulty = Object.create(store);
  faulty.append = () => {
    throw Error('audit unavailable');
  };
  const failing = createNotificationRetentionAdapter(faulty, now);
  assert.throws(() => failing.configure({ revision: 0, days: 7 }, human), /audit unavailable/);
  assert.deepEqual(service.policy(human), { revision: 0, days: null });
  service.configure({ revision: 0, days: 7 }, human);
  const p = service.preview(human);
  const request = {
    policyRevision: p.policyRevision,
    preparedAt: p.preparedAt,
    items: p.items.map(({ id, revision }) => ({ id, revision })),
  };
  assert.throws(() => failing.apply(request, human), /audit unavailable/);
  assert.equal(store.require('notification', 'a').revision, 1);
  assert.equal(store.require('notification', 'b').revision, 1);
  service.apply(request, human);
  const before = store.require('notification', 'a');
  assert.throws(
    () => failing.restore({ id: 'a', revision: before.revision }, human),
    /audit unavailable/,
  );
  assert.deepEqual(store.require('notification', 'a'), before);
});
