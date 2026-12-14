import { dailyEnvelope } from './daily-attribution-fixture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createAssistantJobs } from '../assistant-jobs.js';
import { jobFailureDelay, quoteForCondition } from '../../domain/src/assistant-jobs.ts';

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'jobs-port-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  let now = Date.parse('2026-12-06T12:00:00Z');
  const state = {
    snapshot: {
      source: 'fixture',
      mode: 'synthetic',
      asOf: null,
      receivedAt: '2026-12-06T12:00:00Z',
      data: { accountId: 'DU1', positions: [], cash: [] },
    },
    wait: null,
    research: 0,
    evaluated: 0,
  };
  const fail = (code, message, status) => new TradingError(code, message, status);
  const input = {
    store,
    now: () => now,
    settings: {
      minIntervalMs: 60000,
      backgroundEnabled: true,
      listLimit: 200,
      accountIds: ['DU1'],
    },
    fail,
    readSnapshot: async () => {
      const wait = state.wait;
      if (wait) await wait;
      return state.snapshot;
    },
    quotes: {
      stock: async () => ({
        source: 'fixture',
        mode: 'synthetic',
        data: [
          { symbol: 'TEST', currency: 'USD', price: '50.00', asOf: new Date(now).toISOString() },
        ],
      }),
      options: async () => {
        throw new Error('unused');
      },
    },
    conditions: {
      get: (id) => store.require('conditionOrder', id),
      evaluate: () => {
        state.evaluated += 1;
        return {
          matched: true,
          draft: { id: 'local-draft', status: 'DRAFT', confirmationToken: 'human-secret' },
        };
      },
    },
    holdings: {
      analyzeSnapshot: (snapshot) => ({ snapshotId: snapshot.id }),
      researchHoldings: async () => {
        state.research += 1;
        return { orderSubmitted: false, content: 'Research' };
      },
    },
  };
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const jobs = createAssistantJobs(input);
  return {
    store,
    state,
    jobs,
    input,
    fail,
    advance: (ms) => {
      now += ms;
    },
    create: () =>
      jobs.configure({
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU1',
        intervalMs: 60000,
        enabled: true,
      }),
  };
}

test('job facade rejects hidden order capabilities and account or rule rebinding', (t) => {
  const f = fixture(t);
  assert(Object.isFrozen(f.jobs));
  assert.equal(f.jobs.ports, undefined);
  assert.equal(f.jobs.store, undefined);
  assert.equal(f.jobs.conditions, undefined);
  assert.throws(
    () =>
      f.jobs.configure({
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU1',
        intervalMs: 60000,
        enabled: true,
        submit: true,
      }),
    { code: 'INVALID_JOB' },
  );
  const row = f.create();
  assert.equal(row.runId, undefined);
  assert.equal(row.leaseUntil, undefined);
  assert.throws(
    () =>
      f.jobs.configure({
        id: row.id,
        revision: row.revision,
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU2',
        enabled: true,
      }),
    { code: 'INVALID_JOB' },
  );
  assert.throws(
    () =>
      f.jobs.configure({
        id: row.id,
        revision: row.revision,
        kind: 'CONDITION',
        conditionId: 'other',
        enabled: true,
      }),
    { code: 'INVALID_JOB' },
  );
  assert.throws(
    () =>
      f.jobs.configure({
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU1',
        conditionId: 'other',
        intervalMs: 60000,
        enabled: true,
      }),
    { code: 'INVALID_JOB' },
  );
  assert.equal(f.store.list('assistantJob').length, 1);
});

