import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createOrderApplication } from '../../infrastructure/src/order-adapters.ts';
import { createExecutionBudgets } from '../../infrastructure/src/execution-budget-adapters.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';
import { valueProtectionSnapshot } from '../../domain/src/execution-valuation.ts';
import { evaluateProtection, stopAt } from '../../domain/src/execution-protection.ts';
import { ExecutionBudgetSaveSchema } from '../../contracts/src/execution-budget.ts';
import { ProtectionReportSchema } from '../../contracts/src/execution-protection.ts';
import {
  fields,
  budget,
  protection,
  sample,
  instant,
  check,
} from './execution-protection-fixture.js';

function setup(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'account-protection-'));
  const file = join(dir, 'test.sqlite');
  const state = {
    now: Date.parse(instant),
    allow: ['DU1', 'DU2'],
    calls: 0,
    submits: 0,
    replies: 0,
    cancels: 0,
    quote: { commission: '1.00', currency: 'USD' },
    snapshot: sample(),
    events: [],
    gate: null,
    delay: null,
    warning: false,
  };
  const now = () => state.now;
  const stores = new Set();
  const provider = options.live
    ? { mode: 'live', ibkr: { accountIds: ['DU1'] } }
    : { mode: 'synthetic' };
  const config = {
    execution: { mode: 'IBKR_PAPER', ibkr: { accountIds: ['DU1', 'DU2'] } },
    limits: { orderPreviewTtlMs: 600000 },
    providers: provider,
  };
  function open() {
    const store = new TradingStore(file);
    stores.add(store);
    const gateway = {
      preview: async () => ({
        receivedAt: new Date(state.now).toISOString(),
        whatIf: { amount: state.quote },
      }),
      session: async () => {
        if (state.session) await state.session();
        return {};
      },
      positionEffect: async () => ({}),
      submit: async () => {
        state.submits++;
        if (state.warning) return [{ id: 'warn', message: ['warning'] }];
        return [{ order_id: '901', order_status: 'Submitted' }];
      },
      reply: async () => {
        state.replies++;
        return [{ order_id: '901', order_status: 'Submitted' }];
      },
      cancel: async () => {
        state.cancels++;
        return { order_id: '901' };
      },
    };
    const orders = createOrderApplication({
      store,
      gateway,
      config,
      now,
      analyzeWheel,
      readAccounts: () => state.allow,
      fixtureSnapshot: !options.live && !options.realGateway,
      createError: (...a) => new TradingError(...a),
    });
    const budgets = createExecutionBudgets({
      store,
      allowedAccounts: () => config.execution.ibkr.accountIds,
      now,
      source: {
        connectionIdentity: () => [state.readUrl ?? '', state.executionUrl ?? ''],
        readAccounts: () => state.allow,
        liveAccounts: () => (options.live ? ['DU1'] : []),
        allowFixture: !options.live,
        async capture(accountId, signal) {
          const id = 'sample-' + String(++state.calls);
          const payload = structuredClone(state.snapshot);
          if (state.gate) await state.gate();
          signal.throwIfAborted();
          store.put(
            'snapshot',
            id,
            {
              ...payload,
              immutable: true,
              inputAuthority: payload.mode === 'live' ? 'BROKER_REPORTED' : 'SYNTHETIC_FIXTURE',
              accountId,
            },
            0,
          );
          return id;
        },
      },
    });
    const save = (patch = {}) => budgets.save({ ...budget, ...patch }, 'HUMAN_UI');
    const read = (patch = {}, signal = new AbortController().signal) =>
      budgets.reviewProtection({ ...check, ...patch }, 'HUMAN_UI', signal);
    const prepare = async (patch = {}) => {
      const row = orders.upsert({ fields: { ...fields, ...patch } }, { actor: 'human' });
      return orders.prepare({ id: row.id, revision: row.revision });
    };
    const review = (row, action = 'SUBMIT') =>
      orders.human.review({ id: row.id, revision: row.revision, action });
    const confirm = (row) =>
      orders.human.confirm({
        id: row.id,
        revision: row.revision,
        confirmationToken: row.confirmationToken,
      });
    return {
      budgets,
      orders,
      save,
      read,
      prepare,
      review,
      confirm,
      store,
      close: () => {
        store.close();
        stores.delete(store);
      },
    };
  }
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const main = open();
  main.save(options.policy);
  return { ...main, open, state };
}
const noWork = (f) => {
  assert.equal(f.state.submits, 0);
  assert.equal(f.state.replies, 0);
  assert.equal(f.state.cancels, 0);
};
const ok = (x) => {
  assert.equal(x.status, 'CHECKED', JSON.stringify(x.issues));
  assert.equal(x.orderSubmitted, false);
  assert(ProtectionReportSchema.safeParse(x).success);
};
test('account protection explicit policy, broker read and permits are mandatory and cannot come from a model', async (t) => {
  const f = setup(t);
  for (const x of [
    { acknowledgeProtection: false },
    { protection: { ...protection, maxDrawdownBps: 0 } },
    { protection: { ...protection, maxAgeSeconds: 3601 } },
    { protection: { ...protection, maxGrossMinor: '1.1' } },
    { protection: { ...protection, pauseAtNavMinor: '0' } },
    { resetProtection: true, removeProtection: true },
    { stop: null },
  ]) {
    assert(!ExecutionBudgetSaveSchema.safeParse({ ...budget, ...x }).success);
  }
  assert.throws(() => f.budgets.save(budget, 'model'));
  await assert.rejects(async () =>
    f.budgets.reviewProtection(check, 'model', new AbortController().signal),
  );
  for (const x of [
    { revision: 2 },
    { accountId: 'DU2' },
    { accountId: 'U1' },
    { allowedScopes: ['trade', 'broker', 'broker'] },
    { actor: 'human' },
    { orders: [] },
    { source: 'live' },
  ])
    await assert.rejects(async () => f.read(x));
  assert.deepEqual((await f.read({ refresh: false })).issues, ['NO_READ']);
  assert.equal(f.state.calls, 0);
  const draft = await f.prepare();
  assert.throws(() => f.review(draft), /PROTECTION_NO_READ/);
  noWork(f);
});
test('account protection reads a reconciled USD book and shows only a digest in orders while preserving manual confirmation', async (t) => {
  const f = setup(t);
  const report = await f.read();
  ok(report);
  assert.deepEqual(
    [
      report.netMinor,
      report.peakMinor,
      report.grossMinor,
      report.cashMinor,
      report.settledMinor,
      report.availableMinor,
      report.freeMinor,
    ],
    ['1000000', '1000000', '100000', '900000', '895000', '700000', '700000'],
  );
  assert.deepEqual(await f.read({ refresh: false }), report);
  assert.equal(f.state.calls, 1);
  const prepared = await f.prepare();
  const card = f.review(prepared);
  assert.equal(card.budgetAssessment.protection.source, 'SYNTHETIC_FIXTURE');
  assert.equal(card.budgetAssessment.protection.revision, report.revision);
  assert.doesNotMatch(JSON.stringify([card, report]), /PRIVATE-NOT-EXPORTED/);
  assert(!JSON.stringify(card).includes('peakMinor'));
  noWork(f);
  const receipt = await f.confirm(card);
  assert.equal(receipt.status, 'ACKNOWLEDGED');
  assert.equal(f.state.submits, 1);
  await assert.rejects(f.confirm(card));
  assert.equal(f.state.submits, 1);
  assert((await f.read()).issues.includes('LOCAL_ORDERS'));
  assert.equal(f.state.submits, 1);
});
test('account protection checks exposure, cash, available funds and fees independently even for non-Wheel orders', async (t) => {
  for (const [name, change, reason] of [
    ['limit', (f) => (f.state.snapshot.data.positions[0].marketValue = '2950.01'), 'EXPOSURE'],
    ['buffer', (f) => (f.state.snapshot.data.summary.availablefunds.amount = '1100.99'), 'BUFFER'],
    ['settled', (f) => (f.state.snapshot.data.cash[0].settledCash = '1100.99'), 'BUFFER'],
    ['fee', (f) => (f.state.quote.commission = '1.000001'), 'FEES'],
    ['currency', (f) => (f.state.quote.currency = 'HKD'), 'FEES'],
    ['missing', (f) => (f.state.quote = {}), 'FEES'],
    ['stop after fee', (f) => (f.state.snapshot.data.cash[0].cash = '7001.00'), 'NAV_FLOOR'],
  ]) {
    const f = setup(t);
    change(f);
    ok(await f.read());
    const row = await f.prepare();
    assert.throws(() => f.review(row), new RegExp('PROTECTION_' + reason), name);
    noWork(f);
  }
  const f = setup(t);
  f.state.snapshot.data.summary.availablefunds.amount = '1101.00';
  ok(await f.read());
  assert(f.review(await f.prepare()).budgetAssessment.protection);
  const sell = await f.prepare({ side: 'SELL', positionEffect: 'CLOSE', quantity: 11 });
  assert.throws(() => f.review(sell), /PROTECTION_SHARES/);
  noWork(f);
});
test('account protection blocks stale, future, incomplete, cross-currency, fractional and unknown commitments', async (t) => {
  const f = setup(t);
  for (const [reason, mutate] of [
    ['TIME', (s) => (s.asOf = null)],
    ['TIME', (s) => (s.data.cash[0].asOf = '2026-12-12T06:01:00Z')],
    ['TIME', (s) => (s.data.positions[0].asOf = '2026-12-12T05:55:00Z')],
    ['TIME', (s) => (s.data.summary.availablefunds.asOf = '2026-12-12T06:00:00.0009Z')],
    ['COVERAGE', (s) => (s.data.coverage.positionsComplete = false)],
    ['COVERAGE', (s) => (s.data.orders = null)],
    ['COVERAGE', (s) => (s.missing = ['positions_incomplete'])],
    ['COVERAGE', (s) => (s.data.cashReservations = [{ amount: '100' }])],
    ['CURRENCY', (s) => s.data.cash.push({ ...s.data.cash[0], currency: 'HKD' })],
    ['CASH', (s) => (s.data.cash[0].settledCash = undefined)],
    ['FUNDS', (s) => (s.data.summary.availablefunds.isNull = true)],
    ['FUNDS', (s) => delete s.data.summary.availablefunds],
    ['HOLDINGS', (s) => (s.data.positions[0].quantity = '10.5')],
    ['HOLDINGS', (s) => s.data.positions.push({ ...s.data.positions[0] })],
    ['HOLDINGS', (s) => (s.data.positions[0].marketValue = '-1')],
    ['HOLDINGS', (s) => (s.data.positions[0].assetClass = 'FUT')],
    ['OPEN_ORDERS', (s) => s.data.orders.push({ status: 'PendingCancel' })],
    ['NET_VALUE', (s) => (s.data.cash[0].netLiquidation = '9999.99')],
  ]) {
    const s = sample();
    mutate(s);
    f.state.snapshot = JSON.parse(JSON.stringify(s));
    const result = await f.read();
    assert(result.issues.includes(reason), JSON.stringify(result));
    assert.equal(result.status, 'BLOCKED');
  }
  noWork(f);
});

