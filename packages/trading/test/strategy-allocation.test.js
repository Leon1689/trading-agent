import { mixedAllocation, allocationOrder, allocationOption } from './allocation-mixed-fixture.js';
import test from 'node:test';
import { AllocationCalculationSchema } from '../../contracts/src/strategy-allocation.ts';
import {
  latestAllocationOccurrence,
  nextAllocationOccurrence,
} from '../../domain/src/daily-schedule.ts';
import { Worker } from 'node:worker_threads';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../../infrastructure/src/trading-store.ts';
import { createStrategyAllocationAdapter } from '../../infrastructure/src/strategy-allocation-adapters.ts';
import { calculateAllocation } from '../../domain/src/strategy-allocation.ts';
import { FollowSnapshotSchema } from '../../contracts/src/research-follow.ts';
import {
  AllocationConfigurationSchema,
  AllocationSnapshotSchema,
} from '../../contracts/src/strategy-allocation.ts';
import {
  allocationContext as human,
  allocationConfiguration as config,
  allocationSnapshot as snapshot,
  seedAllocationStrategies,
} from './strategy-allocation-fixture.js';
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'allocation-'));
  const path = join(home, 'store.sqlite');
  let store = new TradingStore(path);
  let clock = Date.parse('2026-12-08T00:30:00Z');
  let allowed = true;
  let enabled = true;
  let drafts = 0;
  seedAllocationStrategies(store);
  const service = () =>
    createStrategyAllocationAdapter({
      store,
      now: () => clock,
      allowedAccount: () => allowed,
      schedulingEnabled: () => enabled,
      createDraft: () => {
        drafts++;
        const id = `draft-${drafts}`;
        store.put('syntheticDraft', id, { submitted: false }, 0);
        return { id };
      },
    });
  let app = service();
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    path,
    get app() {
      return app;
    },
    get store() {
      return store;
    },
    get drafts() {
      return drafts;
    },
    time(value) {
      clock = Date.parse(value);
    },
    deny() {
      allowed = false;
    },
    disable() {
      enabled = false;
    },
    reopen() {
      store.close();
      store = new TradingStore(path);
      app = service();
    },
    create() {
      return app.human.save(
        { expectedRevision: 0, configuration: config(), allowedScopes: human.allowedScopes },
        human,
      );
    },
  };
}
const args = (plan) => ({
  id: plan.id,
  expectedRevision: plan.revision,
  allowedScopes: human.allowedScopes,
});
function activate(f) {
  let plan = f.create();
  plan = f.app.human.snapshot({ ...args(plan), snapshot: snapshot() }, human);
  return f.app.human.resume(args(plan), human);
}

test('allocation combines common symbols, exact cents, fees and never spends prospective sale proceeds', () => {
  const result = calculateAllocation(config(), snapshot());
  assert.equal(result.navMinor, '100000');
  assert.equal(result.allocatedMinor, '100000');
  assert.deepEqual(
    result.targets.map((row) => [row.symbol, row.amountMinor]),
    [
      ['AAA', '75000'],
      ['BBB', '25000'],
    ],
  );
  assert.deepEqual(
    result.adjustments.map((row) => [row.symbol, row.quantity]),
    [
      ['AAA', 75],
      ['BBB', 14],
    ],
  );
  assert.equal(result.cashAfterBuysMinor, '10800');
  const value = snapshot();
  value.cashMinor = '10000';
  value.positions[0].quantity = 90;
  const output = calculateAllocation(config(), value);
  assert.equal(output.adjustments.length, 1);
  assert.equal(output.adjustments[0].side, 'SELL');
  assert.equal(output.cashAfterBuysMinor, '10000');
  assert.equal(output.projectedCashMinor, '24900');
  assert.ok(
    output.skipped.some((row) => row.symbol === 'BBB' && row.reason === 'CURRENT_CASH_ONLY'),
  );
});

test('allocation boundaries reject ambiguity, duplicate weights, mismatched authority and unsupported inventory', () => {
  for (const change of [
    { environment: 'LIVE' },
    { accountId: 'U123' },
    { capitalMinor: '1.01' },
    { schedule: { kind: 'DAILY', timeZone: 'Bad/Zone', localTime: '09:00' } },
    { sleeves: [...config().sleeves, config().sleeves[0]] },
  ])
    assert.equal(
      AllocationConfigurationSchema.safeParse({ ...config(), ...change }).success,
      false,
    );
  for (const change of [
    { noOpenOrdersOrOtherObligations: false },
    { completeLongOnlyStocks: false },
    { authority: 'BROKER_VERIFIED' },
    { positions: [snapshot().positions[0], snapshot().positions[0]] },
  ])
    assert.equal(AllocationSnapshotSchema.safeParse({ ...snapshot(), ...change }).success, false);
});

