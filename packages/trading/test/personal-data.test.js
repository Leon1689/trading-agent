import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createPersonalDataAdapter } from '../../infrastructure/src/personal-data-adapter.ts';
import { createResearchMemoryAdapter } from '../../infrastructure/src/research-memory-adapters.ts';
const human = { authority: 'HUMAN_UI', allowedScopes: ['portfolio'] };
const request = (preview) => ({ id: preview.id, digest: preview.digest, humanReviewed: true });
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'personal-data-'));
  const store = new TradingStore(join(home, 'db.sqlite'));
  let at = Date.parse('2026-12-09T12:00:00Z');
  const service = createPersonalDataAdapter(store, () => at);
  store.put(
    'profile',
    'local',
    {
      displayName: 'Synthetic name',
      bio: 'Private bio',
      mode: 'LOCAL_SINGLE_USER',
      legacyMetadata: 'keep-unknown',
    },
    0,
  );
  store.put('settings', 'display', { language: 'en', timezone: 'UTC' }, 0);
  const memories = createResearchMemoryAdapter(store, () => at);
  memories.save(
    {
      category: 'RESEARCH',
      text: 'private preference',
      sourceNote: 'synthetic user input',
      revision: 0,
      allowedScopes: ['portfolio'],
    },
    human,
  );
  for (const kind of [
    'tradeIntent',
    'snapshot',
    'ledgerAccountBinding',
    'approval',
    'chat',
    'file',
    'riskLimit',
  ])
    store.put(kind, 'protected', { marker: kind }, 0);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    store,
    service,
    memories,
    advance: (ms) => {
      at += ms;
    },
  };
}
test('selected exports require independent scope, omit unknown fields, and never read the complete store', (t) => {
  const { store, service } = fixture(t);
  assert.throws(
    () =>
      service.prepare(
        { categories: ['PROFILE'], action: 'EXPORT' },
        { authority: 'MODEL', allowedScopes: [] },
      ),
    { code: 'HUMAN_REQUIRED' },
  );
  assert.throws(
    () =>
      service.prepare(
        { categories: ['RESEARCH_MEMORY'], action: 'EXPORT' },
        { authority: 'HUMAN_UI', allowedScopes: [] },
      ),
    { code: 'MEMORY_SCOPE_REQUIRED' },
  );
  const p = service.prepare(
    { categories: ['PROFILE', 'RESEARCH_MEMORY'], action: 'EXPORT' },
    human,
  );
  const output = service.export(request(p), human);
  assert.equal(output.scope, 'SELECTED_PERSONAL_FIELDS');
  assert.equal(output.records[0].data.displayName, 'Synthetic name');
  assert.equal(output.records[1].data.entries[0].text, 'private preference');
  assert.doesNotMatch(JSON.stringify(output), /legacyMetadata|keep-unknown|protected/);
  assert.equal(store.require('profile', 'local').bio, 'Private bio');
  assert.throws(() => service.export(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
});
test('clear advances versions atomically, preserves unknown metadata and all protected records, and does not audit private values', (t) => {
  const { store, service, memories } = fixture(t);
  const protectedRows = store.db
    .prepare("SELECT * FROM records WHERE kind NOT IN ('profile','settings','researchMemory')")
    .all();
  const events = store.events(100);
  const p = service.prepare(
    { categories: ['PROFILE', 'DISPLAY', 'RESEARCH_MEMORY'], action: 'CLEAR' },
    human,
  );
  const result = service.clear(request(p), human);
  assert.equal(result.erasedFromBackups, false);
  assert.equal(store.require('profile', 'local').displayName, '个人研究者');
  assert.equal(store.require('profile', 'local').bio, '');
  assert.equal(store.require('profile', 'local').legacyMetadata, 'keep-unknown');
  assert.equal(store.require('settings', 'display').timezone, 'Asia/Shanghai');
  assert.deepEqual(memories.read({ allowedScopes: ['portfolio'] }, human).entries, []);
  assert.throws(() => memories.forTurn(1), { code: 'MEMORY_CHANGED' });
  assert.deepEqual(
    store.db
      .prepare(
        "SELECT * FROM records WHERE kind NOT IN ('profile','settings','researchMemory','personalDataPreview')",
      )
      .all(),
    protectedRows,
  );
  const later = store.events(100);
  assert.equal(later.length, events.length + 1);
  assert.deepEqual(later.slice(1), events);
  assert.doesNotMatch(
    JSON.stringify(later[0]),
    /Private bio|private preference|Synthetic name|keep-unknown/,
  );
  assert.throws(() => service.clear(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
});
test('changed revisions, changed bytes, expired/replayed/action-swapped previews and withdrawn grants fail before mutation', (t) => {
  const { store, service, advance } = fixture(t);
  const prepare = () =>
    service.prepare({ categories: ['PROFILE', 'RESEARCH_MEMORY'], action: 'CLEAR' }, human);
  let p = prepare();
  assert.throws(() => service.clear({ ...request(p), humanReviewed: false }, human), {
    code: 'CONFIRMATION_REQUIRED',
  });
  assert.throws(() => service.export(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
  assert.throws(() => service.clear({ ...request(p), digest: '0'.repeat(64) }, human), {
    code: 'PERSONAL_DATA_PREVIEW_STALE',
  });
  assert.throws(() => service.clear(request(p), { authority: 'HUMAN_UI', allowedScopes: [] }), {
    code: 'MEMORY_SCOPE_REQUIRED',
  });
  store.put('profile', 'local', { ...store.require('profile', 'local'), bio: 'updated' }, 1);
  assert.throws(() => service.clear(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
  p = prepare();
  store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.bio','outside mutation') WHERE kind='profile'",
    )
    .run();
  assert.throws(() => service.clear(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
  p = prepare();
  advance(300000);
  assert.throws(() => service.clear(request(p), human), { code: 'PERSONAL_DATA_PREVIEW_STALE' });
  assert.equal(store.require('profile', 'local').bio, 'outside mutation');
  assert.equal(store.require('researchMemory', 'personal').entries.length, 1);
});
test('audit failure rolls back cleared values and preview consumption, allowing a safe retry', (t) => {
  const { store, service } = fixture(t);
  const p = service.prepare({ categories: ['PROFILE', 'RESEARCH_MEMORY'], action: 'CLEAR' }, human);
  const before = store.db.prepare('SELECT * FROM records ORDER BY kind,id').all();
  const original = store.append.bind(store);
  store.append = () => {
    throw new Error('synthetic audit failure');
  };
  assert.throws(() => service.clear(request(p), human), /audit failure/);
  assert.deepEqual(store.db.prepare('SELECT * FROM records ORDER BY kind,id').all(), before);
  store.append = original;
  assert.equal(service.clear(request(p), human).cleared.length, 2);
});
test('an interrupted clear leaves selected records and preview intact', (t) => {
  const { store, service } = fixture(t);
  const p = service.prepare({ categories: ['PROFILE'], action: 'CLEAR' }, human);
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => service.clear(request(p), { ...human, signal: controller.signal }));
  assert.equal(store.require('profile', 'local').bio, 'Private bio');
  assert.equal(store.require('personalDataPreview', p.id).used, false);
});
