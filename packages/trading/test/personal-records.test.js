import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createPersonalRecordAdapter } from '../../infrastructure/src/personal-record-adapter.ts';
import { createWatchlistAdapter } from '../../infrastructure/src/watchlist-adapters.ts';
import { createEventRepository } from '../../infrastructure/src/event-repository.ts';
import { createPersonalDataAdapter } from '../../infrastructure/src/personal-data-adapter.ts';
const human = { authority: 'HUMAN_UI', humanSessionId: 'isolated-browser' };
const stale = { code: 'PERSONAL_RECORD_STALE' };
const access = (kind) => ({ kind, allowedScopes: [kind === 'FILE' ? 'files' : 'portfolio'] });
const target = (kind, row, action = 'REMOVE') => ({
  ...access(kind),
  id: row.id,
  revision: row.revision,
  action,
});
const confirm = (service, request) => ({
  ...request,
  ticket: service.prepare(request, human).ticket,
  humanReviewed: true,
});
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'records-local-'));
  const db = join(dir, 'standalone.sqlite');
  const store = new TradingStore(db);
  let clock = Date.parse('2026-12-13T03:00:00.000Z');
  const service = createPersonalRecordAdapter(store, () => clock);
  const file = (body = {}, id = randomUUID()) => {
    const content = '原文 1.2300 USD 🌙\n';
    return store.put(
      'file',
      id,
      {
        name: 'fixture.md',
        content,
        mimeType: 'text/markdown',
        bytes: Buffer.byteLength(content),
        checksum: createHash('sha256').update(content).digest('hex'),
        parsed: { hidden: 'private parsed value' },
        createdAt: new Date(clock).toISOString(),
        ...body,
      },
      0,
    );
  };
  const chat = (body = {}) =>
    store.put(
      'chat',
      randomUUID(),
      {
        title: 'private title',
        pinned: false,
        archived: false,
        status: 'IDLE',
        deleted: true,
        piMessages: [],
        events: [],
        messages: [{ role: 'user', content: 'Private body', extra: 'filtered-out' }],
        ...body,
      },
      0,
    );
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    file,
    chat,
    service,
    store,
    advance: (ms) => {
      clock += ms;
    },
    db,
  };
}
test('record export limits the projection to one local row and keeps source bytes exact', (t) => {
  const { chat, file, service, store } = setup(t);
  const c = chat({
    nativeSession: { key: 'private-native' },
    piMessages: ['sensitive'],
    events: ['sensitive'],
  });
  const f = file({ credentials: 'private-marker' });
  const x = confirm(service, target('CHAT', c, 'EXPORT'));
  const y = service.export(x, human);
  assert.deepEqual(y.record.messages, [{ role: 'user', content: 'Private body' }]);
  assert.doesNotMatch(
    JSON.stringify(y),
    /sensitive|filtered-out|private-native|private-marker|piMessages/,
  );
  assert.throws(() => service.export(x, human), stale);
  const exported = service.export(confirm(service, target('FILE', f, 'EXPORT')), human);
  assert.equal(exported.record.content, f.content);
  assert.equal(exported.record.checksum, f.checksum);
  assert.doesNotMatch(JSON.stringify(exported), /parsed|private-marker/);
  assert.deepEqual(store.require('file', f.id), f);
  assert.doesNotMatch(
    JSON.stringify([store.events(100), store.list('personalRecordReceipt')]),
    /private title|private-native|Private body|fixture.md|isolated-browser|原文/,
  );
});
test('record pages require explicit category access, exclude removed favorites and page without bodies', (t) => {
  const { file, service, store } = setup(t);
  for (let j = 0; j < 12; j++) file({ name: 'private-' + j });
  const req = { ...access('FILE'), offset: 0 };
  assert.throws(() => service.list(req, { ...human, authority: 'MODEL' }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.throws(() => service.list(req, { ...human, humanSessionId: '' }), {
    code: 'HUMAN_REQUIRED',
  });
  assert.throws(() => service.list({ ...req, allowedScopes: ['portfolio'] }, human), {
    code: 'PERSONAL_RECORD_SCOPE_REQUIRED',
  });
  const one = service.list(req, human);
  const two = service.list({ ...req, offset: 10 }, human);
  assert.equal(one.hasMore, true);
  assert.equal(two.hasMore, false);
  assert.equal(new Set([...one.items, ...two.items].map((v) => v.id)).size, 12);
  assert.equal(one.items.length, 10);
  assert.doesNotMatch(JSON.stringify(one), /parsed|checksum|原文/);
  store.put('watchlist', 'hidden', { key: 'hidden', title: 'old', removed: true }, 0);
  assert.equal(service.list({ ...access('WATCHLIST'), offset: 0 }, human).items.length, 0);
});
test('record removal blocks native, active, live, externally referenced and unmanaged data', (t) => {
  const { service, chat, file, store } = setup(t);
  const reasons = (kind, row) => {
    const p = service.prepare(target(kind, row), human);
    assert.equal(p.ticket, null);
    return p.blockers;
  };
  assert.deepEqual(reasons('CHAT', chat({ deleted: false })), ['TRASH_FIRST']);
  assert.deepEqual(reasons('CHAT', chat({ status: 'RUNNING' })), ['BUSY']);
  assert.deepEqual(reasons('CHAT', chat({ nativeSession: { id: 'fixture' } })), ['NATIVE']);
  assert.deepEqual(reasons('CHAT', chat({ piMessages: [{ role: 'user' }] })), ['NATIVE']);
  const c = chat();
  store.put('feedback', 'feedback', { chatId: c.id }, 0);
  assert.deepEqual(reasons('CHAT', c), ['LINKED']);
  assert.deepEqual(reasons('FILE', file({}, 'legacy-filename')), ['UNMANAGED']);
  const f = file();
  for (let i = 0; i < 220; i++)
    store.put('strategy', String(i), { links: i === 0 ? [{ target: f.id }] : [] }, 0);
  assert.deepEqual(reasons('FILE', f), ['LINKED']);
  assert.equal(store.list('personalRecordReceipt').length, 0);
});
test('record confirmations reject new references, changed bytes without revision, expiry, replay and switched sessions', (t) => {
  const { service, file, store, advance } = setup(t);
  const f = file();
  const i = confirm(service, target('FILE', f));
  for (const other of [
    { ...i, id: file().id },
    { ...i, ticket: { ...i.ticket, nonce: randomUUID() } },
    { ...i, ticket: { ...i.ticket, digest: 'a'.repeat(64) } },
    { ...i, action: 'EXPORT' },
  ])
    assert.throws(() => service.remove(other, human), stale);
  assert.throws(() => service.export(i, human), stale);
  assert.throws(() => service.remove(i, { ...human, humanSessionId: 'another' }), stale);
  assert.throws(() => service.remove({ ...i, allowedScopes: [] }, human), {
    code: 'PERSONAL_RECORD_SCOPE_REQUIRED',
  });
  const reset = createPersonalRecordAdapter(store, () => Date.parse(i.ticket.issuedAt));
  assert.throws(() => reset.remove(i, human), stale);
  store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.name','updated.md') WHERE kind='file' AND id=?",
    )
    .run(f.id);
  assert.throws(() => service.remove(i, human), stale);
  const changed = confirm(service, target('FILE', f));
  store.put('tradeIntent', 'linked', { refs: [f.id] }, 0);
  assert.throws(() => service.remove(changed, human), stale);
  const expired = confirm(service, target('FILE', file()));
  advance(-1);
  assert.throws(() => service.remove(expired, human), stale);
  advance(300001);
  assert.throws(() => service.remove(expired, human), stale);
  assert.equal(store.list('personalRecordReceipt').length, 0);
});
test('record removal detects business facts and JSON escaped references without returning their contents', (t) => {
  const { service, file, store, chat } = setup(t);
  const f = file();
  const key = JSON.stringify(f.id).replace(
    f.id.charAt(0),
    '\\u' + f.id.charCodeAt(0).toString(16).padStart(4, '0'),
  );
  store.db
    .prepare("INSERT INTO records VALUES('order','private-order',1,?,?)")
    .run('{"file":' + key + '}', new Date().toISOString());
  const p = service.prepare(target('FILE', f), human);
  assert.deepEqual(p.blockers, ['LINKED']);
  assert.doesNotMatch(JSON.stringify(p), /private-order/);
  const c = chat();
  createEventRepository({ database: store.db });
  store.db
    .prepare(
      "INSERT INTO business_events(event_id,created_at,chat_id,required_scopes,body) VALUES('test-event',?,?,'[]','{}')",
    )
    .run(new Date().toISOString(), c.id);
  assert.deepEqual(service.prepare(target('CHAT', c), human).blockers, ['LINKED']);
});
test('record deletion is atomic with its receipt, protects every other kind and survives reopening', (t) => {
  const { service, file, store, chat, db } = setup(t);
  const f = file();
  const c = chat();
  const kinds = [
    'tradeIntent',
    'approval',
    'ledgerAccountBinding',
    'snapshot',
    'riskLimit',
    'order',
    'share',
    'strategy',
    'settings',
    'reconciliation',
  ];
  const protectedRows = kinds.map((kind) =>
    store.put(kind, f.id + '-outside', { marker: kind }, 0),
  );
  const i = confirm(service, target('CHAT', c));
  const original = store.append.bind(store);
  store.append = () => {
    throw new Error('audit unavailable');
  };
  assert.throws(() => service.remove(i, human), /audit unavailable/);
  assert.deepEqual(store.require('chat', c.id), c);
  assert.equal(store.list('personalRecordReceipt').length, 0);
  store.append = original;
  const result = service.remove(i, human);
  assert.equal(result.retainedAudit, true);
  assert.equal(result.erasedFromBackups, false);
  assert.throws(() => service.remove(i, human), stale);
  assert.equal(store.get('chat', c.id), null);
  const own = file();
  const approved = confirm(service, target('FILE', own));
  const reader = new TradingStore(db);
  try {
    assert.equal(reader.get('chat', c.id), null);
    assert.equal(reader.require('file', own.id).content, own.content);
    service.remove(approved, human);
    assert.equal(reader.get('file', own.id), null);
    assert.deepEqual(
      kinds.map((k) => reader.require(k, f.id + '-outside')),
      protectedRows,
    );
    assert.deepEqual(reader.require('file', f.id), f);
  } finally {
    reader.close();
  }
});
test('record watchlist removal redacts title, fences old revisions and supports re-adding the same identity', (t) => {
  const { service, store } = setup(t);
  const watch = createWatchlistAdapter(store);
  const fields = { key: 'fixture', title: 'Private watch', symbol: 'TEST' };
  const actor = { actor: 'human' };
  const c = watch.add(fields, actor);
  const exported = service.export(confirm(service, target('WATCHLIST', c, 'EXPORT')), human);
  assert.equal(exported.record.symbol, 'TEST');
  const rm = confirm(service, target('WATCHLIST', c));
  service.remove(rm, human);
  assert.equal(watch.search({}, actor).total, 0);
  assert.equal(store.require('watchlist', c.id).title, '');
  const added = watch.add(fields, actor);
  assert.equal(added.revision, 3);
  assert.throws(() => watch.remove({ id: c.id, revision: c.revision }, actor), {
    code: 'VERSION_CONFLICT',
  });
  assert.throws(() => service.remove(rm, human), stale);
  assert.equal(watch.search({}, actor).total, 1);
});
test('record integrity rejects corrupt text and base64 but preserves PDF and image hash conventions', (t) => {
  const { file, service } = setup(t);
  for (const mimeType of ['image/png', 'application/pdf']) {
    const raw = Buffer.from('synthetic bytes');
    const dataBase64 = raw.toString('base64');
    const checksum = createHash('sha256')
      .update(mimeType === 'application/pdf' ? raw : dataBase64)
      .digest('hex');
    const row = file({ content: undefined, dataBase64, bytes: raw.length, mimeType, checksum });
    const exported = service.export(confirm(service, target('FILE', row, 'EXPORT')), human);
    assert.equal(exported.record.dataBase64, dataBase64);
  }
  for (const row of [
    file({ content: 'tampered' }),
    file({ dataBase64: 'AA==' }),
    file({ content: undefined, dataBase64: '***', bytes: 0 }),
  ])
    assert.throws(() => service.prepare(target('FILE', row), human), {
      code: 'PERSONAL_RECORD_INVALID',
    });
});
test('record cancellations during audit roll back deletion and one-use acknowledgement', (t) => {
  const { file, store, service } = setup(t);
  const row = file();
  const input = confirm(service, target('FILE', row));
  const controller = new AbortController();
  const original = store.append.bind(store);
  store.append = (event) => {
    original(event);
    controller.abort();
  };
  assert.throws(() => service.remove(input, { ...human, signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.deepEqual(store.require('file', row.id), row);
  assert.equal(store.events().length, 0);
  assert.equal(store.list('personalRecordReceipt').length, 0);
});
test('record field previews bind session, action and stored body even if a valid digest is copied', (t) => {
  const { store } = setup(t);
  const fields = createPersonalDataAdapter(store, Date.now);
  store.put(
    'profile',
    'local',
    { displayName: 'name', bio: 'sensitive', mode: 'LOCAL_SINGLE_USER' },
    0,
  );
  const p = fields.prepare(
    { categories: ['PROFILE'], action: 'CLEAR' },
    { ...human, allowedScopes: [] },
  );
  const input = { id: p.id, digest: p.digest, humanReviewed: true };
  assert.throws(
    () => fields.clear(input, { ...human, humanSessionId: 'other', allowedScopes: [] }),
    { code: 'PERSONAL_DATA_PREVIEW_STALE' },
  );
  store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.preview.items[0].count',111) WHERE kind='personalDataPreview' AND id=?",
    )
    .run(p.id);
  assert.throws(() => fields.clear(input, { ...human, allowedScopes: [] }), {
    code: 'PERSONAL_DATA_PREVIEW_STALE',
  });
  assert.equal(store.require('profile', 'local').bio, 'sensitive');
});

test('record listing reads metadata without decoding unselected bodies and still rejects a corrupt selection', (t) => {
  const { file, service, store } = setup(t);
  const broken = file({ name: 'corrupt.txt', content: 'mismatched secret' });
  const safe = file({ name: 'healthy.md' });
  const original = store.get.bind(store);
  store.get = () => assert.fail('metadata listing should not hydrate payloads');
  const page = service.list({ ...access('FILE'), offset: 0 }, human);
  assert.deepEqual(page.items.map((x) => x.label).sort(), ['corrupt.txt', 'healthy.md']);
  assert.doesNotMatch(JSON.stringify(page), /mismatched secret/);
  store.get = original;
  assert.throws(() => service.prepare(target('FILE', broken), human), {
    code: 'PERSONAL_RECORD_INVALID',
  });
  assert.ok(service.prepare(target('FILE', safe), human).ticket);
});