test('mismatched snapshot never produces research; bounded backoff pauses after five failures', async (t) => {
  const f = fixture(t);
  const row = f.create();
  f.state.snapshot.data.accountId = 'DU2';
  let result;
  for (let index = 0; index < 5; index += 1) result = await f.jobs.run(row.id, undefined, true);
  assert.equal(result.enabled, false);
  assert.equal(result.failures, 5);
  assert.equal(result.lastError.code, 'ACCOUNT_SCOPE');
  assert.equal(f.state.research, 0);
  assert.equal(f.store.list('snapshot').length, 0);
  assert.equal(f.store.list('holdingsReport').length, 0);
  assert.equal(f.store.list('notification').length, 2);
  assert.equal(f.store.list('tradeIntent').length, 0);
  assert.equal(jobFailureDelay(30 * 86400000, 50), 86400000);
});

test('expired lease allows a new worker and rejects late completion from the original claimant', async (t) => {
  const f = fixture(t);
  const row = f.create();
  let release;
  f.state.wait = new Promise((resolve) => {
    release = resolve;
  });
  const first = f.jobs.run(row.id, undefined, true);
  const secondWorker = createAssistantJobs(f.input);
  assert.equal((await secondWorker.run(row.id, undefined, true)).skipped, true);
  f.advance(180001);
  f.state.wait = null;
  const completed = await secondWorker.run(row.id, undefined, true);
  release();
  assert.equal((await first).discarded, true);
  assert(completed.reportId);
  assert.equal(f.store.list('holdingsReport').length, 1);
  assert.equal(f.store.list('snapshot')[0].strategyLedgerUpdated, false);
  assert.equal(f.store.list('snapshot')[0].inputAuthority, 'SYNTHETIC_FIXTURE');
});

test('aborted caller cannot persist a late successful snapshot or research report', async (t) => {
  const f = fixture(t);
  const row = f.create();
  let release;
  f.state.wait = new Promise((resolve) => {
    release = resolve;
  });
  const abort = new AbortController();
  const pending = f.jobs.run(row.id, abort.signal, true);
  abort.abort();
  release();
  const result = await pending;
  assert.equal(result.lastError.code, 'JOB_ABORTED');
  assert.equal(f.state.research, 0);
  assert.deepEqual(f.store.list('holdingsReport'), []);
  assert.deepEqual(f.store.list('snapshot'), []);
});

test('condition monitoring records only redacted local draft results and stops after trigger', async (t) => {
  const f = fixture(t);
  const rule = f.store.put(
    'conditionOrder',
    'rule',
    {
      status: 'ARMED',
      expiresAt: '2027-01-01T00:00:00Z',
      legs: [{ status: 'ARMED', order: { symbol: 'TEST', assetClass: 'STOCK', side: 'SELL' } }],
    },
    0,
  );
  const row = f.jobs.configure({
    kind: 'CONDITION',
    conditionId: rule.id,
    intervalMs: 60000,
    enabled: true,
  });
  const result = await f.jobs.run(row.id, undefined, true);
  assert.equal(result.enabled, false);
  assert.equal(result.lastResult.draft.status, 'DRAFT');
  assert.equal(result.lastResult.draft.confirmationToken, undefined);
  assert.equal(f.state.evaluated, 1);
  const saved = f.store.require('assistantJob', row.id);
  f.store.put(
    'assistantJob',
    row.id,
    { ...saved, dailySchedule: { kind: 'DAILY', timeZone: 'UTC', localTime: '09:30' } },
    saved.revision,
  );
  assert.throws(() => f.jobs.list(), { code: 'JOB_RECORD_INVALID' });
  assert(!JSON.stringify(f.store.list('assistantJob')).includes('human-secret'));
  assert.equal(f.store.list('tradeIntent').length, 0);
  const envelope = {
    source: 'fixture',
    mode: 'synthetic',
    data: [{ symbol: 'TEST', currency: 'USD', price: '5.001', asOf: '2026-12-06T12:00:00Z' }],
  };
  assert.throws(() => quoteForCondition(rule, envelope, f.fail), { code: 'QUOTE_PRECISION' });
  assert.throws(
    () =>
      quoteForCondition(rule, { ...envelope, data: [envelope.data[0], envelope.data[0]] }, f.fail),
    { code: 'QUOTE_IDENTITY' },
  );
});