test('human versioned lifecycle invalidates stale reports and remains paused after config edits', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  assert.throws(() => f.app.human.pause(args(plan), { allowedScopes: ['portfolio'] }), {
    code: 'HUMAN_REQUIRED',
  });
  const report = f.app.human.run(args(plan), human);
  assert.equal(report.status, 'REVIEW_REQUIRED');
  assert.throws(() => f.app.human.pause(args(plan), human), { code: 'VERSION_CONFLICT' });
  plan = f.app.list(human).plans[0];
  const edited = f.app.human.save({ ...args(plan), configuration: config() }, human);
  assert.equal(edited.state, 'PAUSED');
  assert.equal(edited.snapshot, null);
  assert.equal(edited.lastReportId, null);
  assert.throws(() => f.app.human.resume(args(edited), human), {
    code: 'ALLOCATION_SNAPSHOT_REQUIRED',
  });
  assert.equal(f.drafts, 0);
});

test('scheduled checks coalesce downtime, survive restart, deduplicate and honor deployment disablement', (t) => {
  const f = fixture(t);
  activate(f);
  f.time('2026-12-08T01:01:00Z');
  assert.equal(f.app.system.tick(human).length, 1);
  f.reopen();
  assert.equal(f.app.system.tick(human).length, 0);
  f.time('2026-12-12T03:00:00Z');
  const reports = f.app.system.tick(human);
  assert.equal(reports.length, 1);
  assert.equal(reports[0].reason, 'ALLOCATION_STALE_SNAPSHOT');
  assert.equal(reports[0].occurrenceAt, '2026-12-12T01:00:00.000Z');
  assert.equal(f.app.list(human).plans[0].nextRunAt, '2026-12-13T01:00:00.000Z');
  f.disable();
  f.time('2026-12-13T04:00:00Z');
  assert.deepEqual(f.app.system.tick(human), []);
  assert.equal(f.drafts, 0);
});

test('snapshot floor pauses atomically; manual resume requires valid funding and current account permission', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  const bad = { ...snapshot(), cashMinor: '1000' };
  plan = f.app.human.snapshot({ ...args(plan), snapshot: bad }, human);
  const report = f.app.human.run(args(plan), human);
  assert.equal(report.status, 'PAUSED');
  plan = f.app.list(human).plans[0];
  assert.equal(plan.nextRunAt, null);
  assert.throws(() => f.app.human.resume(args(plan), human), { code: 'ALLOCATION_PAUSE_LINE' });
  plan = f.app.human.snapshot({ ...args(plan), snapshot: snapshot() }, human);
  f.deny();
  assert.throws(() => f.app.human.resume(args(plan), human), { code: 'PAPER_ACCOUNT_DENIED' });
});

test('draft transfers are UI-only, no submit; reused snapshot cannot generate duplicate drafts across reports or restart', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  let report = f.app.human.run(args(plan), human);
  plan = f.app.list(human).plans[0];
  const input = { ...args(plan), reportId: report.id, symbol: 'AAA' };
  assert.throws(() => f.app.human.draft(input, { ...human, allowedScopes: ['portfolio'] }), {
    code: 'SCOPE_DENIED',
  });
  const draft = f.app.human.draft(input, human);
  assert.equal(draft.orderSubmitted, false);
  assert.equal(f.drafts, 1);
  f.reopen();
  assert.deepEqual(f.app.human.draft(input, human), draft);
  report = f.app.human.run(args(plan), human);
  plan = f.app.list(human).plans[0];
  assert.equal(
    f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'AAA' }, human).draftId,
    draft.draftId,
  );
  assert.equal(f.drafts, 1);
  f.time('2026-12-10T00:30:00Z');
  assert.throws(
    () => f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'BBB' }, human),
    { code: 'ALLOCATION_STALE_SNAPSHOT' },
  );
});

test('read grants filter plans; archive, hidden scopes and current account revocation block evaluation', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  assert.throws(() => f.app.list({ allowedScopes: [] }), { code: 'SCOPE_DENIED' });
  f.store.put('taskStrategyArchive', 'sv1', { archived: true }, 0);
  const report = f.app.human.run(args(plan), human);
  assert.equal(report.status, 'BLOCKED');
  assert.equal(report.reason, 'STRATEGY_NOT_READY');
  plan = f.app.list(human).plans[0];
  f.deny();
  const denied = f.app.human.run(args(plan), human);
  assert.equal(denied.reason, 'PAPER_ACCOUNT_DENIED');
  assert.equal(f.drafts, 0);
});