test('account protection latches exact drawdown across a restart, pause, recovery and a separate reset without auto-resuming', async (t) => {
  const f = setup(t);
  ok(await f.read());
  f.state.snapshot.data.cash[0].cash = '8000.01';
  ok(await f.read());
  f.state.snapshot.data.cash[0].cash = '8000.00';
  const stopped = await f.read();
  assert.equal(stopped.stop, 'DRAWDOWN');
  assert.deepEqual(stopped.issues, ['DRAWDOWN']);
  f.close();
  const other = f.open();
  f.state.snapshot = sample();
  assert.equal((await other.read()).stop, 'DRAWDOWN');
  assert.equal((await other.read({ refresh: false })).status, 'BLOCKED');
  assert.throws(() => other.save({ revision: 1, resetProtection: true, status: 'PAUSED' }), {
    code: 'BUDGET_PROTECTION_CHANGE',
  });
  assert.throws(
    () => other.save({ revision: 1, protection: undefined, acknowledgeProtection: undefined }),
    { code: 'BUDGET_PROTECTION_CHANGE' },
  );
  other.save({ revision: 1, status: 'PAUSED' });
  assert.deepEqual((await other.read({ revision: 2 })).issues.sort(), ['DRAWDOWN', 'PAUSED']);
  other.save({ revision: 2, status: 'PAUSED', resetProtection: true });
  const paused = await other.read({ revision: 3 });
  assert.equal(paused.stop, null);
  assert.deepEqual(paused.issues, ['PAUSED']);
  other.save({ revision: 3 });
  assert.deepEqual((await other.read({ revision: 4, refresh: false })).issues, ['NO_READ']);
  ok(await other.read({ revision: 4 }));
  assert(other.review(await other.prepare()).budgetAssessment.protection);
  noWork(f);
});
test('account protection peak advances on fresh snapshots, denies a net-value floor and permits removal only after a saved pause', async (t) => {
  const f = setup(t);
  ok(await f.read());
  f.state.snapshot.data.cash[0].cash = '11000';
  assert.equal((await f.read()).peakMinor, '1200000');
  f.state.snapshot.data.cash[0].cash = '9800';
  assert.equal((await f.read()).stop, 'DRAWDOWN');
  const next = setup(t);
  next.state.snapshot.data.cash[0].cash = '7000';
  assert.equal((await next.read()).stop, 'NAV_FLOOR');
  assert.throws(() =>
    next.save({ revision: 1, status: 'PAUSED', removeProtection: true, protection: undefined }),
  );
  next.save({ revision: 1, status: 'PAUSED' });
  assert.throws(() =>
    next.save({ revision: 2, status: 'ACTIVE', removeProtection: true, protection: undefined }),
  );
  next.save({ revision: 2, status: 'PAUSED', removeProtection: true, protection: undefined });
  assert.equal(next.budgets.list()[0].policy.protection, undefined);
  const d = await next.prepare();
  assert.throws(() => next.review(d), /BUDGET_PAUSED/);
  noWork(f);
  noWork(next);
});
test('account protection binds a fresh digest to confirmation and rejects expiry, changed evidence and disconnected scopes', async (t) => {
  for (const [code, change] of [
    ['PROTECTION_TIME', async (f) => (f.state.now += 60000)],
    ['BUDGET_EVIDENCE_CHANGED', async (f) => f.read()],
    ['BUDGET_PROTECTION_SOURCE', async (f) => (f.state.allow = [])],
    ['BUDGET_POLICY_CHANGED', async (f) => f.save({ revision: 1, status: 'PAUSED' })],
    [
      'PROTECTION_READ_CHANGED',
      async (f) =>
        f.store.put('brokerReadConnection', 'ibkr-read', { enabled: true, observation: null }, 0),
    ],
    [
      'BUDGET_PROTECTION_SOURCE',
      async (f) =>
        f.store.put('brokerReadConnection', 'ibkr-read', { enabled: false, observation: null }, 0),
    ],
    [
      'PROTECTION_READ_CHANGED',
      async (f) =>
        f.store.put(
          'snapshot',
          'newer',
          { ...sample(), immutable: true, accountId: 'DU1', inputAuthority: 'SYNTHETIC_FIXTURE' },
          0,
        ),
    ],
  ]) {
    const f = setup(t, { policy: { protection: { ...protection, maxAgeSeconds: 60 } } });
    ok(await f.read());
    const card = f.review(await f.prepare());
    f.state.session = async () => {
      await change(f);
    };
    await assert.rejects(f.confirm(card), { code });
    assert.equal(f.store.require('tradeIntent', card.id).budgetCommitment, undefined);
    noWork(f);
  }
});
test('account protection pending, aborted, failed and interrupted reads invalidate old evidence without silently reviving it', async (t) => {
  const f = setup(t);
  ok(await f.read());
  const card = f.review(await f.prepare());
  let release;
  f.state.gate = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const cancel = new AbortController();
  const pending = f.read({}, cancel.signal);
  assert.deepEqual((await f.read({ refresh: false })).issues, ['READ_PENDING']);
  const reopened = f.open();
  assert.deepEqual((await reopened.read({ refresh: false })).issues, ['READ_PENDING']);
  await assert.rejects(f.confirm(card), { code: 'PROTECTION_READ_PENDING' });
  cancel.abort();
  release();
  await assert.rejects(pending);
  assert.deepEqual((await reopened.read({ refresh: false })).issues, ['READ_FAILED']);
  f.state.gate = async () => {
    throw Error('offline');
  };
  await assert.rejects(f.read(), { code: 'PROTECTION_READ_FAILED' });
  f.state.gate = null;
  ok(await f.read());
  await assert.rejects(f.confirm(card), { code: 'BUDGET_EVIDENCE_CHANGED' });
  noWork(f);
});
test('account protection overlapping reads, late results and pause while pending never reuse a stale sample', async (t) => {
  const f = setup(t);
  const other = f.open();
  let release;
  f.state.gate = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const a = f.read();
  f.state.gate = null;
  ok(await other.read());
  release();
  await assert.rejects(a, { code: 'BUDGET_EVIDENCE_CHANGED' });
  assert.deepEqual((await f.read({ refresh: false })).issues, ['READ_CHANGED']);
  ok(await f.read());
  f.state.gate = () =>
    new Promise((resolve) => {
      release = resolve;
    });
  const b = f.read();
  other.save({ status: 'PAUSED', revision: 1 });
  release();
  await assert.rejects(b, { code: 'BUDGET_POLICY_CHANGED' });
  assert.deepEqual((await f.read({ refresh: false, revision: 2 })).issues, ['PAUSED', 'NO_READ']);
  noWork(f);
});
test('account protection concurrent human submissions on two SQLite connections reserve once and preserve cancellation while paused', async (t) => {
  const f = setup(t);
  const other = f.open();
  ok(await f.read());
  const cards = [f.review(await f.prepare()), other.review(await other.prepare())];
  const result = await Promise.allSettled([f.confirm(cards[0]), other.confirm(cards[1])]);
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(f.state.submits, 1);
  const sent = result.find((r) => r.status === 'fulfilled').value;
  f.save({ revision: 1, status: 'PAUSED' });
  const cancel = f.review(sent, 'CANCEL');
  await f.confirm(cancel);
  assert.equal(f.state.cancels, 1);
  assert.equal(f.state.submits, 1);
});
test('account protection warning replies recheck limits, reuse frequency and leave explicit decline available', async (t) => {
  const f = setup(t, { policy: { maxOrdersPerWindow: 1 } });
  ok(await f.read());
  f.state.warning = true;
  const result = await f.confirm(f.review(await f.prepare()));
  assert.equal(result.status, 'AWAITING_BROKER_REPLY');
  const reply = f.review(result, 'REPLY');
  assert.equal(reply.budgetAssessment.ordersInWindow, 1);
  f.save({ revision: 1, status: 'PAUSED' });
  await assert.rejects(f.confirm(reply), { code: 'BUDGET_POLICY_CHANGED' });
  assert.equal(f.state.replies, 0);
  const decline = f.review(f.orders.get(result.id), 'DECLINE');
  await f.confirm(decline);
  assert.equal(f.state.replies, 1);
  assert.equal(f.state.submits, 1);
});
test('account protection rejects forged authority, mismatched accounts, production consumption of fixtures, and corrupt stored protection', async (t) => {
  for (const patch of [
    { environment: 'LIVE' },
    { mode: 'live', source: 'ibkr' },
    { environment: 'LOCAL_SIM' },
    { data: { ...sample().data, accountId: 'DU2' } },
  ]) {
    const f = setup(t);
    Object.assign(f.state.snapshot, patch);
    await assert.rejects(f.read());
    noWork(f);
  }
  const real = setup(t, { realGateway: true });
  ok(await real.read());
  const p = await real.prepare();
  assert.throws(() => real.review(p), { code: 'BUDGET_PROTECTION_SOURCE' });
  noWork(real);
  const f = setup(t);
  ok(await f.read());
  const card = f.review(await f.prepare());
  f.store.db
    .prepare(
      "UPDATE records SET body=json_set(body,'$.phase','DISABLED') WHERE kind='executionProtection'",
    )
    .run();
  await assert.rejects(f.confirm(card));
  noWork(f);
  const other = setup(t);
  ok(await other.read());
  other.store.db
    .prepare(
      "UPDATE records SET body=json_remove(body,'$.protection') WHERE kind='executionBudget'",
    )
    .run();
  assert.throws(() => other.budgets.list(), { code: 'BUDGET_PROTECTION_STATE' });
  noWork(other);
});
test('account protection enforces identity, session mode and broker NAV on IBKR-shaped test responses', async (t) => {
  const f = setup(t, { live: true });
  const s = f.state.snapshot;
  s.mode = 'live';
  s.environment = 'PAPER';
  s.accessMode = 'READ_ONLY';
  s.source = 'ibkr';
  s.asOf = null;
  s.data.coverage.accountAtomic = false;
  s.data.cash[0].netLiquidation = '10000';
  s.data.brokerSession = {
    source: 'IBKR_ISERVER_ACCOUNTS',
    accountId: 'DU1',
    listed: true,
    selected: true,
    isPaper: true,
    observedAt: instant,
  };
  s.missing = ['non_atomic_snapshot', 'order_visibility_limited_to_current_brokerage_session'];
  // Missing or different gateway identities must be rejected before any capture.
  await assert.rejects(f.read(), { code: 'BUDGET_PROTECTION_SOURCE' });
  f.state.readUrl = 'fixture-a';
  f.state.executionUrl = 'fixture-b';
  await assert.rejects(f.read(), { code: 'BUDGET_PROTECTION_SOURCE' });
  assert.equal(f.state.calls, 0);
  f.state.executionUrl = f.state.readUrl;
  f.state.gate = () => {
    f.state.readUrl = f.state.executionUrl = 'fixture-c';
  };
  await assert.rejects(f.read(), { code: 'BUDGET_PROTECTION_SOURCE' });
  assert.equal(f.store.require('executionProtection', 'DU1').phase, 'FAILED');
  f.state.gate = null;
  const report = await f.read();
  ok(report);
  assert.equal(report.source, 'IBKR_PAPER_READ');
  s.data.cash[0].netLiquidation = '10000.01';
  assert.deepEqual((await f.read()).issues, ['NET_VALUE']);
  s.data.brokerSession.isPaper = false;
  await assert.rejects(f.read(), { code: 'BUDGET_PROTECTION_SOURCE' });
  s.data.brokerSession.isPaper = true;
  delete s.data.positions[0].asOf;
  assert.deepEqual((await f.read()).issues, ['TIME']);
  noWork(f);
});
test('account protection values physical puts and calls without double counting funds, crediting proceeds or guessing deliverables', () => {
  const s = sample();
  const lot = {
    assetClass: 'OPT',
    instrumentId: '500',
    currency: 'USD',
    symbol: 'T1',
    marketValue: '-10.10',
    quantity: '-1',
    strike: '35',
    expiry: '2027-01-15',
    expiration: '20270115',
    underlyingSymbol: 'TEST',
    right: 'PUT',
    multiplier: '100',
    deliverableShares: '100',
    standardDeliverableVerified: true,
    settlementType: 'PHYSICAL',
  };
  s.data.positions.push(lot);
  const read = () => valueProtectionSnapshot(s, protection, Date.parse(instant));
  const { value: v, issues } = read();
  assert.deepEqual(issues, []);
  assert.equal(v.free, 545000n);
  assert.equal(v.net, 998990n);
  assert.equal(v.gross, 450000n);
  const limits = { ...protection, maxGrossMinor: '500000' };
  const candidate = {
    order: {
      id: 'a',
      fields: {
        ...fields,
        assetClass: 'OPTION',
        right: 'PUT',
        conid: 500,
        positionEffect: 'CLOSE',
        expiration: '2027-01-15',
        strike: '35.00',
        multiplier: 100,
        limitPrice: '1',
      },
    },
    assessment: { commitment: { feeReserveMinor: '10', cashMinor: '10010' } },
    commissionMinor: 10n,
  };
  const assess = () =>
    evaluateProtection({
      accountId: 'DU1',
      value: v,
      peak: v.net,
      limits,
      orders: [],
      issues: [],
      candidate,
    });
  assert.deepEqual(assess(), []);
  candidate.order.fields.quantity = 2;
  assert.deepEqual(assess(), ['TERMS']);
  lot.right = 'C';
  assert.deepEqual(read().issues, ['SHARES']);
  s.data.positions[0].quantity = '100';
  assert.deepEqual(read().issues, []);
  lot.standardDeliverableVerified = false;
  assert.deepEqual(read().issues, ['TERMS']);
});
test('account protection rounds only conservatively and respects the exact loss boundary above safe Number precision', () => {
  const s = sample();
  s.data.cash[0].cash = '9007199254740993.019';
  s.data.positions[0].marketValue = '1000.000001';
  const v = valueProtectionSnapshot(s, protection, Date.parse(instant)).value;
  assert.equal(v.net, 900719925474199301n);
  assert.equal(v.gross, 100001n);
  const peak = 10000000000000000000n;
  assert.equal(stopAt((peak * 9n) / 10n + 1n, peak, protection), null);
  assert.equal(stopAt((peak * 9n) / 10n, peak, protection), 'DRAWDOWN');
});

