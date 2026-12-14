import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { createOrderApplication } from '../../infrastructure/src/order-adapters.ts';
import { analyzeWheel } from '../../application/src/wheel-analysis.ts';

export const instant = '2026-12-12T06:00:00.000Z';
export function optionFields(right = 'CALL', overrides = {}) {
  return {
    accountId: 'DU1',
    symbol: 'TEST',
    assetClass: 'OPTION',
    side: 'SELL',
    positionEffect: 'OPEN',
    quantity: 1,
    type: 'LIMIT',
    limitPrice: '1.00',
    currency: 'USD',
    timeInForce: 'DAY',
    session: 'REGULAR',
    conid: right === 'CALL' ? 500 : 600,
    right,
    multiplier: 100,
    strike: '55',
    expiration: '2027-02-19',
    ...overrides,
  };
}
export function snapshotData(asOf = instant) {
  const option = {
    assetClass: 'OPT',
    currency: 'USD',
    quantity: '-1',
    multiplier: '50',
    right: 'C',
    expiration: '20270115',
    strike: '60',
    underlyingSymbol: 'TEST',
    settlementType: 'PHYSICAL',
    deliverableShares: '50',
    standardDeliverableVerified: true,
  };
  const call = { ...option, instrumentId: '101', symbol: 'TEST-CALL', marketValue: '-10' };
  const put = {
    ...option,
    instrumentId: '202',
    right: 'P',
    underlyingSymbol: 'OTHER',
    symbol: 'OTHER-PUT',
    quantity: '-2',
    strike: '40',
    marketValue: '-100',
  };
  const stock = {
    assetClass: 'STK',
    instrumentId: '100',
    symbol: 'TEST',
    currency: 'USD',
    quantity: '240',
    marketValue: '14400',
  };
  return {
    accountId: 'DU1',
    mode: 'synthetic',
    inputAuthority: 'SYNTHETIC_FIXTURE',
    source: 'explicit synthetic fixed account',
    immutable: true,
    asOf,
    receivedAt: asOf,
    missing: [],
    data: {
      accountId: 'DU1',
      positions: [stock, call, put],
      coverage: {
        positionsComplete: true,
        ordersComplete: true,
        accountAtomic: true,
        stockReservationsComplete: true,
        cashReservationsComplete: true,
      },
      stockReservations: [
        { id: 'reserved-sell', symbol: 'TEST', currency: 'USD', shares: '25', orderId: 'sale' },
        { id: 'other-hold', symbol: 'TEST', currency: 'USD', shares: '15' },
      ],
      orders: [
        {
          ...call,
          orderId: 'working-call',
          clientOrderId: 'call-client',
          side: 'SELL',
          positionEffect: 'OPEN',
          quantity: '2',
          remainingQuantity: '1',
          filledQuantity: '1',
          status: 'Submitted',
        },
        {
          ...stock,
          orderId: 'sale',
          side: 'SELL',
          positionEffect: 'CLOSE',
          quantity: '50',
          filledQuantity: '25',
          remainingQuantity: '25',
          status: 'PendingCancel',
        },
      ],
      cash: [
        {
          currency: 'USD',
          cash: '999999',
          settledCash: '9651',
          settledAvailable: '6601',
          otherReserved: '50',
          deductedReserves: [{ obligationId: '202', currency: 'USD', amount: '3000' }],
          asOf,
        },
      ],
      executions: [],
    },
  };
}
export function userEvidence(right = 'CALL', snapshotBinding) {
  const cc = right === 'CALL';
  const strategy = cc ? 'CC' : 'CSP';
  return {
    strategy,
    symbol: 'TEST',
    currency: 'USD',
    ...(snapshotBinding ? { snapshotBinding } : {}),
    ...(cc
      ? { position: { shares: '240', nominalCost: '12000', netPremium: '100', confirmed: true } }
      : {
          cash: {
            amount: '6601',
            basis: 'AVAILABLE',
            settledOnlyConfirmed: true,
            confirmed: true,
            deductedReserves: [{ obligationId: '202', currency: 'USD', amount: '3000' }],
          },
          cashBuffer: '100',
        }),
    estimatedFees: '1',
    existingObligations: [
      {
        id: cc ? '101' : '202',
        symbol: cc ? 'TEST' : 'OTHER',
        strategy,
        currency: 'USD',
        contracts: 2,
        multiplier: 50,
        strike: cc ? '60' : '40',
        standardDeliverableVerified: true,
      },
    ],
    stockReservations: cc
      ? [
          { id: 'reserved-sell', symbol: 'TEST', shares: '25' },
          { id: 'other-hold', symbol: 'TEST', shares: '15' },
        ]
      : [],
    candidates: [
      {
        id: 'current',
        strategy,
        symbol: 'TEST',
        currency: 'USD',
        contracts: 1,
        multiplier: 100,
        strike: '55',
        standardDeliverableVerified: true,
        expectedPremium: '900000',
      },
    ],
    dataQuality: {
      fresh: true,
      reconciled: true,
      complete: true,
      asOf: snapshotBinding?.asOf ?? instant,
      maxAgeMs: 300000,
    },
    riskChecks: {
      willingToTakeAssignment: true,
      batchPolicyConfirmed: true,
      liquidity: true,
      eventRisk: true,
      concentration: true,
    },
  };
}
export function setupCollateral(
  t,
  {
    withSource = true,
    fixture = true,
    required = false,
    quote = { commission: '1', currency: 'USD' },
  } = {},
) {
  const home = mkdtempSync(join(tmpdir(), 'wheel-collateral-'));
  const db = join(home, 'source.sqlite');
  let now = Date.parse(instant);
  let allow = ['DU1', 'DU2'];
  const stores = [];
  const calls = { submit: 0, reply: 0, fail: false, warning: false };
  function worker() {
    const store = new TradingStore(db);
    stores.push(store);
    const orders = createOrderApplication({
      store,
      config: {
        execution: { mode: 'IBKR_PAPER', ibkr: { accountIds: ['DU1', 'DU2'] } },
        limits: { orderPreviewTtlMs: 600000 },
      },
      readAccounts: () => allow,
      fixtureSnapshot: fixture,
      requireAccountSnapshot: required,
      now: () => now,
      analyzeWheel,
      gateway: {
        preview: async () => ({
          receivedAt: new Date(now).toISOString(),
          whatIf: { amount: quote },
        }),
        session: async () => ({}),
        positionEffect: async () => ({}),
        submit: async () => {
          calls.submit++;
          if (calls.fail) throw Error('synthetic uncertainty');
          if (calls.warning) return [{ id: 'ack', message: ['user warning'] }];
          return [{ order_id: String(900 + calls.submit), order_status: 'Submitted' }];
        },
        reply: async () => {
          calls.reply++;
          return [{ order_id: '901', order_status: 'Submitted' }];
        },
      },
      createError: (...args) => new TradingError(...args),
    });
    return { store, orders };
  }
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(home, { recursive: true, force: true });
  });
  const { store, orders } = worker();
  const save = (snapshot = snapshotData(), id = 'source') => store.put('snapshot', id, snapshot, 0);
  if (withSource) save();
  const draft = async (right = 'CALL', overrides = {}) => {
    const row = orders.upsert({ fields: optionFields(right, overrides) }, { actor: 'human' });
    return orders.prepare({ id: row.id, revision: row.revision });
  };
  const version = (row) => ({ id: row.id, revision: row.revision });
  const resources = (row) => orders.human.resources(version(row));
  const review = (
    row,
    evidence = userEvidence(row.fields.right, resources(row).collateral?.binding),
    links = [],
  ) =>
    orders.human.review({
      ...version(row),
      action: 'SUBMIT',
      wheelEvidence: evidence,
      resourceLinks: links,
    });
  const confirm = (row, app = orders) =>
    app.human.confirm({ ...version(row), confirmationToken: row.confirmationToken });
  return {
    store,
    orders,
    save,
    draft,
    review,
    confirm,
    version,
    resources,
    calls,
    worker,
    revoke: () => {
      allow = [];
    },
    advance: (ms) => {
      now += ms;
    },
  };
}