test('audit failure rolls back report, notification, scheduler advance and draft lineage together', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  f.time('2026-12-08T01:01:00Z');
  const original = f.store.append;
  f.store.append = () => {
    throw new Error('synthetic audit failure');
  };
  assert.throws(() => f.app.system.tick(human), /synthetic audit failure/);
  assert.equal(f.app.list(human).plans[0].revision, plan.revision);
  assert.equal(
    f.store.db
      .prepare("SELECT count(*) AS n FROM records WHERE kind='strategyAllocationReport'")
      .get().n,
    0,
  );
  f.store.append = original;
  const report = f.app.system.tick(human)[0];
  plan = f.app.list(human).plans[0];
  f.store.append = () => {
    throw new Error('synthetic audit failure');
  };
  assert.throws(
    () => f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'AAA' }, human),
    /synthetic audit failure/,
  );
  assert.equal(
    f.store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='syntheticDraft'").get().n,
    0,
  );
});

test('one account plan and one version per strategy avoid duplicate capital; future/older snapshots fail', (t) => {
  const f = fixture(t);
  let plan = f.create();
  assert.throws(() => f.create(), { code: 'ALLOCATION_ACCOUNT_EXISTS' });
  assert.throws(
    () =>
      f.app.human.snapshot(
        { ...args(plan), snapshot: { ...snapshot(), asOf: '2027-01-01T00:00:00Z' } },
        human,
      ),
    { code: 'ALLOCATION_STALE_SNAPSHOT' },
  );
  assert.throws(
    () =>
      f.app.human.snapshot({ ...args(plan), snapshot: { ...snapshot(), accountId: 'DU2' } }, human),
    { code: 'ALLOCATION_ACCOUNT_MISMATCH' },
  );
  plan = f.app.human.snapshot({ ...args(plan), snapshot: snapshot() }, human);
  assert.throws(
    () =>
      f.app.human.snapshot(
        { ...args(plan), snapshot: { ...snapshot(), asOf: '2026-12-07T23:00:00Z' } },
        human,
      ),
    { code: 'ALLOCATION_OLDER_SNAPSHOT' },
  );
});

test('two independent SQLite workers publish exactly one due allocation report and inbox notification', async (t) => {
  const f = fixture(t);
  activate(f);
  const worker = () =>
    new Promise((resolve, reject) => {
      const process = new Worker(new URL('./strategy-allocation-worker.js', import.meta.url), {
        workerData: { path: f.path, now: '2026-12-08T01:01:00Z' },
      });
      process.once('message', resolve);
      process.once('error', reject);
    });
  const results = await Promise.all([worker(), worker()]);
  assert.equal(results.flat().length, 1);
  assert.equal(
    f.store.db
      .prepare("SELECT count(*) AS n FROM records WHERE kind='strategyAllocationReport'")
      .get().n,
    1,
  );
  assert.equal(
    f.store.db.prepare("SELECT count(*) AS n FROM records WHERE kind='notification'").get().n,
    1,
  );
});