test('daily job persists calendar cadence, coalesces restart misses and leaves the next scheduled run after manual research', async (t) => {
  const f = fixture(t);
  const row = f.jobs.configure({
    kind: 'HOLDINGS_BRIEF',
    accountId: 'DU1',
    enabled: true,
    dailySchedule: { kind: 'DAILY', timeZone: 'Asia/Shanghai', localTime: '21:00' },
  });
  assert.equal(new Date(row.nextRunAt).toISOString(), '2026-12-06T13:00:00.000Z');
  const manual = await f.jobs.run(row.id, undefined, true);
  assert.equal(manual.nextRunAt, row.nextRunAt);
  assert.equal(manual.lastScheduledFor, undefined);
  assert.equal(f.store.require('holdingsReport', manual.reportId).delivery.trigger, 'MANUAL');
  f.advance(3 * 86400000 + 3600001);
  const restored = createAssistantJobs(f.input);
  const [scheduled] = await restored.tick();
  assert.equal(scheduled.lastScheduledFor, '2026-12-09T13:00:00.000Z');
  assert.equal(new Date(scheduled.nextRunAt).toISOString(), '2026-12-10T13:00:00.000Z');
  assert.deepEqual(await restored.tick(), []);
  const report = f.store.require('holdingsReport', scheduled.reportId);
  assert.equal(report.delivery.scheduledFor, scheduled.lastScheduledFor);
  assert.equal(report.accountId, 'DU1');
  assert.equal(f.store.require('snapshot', report.snapshotId).accountId, 'DU1');
  assert.equal(report.dailyContribution.status, 'UNAVAILABLE');
  assert.equal(f.store.list('holdingsReport').length, 2);
  assert.deepEqual(f.store.list('tradeIntent'), []);
  const paused = restored.configure({
    id: row.id,
    revision: scheduled.revision,
    kind: 'HOLDINGS_BRIEF',
    enabled: false,
  });
  f.advance(86400000);
  assert.deepEqual(await restored.tick(), []);
  const resumed = restored.configure({
    id: row.id,
    revision: paused.revision,
    kind: 'HOLDINGS_BRIEF',
    enabled: true,
  });
  assert.deepEqual(resumed.dailySchedule, row.dailySchedule);
  assert(resumed.nextRunAt > Date.parse('2026-12-10T13:00:00Z'));
  f.advance(-2 * 86400000);
  const clockReset = restored.configure({
    id: row.id,
    revision: resumed.revision,
    kind: 'HOLDINGS_BRIEF',
    enabled: true,
  });
  assert(clockReset.nextRunAt > Date.parse(scheduled.lastScheduledFor));
  assert.throws(
    () =>
      restored.configure({
        kind: 'CONDITION',
        conditionId: 'x',
        enabled: true,
        dailySchedule: row.dailySchedule,
      }),
    { code: 'INVALID_JOB' },
  );
  assert.throws(
    () =>
      restored.configure({
        kind: 'HOLDINGS_BRIEF',
        accountId: 'DU1',
        enabled: true,
        dailySchedule: row.dailySchedule,
        intervalMs: 60000,
      }),
    { code: 'INVALID_JOB' },
  );
});

test('revoking account access during research discards private snapshot/report and still permits pausing', async (t) => {
  const f = fixture(t);
  let allowed = ['DU1'];
  let release;
  f.input.allowedAccountIds = () => allowed;
  f.input.holdings.researchHoldings = async () => {
    await new Promise((resolve) => {
      release = resolve;
    });
    return { orderSubmitted: false };
  };
  const jobs = createAssistantJobs(f.input);
  const row = f.create();
  const pending = jobs.run(row.id, undefined, true);
  await new Promise((resolve) => setImmediate(resolve));
  allowed = [];
  release();
  const result = await pending;
  assert.equal(result.lastError.code, 'ACCOUNT_SCOPE');
  assert.deepEqual(f.store.list('holdingsReport'), []);
  assert.deepEqual(f.store.list('snapshot'), []);
  assert.equal(
    jobs.configure({
      id: row.id,
      revision: result.revision,
      kind: 'HOLDINGS_BRIEF',
      enabled: false,
    }).enabled,
    false,
  );
});

