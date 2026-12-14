import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingService } from '../service.js';
import { catalog, validateInput } from '../catalog.js';
import { CompatibilityBoundary } from '../../application/src/compatibility-boundary.ts';
import { LegacyLedgerService } from '../../application/src/legacy-ledger.ts';
import { createLegacyFeedback } from '../../infrastructure/src/legacy-feedback.ts';
import { TradingStore } from '../storage.js';
import {
  executionCompatibility,
  localExecutionCompatibility,
} from '../../application/src/compatibility/execution.ts';
import { marketCompatibility } from '../../application/src/compatibility/market.ts';

const code = (value) => (error) => error.code === value;
function boundary({ groups, audit, inputCatalog = catalog } = {}) {
  return new CompatibilityBoundary({
    catalog: inputCatalog,
    groups: groups ?? [
      Object.fromEntries(
        catalog.map((row) => [
          row.operation,
          () => {
            throw new Error('handler must not run');
          },
        ]),
      ),
    ],
    audit: audit ?? (() => {}),
    validate: validateInput,
    hash: () => 'test-hash',
    id: () => 'test-trace',
    isClosing: () => false,
  });
}
function local(t) {
  const directory = mkdtempSync(join(tmpdir(), 'compatibility-boundary-'));
  const path = join(directory, 'store.sqlite');
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return path;
}

test('all 122 legacy operations remain mapped once; missing, duplicate and unlisted mappings fail startup', (t) => {
  const service = new TradingService({ path: local(t) });
  t.after(() => service.close());
  assert.equal(catalog.length, 122);
  assert.equal(service.dispatch, undefined);
  assert.deepEqual(
    service.compatibility.operationNames,
    catalog.map((row) => row.operation).sort(),
  );
  assert.equal(service.modelTools(['market', 'compute', 'predict']).length, 10);
  assert(Object.isFrozen(service.compatibility.operationNames));
  assert.throws(() => boundary({ groups: [{}] }), code('MISSING_OPERATION'));
  assert.throws(
    () => boundary({ groups: [{ 'made.up': () => null }] }),
    code('UNDECLARED_OPERATION'),
  );
  assert.throws(
    () => boundary({ groups: [{ 'market.quote': () => null }, { 'market.quote': () => null }] }),
    code('DUPLICATE_OPERATION'),
  );
  assert.throws(
    () => boundary({ inputCatalog: [...catalog, catalog[0]] }),
    code('DUPLICATE_OPERATION'),
  );
});

test('every human-only legacy operation rejects model identity before calling a handler', async () => {
  const audits = [];
  const router = boundary({ audit: (row) => audits.push(row) });
  const humanOnly = catalog.filter((row) => !row.model || row.kind === 'human');
  for (const row of humanOnly) {
    await assert.rejects(
      router.execute(row.operation, row.example, {
        actor: 'model',
        allowedScopes: [
          'market',
          'compute',
          'predict',
          'portfolio',
          'broker',
          'ledger',
          'trade',
          'files',
        ],
      }),
      code('HUMAN_REQUIRED'),
    );
  }
  assert.equal(audits.length, humanOnly.length);
  assert(
    audits.every((row) => row.status === 'ERROR' && row.actor === 'model' && !('input' in row)),
  );
  for (const options of [
    { actor: 'system' },
    { actor: 'model', allowedScopes: ['execute'] },
    { actor: 'model', authority: 'HUMAN_UI' },
  ]) {
    await assert.rejects(router.execute('trade.confirm', {}, options), code('INVALID_CONTEXT'));
  }
  await assert.rejects(
    router.execute(
      'trade.confirm',
      { actor: 'human' },
      { actor: 'model', allowedScopes: ['trade'] },
    ),
    code('HUMAN_REQUIRED'),
  );
  await assert.rejects(
    router.execute('broker.accounts', {}, { actor: 'model', allowedScopes: ['market'] }),
    code('SCOPE_DENIED'),
  );
});

test('open legacy inputs reject cyclic, nonfinite, prototype and non-JSON values without leaking payloads', async () => {
  let calls = 0;
  const audits = [];
  const descriptor = {
    operation: 'fixture',
    kind: 'read',
    scope: 'market',
    model: true,
    inputSchema: { type: 'object', additionalProperties: true },
  };
  const router = boundary({
    inputCatalog: [descriptor],
    groups: [
      {
        fixture: () => {
          calls++;
          return { ok: true };
        },
      },
    ],
    audit: (row) => audits.push(row),
  });
  const cycle = {};
  cycle.self = cycle;
  for (const input of [
    cycle,
    { data: Infinity },
    { data: NaN },
    { data: 1n },
    { data: new Date() },
    JSON.parse('{"nested":{"__proto__":{}}}'),
    { data: () => null },
  ]) {
    await assert.rejects(router.execute('fixture', input), code('INVALID_INPUT'));
  }
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(router.execute('fixture', {}, { signal: controller.signal }), {
    name: 'AbortError',
  });
  assert.equal(calls, 0);
  assert(audits.every((row) => !('data' in row) && !('input' in row)));
  assert.deepEqual(
    await router.execute('fixture', { optional: undefined, values: [null, true, 1] }),
    { ok: true },
  );
  assert.equal(calls, 1);
});

