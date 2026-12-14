import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createWorkspaceFeatures } from '../workspace-features.js';

function fixture(t, overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'workspace-ports-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  let now = Date.parse('2026-12-06T12:00:00Z');
  const workspace = createWorkspaceFeatures({
    store,
    limits: { imageBytes: 1024, textFileBytes: 20000, listLimit: 200 },
    scheduler: { minIntervalMs: 60000, enabled: false },
    now: () => now,
    sessions: {},
    researchBrief: async () => ({
      symbols: ['TEST'],
      results: [
        { symbol: 'TEST', sections: { quote: { mode: 'synthetic', source: 'fixture', data: [] } } },
      ],
    }),
    fail: (code, message, status) => new TradingError(code, message, status),
    ...overrides,
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const chat = (value) =>
    store.put(
      'chat',
      crypto.randomUUID(),
      {
        title: 'Research',
        pinned: false,
        archived: false,
        status: 'IDLE',
        messages: [],
        piMessages: [],
        events: [],
        ...value,
      },
      0,
    );
  return {
    store,
    workspace,
    chat,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('workspace boundary rejects hidden capabilities and keeps internal session payloads out of search', (t) => {
  const f = fixture(t);
  const row = f.chat({
    messages: [{ role: 'user', content: 'find me' }],
    piMessages: [{ secret: 'runtime internals' }],
    events: [{ detail: 'internal' }],
  });
  const result = f.workspace.searchChats({ query: 'find' });
  assert.equal(result.items[0].id, row.id);
  assert.equal(result.items[0].piMessages, undefined);
  assert.equal(result.items[0].messages, undefined);
  assert.equal(result.items[0].events, undefined);
  assert.equal(f.workspace.ports, undefined);
  assert.equal(f.workspace.sessions, undefined);
  assert.throws(() => f.workspace.searchChats({ operation: 'order.submit' }), {
    code: 'INVALID_INPUT',
  });
  assert.throws(
    () => f.workspace.updateProfile({ revision: 0, displayName: 'Me', accountId: 'DU1' }),
    { code: 'INVALID_INPUT' },
  );
});

test('share token is not persisted, does not reveal source metadata, and expiration is enforced', (t) => {
  const f = fixture(t);
  const row = f.chat({ messages: [{ role: 'assistant', content: 'Public snapshot' }] });
  const share = f.workspace.createShare({
    sourceType: 'chat',
    sourceId: row.id,
    expiresInHours: 1,
  });
  const token = share.urlPath.split('/').at(-1);
  assert.notEqual(share.id, token);
  assert(!JSON.stringify(f.store.list('share')).includes(token));
  assert.equal(f.workspace.readShare(token).sourceId, undefined);
  assert.equal(f.workspace.listShares()[0].content, undefined);
  f.advance(3600000);
  assert.throws(() => f.workspace.readShare(token), { code: 'NOT_FOUND' });
  assert.throws(() => f.workspace.readShare('../arbitrary'), { code: 'NOT_FOUND' });
});

test('fork fences native-session completion against concurrent source edits', async (t) => {
  let complete;
  const wait = new Promise((resolve) => {
    complete = resolve;
  });
  const f = fixture(t, {
    sessions: {
      fork: async () => {
        await wait;
        return { forked: true };
      },
    },
  });
  const row = f.chat({
    messages: [{ role: 'user', content: 'Original', nativeUserEntryId: 'entry-1' }],
  });
  const fork = f.workspace.forkChat({
    id: row.id,
    revision: row.revision,
    messageIndex: 0,
    replacement: 'Changed',
  });
  f.store.put('chat', row.id, { ...row, deleted: true }, row.revision);
  complete();
  await assert.rejects(fork, { code: 'CHAT_BUSY' });
  assert.equal(f.store.list('chat').length, 1);
});

test('cancelled or superseded brief cannot save a report or notification and releases its lock', async (t) => {
  let complete;
  const wait = new Promise((resolve) => {
    complete = resolve;
  });
  const f = fixture(t, {
    researchBrief: async () => {
      await wait;
      return {
        symbols: ['TEST'],
        results: [
          {
            symbol: 'TEST',
            sections: { quote: { mode: 'synthetic', source: 'fixture', data: [] } },
          },
        ],
      };
    },
  });
  const brief = f.workspace.createBrief({
    name: 'Daily',
    symbols: ['TEST'],
    intervalMs: 60000,
    enabled: true,
  });
  const run = f.workspace.runBrief(brief.id);
  f.workspace.updateBrief({ id: brief.id, revision: brief.revision, enabled: false });
  complete();
  await assert.rejects(run, { code: 'VERSION_CONFLICT' });
  assert.deepEqual(f.store.list('file'), []);
  assert.deepEqual(f.store.list('notification'), []);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(f.workspace.runBrief(brief.id, controller.signal), { name: 'AbortError' });
  assert.deepEqual(f.store.list('file'), []);
  assert.deepEqual(f.store.list('notification'), []);
});

test('research brief manual/scheduled diagnostics join files, notifications and actual SQLite readback', async (t) => {
  let observed;
  const f = fixture(t, {
    researchBrief: async (_args, _signal, correlation) => {
      observed = { ...correlation };
      correlation.traceId = 'source-mutated';
      return {
        symbols: ['TEST'],
        results: [{ symbol: 'TEST', sections: { quote: { mode: 'synthetic', data: [] } } }],
      };
    },
  });
  const brief = f.workspace.createBrief({
    name: 'Synthetic brief',
    symbols: ['TEST'],
    intervalMs: 60000,
    enabled: true,
  });
  const result = await f.workspace.runBrief(brief.id, undefined, true, 'manual-brief-request');
  const d = result.brief.diagnostics;
  assert.equal(d.traceId, 'manual-brief-request');
  assert.equal(d.trigger, 'MANUAL');
  assert.deepEqual(d.accounts, []);
  assert.deepEqual(observed, { traceId: d.traceId, taskId: d.taskId });
  assert.deepEqual(result.notification.diagnostics, d);
  const events = f.store
    .events()
    .filter((event) => event.diagnostics?.taskId === d.taskId)
    .reverse();
  assert.deepEqual(
    events.map((event) => event.status),
    ['STARTED', 'OK'],
  );
  assert.equal(events[1].fileId, result.fileId);
  assert.match(f.store.require('file', result.fileId).content, /Synthetic brief/);
  f.advance(60000);
  const scheduled = await f.workspace.runBrief(brief.id, undefined, false);
  assert.equal(scheduled.brief.diagnostics.trigger, 'SCHEDULED');
  assert.equal(scheduled.brief.diagnostics.traceId, scheduled.brief.diagnostics.taskId);
  assert.notEqual(scheduled.brief.diagnostics.taskId, d.taskId);
  assert.doesNotMatch(JSON.stringify(f.store.events()), /source-mutated/);
  const path = f.store.db.prepare('PRAGMA database_list').get().file;
  const second = new TradingStore(path);
  try {
    assert.deepEqual(second.require('brief', brief.id).diagnostics, scheduled.brief.diagnostics);
  } finally {
    second.close();
  }
});

test('research brief failures, cancellation and concurrent pause retain safe audits without late reports', async (t) => {
  let finish;
  let mode = 'wait';
  const f = fixture(t, {
    researchBrief: async () => {
      if (mode === 'fail') throw Object.assign(Error('private-provider'), { code: 'private-code' });
      await new Promise((resolve) => {
        finish = resolve;
      });
      return {
        symbols: ['TEST'],
        results: [{ symbol: 'TEST', sections: { quote: { data: [] } } }],
      };
    },
  });
  const brief = f.workspace.createBrief({
    name: 'Synthetic',
    symbols: ['TEST'],
    intervalMs: 60000,
    enabled: true,
  });
  const controller = new AbortController();
  const cancelled = f.workspace.runBrief(brief.id, controller.signal, true, 'brief-cancel');
  await assert.rejects(f.workspace.runBrief(brief.id), { code: 'BRIEF_BUSY' });
  controller.abort(Error('private-abort'));
  finish();
  await assert.rejects(cancelled);
  assert.deepEqual(f.workspace.listBriefs()[0], brief);
  const late = f.workspace.runBrief(brief.id, undefined, true, 'brief-pause');
  const paused = f.workspace.updateBrief({
    id: brief.id,
    revision: brief.revision,
    enabled: false,
  });
  finish();
  await assert.rejects(late, { code: 'VERSION_CONFLICT' });
  assert.deepEqual(f.workspace.listBriefs()[0], paused);
  mode = 'fail';
  await assert.rejects(f.workspace.runBrief(brief.id, undefined, true, 'brief-fail'));
  assert.equal(f.workspace.listBriefs()[0].lastError.code, 'BRIEF_FAILED');
  assert.deepEqual(
    f.store
      .events()
      .filter((event) => event.operation === 'brief.run')
      .reverse()
      .map((event) => event.status),
    ['STARTED', 'ABORTED', 'STARTED', 'DISCARDED', 'STARTED', 'FAILED'],
  );
  assert.equal(f.store.list('file').length, 0);
  assert.equal(f.store.list('notification').length, 0);
  assert.doesNotMatch(
    JSON.stringify(f.store.events()),
    /private-provider|private-code|private-abort/,
  );
});

test('research brief start/end audit faults roll back results and invalid persisted metadata rejects before source reads', async (t) => {
  const f = fixture(t);
  const brief = f.workspace.createBrief({
    name: 'Synthetic',
    symbols: ['TEST'],
    intervalMs: 60000,
    enabled: true,
  });
  const append = f.store.append.bind(f.store);
  f.store.append = () => {
    throw Error('audit unavailable');
  };
  await assert.rejects(f.workspace.runBrief(brief.id), /audit unavailable/);
  assert.deepEqual(f.workspace.listBriefs()[0], brief);
  f.store.append = (event) => {
    if (event.status === 'OK') throw Error('terminal audit unavailable');
    append(event);
  };
  await assert.rejects(f.workspace.runBrief(brief.id));
  assert.equal(f.store.list('file').length, 0);
  assert.equal(f.store.list('notification').length, 0);
  assert.deepEqual(
    f.store
      .events()
      .reverse()
      .map((event) => event.status),
    ['STARTED', 'FAILED'],
  );
  f.store.append = append;
  assert.throws(() => f.workspace.runBrief(brief.id, undefined, true, 'invalid id'), {
    code: 'INVALID_INPUT',
  });
  const row = f.store.require('brief', brief.id);
  f.store.put('brief', brief.id, { ...row, diagnostics: { traceId: 'bad' } }, row.revision);
  const corrupt = f.store.require('brief', brief.id);
  await assert.rejects(f.workspace.runBrief(brief.id), { code: 'BRIEF_RECORD_INVALID' });
  assert.deepEqual(f.store.require('brief', brief.id), corrupt);
});