test('allocation manual and scheduled reports persist independent diagnostics and honest account evidence', (t) => {
  const f = fixture(t);
  let plan = activate(f);
  const report = f.app.human.run(args(plan), { ...human, traceId: 'manual-allocation' });
  const d = report.diagnostics;
  assert.equal(d.trigger, 'MANUAL');
  assert.equal(d.traceId, 'manual-allocation');
  assert.deepEqual(d.accounts, [
    { accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' },
  ]);
  assert.deepEqual(f.store.require('notification', report.id).diagnostics, d);
  assert.deepEqual(f.app.list(human).plans[0].diagnostics, d);
  assert.deepEqual(
    f.store
      .events()
      .filter((event) => event.diagnostics?.taskId === d.taskId)
      .reverse()
      .map((event) => event.status),
    ['STARTED', 'OK'],
  );
  f.reopen();
  assert.deepEqual(f.app.list(human).reports[0].diagnostics, d);
  f.time('2026-12-08T01:01:00Z');
  const scheduled = f.app.system.tick(human)[0];
  assert.equal(scheduled.diagnostics.trigger, 'SCHEDULED');
  assert.equal(scheduled.diagnostics.traceId, scheduled.diagnostics.taskId);
  assert.notEqual(scheduled.diagnostics.taskId, d.taskId);
  assert.deepEqual(f.app.system.tick(human), []);
});

test('allocation terminal audit failure records only safe failure and leaves due time available for a new run', (t) => {
  const f = fixture(t);
  const plan = activate(f);
  f.time('2026-12-08T01:01:00Z');
  const append = f.store.append.bind(f.store);
  f.store.append = (event) => {
    if (event.status === 'OK') throw Error('private-terminal-failure');
    append(event);
  };
  assert.throws(() => f.app.system.tick(human), /private-terminal-failure/);
  assert.deepEqual(f.app.list(human).plans[0], plan);
  assert.equal(f.store.list('strategyAllocationReport').length, 0);
  assert.equal(f.store.list('notification').length, 0);
  const failed = f.store.events().filter((event) => event.operation === 'allocation.run');
  assert.equal(failed.length, 1);
  assert.equal(failed[0].status, 'FAILED');
  assert.equal(failed[0].code, 'ALLOCATION_RUN_FAILED');
  assert.doesNotMatch(JSON.stringify(f.store.events()), /private-terminal-failure/);
  f.store.append = append;
  const [report] = f.app.system.tick(human);
  assert.notEqual(report.diagnostics.taskId, failed[0].diagnostics.taskId);
  assert.equal(f.store.list('strategyAllocationReport').length, 1);
});

test('allocation invalid trace or stored diagnostics refuse without creating reports or clearing records', (t) => {
  const f = fixture(t);
  const plan = activate(f);
  assert.throws(() => f.app.human.run(args(plan), { ...human, traceId: 'invalid id' }));
  const report = f.app.human.run(args(plan), human);
  const old = f.store.require('strategyAllocationReport', report.id);
  f.store.put(
    'strategyAllocationReport',
    report.id,
    { ...old, diagnostics: { traceId: 'bad' } },
    old.revision,
  );
  assert.throws(() => f.app.list(human));
  assert.equal(f.store.list('strategyAllocationReport').length, 1);
  assert.deepEqual(f.store.require('strategyAllocationReport', report.id).diagnostics, {
    traceId: 'bad',
  });
});

const withOrders = (value, orders) => ({
  ...value,
  noOpenOrdersOrOtherObligations: false,
  openStockOrders: {
    cashBasis: 'TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS',
    coverageConfirmed: true,
    noOtherObligations: true,
    cashIncludesFees: true,
    orders,
  },
});
const order = (patch = {}) => ({
  orderId: 'source-buy',
  symbol: 'AAA',
  side: 'BUY',
  remainingQuantity: 5,
  limitPriceMinor: '1000',
  cashReservedMinor: '5100',
  ...patch,
});

test('existing stock orders reserve cash exactly once, block both directions on their symbols and preserve reported NAV', () => {
  const plan = {
    ...config(),
    cashReserveMinor: '1000',
    sleeves: [
      {
        strategyVersionId: 'v1',
        weightBps: 10000,
        targets: [
          { symbol: 'AAA', weightBps: 5000 },
          { symbol: 'BBB', weightBps: 2500 },
          { symbol: 'CCC', weightBps: 2500 },
        ],
      },
    ],
  };
  const value = withOrders(
    {
      ...snapshot(),
      cashMinor: '20000',
      positions: [
        { symbol: 'AAA', quantity: 100, priceMinor: '1000' },
        { symbol: 'BBB', quantity: 0, priceMinor: '1000' },
        { symbol: 'CCC', quantity: 0, priceMinor: '1000' },
      ],
    },
    [
      order({ symbol: 'BBB', remainingQuantity: 10, cashReservedMinor: '10100' }),
      order({
        orderId: 'source-sell',
        side: 'SELL',
        remainingQuantity: 20,
        cashReservedMinor: '100',
      }),
    ],
  );
  const before = structuredClone(value);
  const result = calculateAllocation(plan, AllocationSnapshotSchema.parse(value));
  assert.equal(result.navMinor, '120000');
  assert.deepEqual(result.stockOrderReservations, {
    cashReservedMinor: '10200',
    availableAfterReservationsMinor: '9800',
    blockedSymbols: ['AAA', 'BBB'],
    reservedShares: [{ symbol: 'AAA', quantity: 20 }],
  });
  assert.deepEqual(result.adjustments, [
    {
      symbol: 'CCC',
      side: 'BUY',
      quantity: 8,
      priceMinor: '1000',
      notionalMinor: '8000',
      feeMinor: '100',
      estimatedOnly: true,
    },
  ]);
  assert.equal(result.cashAfterBuysMinor, '11900');
  assert.equal(result.projectedCashMinor, '11900');
  assert.equal(result.skipped.filter((x) => x.reason === 'OPEN_STOCK_ORDER').length, 2);
  assert.deepEqual(value, before);
  assert.deepEqual(
    calculateAllocation(plan, withOrders(value, [...value.openStockOrders.orders].reverse())),
    result,
  );
});

test('ambiguous order coverage, cash basis, duplicate identity and unsupported quantity are rejected', () => {
  const value = withOrders(snapshot(), [order()]);
  assert(AllocationSnapshotSchema.safeParse(value).success);
  for (const change of [
    { noOpenOrdersOrOtherObligations: true },
    { openStockOrders: { ...value.openStockOrders, cashBasis: 'AVAILABLE_AFTER_RESERVATIONS' } },
    { openStockOrders: { ...value.openStockOrders, cashIncludesFees: false } },
    { openStockOrders: { ...value.openStockOrders, noOtherObligations: false } },
    { openStockOrders: { ...value.openStockOrders, coverageConfirmed: false } },
    { openStockOrders: { ...value.openStockOrders, orders: [] } },
    { openStockOrders: { ...value.openStockOrders, orders: [order(), order()] } },
    { openStockOrders: { ...value.openStockOrders, orders: [order({ remainingQuantity: 1.5 })] } },
    { openStockOrders: { ...value.openStockOrders, orders: [order({ currency: 'EUR' })] } },
  ])
    assert.equal(
      AllocationSnapshotSchema.safeParse({ ...value, ...change }).success,
      false,
      JSON.stringify(change),
    );
  assert.equal(calculateAllocation(config(), snapshot()).stockOrderReservations, undefined);
  const { accountId, ...following } = value;
  assert.equal(
    FollowSnapshotSchema.safeParse({ ...following, authority: 'USER_SUPPLIED_RESEARCH' }).success,
    false,
  );
  const { accountId: ignored, ...legacy } = snapshot();
  assert(
    FollowSnapshotSchema.safeParse({ ...legacy, authority: 'USER_SUPPLIED_RESEARCH' }).success,
  );
});

test('unknown order symbols, insufficient holds and oversold shares refuse; pending buys never cover sell orders', () => {
  for (const [orders, code] of [
    [[order({ symbol: 'MISSING' })], 'ALLOCATION_ORDER_IDENTITY'],
    [[order({ cashReservedMinor: '4999' })], 'ALLOCATION_ORDER_CASH'],
    [[order({ cashReservedMinor: '100001' })], 'ALLOCATION_ORDER_CASH'],
    [
      [order(), order({ orderId: 'sell', side: 'SELL', cashReservedMinor: '0' })],
      'ALLOCATION_ORDER_SHARES',
    ],
  ])
    assert.throws(() => calculateAllocation(config(), withOrders(snapshot(), orders)), { code });
  const held = snapshot();
  held.positions[0].quantity = 7;
  assert.throws(
    () =>
      calculateAllocation(
        config(),
        withOrders(held, [
          order({ side: 'SELL', cashReservedMinor: '0' }),
          order({ orderId: 'sell2', side: 'SELL', cashReservedMinor: '0' }),
        ]),
      ),
    { code: 'ALLOCATION_ORDER_SHARES' },
  );
  assert.throws(
    () =>
      calculateAllocation(
        config(),
        withOrders(snapshot(), [order({ cashReservedMinor: '95000' })]),
      ),
    { code: 'ALLOCATION_FUNDING' },
  );
  const large = { ...snapshot(), cashMinor: '9999999999999999' };
  const exact = calculateAllocation(
    config(),
    withOrders(large, [order({ cashReservedMinor: '9007199254740993' })]),
  );
  assert.equal(exact.stockOrderReservations.cashReservedMinor, '9007199254740993');
  assert.equal(exact.stockOrderReservations.availableAfterReservationsMinor, '992800745259006');
});

test('stock reservation snapshots persist through restart and only unencumbered symbols can become human drafts', (t) => {
  const f = fixture(t);
  let plan = f.create();
  plan = f.app.human.snapshot(
    { ...args(plan), snapshot: withOrders(snapshot(), [order()]) },
    human,
  );
  plan = f.app.human.resume(args(plan), human);
  const report = f.app.human.run(args(plan), human);
  assert.equal(report.status, 'REVIEW_REQUIRED');
  assert.equal(report.calculation.stockOrderReservations.cashReservedMinor, '5100');
  f.reopen();
  plan = f.app.list(human).plans[0];
  assert.deepEqual(f.app.list(human).reports[0], report);
  assert.throws(
    () => f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'AAA' }, human),
    { code: 'ALLOCATION_LINE_NOT_FOUND' },
  );
  assert.equal(f.drafts, 0);
  const draft = f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'BBB' }, human);
  assert.equal(draft.orderSubmitted, false);
  assert.equal(f.drafts, 1);
  plan = f.app.human.snapshot(
    { ...args(plan), snapshot: withOrders(snapshot(), [order({ cashReservedMinor: '5200' })]) },
    human,
  );
  assert.equal(plan.lastReportId, null);
  assert.throws(
    () => f.app.human.draft({ ...args(plan), reportId: report.id, symbol: 'BBB' }, human),
    { code: 'ALLOCATION_REPORT_SUPERSEDED' },
  );
});