test('account protection needs matching terminal execution evidence in the later account read and rejects identity drift or duplicate IDs', () => {
  const s = sample();
  const submitted = '2026-12-12T05:45:00Z';
  const updated = '2026-12-12T05:46:00Z';
  const order = {
    id: 'one',
    clientOrderId: 'client',
    brokerOrderId: '901',
    fields,
    submissionStartedAt: submitted,
    updatedAt: updated,
    status: 'ACKNOWLEDGED',
    receipt: {
      orderId: '901',
      status: 'Filled',
      filledQuantity: '1',
      remainingQuantity: '0',
      snapshot: true,
    },
  };
  const match = {
    accountId: 'DU1',
    orderId: '901',
    status: 'Filled',
    clientOrderId: 'client',
    conid: 1001,
    side: 'BUY',
    currency: 'USD',
    totalSize: '1',
    filledQuantity: '1.0',
    remainingQuantity: '0',
    asOf: updated,
  };
  const assess = (orders) => {
    s.data.orders = orders;
    const { issues, value } = valueProtectionSnapshot(s, protection, Date.parse(instant));
    return evaluateProtection({
      accountId: 'DU1',
      value,
      limits: protection,
      peak: value.net,
      stop: null,
      orders: [order],
      issues,
    });
  };
  assert.deepEqual(assess([]), ['LOCAL_ORDERS']);
  assert.deepEqual(assess([match]), []);
  for (const patch of [
    { orderId: 'other' },
    { conid: 1011 },
    { currency: 'HKD' },
    { clientOrderId: 'other' },
    { accountId: 'DU2' },
    { side: 'SELL' },
    { totalSize: '2', filledQuantity: '2' },
    { asOf: '2026-12-12T05:34:00Z' },
    { asOf: '2026-12-12T06:00:01Z' },
  ]) {
    assert(assess([{ ...match, ...patch }]).includes('LOCAL_ORDERS'), JSON.stringify(patch));
  }
  assert(assess([match, match]).includes('OPEN_ORDERS'));
  order.receipt.status = 'Cancelled';
  order.receipt.filledQuantity = '0';
  assert.deepEqual(assess([]), []);
  assert(assess([match]).includes('LOCAL_ORDERS'));
});
test('account protection prevents a switched data source from inheriting a prior peak and binds explicit rearming to a paused revision', async (t) => {
  const f = setup(t);
  ok(await f.read());
  f.state.readUrl = 'different read gateway';
  assert.deepEqual((await f.read({ refresh: false })).issues, ['READ_CHANGED']);
  await assert.rejects(f.read(), { code: 'BUDGET_PROTECTION_SOURCE_CHANGED' });
  f.save({ revision: 1, status: 'PAUSED' });
  f.save({ revision: 2, status: 'PAUSED', resetProtection: true });
  f.save({ revision: 3 });
  ok(await f.read({ revision: 4 }));
  f.state.executionUrl = 'different paper gateway';
  await assert.rejects(f.read({ revision: 4 }), { code: 'BUDGET_PROTECTION_SOURCE_CHANGED' });
  noWork(f);
});
test('account protection retains precise USD exposure caps on a one-cent boundary and stops warning continuations after data expiry', async (t) => {
  const f = setup(t, { policy: { protection: { ...protection, maxAgeSeconds: 60 } } });
  f.state.snapshot.data.positions[0].marketValue = '2900.0001';
  ok(await f.read());
  const draft = await f.prepare();
  assert.throws(() => f.review(draft), { code: 'PROTECTION_EXPOSURE' });
  f.state.snapshot.data.positions[0].marketValue = '2900.00';
  ok(await f.read());
  f.state.warning = true;
  const warning = await f.confirm(f.review(draft));
  const reply = f.review(warning, 'REPLY');
  f.state.now += 60000;
  await assert.rejects(f.confirm(reply), { code: 'PROTECTION_TIME' });
  assert.equal(f.state.replies, 0);
  assert.equal(f.state.submits, 1);
  const decline = f.review(f.orders.get(reply.id), 'DECLINE');
  await f.confirm(decline);
  assert.equal(f.state.replies, 1);
});

