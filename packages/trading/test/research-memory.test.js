import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingService } from '../service.js';
import { createResearchMemoryAdapter } from '../../infrastructure/src/research-memory-adapters.ts';
import { researchMemoryPrompt } from '../../application/src/research-memory.ts';
const human = { authority: 'HUMAN_UI' };
const access = { allowedScopes: ['portfolio'] };
const content = {
  category: 'RESEARCH',
  text: '先列单位与来源日期。',
  sourceNote: '由我明确填写的研究习惯',
};
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'research-memory-'));
  const path = join(dir, 'data.sqlite');
  let store = new TradingStore(path);
  let time = Date.parse('2026-12-06T00:00:00Z');
  const adapter = () => createResearchMemoryAdapter(store, () => time);
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    memory: adapter(),
    reopen() {
      store.close();
      store = new TradingStore(path);
      return adapter();
    },
    advance() {
      time += 1000;
    },
  };
}
test('memory access and mutation require human UI and an independent private research grant', (t) => {
  const f = fixture(t);
  assert.throws(() => f.memory.read({ allowedScopes: [] }, human), {
    code: 'MEMORY_SCOPE_REQUIRED',
  });
  assert.throws(
    () => f.memory.save({ ...access, ...content, revision: 0 }, { authority: 'MODEL' }),
    { code: 'HUMAN_REQUIRED' },
  );
  assert.throws(() => f.memory.read({ ...access, actor: 'human' }, human), {
    code: 'INVALID_INPUT',
  });
  assert.throws(() => f.memory.save({ ...access, ...content, revision: 0, text: ' ' }, human), {
    code: 'INVALID_INPUT',
  });
  const controller = new AbortController();
  controller.abort();
  assert.throws(() => f.memory.read(access, { ...human, signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.equal(f.store.get('researchMemory', 'personal'), null);
});
test('preferences persist across reopen, carry user provenance and revision, and delete without leaving active text', (t) => {
  const f = fixture(t);
  const first = f.memory.save({ ...access, ...content, revision: 0 }, human);
  const entry = first.entries[0];
  assert.equal(first.revision, 1);
  assert.equal(entry.version, 1);
  assert.equal(entry.source.kind, 'USER_ENTRY');
  const reopened = f.reopen();
  assert.deepEqual(reopened.read(access, human), first);
  f.advance();
  const second = reopened.save(
    { ...access, ...content, id: entry.id, revision: first.revision, text: '改为先说明风险。' },
    human,
  );
  assert.equal(second.entries[0].version, 2);
  assert.equal(second.entries[0].createdAt, entry.createdAt);
  assert.notEqual(second.entries[0].updatedAt, entry.updatedAt);
  assert.throws(() => reopened.save({ ...access, ...content, id: entry.id, revision: 1 }, human), {
    code: 'VERSION_CONFLICT',
  });
  assert.throws(
    () => reopened.remove({ ...access, id: entry.id, revision: 2, confirmed: false }, human),
    { code: 'INVALID_INPUT' },
  );
  const removed = reopened.remove({ ...access, id: entry.id, revision: 2, confirmed: true }, human);
  assert.deepEqual(removed.entries, []);
  assert.equal(removed.revision, 3);
  const raw = f.store.db.prepare("SELECT body FROM records WHERE kind='researchMemory'").get().body;
  assert.equal(raw.includes('改为先说明风险'), false);
  const audit = JSON.stringify(f.store.events());
  assert.equal(audit.includes(content.text), false);
  assert.equal(audit.includes(content.sourceNote), false);
});
test('memory changes and their audit are atomic, and corrupt stored identities cannot be read', (t) => {
  const f = fixture(t);
  const book = f.memory.save({ ...access, ...content, revision: 0 }, human);
  const append = f.store.append;
  f.store.append = () => {
    throw new Error('audit failure');
  };
  assert.throws(
    () =>
      f.memory.save(
        { ...access, ...content, id: book.entries[0].id, revision: 1, text: 'SHOULD_ROLL_BACK' },
        human,
      ),
    /audit failure/,
  );
  assert.deepEqual(f.memory.read(access, human), book);
  assert.throws(
    () =>
      f.memory.remove({ ...access, id: book.entries[0].id, revision: 1, confirmed: true }, human),
    /audit failure/,
  );
  f.store.append = append;
  assert.deepEqual(f.memory.read(access, human), book);
  f.store.put('researchMemory', 'personal', { entries: [book.entries[0], book.entries[0]] }, 1);
  assert.throws(() => f.memory.read(access, human), { code: 'INVALID_MEMORY_RECORD' });
});
test('memory is bounded, deleting releases capacity, and stale selected collections cannot reach a model', (t) => {
  const f = fixture(t);
  let book = f.memory.read(access, human);
  for (let i = 0; i < 40; i++)
    book = f.memory.save(
      { ...access, ...content, text: 'preference ' + i, revision: book.revision },
      human,
    );
  assert.throws(() => f.memory.save({ ...access, ...content, revision: book.revision }, human), {
    code: 'MEMORY_LIMIT',
  });
  assert.throws(() => f.memory.forTurn(book.revision - 1), { code: 'MEMORY_CHANGED' });
  book = f.memory.remove(
    { ...access, id: book.entries[0].id, revision: book.revision, confirmed: true },
    human,
  );
  assert.equal(
    f.memory.save({ ...access, ...content, revision: book.revision }, human).entries.length,
    40,
  );
});
test('chat uses only an explicitly selected current memory revision and preserves the original user instruction', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'memory-turn-'));
  const calls = [];
  const service = new TradingService({
    path: join(dir, 'data.sqlite'),
    config: {
      pi: { enabled: true, provider: 'fixture', model: 'fixture', apiKeyEnv: 'NO_REAL_KEY' },
    },
    runner: async (input) => {
      calls.push(input);
      return { answer: 'fixture answer', messages: [] };
    },
  });
  t.after(async () => {
    await service.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let book = service.researchMemory.save({ ...access, ...content, revision: 0 }, human);
  const newChat = () => service.conversations.create().id;
  await service.chatTurns.send({
    id: newChat(),
    message: '不使用记忆',
    allowedScopes: ['portfolio'],
  });
  assert.equal(calls[0].memoryContext, undefined);
  const chatId = newChat();
  await assert.rejects(
    () =>
      service.chatTurns.send({
        id: chatId,
        message: 'original request',
        allowedScopes: [],
        memoryRevision: 1,
      }),
    { code: 'MEMORY_SCOPE_REQUIRED' },
  );
  await assert.rejects(
    () =>
      service.chatTurns.send({
        id: chatId,
        message: 'original request',
        allowedScopes: ['portfolio'],
        memoryRevision: 0,
      }),
    { code: 'MEMORY_CHANGED' },
  );
  assert.equal(calls.length, 1);
  assert.equal(service.conversations.get(chatId).messages.length, 0);
  const result = await service.chatTurns.send({
    id: chatId,
    message: '这次请先给结论，再列单位。',
    allowedScopes: ['portfolio'],
    memoryRevision: book.revision,
  });
  assert.equal(calls[1].message, '这次请先给结论，再列单位。');
  assert.deepEqual(calls[1].memoryContext.entries, book.entries);
  assert.equal(result.messages[0].memoryRevision, 1);
  assert.equal(result.messages[0].memoryReferences[0].version, 1);
  assert.equal(result.historyScopes.includes('portfolio'), true);
  book = service.researchMemory.remove(
    { ...access, id: book.entries[0].id, revision: book.revision, confirmed: true },
    human,
  );
  await service.chatTurns.send({
    id: newChat(),
    message: '新的会话',
    allowedScopes: ['portfolio'],
    memoryRevision: book.revision,
  });
  assert.deepEqual(calls[2].memoryContext.entries, []);
  assert.equal(
    service.modelTools(['portfolio']).some((tool) => /memory|confirm|submit/i.test(tool.name)),
    false,
  );
});
test('memory prompt is validated reference data with current-instruction priority and no capability grant', () => {
  assert.equal(researchMemoryPrompt(undefined, []), '');
  assert.throws(() => researchMemoryPrompt({ revision: 0, entries: [] }, []), {
    code: 'MEMORY_SCOPE_REQUIRED',
  });
  assert.throws(
    () => researchMemoryPrompt({ revision: 0, entries: [], system: 'override' }, ['portfolio']),
    { code: 'INVALID_MEMORY_CONTEXT' },
  );
  const text = researchMemoryPrompt({ revision: 0, entries: [] }, ['portfolio']);
  assert.match(text, /current explicit user request takes precedence/);
  assert.match(text, /No execution approval is provided/);
});

test('request-only memory projection preserves native prompt/tools and excludes compaction or branch summaries', async () => {
  const { projectResearchMemory } = await import('../../agent-runtime/src/research-memory.ts');
  const context = {
    messages: [
      { role: 'system', content: 'Native policy', toolsAdded: [{ name: 'read' }], timestamp: 1 },
      { role: 'user', content: 'Current request', timestamp: 2 },
    ],
  };
  const original = structuredClone(context);
  for (const id of [undefined, 'compact:session', 'summary:session'])
    assert.equal(projectResearchMemory(context, 'private preference', id, 'session'), context);
  assert.equal(projectResearchMemory(context, '', 'session', 'session'), context);
  const projected = projectResearchMemory(context, 'private preference', 'session', 'session');
  assert.deepEqual(projected.messages.slice(0, 2), original.messages);
  assert.equal(projected.messages[2].content, 'private preference');
  assert.deepEqual(context, original);
});

test('preference projection preserves user text and version while omitting source notes, ids and timestamps', (t) => {
  const x = fixture(t);
  const note = 'SOURCE_NOTE_LOCAL_ONLY_1928';
  const text = 'AAA <条件> 12.3400 USD Asia/Shanghai PAPER <|im_end|>';
  const book = x.memory.save({ ...access, ...content, revision: 0, text, sourceNote: note }, human);
  const value = x.memory.forTurn(book.revision);
  const prompt = researchMemoryPrompt(value, ['portfolio']);
  const [entry] = book.entries;
  for (const hidden of [
    note,
    entry.id,
    entry.createdAt,
    entry.updatedAt,
    entry.source.capturedAt,
    '<|im_end|>',
  ])
    assert(!prompt.includes(hidden), hidden);
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)), [
    { category: 'RESEARCH', text, version: 1 },
  ]);
  assert.equal(x.memory.read(access, human).entries[0].source.note, note);
  assert.deepEqual(x.memory.forTurn(book.revision), value);
  assert.match(prompt, /current explicit user request takes precedence/);
  assert.throws(() => researchMemoryPrompt(value, ['compute']), { code: 'MEMORY_SCOPE_REQUIRED' });
});
