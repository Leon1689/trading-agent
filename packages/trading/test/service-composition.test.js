import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TradingService } from '../service.js';
import { TradingStore } from '../storage.js';

function databasePath(t) {
  const directory = mkdtempSync(join(tmpdir(), 'service-composition-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'state.sqlite');
}
function failingRunner(error) {
  return Object.defineProperty(
    () => assert.fail('No model should run during construction'),
    'fork',
    {
      get() {
        throw error;
      },
    },
  );
}

test('failed business assembly closes the newly acquired store and preserves its existing records', (t) => {
  const path = databasePath(t);
  const original = new TradingStore(path);
  original.put('preserved', 'row', { amount: '123.45' }, 0);
  original.close();
  const close = TradingStore.prototype.close;
  let calls = 0;
  t.mock.method(TradingStore.prototype, 'close', function () {
    calls++;
    return close.call(this);
  });
  const error = new Error('Native resource binding failed');
  assert.throws(
    () => new TradingService({ path, runner: failingRunner(error) }),
    (actual) => actual === error,
  );
  assert.equal(calls, 1);
  const reopened = new TradingStore(path);
  try {
    assert.equal(reopened.require('preserved', 'row').amount, '123.45');
  } finally {
    reopened.close();
  }
});

test('business assembly retains startup and store cleanup failures together', (t) => {
  const path = databasePath(t);
  const startup = new Error('Binding failed');
  const cleanup = new Error('Close failed');
  const close = TradingStore.prototype.close;
  t.mock.method(TradingStore.prototype, 'close', function () {
    close.call(this);
    throw cleanup;
  });
  assert.throws(
    () => new TradingService({ path, runner: failingRunner(startup) }),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause, startup);
      assert.deepEqual(error.errors, [startup, cleanup]);
      return true;
    },
  );
});

test('a failed constructor leaves a caller-supplied store owned by its caller', (t) => {
  const store = new TradingStore(databasePath(t));
  t.after(() => store.close());
  const error = new Error('Binding failed');
  assert.throws(
    () => new TradingService({ store, runner: failingRunner(error) }),
    (actual) => actual === error,
  );
  store.put('preserved', 'still-open', { value: 7 }, 0);
  assert.equal(store.require('preserved', 'still-open').value, 7);
});

test('assembled account reads preserve dynamic allowlists, arguments and caller cancellation through the connection gate', async (t) => {
  const calls = [];
  const providers = {
    allowed: ['DU1'],
    readAccountIds() {
      return this.allowed;
    },
    async request(operation, input, options) {
      calls.push({ operation, input, options });
      assert.equal(operation, 'broker.snapshot');
      return {
        source: 'fixture',
        mode: 'synthetic',
        asOf: null,
        receivedAt: '2026-12-06T12:00:00Z',
        missing: [],
        data: {
          accountId: input.accountId,
          positions: [],
          cash: [],
          orders: null,
          executions: null,
        },
      };
    },
  };
  const service = new TradingService({ path: databasePath(t), providers });
  t.after(() => service.close());
  const controller = new AbortController();
  const signal = controller.signal;
  const result = await service.accounts.read(
    { accountId: 'DU1' },
    { allowedScopes: ['broker'], signal },
  );
  assert.equal(result.data.accountId, 'DU1');
  assert.equal(calls[0].options.signal.aborted, false);
  assert.deepEqual(calls[0].input, { accountId: 'DU1' });
  providers.allowed = [];
  await assert.rejects(
    service.accounts.read({ accountId: 'DU1' }, { allowedScopes: ['broker'], signal }),
    { code: 'ACCOUNT_SCOPE' },
  );
  assert.equal(calls.length, 1);
  const reason = new Error('caller cancelled');
  controller.abort(reason);
  assert.equal(calls[0].options.signal.aborted, true);
  assert.equal(calls[0].options.signal.reason, reason);
  assert.deepEqual(service.store.list('tradeIntent'), []);
});

test('assembled research keeps per-source limits, signal and partial data behavior', async (t) => {
  const calls = [];
  const signal = new AbortController().signal;
  const service = new TradingService({
    path: databasePath(t),
    providers: {
      async request(operation, input, options) {
        calls.push({ operation, input, options });
        return {
          data: [],
          source: 'synthetic-fixture',
          mode: 'synthetic',
          asOf: null,
          receivedAt: '2026-12-06T12:00:00Z',
        };
      },
    },
  });
  t.after(() => service.close());
  const result = await service.research.stock(
    { symbol: 'TEST', from: '2026-01-01', to: '2026-12-01' },
    signal,
  );
  assert.equal(result.symbol, 'TEST');
  assert.equal(calls.length, 6);
  assert.deepEqual(result.technical, { unavailable: true, code: 'UNKNOWN_PRICE_BASIS' });
  for (const call of calls) {
    assert.equal(call.options.signal, signal);
    assert.equal(call.input.symbol, 'TEST');
    if (call.operation === 'market.history')
      assert.equal(Object.hasOwn(call.input, 'limit'), false);
    else assert.equal(call.input.limit, 5);
  }
  assert.deepEqual(service.store.list('tradeIntent'), []);
});

test('assembled conversation preserves original runner binding and the ten-task model boundary', async (t) => {
  const seen = [];
  const runner = async (input) => {
    seen.push(input);
    return { answer: 'Fixture answer', messages: [] };
  };
  runner.marker = 'original-runner';
  runner.describe = function (id) {
    return { id, marker: this.marker };
  };
  const service = new TradingService({
    path: databasePath(t),
    runner,
    config: {
      pi: { enabled: true, provider: 'openai', model: 'fixture', apiKeyEnv: 'FIXTURE_KEY' },
    },
  });
  t.after(() => service.close());
  const chat = service.conversations.create({ title: 'Assembly fixture' });
  assert.deepEqual(service.workspace.describeNative({ id: chat.id }), {
    id: chat.id,
    marker: 'original-runner',
  });
  const result = await service.sendChat({
    id: chat.id,
    message: 'Calculate only',
    allowedScopes: ['compute'],
  });
  assert.equal(result.messages.at(-1).content, 'Fixture answer');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].scopes, ['compute']);
  assert.equal(seen[0].tools.length, 10);
  assert.ok(seen[0].tools.every((tool) => !/approve|confirm|submit/.test(tool.name)));
  assert.deepEqual(service.store.list('tradeIntent'), []);
});
