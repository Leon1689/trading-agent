import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createCompatibilityLifetime,
  trackHostOperation,
} from '../../application/src/compatibility-lifetime.ts';
import {
  createCompatibilityHttpHandler,
  mountCompatibilityHttp,
} from '../../infrastructure/src/compatibility-http.ts';
import { mountCompatibilityAgent } from '../../agent-runtime/src/compatibility-task-host.ts';
import { registerCompatibilityTaskTools } from '../agent.js';
import { errorBody } from '../errors.js';
import { recordRepository } from '../module-repositories.js';
import { TradingStore } from '../storage.js';

const deferred = () => {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
};
function httpPorts(overrides = {}) {
  return {
    requestBytes: 1024,
    bootstrap: () => ({ capabilities: { execution: 'READ_ONLY' } }),
    locales: {},
    execute: async () => null,
    failure: errorBody,
    ...overrides,
  };
}
function request(body, signal) {
  return new Request('http://localhost/api/trading-workbench', {
    method: 'POST',
    body,
    signal,
    duplex: 'half',
  });
}

test('compatibility HTTP stops a streaming overrun before reading the complete body or executing', async () => {
  let reads = 0;
  let cancelled = 0;
  let executions = 0;
  const body = new ReadableStream({
    pull(controller) {
      reads++;
      controller.enqueue(new Uint8Array(64));
    },
    cancel() {
      cancelled++;
    },
  });
  const handler = createCompatibilityHttpHandler(
    httpPorts({ requestBytes: 64, execute: async () => executions++ }),
  );
  const response = await handler(request(body));
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, 'BODY_TOO_LARGE');
  assert.ok(reads <= 3, `bounded stream reads: ${reads}`);
  assert.equal(cancelled, 1);
  assert.equal(executions, 0);
});

test('compatibility HTTP cancels a pending body read and refuses invalid UTF-8 and nonfinite JSON', async () => {
  let calls = 0;
  let cancelled = 0;
  const handler = createCompatibilityHttpHandler(httpPorts({ execute: async () => calls++ }));
  const controller = new AbortController();
  const pending = handler(
    request(
      new ReadableStream({
        cancel() {
          cancelled++;
        },
      }),
      controller.signal,
    ),
  );
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  assert.equal((await (await pending).json()).error.code, 'CANCELLED');
  assert.equal(cancelled, 1);
  const invalid = new Uint8Array([
    ...Buffer.from('{"operation":"x","args":{"q":"'),
    0xff,
    ...Buffer.from('"}}'),
  ]);
  assert.equal((await (await handler(request(invalid))).json()).error.code, 'INVALID_JSON');
  assert.equal(
    (await (await handler(request('{"operation":"x","args":{"number":1e999}}'))).json()).error.code,
    'INVALID_REQUEST',
  );
  assert.equal(
    (await (await handler(request('{"operation":"x","actor":"human"}'))).json()).error.code,
    'INVALID_REQUEST',
  );
  assert.equal(calls, 0);
});

test('compatibility lifetime drains started work, prevents later work, then awaits service before ledger', async () => {
  const work = deferred();
  const service = deferred();
  const events = [];
  const lifetime = createCompatibilityLifetime({
    closeService: async () => {
      events.push('service');
      await service.promise;
      events.push('service-finished');
    },
    closeLedger: () => events.push('ledger'),
  });
  const pending = trackHostOperation(lifetime.state, () => work.promise);
  await new Promise((resolve) => setImmediate(resolve));
  const close = lifetime.close();
  assert.equal(close, lifetime.close());
  assert.equal(lifetime.state.shutdown.signal.aborted, true);
  await assert.rejects(
    trackHostOperation(lifetime.state, () => {
      throw Error('must not start');
    }),
    (error) => error.code === 'CLOSING',
  );
  assert.deepEqual(events, []);
  work.resolve();
  await pending;
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ['service']);
  service.resolve();
  await close;
  assert.deepEqual(events, ['service', 'service-finished', 'ledger']);
  assert.equal(lifetime.state.active.size, 0);
});

test('compatibility lifetime closes ledger even when service disposal rejects and is idempotent', async () => {
  let services = 0;
  let ledgers = 0;
  const lifetime = createCompatibilityLifetime({
    closeService: async () => {
      services++;
      throw Error('failed close');
    },
    closeLedger: () => ledgers++,
  });
  const close = lifetime.close();
  await assert.rejects(close, AggregateError);
  assert.equal(close, lifetime.close());
  assert.deepEqual([services, ledgers], [1, 1]);
});

test('optional HTTP mount failure closes owned resources without starting maintenance', async () => {
  const closes = [];
  const cleanups = [];
  let ticks = 0;
  const host = {
    effect: (setup) => {
      cleanups.push(setup());
    },
    connection: {
      fetch: {
        register() {
          throw Error('registration failed');
        },
      },
    },
  };
  await assert.rejects(
    mountCompatibilityHttp(host, {
      ...httpPorts(),
      scheduler: { enabled: true, pollMs: 1 },
      tick: async () => ticks++,
      report() {},
      closeService: () => closes.push('service'),
      closeLedger: () => closes.push('ledger'),
    }),
    /registration failed/,
  );
  cleanups[0]();
  assert.deepEqual(closes, ['service', 'ledger']);
  assert.equal(ticks, 0);
});

