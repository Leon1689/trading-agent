import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRuntimeResources } from '../../application/src/runtime-resources.ts';
import { createStandaloneRuntime } from '../../../apps/trading-agent/runtime.js';
import { Ledger } from '../../ledger/ledger.js';
import { TradingStore } from '../storage.js';

function factories(events, failAt, failure = Error('startup failure')) {
  function checkpoint(stage) {
    events.push('create:' + stage);
    if (stage === failAt) throw failure;
  }
  return {
    createLedger() {
      checkpoint('ledger');
      return { close: () => events.push('close:ledger') };
    },
    createRunner() {
      checkpoint('runner');
      return { name: 'explicit runner' };
    },
    createService() {
      checkpoint('service');
      return {
        close: async () => {
          events.push('close:service');
        },
      };
    },
    createProjection() {
      checkpoint('projection');
      return { flush: () => checkpoint('flush') };
    },
    closeRunner() {
      events.push('close:runner');
    },
  };
}
for (const [stage, released] of [
  ['ledger', []],
  ['runner', ['ledger']],
  ['service', ['runner', 'ledger']],
  ['projection', ['service', 'runner', 'ledger']],
  ['flush', ['service', 'runner', 'ledger']],
])
  test(`startup failure at ${stage} releases exactly the resources already transferred`, async () => {
    const events = [];
    const failure = Error(stage);
    await assert.rejects(
      createRuntimeResources(factories(events, stage, failure)),
      (error) => error === failure,
    );
    assert.deepEqual(
      events.filter((x) => x.startsWith('close:')),
      released.map((x) => 'close:' + x),
    );
  });

test('resource close coalesces concurrent calls and waits for service before runner and ledger', async () => {
  const events = [];
  const ports = factories(events);
  let release;
  let entered;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  ports.createService = () => ({
    close: async () => {
      events.push('close:service');
      entered();
      await pending;
    },
  });
  const resources = await createRuntimeResources(ports);
  const first = resources.close();
  const second = resources.close();
  assert.equal(first, second);
  await started;
  assert.deepEqual(
    events.filter((x) => x.startsWith('close:')),
    ['close:service'],
  );
  release();
  await first;
  await resources.close();
  assert.deepEqual(
    events.filter((x) => x.startsWith('close:')),
    ['close:service', 'close:runner', 'close:ledger'],
  );
});

test('every acquired resource is attempted after cleanup failures and all failures are retained', async () => {
  const events = [];
  const failures = [Error('service'), Error('runner'), Error('ledger')];
  const ports = factories(events);
  ports.createService = () => ({
    close: () => {
      events.push('service');
      throw failures[0];
    },
  });
  ports.closeRunner = () => {
    events.push('runner');
    throw failures[1];
  };
  ports.createLedger = () => ({
    close: () => {
      events.push('ledger');
      throw failures[2];
    },
  });
  const resources = await createRuntimeResources(ports);
  await assert.rejects(
    resources.close(),
    (error) => error instanceof AggregateError && failures.every((x) => error.errors.includes(x)),
  );
  assert.deepEqual(
    events.filter((x) => !x.startsWith('create:')),
    ['service', 'runner', 'ledger'],
  );
});

test('startup and cleanup errors both survive a failed resource acquisition', async () => {
  const events = [];
  const original = Error('original');
  const cleanup = Error('cleanup');
  const ports = factories(events, 'flush', original);
  ports.closeRunner = () => {
    events.push('close:runner');
    throw cleanup;
  };
  await assert.rejects(
    createRuntimeResources(ports),
    (error) =>
      error instanceof AggregateError &&
      error.cause === original &&
      error.errors[0] === original &&
      error.errors[1].errors.includes(cleanup),
  );
  assert.ok(events.includes('close:ledger'));
});

function temporaryHome(t) {
  const home = mkdtempSync(join(tmpdir(), 'runtime-resources-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}
function observeClosures(t, events) {
  const closeStore = TradingStore.prototype.close;
  const closeLedger = Ledger.prototype.close;
  t.mock.method(TradingStore.prototype, 'close', function () {
    events.push('store');
    return closeStore.call(this);
  });
  t.mock.method(Ledger.prototype, 'close', function () {
    events.push('ledger');
    return closeLedger.call(this);
  });
}

test('actual standalone projection failure releases the business store, supplied runner and ledger', async (t) => {
  const home = temporaryHome(t);
  const events = [];
  observeClosures(t, events);
  const failure = Error('projection source unavailable');
  t.mock.method(Ledger.prototype, 'readEvents', () => {
    throw failure;
  });
  const runner = Object.assign(
    async () => {
      assert.fail('Startup cannot call a model');
    },
    { close: () => events.push('runner') },
  );
  await assert.rejects(createStandaloneRuntime({ home, runner }), (error) => error === failure);
  assert.deepEqual(events, ['store', 'runner', 'ledger']);
});

test('actual standalone runtime close is shared and keeps the ledger until the runner drains', async (t) => {
  const home = temporaryHome(t);
  const events = [];
  observeClosures(t, events);
  let release;
  let entered;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const runner = Object.assign(
    async () => {
      assert.fail('No model request expected');
    },
    {
      close: async () => {
        events.push('runner');
        entered();
        await pending;
      },
    },
  );
  const runtime = await createStandaloneRuntime({ home, runner });
  const first = runtime.close();
  assert.equal(first, runtime.close());
  await started;
  assert.deepEqual(events, ['store', 'runner']);
  release();
  await first;
  await runtime.close();
  assert.deepEqual(events, ['store', 'runner', 'ledger']);
});
