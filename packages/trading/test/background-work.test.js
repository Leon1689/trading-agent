import test from 'node:test';
import assert from 'node:assert/strict';
import { BackgroundWorkService } from '../../application/src/background-work.ts';

function fixture(settings = {}, overrides = {}) {
  const calls = [];
  const task = (name) => async () => {
    calls.push(name);
    return [name];
  };
  const ports = {
    now: () => 1000,
    expireLocalDayOrders: () => calls.push('expire'),
    alerts: { tick: task('alerts') },
    briefs: {
      due: (now, limit) => {
        calls.push({ now, limit });
        return [{ id: 'first' }, { id: 'second' }];
      },
      run: async (id) => {
        calls.push(id);
        if (id === 'first') throw new Error('unavailable');
        return id;
      },
    },
    assistantJobs: { tick: task('jobs') },
    orderMonitor: { tick: task('orders') },
    strategies: { tick: task('strategies') },
    failure: () => ({ code: 'TEMPORARY_FAILURE' }),
    ...overrides,
  };
  return {
    calls,
    service: new BackgroundWorkService(ports, {
      schedulerEnabled: true,
      strategyMonitoringEnabled: true,
      listLimit: 2,
      ...settings,
    }),
  };
}

test('background services retain independent switches and per-brief failure continuation', async () => {
  const { calls, service } = fixture();
  const result = await service.backgroundTick();
  assert.deepEqual(calls, [
    'expire',
    'alerts',
    { now: 1000, limit: 2 },
    'first',
    'second',
    'jobs',
    'orders',
    'strategies',
  ]);
  assert.deepEqual(result, [
    'alerts',
    { id: 'first', error: { code: 'TEMPORARY_FAILURE' } },
    'second',
    'jobs',
    'orders',
    'strategies',
  ]);
  const disabled = fixture({ schedulerEnabled: false, strategyMonitoringEnabled: false });
  assert.deepEqual(await disabled.service.backgroundTick(), ['orders']);
  assert.deepEqual(disabled.calls, ['orders']);
});

test('cancellation before or during background work prevents later services from starting', async () => {
  const controller = new AbortController();
  const first = fixture();
  controller.abort();
  await assert.rejects(first.service.backgroundTick(controller.signal), { name: 'AbortError' });
  assert.deepEqual(first.calls, []);
  const during = new AbortController();
  const next = fixture(
    {},
    {
      orderMonitor: {
        tick: async () => {
          during.abort();
          return [];
        },
      },
    },
  );
  await assert.rejects(next.service.backgroundTick(during.signal), { name: 'AbortError' });
  assert.equal(next.calls.includes('strategies'), false);
});
