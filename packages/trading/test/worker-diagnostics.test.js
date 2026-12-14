import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createAlertService } from '../../infrastructure/src/alert-adapters.ts';
import { createAssistantJobs } from '../../infrastructure/src/assistant-job-adapters.ts';
import { createResearchServices } from '../../infrastructure/src/research-services-composition.ts';
import { resolveConfig } from '../config.js';

const clock = Date.parse('2026-12-11T00:00:00Z');
const fail = (...args) => new TradingError(...args);
const alertInput = {
  name: 'Synthetic diagnostic check',
  sourceOperation: 'market.quote',
  sourceArgs: { symbol: 'TEST' },
  field: 'data.0.price',
  comparator: 'gte',
  threshold: 10,
  intervalMs: 60000,
  maxAgeMs: 300000,
  once: false,
};
function setup(t) {
  const home = mkdtempSync(join(tmpdir(), 'worker-diagnostics-'));
  const path = join(home, 'state.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { store, path };
}
function alerts(store, stockQuote) {
  return createAlertService({
    store,
    active: new Set(),
    settings: { enabled: true, minIntervalMs: 60000, listLimit: 100 },
    stockQuote,
    predictionDetail: async () => assert.fail('unused'),
    now: () => clock,
    fail,
    failure: errorBody,
  });
}
const quote = () => ({
  source: 'synthetic test transport',
  mode: 'live',
  asOf: new Date(clock).toISOString(),
  data: [{ price: '20' }],
});
const jobInput = { kind: 'HOLDINGS_BRIEF', accountId: 'DU1', intervalMs: 60000, enabled: true };
function jobs(store, readSnapshot, extra = {}) {
  return createAssistantJobs({
    store,
    now: () => clock,
    fail,
    settings: {
      minIntervalMs: 60000,
      backgroundEnabled: true,
      listLimit: 100,
      accountIds: ['DU1'],
    },
    readSnapshot,
    quotes: {
      stock: async () => assert.fail('unused'),
      options: async () => assert.fail('unused'),
    },
    conditions: { get: () => assert.fail('unused'), evaluate: () => assert.fail('unused') },
    holdings: {
      analyzeSnapshot: (value) => ({ snapshotId: value.id }),
      researchHoldings: async () => ({ orderSubmitted: false }),
    },
    ...extra,
  });
}
const snapshot = (patch = {}) => ({
  source: 'isolated fixture',
  mode: 'live',
  asOf: null,
  receivedAt: new Date(clock).toISOString(),
  data: { accountId: 'DU1', positions: [], cash: [] },
  ...patch,
});

test('concurrent alert checks keep separate durable traces, upstream copies and notification links', async (t) => {
  const { store, path } = setup(t);
  const observed = [];
  const service = alerts(store, async (_input, _signal, diagnostics) => {
    observed.push(structuredClone(diagnostics));
    diagnostics.traceId = 'untrusted-provider-mutation';
    diagnostics.accounts.push({ accountId: 'OTHER' });
    await Promise.resolve();
    return quote();
  });
  const first = service.create(alertInput);
  const second = service.create(alertInput);
  const results = await Promise.all([
    service.evaluate(first.id, undefined, 'manual-http-1'),
    service.evaluate(second.id, undefined, 'manual-http-2'),
  ]);
  assert.notEqual(results[0].diagnostics.taskId, results[1].diagnostics.taskId);
  for (let i = 0; i < results.length; i++) {
    const diagnostics = results[i].diagnostics;
    assert.equal(diagnostics.traceId, `manual-http-${i + 1}`);
    assert.equal(diagnostics.trigger, 'MANUAL');
    assert.deepEqual(diagnostics.accounts, []);
    assert.deepEqual(diagnostics, observed[i]);
    assert.deepEqual(results[i].notification.diagnostics, diagnostics);
    const events = store.events().filter((row) => row.taskId === diagnostics.taskId);
    assert.deepEqual(events.map((row) => row.status).sort(), ['OK', 'STARTED']);
    assert(events.every((row) => row.traceId === diagnostics.traceId));
  }
  const reopened = new TradingStore(path);
  try {
    assert.deepEqual(reopened.require('alert', first.id).diagnostics, results[0].diagnostics);
  } finally {
    reopened.close();
  }
});

test('alert failure, cancellation and superseded work stay traceable without raw errors or late notification', async (t) => {
  const { store } = setup(t);
  let behavior;
  const controller = new AbortController();
  const service = alerts(store, async () => behavior());
  const item = service.create(alertInput);
  behavior = () => {
    throw Object.assign(Error('private-provider-token'), { code: 'private/token' });
  };
  await assert.rejects(service.evaluate(item.id, undefined, 'failed-http'));
  let row = store.require('alert', item.id);
  assert.equal(row.lastError.code, 'OPERATION_FAILED');
  assert.equal(row.diagnostics.traceId, 'failed-http');
  behavior = () => {
    controller.abort(Error('private-abort-token'));
    return quote();
  };
  await assert.rejects(service.evaluate(item.id, controller.signal, 'aborted-http'));
  assert.deepEqual(store.require('alert', item.id), row);
  behavior = () => {
    service.update({ id: row.id, revision: row.revision, enabled: false });
    return quote();
  };
  await assert.rejects(service.evaluate(item.id, undefined, 'discarded-http'));
  assert.equal(store.require('alert', item.id).enabled, false);
  const events = store.events().filter((event) => event.operation === 'alert.run');
  for (const [traceId, status] of [
    ['failed-http', 'FAILED'],
    ['aborted-http', 'ABORTED'],
    ['discarded-http', 'DISCARDED'],
  ])
    assert(events.some((event) => event.traceId === traceId && event.status === status));
  assert.doesNotMatch(JSON.stringify(events), /private-provider|private-abort|private\/token/);
  assert.equal(store.list('notification').length, 0);
});

test('alert diagnostics validate before starting and a failed terminal audit rolls notification/state back', async (t) => {
  const { store } = setup(t);
  let reads = 0;
  const service = alerts(store, async () => {
    reads++;
    return quote();
  });
  const item = service.create(alertInput);
  assert.throws(() => service.evaluate(item.id, undefined, 'bad trace/id'));
  assert.equal(reads, 0);
  const append = store.append.bind(store);
  store.append = (event) => {
    if (event.operation === 'alert.run' && event.status === 'OK') throw Error('audit failure');
    return append(event);
  };
  await assert.rejects(service.evaluate(item.id, undefined, 'audit-http'));
  assert.equal(store.list('notification').length, 0);
  const row = store.require('alert', item.id);
  assert.equal(row.previousMatched, false);
  assert.equal(row.lastError.code, 'OPERATION_FAILED');
  assert.equal(row.diagnostics.traceId, 'audit-http');
  assert.deepEqual(
    store
      .events()
      .filter((event) => event.traceId === 'audit-http')
      .map((row) => row.status)
      .sort(),
    ['FAILED', 'STARTED'],
  );
  store.put(
    'alert',
    item.id,
    { ...row, diagnostics: { ...row.diagnostics, submit: true } },
    row.revision,
  );
  await assert.rejects(service.evaluate(item.id), { code: 'ALERT_RECORD_INVALID' });
  assert.equal(reads, 1);
});

test('manual and scheduled holding jobs persist each run through report, notification and audit with honest environment', async (t) => {
  const { store } = setup(t);
  const observed = [];
  const service = jobs(store, async (_account, _signal, diagnostics) => {
    observed.push(structuredClone(diagnostics));
    diagnostics.traceId = 'provider-mutation';
    return snapshot({ mode: 'synthetic', environment: 'LIVE' });
  });
  const item = service.configure(jobInput);
  const first = await service.run(item.id, undefined, true, 'job-http');
  assert.equal(first.diagnostics.traceId, 'job-http');
  assert.equal(first.diagnostics.trigger, 'MANUAL');
  assert.equal(first.diagnostics.accounts[0].environment, 'SYNTHETIC');
  assert.equal(observed[0].accounts[0].environment, 'UNKNOWN');
  assert.deepEqual(store.require('holdingsReport', first.reportId).diagnostics, first.diagnostics);
  assert.deepEqual(store.list('notification')[0].diagnostics, first.diagnostics);
  assert.equal(first.runId, undefined);
  const current = service.configure({ ...jobInput, id: item.id, revision: first.revision });
  const [second] = await service.tick();
  assert.equal(second.diagnostics.trigger, 'SCHEDULED');
  assert.notEqual(second.diagnostics.taskId, first.diagnostics.taskId);
  assert.equal(second.diagnostics.traceId, second.diagnostics.taskId);
  assert(second.revision > current.revision);
  for (const finished of [first, second])
    assert.deepEqual(
      store
        .events()
        .filter((event) => event.taskId === finished.diagnostics.taskId)
        .map((event) => event.status)
        .sort(),
      ['OK', 'STARTED'],
    );
});

test('job failures and cancellation retain the attempted run, while pause discards without overwriting its state', async (t) => {
  const { store } = setup(t);
  let behavior;
  const controller = new AbortController();
  const service = jobs(store, async () => behavior());
  const item = service.configure(jobInput);
  behavior = () => {
    throw Error('private-snapshot-token');
  };
  const failed = await service.run(item.id, undefined, true, 'failed-job');
  assert.equal(failed.diagnostics.traceId, 'failed-job');
  assert.equal(failed.lastError.code, 'JOB_UNAVAILABLE');
  behavior = () => {
    controller.abort(Error('private-abort'));
    return snapshot();
  };
  const aborted = await service.run(item.id, controller.signal, true, 'aborted-job');
  assert.equal(aborted.lastError.code, 'JOB_ABORTED');
  let paused;
  behavior = () => {
    const current = store.require('assistantJob', item.id);
    paused = service.configure({
      ...jobInput,
      id: item.id,
      revision: current.revision,
      enabled: false,
    });
    return snapshot();
  };
  assert.deepEqual(await service.run(item.id, undefined, true, 'discarded-job'), {
    id: item.id,
    discarded: true,
  });
  assert.deepEqual(service.list().items[0], paused);
  for (const [traceId, status] of [
    ['failed-job', 'FAILED'],
    ['aborted-job', 'ABORTED'],
    ['discarded-job', 'DISCARDED'],
  ])
    assert(store.events().some((event) => event.traceId === traceId && event.status === status));
  assert.equal(store.list('holdingsReport').length, 0);
  assert.doesNotMatch(JSON.stringify(store.events()), /private-snapshot|private-abort/);
});

test('composed holding research passes correlation to broker and market readers without placing IDs in provider inputs', async (t) => {
  const { store } = setup(t);
  const reads = [];
  const config = resolveConfig({
    providers: { ibkr: { baseUrl: 'https://localhost:5000/v1/api', accountIds: ['DU1'] } },
  });
  const research = createResearchServices({
    store,
    config,
    now: () => clock,
    providers: {
      request: async (operation, input, context) => {
        reads.push({ operation, input, context });
        return operation === 'broker.snapshot'
          ? snapshot({
              data: {
                accountId: 'DU1',
                positions: [
                  {
                    symbol: 'TEST',
                    assetClass: 'STOCK',
                    quantity: '1',
                    marketValue: '20',
                    currency: 'USD',
                  },
                ],
                cash: [],
              },
            })
          : quote();
      },
    },
    readLedger: () => ({}),
    technicals: () => ({}),
    calculate: () => ({}),
  });
  const service = jobs(
    store,
    (id, signal, diagnostics) =>
      research.accounts.read(
        { accountId: id },
        { signal, traceId: diagnostics.traceId, taskId: diagnostics.taskId },
      ),
    { holdings: research.assistant },
  );
  const item = service.configure(jobInput);
  const result = await service.run(item.id, undefined, true, 'composed-http');
  assert.equal(result.lastError, null);
  assert.deepEqual(
    reads.map((row) => row.operation),
    ['broker.snapshot', 'market.quote', 'market.news'],
  );
  for (const row of reads) {
    assert.equal(row.context.traceId, 'composed-http');
    assert.equal(row.context.taskId, result.diagnostics.taskId);
    assert.equal(row.input.traceId, undefined);
    assert.equal(row.input.taskId, undefined);
  }
  assert.equal(result.diagnostics.accounts[0].environment, 'UNKNOWN');
});

test('job audit failures roll back claims or results and corrupt stored correlation refuses before new reads', async (t) => {
  const { store, path } = setup(t);
  let reads = 0;
  const service = jobs(store, async () => {
    reads++;
    return snapshot();
  });
  const item = service.configure(jobInput);
  const append = store.append.bind(store);
  store.append = () => {
    throw Error('synthetic audit unavailable');
  };
  await assert.rejects(service.run(item.id, undefined, true, 'start-failure'));
  assert.deepEqual(service.list().items[0], item);
  assert.equal(reads, 0);
  store.append = (event) => {
    if (event.operation === 'assistant.job' && event.status === 'OK')
      throw Error('synthetic terminal audit unavailable');
    return append(event);
  };
  const failed = await service.run(item.id, undefined, true, 'terminal-failure');
  assert.equal(failed.lastError.code, 'JOB_UNAVAILABLE');
  assert.equal(failed.diagnostics.traceId, 'terminal-failure');
  assert.equal(store.list('snapshot').length, 0);
  assert.equal(store.list('holdingsReport').length, 0);
  assert.equal(store.list('notification').length, 1);
  assert.equal(store.list('notification')[0].kind, 'ASSISTANT_JOB_ERROR');
  assert.deepEqual(
    store
      .events()
      .filter((row) => row.traceId === 'terminal-failure')
      .map((row) => row.status)
      .sort(),
    ['FAILED', 'STARTED'],
  );
  store.append = append;
  const reopened = new TradingStore(path);
  try {
    assert.deepEqual(
      jobs(reopened, async () => assert.fail('no reread')).list().items[0].diagnostics,
      failed.diagnostics,
    );
  } finally {
    reopened.close();
  }
  const current = store.require('assistantJob', item.id);
  store.put(
    'assistantJob',
    item.id,
    { ...current, diagnostics: { ...current.diagnostics, token: 'must-not-accept' } },
    current.revision,
  );
  await assert.rejects(service.run(item.id, undefined, true), { code: 'JOB_RECORD_INVALID' });
  assert.equal(reads, 1);
});
