import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingService } from '../service.js';
const at = Date.parse('2026-11-21T10:00:00Z');
const code = (x) => (e) => e.code === x;
function setup(t, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-workspace-'));
  const s = new TradingService({ path: join(dir, 'db.sqlite'), now: () => at, ...extra });
  t.after(() => {
    s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return s;
}
test('full-database search finds old message content beyond 1000 recent unrelated chats', async (t) => {
  const s = setup(t);
  const old = await s.execute('chat.create', { title: 'Old' });
  s.store.put(
    'chat',
    old.id,
    {
      ...old,
      messages: [{ role: 'user', content: 'unique wheel obligation', allowedScopes: ['compute'] }],
    },
    old.revision,
  );
  for (let i = 0; i < 1005; i++)
    s.store.put(
      'chat',
      `new-${i}`,
      { title: 'Other', messages: [], pinned: false, archived: false, status: 'IDLE' },
      0,
    );
  const r = await s.execute('chat.search', { query: 'wheel obligation', limit: 2, offset: 0 });
  assert.equal(r.total, 1);
  assert.equal(r.items[0].id, old.id);
  assert.match(r.items[0].preview, /unique/);
  assert.equal(r.hasMore, false);
});
test('trash hides chats from normal lists and restore keeps messages and revisions', async (t) => {
  const s = setup(t);
  const c = await s.execute('chat.create', { title: 'Keep' });
  const trashed = await s.execute('chat.trash', { id: c.id, revision: c.revision });
  assert.equal((await s.execute('chat.list')).length, 0);
  assert.equal((await s.execute('chat.search', { includeDeleted: true })).total, 1);
  await assert.rejects(
    s.execute('chat.restore', { id: c.id, revision: c.revision }),
    code('VERSION_CONFLICT'),
  );
  const restored = await s.execute('chat.restore', { id: c.id, revision: trashed.revision });
  assert.equal(restored.deleted, false);
  assert.equal((await s.execute('chat.list'))[0].id, c.id);
});
test('editing creates a native fork with prior context and never overwrites the original', async (t) => {
  let seen;
  const runner = Object.assign(async () => {}, {
    fork: async (value) => {
      seen = value;
      return { sessionId: 'branch' };
    },
  });
  const s = setup(t, { runner });
  const c = await s.execute('chat.create', { title: 'Original' });
  const row = s.store.put(
    'chat',
    c.id,
    {
      ...c,
      messages: [
        { role: 'user', content: 'one', allowedScopes: ['broker'] },
        { role: 'assistant', content: 'answer' },
        { role: 'user', content: 'two', allowedScopes: ['files'], nativeUserEntryId: 'native-two' },
        { role: 'assistant', content: 'answer2' },
      ],
    },
    c.revision,
  );
  const fork = await s.execute('chat.fork', {
    id: c.id,
    revision: row.revision,
    messageIndex: 2,
    replacement: 'changed two',
  });
  assert.equal(seen.userEntryId, 'native-two');
  assert.equal(fork.messages.length, 2);
  assert.equal(fork.draft, 'changed two');
  assert.deepEqual(fork.historyScopes, ['broker']);
  assert.equal(s.store.require('chat', c.id).messages[2].content, 'two');
  assert.equal(fork.forkedFrom.chatId, c.id);
});
test('models cannot create shares, edit history or trigger conditional actions', async (t) => {
  const s = setup(t);
  for (const op of ['share.create', 'chat.fork', 'conditions.evaluate', 'profile.update'])
    await assert.rejects(
      s.execute(op, {}, { actor: 'model', allowedScopes: ['portfolio', 'market', 'compute'] }),
      code('HUMAN_REQUIRED'),
    );
});
test('shares stay as snapshots after source changes and revoked links cannot read', async (t) => {
  const s = setup(t);
  const c = await s.execute('chat.create', { title: 'Synthetic' });
  const row = s.store.put(
    'chat',
    c.id,
    { ...c, messages: [{ role: 'user', content: 'before' }] },
    c.revision,
  );
  const share = await s.execute('share.create', {
    sourceType: 'chat',
    sourceId: c.id,
    expiresInHours: 1,
  });
  s.store.put(
    'chat',
    c.id,
    { ...row, messages: [{ role: 'user', content: 'after' }] },
    row.revision,
  );
  const token = share.urlPath.split('/').at(-1);
  assert.match(s.readShare(token).content, /before/);
  await s.execute('share.revoke', { id: share.id, revision: share.revision });
  assert.throws(() => s.readShare(token), code('NOT_FOUND'));
});
test('brief failures create no report and unknown identifiers do not leave a busy lock', async (t) => {
  const s = setup(t);
  for (let i = 0; i < 2; i++)
    await assert.rejects(s.execute('briefs.run', { id: 'missing' }), code('NOT_FOUND'));
  const task = await s.execute('briefs.create', {
    name: 'Daily',
    symbols: ['AAPL'],
    intervalMs: 86400000,
    enabled: true,
  });
  await assert.rejects(s.execute('briefs.run', { id: task.id }), code('DATA_UNAVAILABLE'));
  assert.equal(s.store.list('file').length, 0);
  assert.equal(s.store.list('notification').length, 0);
  assert.equal(s.store.require('brief', task.id).lastError.code, 'DATA_UNAVAILABLE');
});
test('configured brief writes a real report and notification then advances its schedule', async (t) => {
  const s = setup(t, {
    providers: {
      capabilities: () => [],
      request: async (operation) => ({
        source: 'explicit-test-provider',
        asOf: new Date(at).toISOString(),
        receivedAt: new Date(at).toISOString(),
        mode: 'live',
        data:
          operation === 'market.quote'
            ? [{ symbol: 'AAPL', price: '100' }]
            : [{ title: 'synthetic news used for test' }],
        missing: [],
      }),
    },
  });
  const task = await s.execute('briefs.create', {
    name: 'Daily',
    symbols: ['AAPL'],
    intervalMs: 86400000,
    enabled: true,
  });
  const result = await s.execute('briefs.run', { id: task.id });
  assert.ok(s.store.require('file', result.fileId).content.includes('explicit-test-provider'));
  assert.equal(s.store.list('notification').length, 1);
  assert.equal(result.brief.nextRunAt, at + 86400000);
  assert.equal((await s.tick()).length, 0);
});
test('new deterministic tools and Chinese traditional setting use the shared validated catalog', async (t) => {
  const s = setup(t);
  const result = await s.execute('portfolio.rebalancePlan', {
    currency: 'USD',
    cash: '1000.00',
    positions: [
      { symbol: 'A', quantity: 10, price: '100.00' },
      { symbol: 'B', quantity: 0, price: '50.00' },
    ],
    targetWeights: { A: 0.5, B: 0.5 },
    estimatedFeePerOrder: '1.00',
    minimumTradeValue: '0.00',
  });
  assert.equal(result.projectedCash, '148.00');
  assert.equal(result.orderSubmissionEnabled, false);
  const setting = await s.execute('settings.update', {
    language: 'zh-TW',
    timezone: 'Asia/Taipei',
  });
  assert.equal(setting.language, 'zh-TW');
});
test('native export preserves actual JSONL bytes rather than wrapping metadata', async (t) => {
  const content = '{"type":"session","version":3,"id":"fixture"}\n';
  const runner = Object.assign(async () => {}, {
    export: async () => ({ content, filename: 'fixture.pi.jsonl', sessionId: 'fixture' }),
  });
  const s = setup(t, { runner });
  const c = await s.execute('chat.create', { title: 'Export' });
  const file = await s.execute('chat.exportNative', { id: c.id });
  assert.equal(file.content, content);
  assert.equal(file.mimeType, 'application/x-ndjson');
  assert.match(file.name, /\.jsonl$/);
});
test('attachments require files scope and remember it for all later turns before model invocation', async (t) => {
  let calls = 0;
  const runner = Object.assign(
    async () => {
      calls++;
      return { answer: 'image read', messages: [], usage: {} };
    },
    { supportsImages: true },
  );
  const s = setup(t, {
    runner,
    config: { pi: { enabled: true, provider: 'test', model: 'test', apiKeyEnv: 'TEST' } },
  });
  const c = await s.execute('chat.create', { title: 'Private image' });
  const attachments = [{ name: 'pixel.png', mimeType: 'image/png', dataBase64: 'iVBORw0KGgo=' }];
  await assert.rejects(
    s.execute('chat.send', { id: c.id, message: 'read', attachments, allowedScopes: ['compute'] }),
    code('ATTACHMENT_SCOPE_REQUIRED'),
  );
  assert.equal(calls, 0);
  assert.equal(s.store.list('file').length, 0);
  await s.execute('chat.send', {
    id: c.id,
    message: 'read',
    attachments,
    allowedScopes: ['compute', 'files'],
  });
  assert.deepEqual(s.store.require('chat', c.id).historyScopes, ['files']);
  await assert.rejects(
    s.execute('chat.send', { id: c.id, message: 'again', allowedScopes: ['compute'] }),
    code('HISTORY_SCOPE_REQUIRED'),
  );
  assert.equal(calls, 1);
});

test('legacy brief execution propagates the trusted request trace to actual composed market readers', async (t) => {
  const reads = [];
  const s = setup(t, {
    providers: {
      request: async (operation, input, context) => {
        reads.push({ operation, input, traceId: context.traceId, taskId: context.taskId });
        return {
          source: 'synthetic fixture',
          mode: 'synthetic',
          asOf: null,
          receivedAt: new Date(at).toISOString(),
          data: [],
        };
      },
    },
  });
  const brief = await s.execute('briefs.create', {
    name: 'Synthetic composed brief',
    symbols: ['TEST'],
    intervalMs: 60000,
    enabled: true,
  });
  const result = await s.execute(
    'briefs.run',
    { id: brief.id },
    { traceId: 'legacy-request-trace' },
  );
  assert.equal(result.brief.diagnostics.traceId, 'legacy-request-trace');
  assert(reads.length > 0);
  for (const read of reads) {
    assert.equal(read.traceId, result.brief.diagnostics.traceId);
    assert.equal(read.taskId, result.brief.diagnostics.taskId);
    assert.equal('traceId' in read.input, false);
    assert.equal('taskId' in read.input, false);
  }
  assert.equal(s.store.list('tradeIntent').length, 0);
});

test('chat forks retain only the confirmed prefix and stay bound even when the replacement is the very first question', async (t) => {
  const runner = Object.assign(async () => {}, { fork: async () => ({ sessionId: 'test-only' }) });
  const s = setup(t, { runner });
  const initial = s.conversations.create({ title: 'Scoped' }, 'DU1');
  const selection = { accountId: 'DU1', revision: 2 };
  const saved = s.store.put(
    'chat',
    initial.id,
    {
      ...initial,
      messages: [
        {
          role: 'user',
          content: 'First 125 USD',
          constraint: 'PIN',
          selection,
          allowedScopes: ['broker'],
          nativeUserEntryId: 'one',
        },
        { role: 'assistant', content: 'one' },
        {
          role: 'user',
          content: 'Later 240 USD',
          constraint: 'PIN',
          selection,
          allowedScopes: ['portfolio'],
          nativeUserEntryId: 'two',
        },
        { role: 'assistant', content: 'two' },
      ],
    },
    initial.revision,
  );
  const fork = (messageIndex) =>
    s.execute('chat.fork', {
      id: saved.id,
      messageIndex,
      revision: saved.revision,
      replacement: 'private unsent question',
    });
  const later = await fork(2);
  const first = await fork(0);
  assert.equal(first.boundAccountId, 'DU1');
  assert.equal(later.boundAccountId, 'DU1');
  assert.equal(later.messages.length, 2);
  assert.deepEqual(later.historyScopes, ['broker']);
  assert.equal(first.messages.length, 0);
  assert.deepEqual(first.historyScopes, []);
  const { turnConstraints } = await import('../../application/src/chat-context.ts');
  const resume = (chat) =>
    turnConstraints(
      chat,
      { selection, message: 'continue', expectedChatRevision: chat.revision },
      ['broker'],
      (code) => Object.assign(new Error(code), { code }),
    );
  assert.equal(resume(first), undefined);
  assert.equal(resume(later).text, 'First 125 USD');
  assert.equal(resume(later).userTurn, 1);
  assert.equal(s.store.searchChats({ selectedAccountId: 'DU2' }).total, 0);
  assert.equal(s.store.searchChats({ selectedAccountId: null }).total, 0);
  assert.equal(
    s.store.searchChats({ selectedAccountId: 'DU1', limit: 1, offset: 2 }).items.length,
    1,
  );
  assert.equal(s.store.require('chat', saved.id).messages[2].content, 'Later 240 USD');
});
test('unbound legacy history stays unbound and account filters precede both count and offset', (t) => {
  const s = setup(t);
  const legacy = s.conversations.create({ title: 'Old' });
  const row = s.store.put(
    'chat',
    legacy.id,
    { ...legacy, messages: [{ role: 'user', content: 'legacy' }] },
    legacy.revision,
  );
  for (const id of ['DU1', 'DU2', 'DU1', 'DU2'])
    s.conversations.create({ title: 'chosen ' + id }, id);
  const mixed = s.conversations.create({ title: 'stale' }, 'DU1');
  s.store.put(
    'chat',
    mixed.id,
    {
      ...mixed,
      messages: [{ role: 'user', content: 'mixed', selection: { revision: 6, accountId: 'DU2' } }],
    },
    mixed.revision,
  );
  const unbound = s.store.searchChats({ selectedAccountId: null });
  assert.equal(unbound.total, 1);
  assert.equal(unbound.items[0].id, row.id);
  for (const account of ['DU1', 'DU2']) {
    const first = s.store.searchChats({ selectedAccountId: account, limit: 1 });
    const second = s.store.searchChats({ selectedAccountId: account, limit: 1, offset: 1 });
    assert.equal(first.total, 2);
    assert.equal(first.hasMore, true);
    assert.equal(second.hasMore, false);
    assert.notEqual(first.items[0].id, second.items[0].id);
    for (const record of [...first.items, ...second.items])
      assert.equal(record.boundAccountId, account);
  }
  assert.throws(() => s.conversations.list({ selectedAccountId: 'DU1' }), code('INVALID_INPUT'));
  assert.equal(s.store.searchChats({ selectedAccountId: 'DU2', query: 'mixed' }).total, 0);
});
