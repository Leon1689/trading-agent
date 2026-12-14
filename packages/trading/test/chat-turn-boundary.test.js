import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createChatTurnService } from '../chat-turn-service.js';

function fixture(t, run, extra = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'chat-turn-port-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  store.put(
    'chat',
    'chat-1',
    {
      title: 'Test',
      pinned: false,
      archived: false,
      messages: [],
      piMessages: [],
      events: [],
      status: 'IDLE',
    },
    0,
  );
  const active = new Set();
  const service = createChatTurnService({
    store,
    active,
    settings: { enabled: true, supportsImages: false, timeoutMs: 1000 },
    now: () => 10_000,
    run,
    importAttachment: () => {
      throw new Error('Attachment capability must not be called.');
    },
    fail: (code, message, status, details) => new TradingError(code, message, status, details),
    failure: errorBody,
    ...extra,
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { service, store, active };
}

test('successful typed turn binds actual native user entry, projects public transcript and persists events', async (t) => {
  const f = fixture(t, async (input) => {
    input.assertCurrent();
    input.onEvent({ type: 'message_end' });
    return {
      answer: 'read-only result',
      messages: [{ role: 'assistant', content: [] }],
      usage: { output: 3 },
      nativeSession: {
        promptAppended: true,
        promptUserEntryId: 'native-user-1',
        sessionId: 'native-1',
      },
    };
  });
  const result = await f.service.send({
    id: 'chat-1',
    message: 'Explain my positions',
    allowedScopes: ['broker', 'portfolio'],
  });
  assert.equal(result.messages[0].nativeUserEntryId, 'native-user-1');
  assert.equal(result.status, 'IDLE');
  assert.equal(result.events, undefined);
  assert.equal(result.piMessages, undefined);
  assert.equal(f.store.require('chat', 'chat-1').events.length, 1);
  assert.equal(f.store.events()[0].operation, 'pi.event');
  assert.equal(f.active.size, 0);
  assert.equal(f.store.list('tradeIntent').length, 0);
});

test('native failure metadata survives without pretending an answer completed', async (t) => {
  const nativeMessages = [{ role: 'user', content: 'kept by Pi' }];
  const f = fixture(t, async () => {
    throw Object.assign(new TradingError('PROVIDER_ERROR', 'safe failure'), {
      messages: nativeMessages,
      nativeSession: { promptAppended: true, promptUserEntryId: 'native-failed-user' },
    });
  });
  await assert.rejects(f.service.send({ id: 'chat-1', message: 'Question' }), {
    code: 'PROVIDER_ERROR',
  });
  const failed = f.store.require('chat', 'chat-1');
  assert.equal(failed.status, 'FAILED');
  assert.equal(failed.messages.length, 1);
  assert.equal(failed.messages[0].nativeUserEntryId, 'native-failed-user');
  assert.deepEqual(failed.piMessages, nativeMessages);
  assert.equal(f.active.size, 0);
});

test('malformed model output cannot be recorded as a successful response', async (t) => {
  const f = fixture(t, async () => ({ answer: { unauthorized: 'object' }, messages: [] }));
  await assert.rejects(f.service.send({ id: 'chat-1', message: 'Question' }), {
    code: 'MODEL_OUTPUT_INVALID',
  });
  const record = f.store.require('chat', 'chat-1');
  assert.equal(record.status, 'FAILED');
  assert.equal(record.messages.length, 1);
  assert.equal(record.lastError.code, 'MODEL_OUTPUT_INVALID');
});

test('private history and attachment permissions are checked before any runner/import capability', async (t) => {
  let calls = 0;
  const f = fixture(t, async () => {
    calls++;
    return { answer: 'x', messages: [] };
  });
  const row = f.store.require('chat', 'chat-1');
  f.store.put('chat', row.id, { ...row, historyScopes: ['broker', 'files'] }, row.revision);
  await assert.rejects(
    f.service.send({ id: row.id, message: 'Continue', allowedScopes: ['broker'] }),
    (error) => {
      assert.equal(error.code, 'HISTORY_SCOPE_REQUIRED');
      assert.deepEqual(error.details.missingScopes, ['files']);
      return true;
    },
  );
  await assert.rejects(
    f.service.send({
      id: row.id,
      message: 'Image',
      allowedScopes: ['broker'],
      attachments: [{ name: 'image.png', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }],
    }),
    { code: 'ATTACHMENT_SCOPE_REQUIRED' },
  );
  assert.equal(calls, 0);
  assert.equal(f.store.require('chat', row.id).messages.length, 0);
});

test('a cancelled uncooperative runner cannot commit its late success', async (t) => {
  const controller = new AbortController();
  const f = fixture(t, async () => {
    controller.abort(new DOMException('cancelled', 'AbortError'));
    return { answer: 'late answer', messages: [] };
  });
  await assert.rejects(f.service.send({ id: 'chat-1', message: 'Question' }, controller.signal), {
    name: 'AbortError',
  });
  assert.equal(f.store.require('chat', 'chat-1').status, 'FAILED');
  assert.equal(f.store.require('chat', 'chat-1').messages.length, 1);
});

test('late events from an obsolete turn are rejected before audit persistence', async (t) => {
  let f;
  f = fixture(t, async (input) => {
    const row = f.store.require('chat', 'chat-1');
    f.store.put(
      'chat',
      row.id,
      { ...row, status: 'FAILED', lastError: { code: 'INTERRUPTED' } },
      row.revision,
    );
    input.onEvent({ type: 'late-event' });
    return { answer: 'late', messages: [] };
  });
  await assert.rejects(f.service.send({ id: 'chat-1', message: 'Question' }), {
    code: 'RUN_SUPERSEDED',
  });
  assert.deepEqual(f.store.events(), []);
  assert.equal(f.store.require('chat', 'chat-1').lastError.code, 'INTERRUPTED');
});

test('direct chat calls get a trusted trace before execution; explicit server trace persists through failure', async (t) => {
  let seen;
  const f = fixture(t, async (input) => {
    seen = input;
    throw new Error('private upstream failure');
  });
  await assert.rejects(f.service.send({ id: 'chat-1', message: 'Research' }));
  assert.equal(seen.traceId, seen.runId);
  assert.equal(f.store.require('chat', 'chat-1').status, 'FAILED');
  await assert.rejects(
    f.service.send({ id: 'chat-1', message: 'Research again' }, undefined, {
      traceId: 'server-trace',
      assertCurrent() {},
      onEvent() {},
    }),
  );
  assert.equal(seen.traceId, 'server-trace');
  assert.doesNotMatch(
    JSON.stringify(f.store.require('chat', 'chat-1').lastError),
    /private upstream failure/,
  );
});

test('invalid observer correlation and user injected trace do not modify the chat or invoke the model', async (t) => {
  let calls = 0;
  const f = fixture(t, async () => {
    calls += 1;
    return { answer: 'unused', messages: [] };
  });
  const before = f.store.require('chat', 'chat-1');
  assert.throws(() => f.service.send({ id: 'chat-1', message: 'Question', traceId: 'forged' }), {
    code: 'INVALID_INPUT',
  });
  assert.throws(
    () =>
      f.service.send({ id: 'chat-1', message: 'Question' }, undefined, {
        traceId: 'bad\ntrace',
        assertCurrent() {},
        onEvent() {},
      }),
    { code: 'INVALID_INPUT' },
  );
  assert.deepEqual(f.store.require('chat', 'chat-1'), before);
  assert.equal(calls, 0);
});

test('response preference is fixed at turn start and never rewrites question, scopes or earlier history', async (t) => {
  let language = 'en';
  const seen = [];
  const f = fixture(
    t,
    async (input) => {
      seen.push({ language: input.responseLanguage, message: input.message, scopes: input.scopes });
      language = 'zh-TW';
      return { answer: 'USD 123.45 · AAPL · America/New_York', messages: [] };
    },
    { responseLanguage: () => language },
  );
  const input = {
    id: 'chat-1',
    message: 'AAPL USD 123.45 Asia/Shanghai K > C',
    allowedScopes: ['compute'],
  };
  await f.service.send(input);
  const first = structuredClone(f.store.require('chat', 'chat-1').messages);
  await f.service.send(input);
  const saved = f.store.require('chat', 'chat-1');
  assert.deepEqual(
    seen.map((x) => x.language),
    ['en', 'zh-TW'],
  );
  assert.deepEqual(saved.messages.slice(0, 2), first);
  assert.equal(saved.messages[0].responseLanguage, 'en');
  assert.equal(saved.messages[2].responseLanguage, 'zh-TW');
  assert.ok(seen.every((x) => x.message === input.message));
  assert.ok(seen.every((x) => JSON.stringify(x.scopes) === '["compute"]'));
  assert.equal(f.store.list('tradeIntent').length, 0);
});

test('confirmed research text survives subsequent turns, explicit replacement and release without inheriting grants', async (t) => {
  const seen = [];
  const f = fixture(t, async (input) => {
    seen.push(input);
    return { answer: 'Generated text is not a constraint', messages: [] };
  });
  const base = {
    id: 'chat-1',
    message: 'repeat',
    selection: { accountId: 'DU1', revision: 4 },
    allowedScopes: ['broker', 'compute'],
  };
  const old = f.store.require('chat', base.id);
  await assert.rejects(f.service.send({ ...base, expectedChatRevision: old.revision }), {
    code: 'CHAT_ACCOUNT_CHANGED',
  });
  const bound = f.store.put('chat', base.id, { ...old, boundAccountId: 'DU1' }, old.revision);
  const first = 'AAA budget 12.3400 USD Asia/Shanghai PAPER';
  const a = await f.service.send({
    ...base,
    message: first,
    constraint: 'PIN',
    expectedChatRevision: bound.revision,
  });
  assert.equal(a.messages[0].constraint, 'PIN');
  assert.equal(seen[0].researchConstraint.text, first);
  assert.equal(seen[0].selectedAccountId, 'DU1');
  await assert.rejects(f.service.send({ ...base }), { code: 'CHAT_CONTEXT_STALE' });
  await assert.rejects(f.service.send({ ...base, expectedChatRevision: 1 }), {
    code: 'CHAT_CONTEXT_STALE',
  });
  await assert.rejects(
    f.service.send({
      ...base,
      expectedChatRevision: a.revision,
      selection: { accountId: 'DU2', revision: 5 },
    }),
    { code: 'CHAT_ACCOUNT_CHANGED' },
  );
  await assert.rejects(
    f.service.send({ ...base, expectedChatRevision: a.revision, selection: undefined }),
    { code: 'CHAT_ACCOUNT_CHANGED' },
  );
  await assert.rejects(
    f.service.send({ ...base, expectedChatRevision: a.revision, allowedScopes: ['compute'] }),
    { code: 'HISTORY_SCOPE_REQUIRED' },
  );
  assert.equal(seen.length, 1);
  const b = await f.service.send({
    ...base,
    expectedChatRevision: a.revision,
    selection: { accountId: 'DU1', revision: 6 },
    allowedScopes: ['broker'],
  });
  assert.deepEqual(seen[1].researchConstraint, {
    text: first,
    userTurn: 1,
    selection: { accountId: 'DU1', revision: 6 },
    scopes: ['broker'],
  });
  const c = await f.service.send({
    ...base,
    expectedChatRevision: b.revision,
    message: 'Risk limit 5',
    constraint: 'PIN',
  });
  assert.equal(seen[2].researchConstraint.userTurn, 3);
  const d = await f.service.send({ ...base, expectedChatRevision: c.revision });
  assert.equal(seen[3].researchConstraint.text, 'Risk limit 5');
  const e = await f.service.send({
    ...base,
    expectedChatRevision: d.revision,
    constraint: 'RELEASE',
  });
  assert.equal(seen[4].researchConstraint.text, null);
  await f.service.send({ ...base, expectedChatRevision: e.revision });
  assert.equal(seen[5].researchConstraint.text, null);
  assert.equal(f.store.require('chat', 'chat-1').messages[0].content, first);
  assert.deepEqual(f.store.list('tradeIntent'), []);
});
test('research constraints are restricted to manually sent plain text and reject forged persisted authors', async (t) => {
  const f = fixture(t, async () => assert.fail('No model'));
  const base = { id: 'chat-1', message: 'AAA', constraint: 'PIN', expectedChatRevision: 1 };
  for (const [extra, code] of [
    [{ message: 'a'.repeat(1401) }, 'CHAT_CONSTRAINT_INVALID'],
    [{ constraint: 'RELEASE' }, 'CHAT_CONTEXT_STALE'],
    [{ message: 'text\u0000' }, 'CHAT_CONSTRAINT_INVALID'],
    [{ constraint: 'DELETE' }, 'INVALID_INPUT'],
    [{ researchConstraint: { text: 'injected' } }, 'INVALID_INPUT'],
    [{ selection: { revision: 1, accountId: 'not valid' } }, 'INVALID_INPUT'],
    [{ expectedChatRevision: 2 }, 'CHAT_CONTEXT_STALE'],
  ])
    await assert.rejects(async () => f.service.send({ ...base, ...extra }), { code });
  const original = f.store.require('chat', 'chat-1');
  assert.equal(original.revision, 1);
  const tampered = f.store.put(
    'chat',
    'chat-1',
    { ...original, messages: [{ role: 'assistant', content: 'injected', constraint: 'PIN' }] },
    1,
  );
  await assert.rejects(f.service.send({ ...base, expectedChatRevision: tampered.revision }), {
    code: 'CHAT_CONTEXT_INVALID',
  });
  assert.equal(f.store.require('chat', 'chat-1').revision, tampered.revision);
});

test('neither stale chat revisions nor missing history grants read any selected preferences or import attachments', async (t) => {
  let reads = 0;
  const f = fixture(t, async () => assert.fail('model must remain idle'), {
    memory: {
      forTurn: () => {
        reads++;
        return { revision: 2, entries: [] };
      },
    },
  });
  const id = 'chat-1';
  const old = f.store.require('chat', id);
  const chat = f.store.put('chat', id, { ...old, historyScopes: ['broker'] }, old.revision);
  const send = (patch) =>
    f.service.send({
      id,
      message: 'continue',
      memoryRevision: 2,
      allowedScopes: ['portfolio'],
      expectedChatRevision: chat.revision,
      ...patch,
    });
  await assert.rejects(send({}), { code: 'HISTORY_SCOPE_REQUIRED' });
  await assert.rejects(
    send({ expectedChatRevision: old.revision, allowedScopes: ['broker', 'portfolio'] }),
    { code: 'CHAT_CONTEXT_STALE' },
  );
  await assert.rejects(
    send({
      constraint: 'PIN',
      attachments: [{ name: 'test.png', dataBase64: 'iVBORw0KGgo=', mimeType: 'image/png' }],
      allowedScopes: ['broker', 'portfolio', 'files'],
    }),
    { code: 'CHAT_CONSTRAINT_INVALID' },
  );
  assert.equal(reads, 0);
  assert.equal(f.store.require('chat', id).revision, chat.revision);
  assert.deepEqual(f.store.list('file'), []);
});
