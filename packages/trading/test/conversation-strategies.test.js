import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import { SqliteTradingLibraryRepository } from '../../infrastructure/src/trading-library-adapters.ts';
import { createConversationStrategies } from '../../application/src/conversation-strategies.ts';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'conversation-strategy-'));
  const path = join(directory, 'state.sqlite');
  let store = new TradingStore(path);
  let runtime = createTaskRuntime({ store });
  let monitors = [];
  const query = () =>
    createConversationStrategies({
      repository: new SqliteTradingLibraryRepository(store),
      assertConversationReadable: (id) => assert.ok(['chat-a', 'chat-b'].includes(id)),
      listMonitors: () => monitors,
    });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get runtime() {
      return runtime;
    },
    list: (chatId, input = { allowedScopes: ['portfolio'] }, signal) =>
      query().list(chatId, input, signal),
    setMonitors: (value) => {
      monitors = value;
    },
    reopen: () => {
      store.close();
      store = new TradingStore(path);
      runtime = createTaskRuntime({ store });
    },
  };
}
const answers = {
  name: 'Research plan',
  objective: 'Explicit allocation',
  budget: 1000,
  currency: 'USD',
  riskTolerance: 'CONSERVATIVE',
  horizonMonths: 12,
  maxPositionWeight: 1,
  weights: { TEST: 1 },
};
async function save(f, chatId, change = {}, scopes = ['portfolio']) {
  const result = await f.runtime.tasks.design_strategy(
    { intent: 'User research', answers, previewOnly: false, ...change },
    { allowedScopes: [...scopes, 'researchWrite'], ...(chatId ? { chatId } : {}) },
  );
  assert.notEqual(result.status, 'BLOCKED');
  return result.data.strategy;
}

test('saved strategy provenance comes from invocation, preview creates no link; old records remain unchanged', async (t) => {
  const f = fixture(t);
  const old = await save(f);
  const original = f.store.db
    .prepare('SELECT body FROM records WHERE kind=? AND id=?')
    .get('taskStrategyVersion', old.id).body;
  await f.runtime.tasks.design_strategy(
    { intent: 'Preview only', answers, previewOnly: true },
    { chatId: 'chat-a', allowedScopes: ['portfolio'] },
  );
  assert.equal(f.list('chat-a').total, 0);
  const saved = await save(f, 'chat-a');
  assert.equal(saved.originChatId, 'chat-a');
  assert.equal(f.list('chat-a').items[0].versionId, saved.id);
  assert.equal(f.list('chat-b').total, 0);
  assert.deepEqual(f.list('chat-a').items[0].monitors, []);
  f.reopen();
  assert.equal(f.list('chat-a').total, 1);
  assert.equal(
    f.store.db
      .prepare('SELECT body FROM records WHERE kind=? AND id=?')
      .get('taskStrategyVersion', old.id).body,
    original,
  );
  const forged = await f.runtime.tasks.design_strategy(
    {
      intent: 'Try forging provenance',
      answers: { ...answers, originChatId: 'chat-b' },
      previewOnly: false,
    },
    { chatId: 'chat-a', allowedScopes: ['portfolio', 'researchWrite'] },
  );
  assert.equal(forged.status, 'BLOCKED');
  assert.equal(f.list('chat-b').total, 0);
});

test('revisions link both conversations without rewriting original version, archived strategies remain readable', async (t) => {
  const f = fixture(t);
  const first = await save(f, 'chat-a');
  const second = await save(f, 'chat-b', {
    strategyId: first.strategyId,
    expectedVersion: 1,
    answers: { name: 'Revision two' },
  });
  const a = f.list('chat-a').items[0];
  const b = f.list('chat-b').items[0];
  assert.deepEqual(a.linkedVersionIds, [first.id]);
  assert.deepEqual(b.linkedVersionIds, [second.id]);
  assert.equal(a.versionId, second.id);
  assert.equal(a.name, 'Revision two');
  f.store.put('taskStrategyArchive', first.strategyId, { archivedAt: '2026-12-07T00:00:00Z' }, 0);
  assert.equal(f.list('chat-a').items[0].archivedAt, '2026-12-07T00:00:00Z');
  assert.equal(f.store.get('taskStrategyVersion', first.id).originChatId, 'chat-a');
});

test('private scope filtering precedes counts and pagination, including stricter later revisions', async (t) => {
  const f = fixture(t);
  const hidden = await save(f, 'chat-a', {}, ['portfolio', 'files']);
  const visible = await save(f, 'chat-a');
  const page = f.list('chat-a', { allowedScopes: ['portfolio'], limit: 1 });
  assert.equal(page.total, 1);
  assert.equal(page.hasMore, false);
  assert.equal(page.items[0].strategyId, visible.strategyId);
  assert.ok(!JSON.stringify(page).includes(hidden.strategyId));
  await save(f, 'chat-b', { strategyId: visible.strategyId, expectedVersion: 1 }, [
    'portfolio',
    'broker',
  ]);
  assert.equal(f.list('chat-a').total, 0);
  assert.equal(f.list('chat-a', { allowedScopes: ['portfolio', 'files', 'broker'] }).total, 2);
  assert.throws(() => f.list('chat-a', { allowedScopes: [] }), { code: 'SCOPE_DENIED' });
});

test('monitor state and exact version are read from records, never from strategy fields or model claims', async (t) => {
  const f = fixture(t);
  const first = await save(f, 'chat-a');
  await save(f, 'chat-a', { strategyId: first.strategyId, expectedVersion: 1 });
  const statuses = ['RUNNING', 'WAITING_DATA', 'PAUSED', 'ERROR', 'ENDED'];
  f.setMonitors(
    statuses
      .map((status, index) => ({
        id: `monitor-${index}`,
        strategyId: first.strategyId,
        strategyVersionId: first.id,
        mode: 'LOCAL_MONITOR',
        status,
        requiredScopes: ['portfolio'],
      }))
      .concat([
        {
          id: 'private-monitor',
          strategyId: first.strategyId,
          strategyVersionId: first.id,
          mode: 'PAPER_DRAFT_ONLY',
          status: 'RUNNING',
          requiredScopes: ['portfolio', 'broker'],
        },
        {
          id: 'unrelated-monitor',
          strategyId: 'other',
          strategyVersionId: 'other:v1',
          mode: 'LOCAL_MONITOR',
          status: 'RUNNING',
          requiredScopes: ['portfolio'],
        },
      ]),
  );
  const card = f.list('chat-a').items[0];
  assert.equal(card.version, 2);
  assert.deepEqual(
    card.monitors.map((row) => row.status),
    statuses,
  );
  assert.ok(card.monitors.every((row) => row.versionId === first.id));
  assert.equal(card.running, undefined);
  assert.ok(!JSON.stringify(card).includes('private-monitor'));
});

test('query rejects unknown fields, fake human flags, malformed provenance and aborted reads', async (t) => {
  const f = fixture(t);
  assert.throws(() => f.list('chat-a', { allowedScopes: ['portfolio'], actor: 'human' }));
  assert.throws(() => f.list('../secret'));
  assert.throws(() => f.list('chat-a', { allowedScopes: ['portfolio'], limit: 201 }));
  assert.throws(() => f.list('chat-a', { allowedScopes: ['portfolio'] }, AbortSignal.abort()));
  await assert.rejects(() => save(f, '../secret'));
  assert.equal(f.store.list('taskStrategyVersion').length, 0);
});