test('legacy tool wrappers handle synchronous failures, abort before call, and drain active tools', async () => {
  const registered = [];
  const active = new Set();
  const shutdown = new AbortController();
  const host = { effect: (setup) => setup(), tools: { register: (tool) => registered.push(tool) } };
  let calls = 0;
  const tool = {
    name: 'assess_position',
    label: 'Assess',
    description: 'fixture',
    parameters: { type: 'object' },
    execute: () => {
      calls++;
      throw Error('Bearer private fixture');
    },
  };
  registerCompatibilityTaskTools(host, [tool], { active, shutdown });
  const signal = new AbortController().signal;
  const result = await registered[0].execute({}, { signal });
  assert.equal(result.error.code, 'OPERATION_FAILED');
  assert.equal(JSON.stringify(result).includes('private fixture'), false);
  assert.equal(active.size, 0);
  assert.equal(calls, 1);
  const aborted = new AbortController();
  aborted.abort();
  assert.equal(
    (await registered[0].execute({}, { signal: aborted.signal })).error.code,
    'CANCELLED',
  );
  shutdown.abort();
  assert.equal((await registered[0].execute({}, { signal })).error.code, 'CLOSING');
  assert.equal(calls, 1);
});

test('optional agent mount preserves task scopes and drains pending work before service and ledger cleanup', async () => {
  const cleanups = [];
  const tools = [];
  const events = [];
  const call = deferred();
  let inputSignal;
  await mountCompatibilityAgent(
    {
      effect: (setup) => {
        const cleanup = setup();
        if (typeof cleanup === 'function') cleanups.push(cleanup);
      },
      tools: { register: (tool) => tools.push(tool) },
      systemPrompt: {
        section: (prompt) => {
          assert.equal(prompt.interpolate, false);
        },
      },
    },
    {
      tools: (signal) => {
        inputSignal = signal;
        return [
          {
            name: 'assess_position',
            label: 'Assess',
            description: 'fixture',
            parameters: {},
            execute: async () => {
              events.push('start');
              await call.promise;
              events.push('settled');
              return { details: {}, content: [] };
            },
          },
        ];
      },
      guide: 'human confirmation only',
      failure: errorBody,
      closeService: () => events.push('service'),
      closeLedger: () => events.push('ledger'),
    },
  );
  const pending = tools[0].execute({}, { signal: new AbortController().signal });
  await new Promise((resolve) => setImmediate(resolve));
  const close = cleanups[0]();
  assert.equal(inputSignal.aborted, true);
  assert.deepEqual(events, ['start']);
  call.resolve();
  assert.equal((await pending).error.code, 'CANCELLED');
  await close;
  assert.deepEqual(events, ['start', 'settled', 'service', 'ledger']);
});

test('legacy maintenance is serial and shutdown drains a pending tick without scheduling another', async () => {
  const work = deferred();
  const started = deferred();
  let ticks = 0;
  let reports = 0;
  const lifetime = createCompatibilityLifetime({ closeService() {}, closeLedger() {} });
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    lifetime.schedule(
      async (signal) => {
        ticks++;
        started.resolve();
        await work.promise;
        assert.equal(signal.aborted, true);
        throw Error('after shutdown');
      },
      1,
      () => reports++,
    );
    await started.promise;
    const close = lifetime.close();
    work.resolve();
    await close;
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(ticks, 1);
    assert.equal(reports, 0);
  } finally {
    clearTimeout(keepAlive);
    await lifetime.close();
  }
});

test('scoped legacy repository captures kinds, excludes optional capabilities, and rolls back mixed-kind transactions', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'scoped-repository-'));
  const store = new TradingStore(join(dir, 'test.sqlite'));
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const kinds = ['chat'];
  const repo = recordRepository(store, kinds);
  kinds.push('tradeIntent');
  assert.equal(Object.isFrozen(repo), true);
  assert.equal(repo.append, undefined);
  assert.equal(repo.searchChats, undefined);
  assert.throws(
    () => repo.get('tradeIntent', 'x'),
    (error) => error.code === 'REPOSITORY_SCOPE',
  );
  assert.throws(
    () =>
      repo.transaction(() => {
        repo.put('chat', 'x', { title: 'rollback' }, 0);
        repo.put('tradeIntent', 'x', {}, 0);
      }),
    (error) => error.code === 'REPOSITORY_SCOPE',
  );
  assert.equal(store.get('chat', 'x'), null);
  repo.put('chat', 'x', { title: 'Research' }, 0);
  const selected = recordRepository(store, ['chat'], {
    audit: true,
    searchChats: true,
    dueRecords: true,
  });
  assert.equal(selected.searchChats({ query: 'Research' }).items.length, 1);
  assert.throws(
    () => selected.dueRecords('brief', Date.now(), 1),
    (error) => error.code === 'REPOSITORY_SCOPE',
  );
  assert.throws(
    () => recordRepository(store, ['brief'], { searchChats: true }),
    (error) => error.code === 'REPOSITORY_SCOPE',
  );
  assert.throws(
    () => recordRepository(store, ['chat'], { audit: 'true' }),
    (error) => error.code === 'REPOSITORY_SCOPE',
  );
});
