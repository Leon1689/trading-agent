import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createPersonalWorkspace } from '../personal-workspace-services.js';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'workspace-ports-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  const active = new Set();
  let now = 10_000;
  const services = createPersonalWorkspace({
    store,
    now: () => now,
    isActive: (id) => active.has(id),
    listLimit: 200,
    createError: (code, message, status) => new TradingError(code, message, status),
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    store,
    active,
    services,
    setTime: (value) => {
      now = value;
    },
  };
}

test('chat rename updates full-database search without losing native messages or legacy metadata', (t) => {
  const { store, services } = fixture(t);
  const chat = services.conversations.create({ title: 'Old name' });
  const original = store.require('chat', chat.id);
  const prior = store.put(
    'chat',
    chat.id,
    {
      ...original,
      piMessages: [{ native: 'preserved' }],
      events: [{ event: 'preserved' }],
      messages: [{ role: 'user', content: 'question' }],
      migrationMetadata: { keep: true },
    },
    chat.revision,
  );
  const updated = services.conversations.update({
    id: chat.id,
    revision: prior.revision,
    title: 'Exact new name',
  });
  assert.equal(updated.title, 'Exact new name');
  assert.equal(updated.piMessages, undefined);
  assert.equal(updated.events, undefined);
  const saved = store.require('chat', chat.id);
  assert.deepEqual(saved.piMessages, prior.piMessages);
  assert.deepEqual(saved.events, prior.events);
  assert.deepEqual(saved.migrationMetadata, prior.migrationMetadata);
  assert.deepEqual(
    services.conversations.list({ query: 'Exact new name' }).map((row) => row.id),
    [chat.id],
  );
  assert.deepEqual(services.conversations.list({ query: 'Old name' }), []);
  assert.equal(services.conversations.list({})[0].messages, undefined);
  assert.throws(
    () => services.conversations.update({ id: chat.id, revision: prior.revision, pinned: true }),
    { code: 'VERSION_CONFLICT' },
  );
});

test('new workspace writes reject hidden capabilities and invalid settings before touching records', (t) => {
  const { services, store } = fixture(t);
  assert.throws(() => services.conversations.create({ title: 'x', actor: 'human' }), {
    code: 'INVALID_INPUT',
  });
  assert.throws(() => services.preferences.update({ language: 'zh', timezone: 'not-a-zone' }), {
    code: 'INVALID_INPUT',
  });
  assert.throws(
    () => services.preferences.update({ language: 'zh', timezone: 'UTC', execution: 'LIVE' }),
    { code: 'INVALID_INPUT' },
  );
  assert.equal(store.list('chat').length, 0);
  assert.equal(store.get('settings', 'display'), null);
  const settings = services.preferences.update({
    revision: 0,
    language: 'zh-TW',
    timezone: 'Asia/Taipei',
  });
  assert.equal(services.preferences.get().revision, settings.revision);
  assert.throws(
    () => services.preferences.update({ revision: 0, language: 'en', timezone: 'UTC' }),
    { code: 'VERSION_CONFLICT' },
  );
});

test('recovery preserves a failed user turn but never steals a live or unexpired lease', (t) => {
  const { store, active, services, setTime } = fixture(t);
  const chat = services.conversations.create({ title: 'Lease' });
  let record = store.require('chat', chat.id);
  record = store.put(
    'chat',
    record.id,
    {
      ...record,
      status: 'RUNNING',
      runExpiresAt: 20_000,
      messages: [{ role: 'user', content: 'do not resend this request' }],
    },
    record.revision,
  );
  assert.throws(() => services.conversations.recover({ id: chat.id, revision: record.revision }), {
    code: 'CHAT_BUSY',
  });
  setTime(30_000);
  active.add(chat.id);
  assert.throws(() => services.conversations.recover({ id: chat.id, revision: record.revision }), {
    code: 'CHAT_BUSY',
  });
  active.clear();
  const recovered = services.conversations.recover({ id: chat.id, revision: record.revision });
  assert.equal(recovered.status, 'FAILED');
  assert.deepEqual(recovered.messages, record.messages);
  assert.equal(recovered.lastError.code, 'INTERRUPTED');
  assert.equal(store.list('tradeIntent').length, 0);
});

test('inbox scope filtering and optimistic read updates preserve order facts', (t) => {
  const { store, services } = fixture(t);
  const privateNotice = store.put(
    'notification',
    'private-notice',
    {
      read: false,
      requiredScopes: ['broker', 'trade'],
      orderId: 'order-1',
      kind: 'TRADE_STATUS',
    },
    0,
  );
  store.put('notification', 'public-notice', { read: false, message: 'research ready' }, 0);
  assert.deepEqual(
    services.inbox.list({}, { actor: 'model', allowedScopes: ['portfolio'] }).map((row) => row.id),
    ['public-notice'],
  );
  assert.equal(services.inbox.list({}, { actor: 'human' }).length, 2);
  const marked = services.inbox.markRead({
    id: privateNotice.id,
    revision: privateNotice.revision,
  });
  assert.equal(marked.read, true);
  assert.equal(marked.orderId, 'order-1');
  assert.throws(
    () => services.inbox.markRead({ id: privateNotice.id, revision: privateNotice.revision }),
    { code: 'VERSION_CONFLICT' },
  );
  assert.equal(store.list('tradeIntent').length, 0);
});

test('invalid stored state fails closed and is not silently repaired or deleted', (t) => {
  const { store, services } = fixture(t);
  store.put('chat', 'broken', { title: 'Broken', status: 'EXECUTING_ORDER' }, 0);
  assert.throws(() => services.conversations.get('broken'), { code: 'WORKSPACE_RECORD_INVALID' });
  assert.equal(store.require('chat', 'broken').status, 'EXECUTING_ORDER');
});