test('mixed allocation consolidates ETF and option weights, preserves signed NAV, reserves pending and prospective delivery', () => {
  const { plan, snapshot, fund } = mixedAllocation();
  const value = calculateAllocation(
    AllocationConfigurationSchema.parse(plan),
    AllocationSnapshotSchema.parse(snapshot),
  );
  assert.deepEqual(AllocationCalculationSchema.parse(value), value);
  assert.equal(value.navMinor, '1112500');
  assert.deepEqual(
    value.funds.map((s) => s.amountMinor),
    ['500000', '500000'],
  );
  assert.deepEqual(
    value.adjustments.map((row) => [
      row.symbol,
      row.assetClass,
      row.side,
      row.quantity,
      row.notionalMinor,
    ]),
    [
      ['AAA', 'STOCK', 'SELL', 30, '30000'],
      ['FUND', 'ETF', 'BUY', 60, '150000'],
      [fund.symbol, 'OPTION', 'BUY', 1, '5000'],
    ],
  );
  const r = value.mixedReservations;
  assert.deepEqual(r.shares[0], {
    symbol: 'AAA',
    held: 130,
    orders: 0,
    delivery: 100,
    plannedDelivery: 0,
    plannedSales: 30,
    free: 0,
  });
  assert.deepEqual(
    [
      r.optionValueMinor,
      r.orderCashMinor,
      r.deliveryCashMinor,
      r.plannedDeliveryCashMinor,
      r.availableBeforeBuysMinor,
      r.availableAfterBuysMinor,
    ],
    ['-27500', '11975', '400000', '200000', '578025', '222825'],
  );
  assert.deepEqual([value.cashAfterBuysMinor, value.projectedCashMinor], ['844800', '874700']);
  assert.equal(r.options[1].pendingClose, 1);
  assert.equal(r.options[1].pendingOpen, -1);
  assert.equal(r.options[1].deliveryCashMinor, '200000');
  assert(
    value.skipped.some((row) => row.symbol === 'AAA' && row.reason === 'PHYSICAL_SHARE_COVER'),
  );
  assert(value.skipped.some((row) => row.symbol === 'BBB' && row.reason === 'OPEN_MIXED_ORDER'));
  snapshot.positions.reverse();
  snapshot.mixed.options.reverse();
  snapshot.mixed.orders.reverse();
  assert.deepEqual(calculateAllocation(plan, snapshot), value);
});
test('mixed coverage refuses combined equity sales and uncovered calls, including pending short opens', () => {
  const { plan, snapshot, call } = mixedAllocation();
  snapshot.mixed.orders.push(allocationOrder('X', 'AAA', 'SELL', 'CLOSE', 31, '900', '25'));
  assert.throws(() => calculateAllocation(plan, snapshot), { code: 'ALLOCATION_MIXED_COVER' });
  snapshot.mixed.orders.at(-1).remainingQuantity = 30;
  const ok = calculateAllocation(plan, snapshot);
  assert.equal(ok.mixedReservations.shares[0].free, 0);
  assert(!ok.adjustments.some((r) => r.symbol === 'AAA'));
  snapshot.mixed.orders.push(allocationOrder('Y', call.symbol, 'SELL', 'OPEN', 1, '200', '25'));
  snapshot.mixed.orders.push(allocationOrder('Z', 'AAA', 'BUY', 'OPEN', 100, '900', '90025'));
  assert.throws(() => calculateAllocation(plan, snapshot), { code: 'ALLOCATION_MIXED_COVER' });
});
test('mixed snapshot rejects missing evidence, duplicated instruments, false declarations, cross-mode data and adjusted delivery', () => {
  const { snapshot } = mixedAllocation();
  for (const change of [
    { delivery: 'NETTING' },
    { completePositionsAndOrders: false },
    { feesIncluded: false },
    { noOtherObligations: false },
    { cashBasis: 'AVAILABLE_AFTER_RESERVATIONS' },
    { options: [...snapshot.mixed.options, snapshot.mixed.options[0]] },
    { options: [{ ...snapshot.mixed.options[0], multiplier: 50 }] },
    { options: [{ ...snapshot.mixed.options[0], expiration: '2027-02-29' }] },
    { orders: [...snapshot.mixed.orders, snapshot.mixed.orders[0]] },
  ])
    assert(
      !AllocationSnapshotSchema.safeParse({ ...snapshot, mixed: { ...snapshot.mixed, ...change } })
        .success,
    );
  for (const change of [
    { mixed: undefined },
    { completeLongOnlyStocks: true },
    { noOpenOrdersOrOtherObligations: true },
    { openStockOrders: {} },
    { authority: 'BROKER_REPORTED' },
    { positions: snapshot.positions.map(({ assetClass, ...x }) => x) },
  ])
    assert(!AllocationSnapshotSchema.safeParse({ ...snapshot, ...change }).success);
});
test('mixed option identity, signed quantity, expiry, position effects and buy cost are checked before a recommendation', () => {
  for (const [change, code] of [
    [({ fund }) => (fund.strikeMinor = '2150'), 'ALLOCATION_MIXED_IDENTITY'],
    [({ plan }) => delete plan.sleeves[0].targets[0].assetClass, 'ALLOCATION_MIXED_IDENTITY'],
    [
      ({ plan, put }) => (plan.sleeves[0].targets[1].symbol = put.symbol),
      'ALLOCATION_SHORT_TARGET',
    ],
    [
      ({ snapshot }) => (snapshot.mixed.orders[1].cashReservedMinor = '9999'),
      'ALLOCATION_ORDER_CASH',
    ],
    [({ snapshot }) => (snapshot.mixed.orders[1].side = 'SELL'), 'ALLOCATION_OPTION_ORDER'],
    [
      ({ snapshot }) => (snapshot.mixed.orders[1].positionEffect = 'OPEN'),
      'ALLOCATION_OPTION_ORDER',
    ],
    [
      ({ snapshot }) => (snapshot.mixed.orders[2].positionEffect = 'CLOSE'),
      'ALLOCATION_MIXED_IDENTITY',
    ],
    [({ snapshot }) => (snapshot.mixed.orders[1].symbol = 'UNKNOWN'), 'ALLOCATION_ORDER_IDENTITY'],
    [
      ({ snapshot }) => snapshot.mixed.orders.push({ ...snapshot.mixed.orders[1], orderId: 'XX' }),
      'ALLOCATION_OPTION_ORDER',
    ],
    [({ snapshot }) => (snapshot.mixed.orders[0].remainingQuantity = 9), 'ALLOCATION_FUNDING'],
    [({ plan }) => (plan.pauseBelowNavMinor = '1112501'), 'ALLOCATION_PAUSE_LINE'],
  ]) {
    const f = mixedAllocation();
    change(f);
    assert.throws(() => calculateAllocation(f.plan, f.snapshot), { code });
  }
  const { plan, snapshot } = mixedAllocation();
  assert.throws(() => calculateAllocation(plan, snapshot, '2099-01-15T00:00:00Z'), {
    code: 'ALLOCATION_OPTION_EXPIRY',
  });
});
test('long put and planned sales compete for the same shares, never count proposed buys as settled stock', () => {
  const { snapshot, plan } = mixedAllocation();
  const hedge = allocationOption('AAA', 'PUT', '1000', 0, '100');
  snapshot.mixed.options.push(hedge);
  plan.sleeves[0].targets = [{ symbol: hedge.symbol, assetClass: 'OPTION', weightBps: 400 }];
  snapshot.positions[0].quantity = 300;
  const reserved = calculateAllocation(plan, snapshot);
  assert.equal(reserved.mixedReservations.shares[0].plannedSales, 200);
  assert(!reserved.adjustments.find((row) => row.symbol === hedge.symbol));
  assert(
    reserved.skipped.some(
      (row) => row.symbol === hedge.symbol && row.reason === 'PHYSICAL_SHARE_COVER',
    ),
  );
  plan.sleeves[0].targets.push({ symbol: 'AAA', weightBps: 8000 });
  const result = calculateAllocation(plan, snapshot);
  assert.equal(result.mixedReservations.shares[0].plannedDelivery, 200);
  assert.equal(result.adjustments.find((row) => row.symbol === hedge.symbol).quantity, 2);
  snapshot.positions[0].quantity = 100;
  assert(
    !calculateAllocation(plan, snapshot).adjustments.find((row) => row.symbol === hedge.symbol),
  );
});
test('mixed call exercise reserve and premium are charged together and prospective sales never fund buys', () => {
  const { snapshot, plan, fund } = mixedAllocation();
  plan.sleeves[0].targets[1].weightBps = 1500;
  const value = calculateAllocation(plan, snapshot);
  assert.equal(value.adjustments.find((row) => row.symbol === fund.symbol).quantity, 2);
  assert.equal(value.mixedReservations.plannedDeliveryCashMinor, '400000');
  assert.equal(value.mixedReservations.availableAfterBuysMinor, '17825');
  snapshot.cashMinor = '9999999999999999';
  const big = calculateAllocation(plan, snapshot);
  assert.equal(big.navMinor, '10000000000112499');
  assert.equal(
    BigInt(big.cashAfterBuysMinor) - BigInt(big.mixedReservations.availableAfterBuysMinor),
    BigInt(plan.cashReserveMinor) +
      411975n +
      BigInt(big.mixedReservations.plannedDeliveryCashMinor),
  );
});
test('allocation calendar skips nonexistent days and local minutes and uses the first occurrence in a fold', () => {
  const next = (sched, at) =>
    new Date(nextAllocationOccurrence(sched, Date.parse(at))).toISOString();
  const last = (sched, at) =>
    new Date(latestAllocationOccurrence(sched, Date.parse(at))).toISOString();
  const schedule = { kind: 'MONTHLY', monthDay: 31, timeZone: 'Asia/Shanghai', localTime: '09:00' };
  assert.equal(next(schedule, '2027-01-31T01:00:00Z'), '2027-03-31T01:00:00.000Z');
  assert.equal(last(schedule, '2027-03-31T00:59:59Z'), '2027-01-31T01:00:00.000Z');
  const sun = { kind: 'WEEKLY', weekday: 7, timeZone: 'America/New_York', localTime: '02:30' };
  assert.equal(next(sun, '2026-03-01T07:30:00Z'), '2026-03-15T06:30:00.000Z');
  sun.localTime = '01:30';
  assert.equal(last(sun, '2026-11-01T06:30:00Z'), '2026-11-01T05:30:00.000Z');
  assert.equal(next(sun, '2026-11-01T05:30:00Z'), '2026-11-08T06:30:00.000Z');
  for (const s of [
    { ...sun, weekday: 0 },
    { ...sun, weekday: 8 },
    { ...schedule, monthDay: 32 },
    { ...sun, monthDay: 2 },
  ])
    assert(!AllocationConfigurationSchema.safeParse({ ...config(), schedule: s }).success);
});
function activateMixed(f, settings = mixedAllocation()) {
  let plan = f.app.human.save(
    { configuration: settings.plan, expectedRevision: 0, allowedScopes: human.allowedScopes },
    human,
  );
  plan = f.app.human.snapshot({ ...args(plan), snapshot: settings.snapshot }, human);
  return f.app.human.resume(args(plan), human);
}
test('weekly allocation tick persists one mixed list after restart and never creates an order, stale or current', (t) => {
  const f = fixture(t);
  const plan = activateMixed(f);
  assert.equal(plan.nextRunAt, '2026-12-08T01:00:00.000Z');
  f.time('2026-12-08T01:01:00Z');
  f.reopen();
  const [report] = f.app.system.tick({ ...human, authority: 'SYSTEM' });
  assert.equal(report.status, 'REVIEW_REQUIRED');
  assert.equal(report.occurrenceAt, plan.nextRunAt);
  assert.equal(report.calculation.adjustments.length, 3);
  assert.equal(report.orderSubmitted, false);
  f.reopen();
  assert.deepEqual(f.app.system.tick(human), []);
  assert.equal(f.app.list(human).plans[0].nextRunAt, '2026-12-15T01:00:00.000Z');
  f.time('2026-12-29T01:01:00Z');
  const [late] = f.app.system.tick(human);
  assert.equal(late.reason, 'ALLOCATION_STALE_SNAPSHOT');
  assert.equal(late.occurrenceAt, '2026-12-29T01:00:00.000Z');
  assert.equal(f.drafts, 0);
  assert.equal(f.store.list('notification').length, 2);
});
test('mixed drafts are checked against current economics, duplicate clicks reuse only identical terms', (t) => {
  const f = fixture(t);
  const sample = mixedAllocation();
  let plan = activateMixed(f, sample);
  let report = f.app.human.run(args(plan), human);
  plan = f.app.list(human).plans[0];
  const handoff = () =>
    f.app.human.draft({ ...args(plan), reportId: report.id, symbol: sample.fund.symbol }, human);
  assert.equal(handoff().orderSubmitted, false);
  f.reopen();
  assert.equal(handoff().draftId, 'draft-1');
  sample.fund.priceMinor = '51';
  plan = f.app.human.snapshot({ ...args(plan), snapshot: sample.snapshot }, human);
  report = f.app.human.run(args(plan), human);
  plan = f.app.list(human).plans[0];
  assert.throws(handoff, { code: 'ALLOCATION_LINE_NOT_FOUND' });
  sample.fund.priceMinor = '49';
  plan = f.app.human.snapshot({ ...args(plan), snapshot: sample.snapshot }, human);
  report = f.app.human.run(args(plan), human);
  plan = f.app.list(human).plans[0];
  assert.throws(handoff, { code: 'ALLOCATION_DRAFT_CONFLICT' });
  assert.equal(f.drafts, 1);
});
