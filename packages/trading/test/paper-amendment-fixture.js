import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradeFlow } from '../../infrastructure/src/order-host.ts';
import { createExecutionBudgets } from '../../infrastructure/src/execution-budget-adapters.ts';
import { TradingStore } from '../storage.js';
import { fields, instant, providerConfig, budget } from './execution-protection-fixture.js';

export const proposal = { ...fields, quantity: 3 };
export const observer = {
  actor: 'human',
  humanSessionId: 'isolated-review-tab',
  selectedAccountId: 'DU1',
  signal: new AbortController().signal,
};
export function paperConfig() {
  const config = providerConfig();
  config.execution.ibkr.amendmentAccountIds = ['DU1'];
  return { ...config, limits: { orderPreviewTtlMs: 300000 } };
}
export function bind(row, selectionRevision = 1) {
  return {
    orderId: row.id,
    accountId: row.fields.accountId,
    revision: row.revision,
    selectionRevision,
    humanReviewed: true,
  };
}
export function approveCard({ orderId, accountId, revision, selectionRevision, challengeId }) {
  return {
    orderId,
    accountId,
    revision,
    selectionRevision,
    challengeId,
    humanConfirmed: true,
    acknowledgeWorkingOrder: true,
  };
}
export function paperHarness(now = Date.now) {
  const state = {
    fee: '100',
    position: 20,
    orders: new Map(),
    events: [],
    writes: [],
    estimates: 0,
    inspects: 0,
    submits: 0,
    reply: [],
    sessions: 0,
    response: [{ order_id: '901', order_status: 'Submitted' }],
    answer: [{ order_id: '901', order_status: 'Submitted' }],
  };
  const at = () => new Date(now()).toISOString();
  const gateway = {
    preview: async () => ({
      source: 'synthetic',
      whatIf: { amount: { commission: '1.00', currency: 'USD' } },
      receivedAt: at(),
    }),
    session: async (accountId) => {
      if (accountId !== 'DU1' || state.deny) throw Error('gateway unavailable');
      state.sessions++;
      return { isPaper: true, accountId, checkedAt: at() };
    },
    positionEffect: async () => ({ position: state.position, observedAt: at(), atomic: false }),
    submit: async (f, clientOrderId) => {
      if (state.closed) throw Error('No new orders');
      const id = String(901 + state.submits++);
      state.orders.set(id, {
        accountId: f.accountId,
        clientOrderId,
        brokerOrderId: id,
        limitPrice: f.limitPrice,
        filledQuantity: 0,
        remainingQuantity: f.quantity,
        status: 'Submitted',
        isPaper: true,
        editable: true,
      });
      return [{ order_id: id, order_status: 'Submitted' }];
    },
    find: async (f, clientOrderId, id) => {
      const o = state.orders.get(id);
      return {
        orderId: id,
        filledQuantity: o.filledQuantity,
        remainingQuantity: o.remainingQuantity,
        status: o.status,
        snapshot: true,
        observedAt: at(),
      };
    },
    estimateAmendment: async (t) => {
      state.estimates++;
      await gateway.session(t.fields.accountId);
      if (state.waitEstimate) await state.waitEstimate();
      return {
        observedAt: at(),
        position: state.position,
        feeMinor: state.fee,
        warning: state.warning ?? null,
      };
    },
    inspectAmendment: async (t) => {
      state.inspects++;
      await gateway.session(t.fields.accountId);
      if (state.waitInspect) await state.waitInspect();
      return { ...state.orders.get(t.brokerOrderId), observedAt: at(), ...state.patch };
    },
    modifyPrice: async (t, signal, guard) => {
      if (state.queue) await state.queue();
      guard();
      state.writes.push(t);
      if (state.waitWrite) await state.waitWrite();
      if (state.error) throw Error('unknown');
      return state.response;
    },
    reply: async (id, yes, signal, guard) => {
      if (state.queue) await state.queue();
      guard();
      state.reply.push([id, yes]);
      return yes ? state.answer : [];
    },
  };
  return { state, gateway };
}
export async function seedPaper(orders, patch = {}) {
  const version = (v) => ({ id: v.id, revision: v.revision });
  const draft = orders.upsert({ fields: { ...proposal, ...patch } }, { actor: 'human' });
  const prepared = await orders.prepare(version(draft));
  const review = orders.human.review({ ...version(prepared), action: 'SUBMIT' });
  const working = await orders.human.confirm({
    ...version(review),
    confirmationToken: review.confirmationToken,
  });
  return orders.refresh({ id: working.id });
}
export async function setupPaper(t, options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'amend-test-'));
  const file = join(home, 'orders.sqlite');
  const stores = [];
  const config = paperConfig();
  let clock = Date.parse(instant);
  const now = () => clock;
  const { gateway, state } = paperHarness(now);
  function open() {
    const store = new TradingStore(file);
    stores.push(store);
    const orders = new TradeFlow(store, config, { gateway, now }).application;
    const budgets = createExecutionBudgets({ store, allowedAccounts: () => ['DU1'], now });
    return { orders, store, api: orders.human.amendments, budgets };
  }
  t.after(() => {
    for (const db of stores) db.close();
    rmSync(home, { force: true, recursive: true });
  });
  const conn = open();
  const { orders, api, budgets } = conn;
  function allocate(patch = {}) {
    const { protection: _protection, acknowledgeProtection: _ack, ...base } = budget;
    return budgets.save({ ...base, ...patch }, 'HUMAN_UI');
  }
  if (options.budget) allocate();
  const original = await seedPaper(orders, options.fields);
  const row = () => orders.get(original.id);
  const req = () => bind(row());
  const status = () => api.status(req(), observer);
  const review = (targetLimit = '99.99', action = 'MODIFY', ctx = observer) =>
    api.review({ ...req(), action, ...(action === 'MODIFY' ? { targetLimit } : {}) }, ctx);
  const confirm = (card, ctx = observer) => api.confirm(approveCard(card), ctx);
  const reconcile = () => api.reconcile(req(), observer);
  const server = state.orders.get(original.brokerOrderId);
  return {
    ...conn,
    state,
    now,
    original,
    server,
    config,
    open,
    allocate,
    row,
    req,
    status,
    review,
    confirm,
    reconcile,
    tick: (ms) => {
      clock += ms;
    },
  };
}