test('execution compatibility keeps chat binding, signals and the human/model preview distinction', async () => {
  const calls = [];
  const record =
    (name) =>
    (...args) => {
      calls.push({ name, args });
      return { ok: true };
    };
  const trades = Object.fromEntries(
    [
      'upsert',
      'get',
      'list',
      'search',
      'options',
      'prepare',
      'review',
      'confirm',
      'refresh',
      'discard',
    ].map((key) => [key, record(key)]),
  );
  const routes = executionCompatibility({
    trades,
    monitor: { watch: record('watch'), status: record('status') },
  });
  const signal = new AbortController().signal;
  const context = {
    actor: 'model',
    allowedScopes: ['trade'],
    traceId: 't',
    chatId: 'bound-chat',
    signal,
  };
  routes['trade.list']({ chatId: 'forged-chat' }, context);
  assert.deepEqual(calls.pop(), { name: 'list', args: [{ chatId: 'bound-chat' }] });
  routes['trade.prepare']({ id: 'draft' }, context);
  assert.deepEqual(calls.pop(), { name: 'prepare', args: [{ id: 'draft' }, signal] });
  const paperRoutes = localExecutionCompatibility({
    paper: {
      preview: () => ({
        id: 'draft',
        confirmationToken: 'human-secret',
        requiresHumanConfirmation: true,
      }),
    },
    conditions: {},
  });
  const model = paperRoutes['order.preview']({}, context);
  assert.equal(model.confirmationToken, undefined);
  assert.equal(
    paperRoutes['order.preview']({}, { ...context, actor: 'human' }).confirmationToken,
    'human-secret',
  );
  let release;
  const controller = new AbortController();
  const market = marketCompatibility({
    request: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  const pending = market['market.quote'](
    { symbol: 'AAPL' },
    { ...context, signal: controller.signal },
  );
  controller.abort();
  release({ data: [] });
  await assert.rejects(pending, { name: 'AbortError' });
});

test('legacy ledger API can propose but never commit and only projects pending proposals', () => {
  const calls = [];
  const service = new LegacyLedgerService({
    view: () => ({ revision: 7 }),
    change: (input, signal) => {
      calls.push({ input, signal });
      return {
        revision: 8,
        proposals: [
          { status: 'pending', id: 'new' },
          { status: 'accepted', id: 'old' },
        ],
      };
    },
  });
  const signal = new AbortController().signal;
  const result = service.propose(
    { revision: 7, requestId: 'r1', action: 'saveTrade', data: { symbol: 'AAPL' } },
    signal,
  );
  assert.deepEqual(calls, [
    {
      input: {
        action: 'propose',
        revision: 7,
        data: { requestId: 'r1', action: 'saveTrade', data: { symbol: 'AAPL' } },
      },
      signal,
    },
  ]);
  assert.equal(result.ledgerCommitted, false);
  assert.equal(result.status, 'PENDING_USER_REVIEW');
  assert.deepEqual(result.proposals, [{ status: 'pending', id: 'new' }]);
  assert.throws(() => new LegacyLedgerService(null).read(), code('LEDGER_UNAVAILABLE'));
  assert.throws(() => service.propose({ action: 'confirm' }), code('INVALID_INPUT'));
});

test('old feedback clients use the transactional versioned service and do not leave records after audit failure', (t) => {
  const store = new TradingStore(local(t));
  t.after(() => store.close());
  const chat = store.put(
    'chat',
    'chat-1',
    { title: 'test', status: 'IDLE', messages: [{ role: 'assistant', text: 'answer' }] },
    0,
  );
  const feedback = createLegacyFeedback(store, () => Date.parse('2026-12-06T00:00:00Z'));
  const result = feedback({ id: chat.id, messageIndex: 0, rating: 'good' });
  assert.equal(result.rating, 'good');
  const persisted = store.require('feedback', result.id);
  assert.equal(persisted.chatId, chat.id);
  assert.equal(persisted.chatRevision, chat.revision);
  const append = store.append;
  store.append = () => {
    throw new Error('audit unavailable');
  };
  assert.throws(
    () => feedback({ id: chat.id, messageIndex: 0, rating: 'bad' }),
    /audit unavailable/,
  );
  assert.equal(store.list('feedback').length, 1);
  store.append = append;
  store.put('chat', chat.id, { ...chat, status: 'RUNNING' }, chat.revision);
  assert.throws(
    () => feedback({ id: chat.id, messageIndex: 0, rating: 'good' }),
    code('CHAT_BUSY'),
  );
});
