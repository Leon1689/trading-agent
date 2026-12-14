import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startServerMaintenance } from '../src/server-maintenance.ts';

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

test('maintenance never overlaps a slow tick and waits one interval after completion', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const first = deferred();
  let calls = 0;
  const controller = new AbortController();
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        calls++;
        if (calls === 1) await first.promise;
      },
      reportFailure: () => {},
    },
    100,
    controller.signal,
  );
  t.mock.timers.tick(100);
  await flush();
  assert.equal(calls, 1);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls, 1);
  first.resolve();
  await flush();
  t.mock.timers.tick(99);
  await flush();
  assert.equal(calls, 1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(calls, 2);
  await work.stop();
});

test('stopping a pending tick is idempotent and drains it before completing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const pending = deferred();
  let calls = 0;
  const work = startServerMaintenance(
    {
      backgroundTick: () => {
        calls++;
        return pending.promise;
      },
      reportFailure: () => {},
    },
    100,
    new AbortController().signal,
  );
  t.mock.timers.tick(100);
  await flush();
  const first = work.stop();
  const second = work.stop();
  assert.equal(first, second);
  let done = false;
  void first.then(() => {
    done = true;
  });
  await flush();
  assert.equal(done, false);
  pending.resolve();
  await first;
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(calls, 1);
});

test('stop between timer delivery and work start prevents an unstarted tick', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let calls = 0;
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        calls++;
      },
      reportFailure: () => {},
    },
    100,
    new AbortController().signal,
  );
  t.mock.timers.tick(100);
  await work.stop();
  assert.equal(calls, 0);
});

test('an aborted owner clears projection and polling without reporting cancellation as failure', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const controller = new AbortController();
  let ticks = 0;
  let projections = 0;
  const errors = [];
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        ticks++;
        throw Error('cancelled work');
      },
      projectLedger: () => {
        projections++;
      },
      reportFailure: (...args) => errors.push(args),
    },
    1000,
    controller.signal,
  );
  controller.abort();
  t.mock.timers.tick(10000);
  await flush();
  await work.stop();
  assert.deepEqual({ ticks, projections, errors }, { ticks: 0, projections: 0, errors: [] });
});

test('tick and ledger failures retain distinct audit operations and permit the next scheduled observation', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const failures = [];
  let ticks = 0;
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        ticks++;
        throw Error('read failure');
      },
      projectLedger: () => {
        throw Error('projection failure');
      },
      reportFailure: (operation) => failures.push(operation),
    },
    1000,
    new AbortController().signal,
  );
  t.mock.timers.tick(1000);
  await flush();
  assert.deepEqual(failures.sort(), ['ledger.events.project', 'scheduler.tick']);
  t.mock.timers.tick(1000);
  await flush();
  assert.equal(ticks, 2);
  await work.stop();
});

test('audit sink failure stops the loop and is surfaced by drain without an unhandled rejection', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const failure = Error('audit unavailable');
  let calls = 0;
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        calls++;
        throw Error('source');
      },
      reportFailure: () => {
        throw failure;
      },
    },
    10,
    new AbortController().signal,
  );
  t.mock.timers.tick(10);
  await flush();
  t.mock.timers.tick(10000);
  await flush();
  assert.equal(calls, 1);
  await assert.rejects(
    work.stop(),
    (error) => error instanceof AggregateError && error.errors.includes(failure),
  );
});

test('no enabled polling budget runs no tick while the separately configured projection still runs', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let ticks = 0;
  let projections = 0;
  const work = startServerMaintenance(
    {
      backgroundTick: async () => {
        ticks++;
      },
      projectLedger: () => {
        projections++;
      },
      reportFailure: () => {},
    },
    null,
    new AbortController().signal,
  );
  t.mock.timers.tick(1000);
  await flush();
  await work.stop();
  assert.deepEqual({ ticks, projections }, { ticks: 0, projections: 1 });
});