test('fresh protection evidence cannot carry an option into its expiration day', () => {
  const before = '2026-12-17T23:59:59.000Z';
  const at = Date.parse('2026-12-18T00:00:00Z');
  const snapshot = sample(before);
  const contract = {
    assetClass: 'OPT',
    instrumentId: '500',
    currency: 'USD',
    symbol: 'TEST-PUT',
    marketValue: '100',
    quantity: '1',
    strike: '10',
    expiration: '20261218',
    underlyingSymbol: 'TEST',
    right: 'PUT',
    multiplier: '100',
    deliverableShares: '100',
    standardDeliverableVerified: true,
    settlementType: 'PHYSICAL',
  };
  const candidate = {
    order: {
      id: 'new',
      fields: {
        ...fields,
        assetClass: 'OPTION',
        right: 'PUT',
        conid: 500,
        expiration: '2026-12-18',
        strike: '10',
        multiplier: 100,
        limitPrice: '1.00',
      },
    },
    assessment: { commitment: { feeReserveMinor: '100', cashMinor: '10100' } },
    commissionMinor: 100n,
  };
  const check = (time) => valueProtectionSnapshot(snapshot, protection, time);
  const assess = (time) =>
    evaluateProtection({
      accountId: 'DU1',
      value: check(time).value,
      limits: protection,
      peak: 1000000n,
      orders: [],
      candidate,
      issues: [],
    });
  assert.deepEqual(assess(at - 1), []);
  assert.deepEqual(assess(at), ['TERMS']);
  snapshot.data.positions.push(contract);
  assert.equal(check(at - 1).value.expires, at);
  assert.equal(check(at).value, null);
});

test('an option review proof expires at the UTC cutoff even when the account read remains current', async (t) => {
  const f = setup(t);
  const before = '2026-12-17T23:59:59.000Z';
  f.state.now = Date.parse(before);
  f.state.snapshot = sample(before);
  const report = await f.read();
  ok(report);
  const order = await f.prepare({
    assetClass: 'OPTION',
    conid: 500,
    right: 'PUT',
    strike: '10',
    multiplier: 100,
    limitPrice: '1.00',
    expiration: '2026-12-18',
  });
  const proof = f.review(order).budgetAssessment.protection;
  assert.equal(proof.expiresAt, '2026-12-18T00:00:00.000Z');
  assert(Date.parse(proof.expiresAt) < Date.parse(report.expiresAt));
  noWork(f);
});
