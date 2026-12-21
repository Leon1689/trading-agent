import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradeFlow } from '../trade-flow.js';
import { IbkrPaperGateway } from '../ibkr-execution.js';
import { resolveConfig } from '../config.js';
import { preservesObservedFill } from '../../domain/src/order-receipt-quantities.ts';
import { assessExecutionBudget, budgetCommitment } from '../../domain/src/execution-budget.ts';
const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'STOCK',
  currency: 'USD',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 2,
  type: 'LIMIT',
  limitPrice: '100',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
};
const receipt = {
  orderId: '101',
  status: 'Cancelled',
  filledQuantity: '1',
  remainingQuantity: '0',
  snapshot: true,
};
const now = Date.parse('2026-12-12T00:00:00Z');
function fixture(t, overrides = {}) {
  const home = mkdtempSync(join(tmpdir(), 'order-continuity-'));
  const path = join(home, 'state.sqlite');
  const store = new TradingStore(path);
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const state = { receipt: structuredClone(receipt), reads: 0 };
  const config = resolveConfig({
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
  });
  const flow = new TradeFlow(store, config, {
    now: () => now,
    gateway: {
      find: async (...args) => {
        state.reads++;
        if (state.lookup) return state.lookup(...args);
        return state.receipt;
      },
      submit: () => assert.fail('no submission'),
      cancel: () => assert.fail('no cancellation'),
      reply: () => assert.fail('no reply'),
    },
  });
  const body = {
    status: 'ACKNOWLEDGED',
    fields,
    clientOrderId: 'synthetic-client',
    brokerOrderId: '101',
    receipt,
    approval: null,
    submissionStartedAt: new Date(now - 1000).toISOString(),
    budgetSubmittedAt: new Date(now - 1000).toISOString(),
    sources: [
      { actor: 'fixture', at: new Date(now).toISOString(), message: 'explicitly synthetic' },
    ],
    legacyMetadata: { preserve: true },
    ...overrides,
  };
  body.budgetCommitment = budgetCommitment(body, '100');
  store.put('tradeIntent', 'original', body, 0);
  const original = store.require('tradeIntent', 'original');
  const policy = {
    id: 'DU1',
    revision: 1,
    accountId: 'DU1',
    currency: 'USD',
    status: 'ACTIVE',
    cashLimitMinor: '20100',
    shareLimits: [],
    feeReserveMinor: '100',
    maxOrdersPerWindow: 10,
    windowMs: 60000,
  };
  const candidate = {
    id: 'candidate',
    clientOrderId: 'candidate',
    status: 'PREVIEWED',
    fields: { ...fields, quantity: 1 },
  };
  return {
    store,
    path,
    flow,
    state,
    original,
    assess: () =>
      assessExecutionBudget(policy, [store.require('tradeIntent', 'original')], candidate, now),
  };
}
test('IBKR: a contradictory cancellation keeps the original and budget locked across reads and restart', async (t) => {
  const prior = { ...receipt, status: 'Submitted', filledQuantity: '0', remainingQuantity: '2' };
  const f = fixture(t, {
    receipt: prior,
    approval: {
      tokenHash: 'synthetic-private-hash',
      action: 'CANCEL',
      expiresAt: now + 1000,
      wheel: null,
    },
  });
  const row = {
    account: 'DU1',
    orderId: 101,
    order_ref: 'synthetic-client',
    conid: 1001,
    side: 'BUY',
    totalSize: 2,
    status: 'Cancelled',
    filledQuantity: 0,
    remainingQuantity: 0,
    filled: 1,
  };
  const calls = [];
  const gateway = new IbkrPaperGateway(
    { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    {
      pacing: false,
      fetchImpl: async (url, init) => {
        calls.push(init.method);
        if (url.pathname.endsWith('/iserver/accounts'))
          return Response.json({ accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true });
        assert.ok(url.pathname.endsWith('/iserver/account/orders'));
        return Response.json({ orders: [row], snapshot: true });
      },
    },
  );
  f.state.lookup = gateway.find.bind(gateway);
  const result = await f.flow.refresh({ id: 'original' });
  assert.equal(result.state.kind, 'UNMATCHED');
  assert.equal(result.lookupGap.detail.kind, 'UNVERIFIED');
  assert.deepEqual(result.receipt, prior);
  assert.equal(f.store.require('tradeIntent', 'original').approval, null);
  assert.equal(f.assess().usedCashMinor, '20100');
  assert.equal(f.assess().decision, 'BLOCK');
  assert.equal((await f.flow.refresh({ id: 'original' })).revision, result.revision);
  const reopened = new TradingStore(f.path);
  try {
    const persisted = reopened.require('tradeIntent', 'original');
    assert.equal(persisted.lookupGap.detail.kind, 'UNVERIFIED');
    assert.deepEqual(persisted.receipt, prior);
    assert.deepEqual(persisted.budgetCommitment, f.original.budgetCommitment);
  } finally {
    reopened.close();
  }
  row.filled = 0;
  assert.equal((await f.flow.refresh({ id: 'original' })).state.kind, 'CANCELLED');
  assert.equal(f.assess().usedCashMinor, '0');
  assert.deepEqual(calls, Array(6).fill('GET'));
});
test('cumulative fill comparison retains exact decimal lower bounds without floating-point rounding', () => {
  const previous = {
    fields: { quantity: 9007199254740990, assetClass: 'STOCK' },
    receipt: {
      status: 'Cancelled',
      snapshot: true,
      filledQuantity: '9007199254740989.123456',
      remainingQuantity: '0',
    },
  };
  assert.equal(
    preservesObservedFill(previous, {
      ...previous.receipt,
      filledQuantity: '9007199254740989.123455',
    }),
    false,
  );
  assert.equal(preservesObservedFill(previous, { ...previous.receipt }), true);
  assert.equal(
    preservesObservedFill(previous, {
      ...previous.receipt,
      filledQuantity: '9007199254740989.123457',
    }),
    true,
  );
  for (const filledQuantity of [null, undefined, '', NaN, -1])
    assert.equal(preservesObservedFill(previous, { filledQuantity }), false);
  assert.equal(
    preservesObservedFill(
      { fields: { quantity: 2 }, receipt: { ...receipt, filledQuantity: '3' } },
      { filledQuantity: '1' },
    ),
    true,
    'invalid old quantities do not invent evidence',
  );
});
test('cancelled and expired snapshots cannot erase known fills or release committed allocation', async (t) => {
  for (const status of ['Cancelled', 'Canceled', 'Expired']) {
    const f = fixture(t, { receipt: { ...receipt, status } });
    f.state.receipt = { ...receipt, status, filledQuantity: '0.000000' };
    const budget = f.assess();
    const events = f.store.events();
    await assert.rejects(f.flow.refresh({ id: 'original' }), {
      code: 'ORDER_FILL_REGRESSION',
      status: 502,
    });
    assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
    assert.deepEqual(f.store.events(), events);
    assert.deepEqual(f.assess(), budget);
    assert.equal(budget.usedCashMinor, '20100');
    assert.equal(budget.nextCashMinor, '30200');
    assert.equal(budget.decision, 'BLOCK');
    const reopened = new TradingStore(f.path);
    try {
      assert.deepEqual(reopened.require('tradeIntent', 'original'), f.original);
    } finally {
      reopened.close();
    }
  }
});
test('identity mismatch and empty or missing broker identity preserve prior approval and raw metadata', async (t) => {
  const f = fixture(t, {
    approval: {
      tokenHash: 'synthetic-private-hash',
      action: 'CANCEL',
      expiresAt: now + 1000,
      wheel: null,
    },
  });
  for (const orderId of ['888', '', '   ', null, undefined, 101]) {
    f.state.receipt = { ...receipt, orderId };
    await assert.rejects(f.flow.refresh({ id: 'original' }), {
      code:
        typeof orderId === 'string' && orderId.trim()
          ? 'ORDER_RECEIPT_IDENTITY'
          : 'IBKR_RECONCILIATION',
    });
    assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
  }
  assert.equal(f.state.reads, 6);
});
test('valid increasing cancellation fills persist once and equal repeated observations remain idempotent', async (t) => {
  const f = fixture(t);
  f.state.receipt = { ...receipt, filledQuantity: '2.000000' };
  const updated = await f.flow.refresh({ id: 'original' });
  assert.equal(updated.state.kind, 'CANCELLED');
  assert.equal(updated.revision, f.original.revision + 1);
  const stored = f.store.require('tradeIntent', 'original');
  assert.deepEqual(stored.fields, f.original.fields);
  assert.deepEqual(stored.sources, f.original.sources);
  assert.deepEqual(stored.legacyMetadata, f.original.legacyMetadata);
  assert.deepEqual(stored.budgetCommitment, f.original.budgetCommitment);
  assert.equal(f.assess().usedCashMinor, '20100');
  assert.deepEqual(await f.flow.refresh({ id: 'original' }), updated);
  assert.deepEqual(f.store.require('tradeIntent', 'original'), stored);
});
test('missing quantities cannot replace a known partial fill while valid later completion remains recoverable', async (t) => {
  const f = fixture(t, { receipt: { ...receipt, status: 'Submitted', remainingQuantity: '1' } });
  f.state.receipt = { orderId: '101', status: 'Submitted', snapshot: true };
  await assert.rejects(f.flow.refresh({ id: 'original' }), { code: 'ORDER_FILL_REGRESSION' });
  assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
  f.state.receipt = { ...receipt, status: 'Filled', filledQuantity: '2' };
  assert.equal((await f.flow.refresh({ id: 'original' })).state.kind, 'FILLED');
});
test('unknown submissions without a broker number can resolve by the existing client reference query', async (t) => {
  const f = fixture(t, { status: 'UNKNOWN', brokerOrderId: undefined, receipt: undefined });
  f.state.receipt = {
    ...receipt,
    orderId: 'resolved-101',
    status: 'Submitted',
    filledQuantity: '0',
    remainingQuantity: '2',
  };
  const result = await f.flow.refresh({ id: 'original' });
  assert.equal(result.brokerOrderId, 'resolved-101');
  assert.equal(result.state.kind, 'ACKNOWLEDGED');
  assert.equal(f.state.reads, 1);
  assert.equal(result.clientOrderId, f.original.clientOrderId);
});

test('IBKR: contradictory legacy cancellation metadata cannot free cash, even after reopening the unmodified record', (t) => {
  for (const patch of [
    { order_id: 102 },
    { order_status: 'Submitted' },
    { filled: 1 },
    { cum_fill: '0.001' },
    { total_size: 3 },
    { remaining: 2 },
  ]) {
    const f = fixture(t, { receipt: { ...receipt, filledQuantity: '0', ...patch } });
    assert.equal(f.assess().usedCashMinor, '20100', JSON.stringify(patch));
    assert.equal(f.assess().decision, 'BLOCK');
    const reopened = new TradingStore(f.path);
    try {
      assert.deepEqual(reopened.require('tradeIntent', 'original'), f.original);
    } finally {
      reopened.close();
    }
  }
  const f = fixture(t, {
    receipt: {
      ...receipt,
      filledQuantity: '0',
      filled: '0.0',
      order_id: 101,
      order_status: 'Canceled',
      total_size: '2.0',
    },
  });
  assert.equal(f.assess().usedCashMinor, '0');
});

test('IBKR: a foreign persisted receipt cannot close the local order or release approved cash', async (t) => {
  for (const patch of [
    { orderId: '102' },
    { order_id: '102', orderId: null },
    { clientOrderId: 'foreign' },
    { account: 'DU2' },
    { conid: 777 },
    { symbol: 'OTHER' },
    { side: 'SELL' },
    { cashCcy: 'EUR' },
  ]) {
    const prior = { ...receipt, filledQuantity: '0', ...patch };
    const f = fixture(t, { receipt: prior });
    assert.equal(f.assess().usedCashMinor, '20100', JSON.stringify(patch));
    assert.equal(f.flow.get('original').state.kind, 'UNKNOWN');
    assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
    f.state.receipt = { ...receipt, filledQuantity: '0' };
    const fresh = await f.flow.refresh({ id: 'original' });
    assert.equal(fresh.state.kind, 'CANCELLED');
    assert.equal(fresh.revision, f.original.revision + 1);
    assert.equal(f.assess().usedCashMinor, '0');
    assert.deepEqual(await f.flow.refresh({ id: 'original' }), fresh);
    assert.deepEqual(
      f.store.require('tradeIntent', 'original').legacyMetadata,
      f.original.legacyMetadata,
    );
  }
});

test('IBKR: historical conflicting aliases do not erase known positive fills or prevent a clean refresh', async (t) => {
  const f = fixture(t, { receipt: { ...receipt, filled: '0' } });
  f.state.receipt = { ...receipt, filledQuantity: '0' };
  await assert.rejects(f.flow.refresh({ id: 'original' }), { code: 'ORDER_FILL_REGRESSION' });
  assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
  f.state.receipt = receipt;
  const fresh = await f.flow.refresh({ id: 'original' });
  assert.equal(fresh.revision, f.original.revision + 1);
  assert.deepEqual(fresh.receipt, receipt);
  assert.equal(f.assess().usedCashMinor, '20100');
  assert.deepEqual(await f.flow.refresh({ id: 'original' }), fresh);
});

test('IBKR: unresolved local state prevents an old zero-fill cancellation from releasing capital', (t) => {
  for (const patch of [
    { status: 'CANCEL_PENDING' },
    { status: 'UNKNOWN' },
    { status: 'SUBMITTING' },
    { status: 'AWAITING_BROKER_REPLY' },
    { lookupGap: { since: new Date(now).toISOString(), detail: { kind: 'UNVERIFIED' } } },
  ]) {
    const f = fixture(t, { receipt: { ...receipt, filledQuantity: 0 }, ...patch });
    assert.equal(f.assess().usedCashMinor, '20100', JSON.stringify(patch));
    assert.equal(f.assess().decision, 'BLOCK');
    assert.deepEqual(f.store.require('tradeIntent', 'original'), f.original);
  }
});
