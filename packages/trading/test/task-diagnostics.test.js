import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createTaskApplication } from '../../infrastructure/src/task-runtime.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { presentTaskResult } from '../../agent-runtime/src/task-tools.ts';
import { TaskResultSchema } from '../../contracts/src/trading-tasks.ts';

const now = () => Date.parse('2026-12-09T00:00:00Z');
const createId = () => 'isolated-task';
const quote = { question: 'private research question', symbols: ['AAA'] };
const snapshot = (accountId, patch = {}) => ({
  id: 'snapshot-1',
  accountId,
  immutable: true,
  source: 'isolated fixture',
  asOf: '2026-12-09T00:00:00Z',
  receivedAt: '2026-12-09T00:00:00Z',
  data: { accountId, positions: [], cash: [] },
  ...patch,
});
function setup(t, extra = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'task-diagnostics-'));
  const store = new TradingStore(join(directory, 'records.sqlite'));
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, tasks: createTaskApplication({ store, now, ...extra }).tasks };
}

test('concurrent task calls have independent IDs before provider execution and correlate durable audit without raw input', async (t) => {
  const calls = [];
  const { store, tasks } = setup(t, {
    providers: {
      async request(operation, input, context) {
        calls.push({ operation, input, context });
        await Promise.resolve();
        return { source: 'fixture', asOf: null, data: { price: '1.25' } };
      },
    },
  });
  const context = Object.freeze({ allowedScopes: ['market'], traceId: 'http-request' });
  const results = await Promise.all([
    tasks.research_market(quote, context),
    tasks.research_market(quote, context),
  ]);
  assert.notEqual(results[0].taskId, results[1].taskId);
  assert.equal(context.taskId, undefined);
  for (const result of results) {
    assert.equal(result.diagnostics.traceId, 'http-request');
    assert.deepEqual(result.diagnostics.accounts, []);
    const provider = calls.find((call) => call.context.taskId === result.taskId);
    assert.equal(provider.context.traceId, 'http-request');
    assert.deepEqual(Object.keys(provider.input), ['symbol']);
    const events = store.events().filter((event) => event.taskId === result.taskId);
    assert.equal(events.length, 2);
    assert.equal(new Set(events.map((event) => event.invocationId)).size, 1);
    assert.ok(events.every((event) => event.traceId === 'http-request'));
  }
  assert.doesNotMatch(JSON.stringify(store.events()), /private research question|1\.25/);
});

test('snapshot environment is explicit metadata, never inferred from DU account identity or live transport mode', async () => {
  for (const [patch, environment] of [
    [{}, 'UNKNOWN'],
    [{ mode: 'live' }, 'UNKNOWN'],
    [{ environment: 'PAPER' }, 'PAPER'],
    [{ environment: 'LIVE' }, 'LIVE'],
    [{ mode: 'synthetic', environment: 'LIVE' }, 'SYNTHETIC'],
  ]) {
    const tasks = createTradingTasks({
      now,
      createId,
      accounts: { snapshot: async (id) => snapshot(id, patch) },
    });
    const result = await tasks.assess_position(
      { symbol: 'AAA', accountId: 'DU1' },
      { allowedScopes: ['compute', 'broker'] },
    );
    assert.deepEqual(result.diagnostics.accounts, [
      { accountId: 'DU1', environment, evidence: 'SNAPSHOT_METADATA' },
    ]);
  }
});

test('denied, forged and mismatched requests do not leak another account or accept caller supplied trace fields', async () => {
  let reads = 0;
  const tasks = createTradingTasks({
    now,
    createId,
    accounts: {
      snapshot: async () => {
        reads += 1;
        return snapshot('private-other-account');
      },
    },
  });
  const input = { symbol: 'AAA', accountId: 'DU1' };
  const denied = await tasks.assess_position(input, { allowedScopes: [] });
  assert.deepEqual(denied.diagnostics.accounts, []);
  assert.equal(reads, 0);
  const forged = await tasks.assess_position(
    { ...input, traceId: 'forged' },
    { allowedScopes: ['compute', 'broker'] },
  );
  assert.equal(forged.status, 'BLOCKED');
  assert.equal(forged.diagnostics.traceId, 'isolated-task');
  assert.equal(reads, 0);
  const mismatch = await tasks.assess_position(input, { allowedScopes: ['compute', 'broker'] });
  assert.deepEqual(mismatch.diagnostics.accounts, [
    { accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
  ]);
  assert.doesNotMatch(JSON.stringify(mismatch), /private-other-account/);
});

test('downstream failures and cancellation retain correlation without persisting raw secrets', async (t) => {
  const controller = new AbortController();
  let cancel = false;
  const { store, tasks } = setup(t, {
    providers: {
      async request() {
        if (cancel) controller.abort(new Error('private-secret-cancel'));
        throw new Error('private-secret-provider');
      },
    },
  });
  const result = await tasks.research_market(quote, {
    allowedScopes: ['market'],
    traceId: 'safe-trace',
  });
  assert.equal(result.diagnostics.traceId, 'safe-trace');
  assert.ok(result.missing.length);
  cancel = true;
  await assert.rejects(
    tasks.research_market(quote, {
      allowedScopes: ['market'],
      traceId: 'cancel-trace',
      signal: controller.signal,
    }),
  );
  const failed = store.events().find((row) => row.status === 'FAILED');
  const started = store
    .events()
    .find((row) => row.operation === 'task.start' && row.taskId === failed.taskId);
  assert.equal(failed.traceId, 'cancel-trace');
  assert.equal(started.traceId, failed.traceId);
  assert.doesNotMatch(JSON.stringify({ result, events: store.events() }), /private-secret/);
});

test('model budget summary preserves trace and explicitly omits account details without mutating complete evidence', async () => {
  const tasks = createTradingTasks({
    now,
    createId,
    accounts: { snapshot: async (id) => snapshot(id, { mode: 'synthetic' }) },
  });
  const result = await tasks.assess_position(
    { symbol: 'AAA', accountId: 'DU1' },
    { allowedScopes: ['compute', 'broker'], traceId: 'model-task-trace' },
  );
  result.warnings.push('x'.repeat(10000));
  const text = presentTaskResult(result, 2048, 1);
  const summary = TaskResultSchema.parse(JSON.parse(text));
  assert.ok(Buffer.byteLength(text) <= 2048);
  assert.equal(summary.diagnostics.traceId, 'model-task-trace');
  assert.equal(summary.diagnostics.accounts, null);
  assert.ok(summary.delivery.omittedPaths.includes('diagnostics.accounts'));
  assert.equal(result.diagnostics.accounts[0].environment, 'SYNTHETIC');
  assert.equal(result.warnings.at(-1).length, 10000);
});