test('failed notification commit rolls back snapshot, report and completed job together', async (t) => {
  const f = fixture(t);
  const row = f.create();
  const put = f.store.put.bind(f.store);
  f.store.put = (kind, id, value, revision) => {
    if (kind === 'notification' && value.kind === 'HOLDINGS_BRIEF')
      throw new Error('fixture write failure');
    return put(kind, id, value, revision);
  };
  const result = await f.jobs.run(row.id, undefined, true);
  assert.equal(result.failures, 1);
  assert.deepEqual(f.store.list('snapshot'), []);
  assert.deepEqual(f.store.list('holdingsReport'), []);
  assert.equal(f.store.require('assistantJob', row.id).reportId, undefined);
});

test('one restart-coalesced daily brief carries a fixed per-currency reconciliation, while the inbox notification stays generic', async (t) => {
  const f = fixture(t);
  f.state.snapshot = dailyEnvelope();
  f.state.snapshot.revision = 99;
  const task = f.jobs.configure({
    kind: 'HOLDINGS_BRIEF',
    enabled: true,
    accountId: 'DU1',
    dailySchedule: { kind: 'DAILY', timeZone: 'Asia/Shanghai', localTime: '21:00' },
  });
  f.advance(3 * 86400000 + 3600001);
  const restored = createAssistantJobs(f.input);
  const [job] = await restored.tick();
  assert.deepEqual(await restored.tick(), []);
  const report = f.store.require('holdingsReport', job.reportId);
  const daily = report.dailyContribution;
  assert.equal(daily.status, 'RECONCILED', daily.issue);
  assert.equal(report.delivery.trigger, 'SCHEDULED');
  assert.equal(daily.snapshotId, report.snapshotId);
  assert.equal(daily.snapshotRevision, 1);
  assert.equal(daily.totals[0].totalNetPnlCents, '1045');
  assert.equal(daily.rows[1].positionStatus, 'CLOSED_DURING_PERIOD');
  assert.deepEqual(report.requiredScopes, ['broker', 'portfolio', 'market']);
  const [notification] = f.store.list('notification');
  assert.equal(notification.reportId, report.id);
  assert.doesNotMatch(notification.message, /DU1|ALPHA|1045/);
  assert.equal(notification.dailyContribution, undefined);
  restored.configure({
    id: task.id,
    revision: job.revision,
    kind: 'HOLDINGS_BRIEF',
    enabled: false,
  });
  f.advance(86400000);
  assert.deepEqual(await restored.tick(), []);
  assert.equal(f.store.list('snapshot').length, 1);
  assert.equal(f.store.list('tradeIntent').length, 0);
});
test('pre-research account identity check rejects cross-account holdings, daily sources and nested fills without saving a snapshot', async (t) => {
  const f = fixture(t);
  const job = f.create();
  for (const change of [
    (data) => (data.positions[0].acctId = 'DU2'),
    (data) => (data.dailyPnl.accountId = 'DU2'),
    (data) => (data.dailyPnl.dailyDetails.positions[0].fills[0].account_id = 'DU2'),
  ]) {
    f.state.snapshot = dailyEnvelope();
    change(f.state.snapshot.data);
    const result = await f.jobs.run(job.id, undefined, true);
    assert.equal(result.lastError.code, 'ACCOUNT_MISMATCH');
  }
  assert.equal(f.state.research, 0);
  assert.equal(f.store.list('snapshot').length, 0);
  assert.equal(f.store.list('holdingsReport').length, 0);
});
