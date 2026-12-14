import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradeFlow } from '../../infrastructure/src/order-host.ts';
import { IbkrPaperGateway } from '../../infrastructure/src/ibkr-paper-gateway.ts';
import { TradingStore } from '../storage.js';
import { instant } from './execution-protection-fixture.js';
import { paperConfig, observer } from './paper-amendment-fixture.js';
export const fxLimit = {
  accountId: 'DU1',
  source: 'USD',
  targets: ['EUR', 'GBP'],
  maxDailyDebitMinor: '200000',
  feeReserveMinor: '250',
  keepCashMinor: '20000',
};
export const fxScopes = ['portfolio', 'trade', 'broker', 'market', 'compute'];
export const fxSelection = { accountId: 'DU1', selectionRevision: 1, allowedScopes: fxScopes };
export const fxIntent = { action: 'CONVERT', source: 'USD', target: 'EUR', debitMinor: '10000' };
export const fxInstrument = {
  accountId: 'DU1',
  source: 'USD',
  target: 'EUR',
  debitMinor: '10000',
  pair: 'EUR.USD',
  conid: 12087792,
};
export function conversionConfig(baseUrl = 'http://127.0.0.1:59999/v1/api') {
  const config = paperConfig();
  config.providers = { mode: 'live', ibkr: { accountIds: ['DU1', 'DU2'], baseUrl } };
  Object.assign(config.execution.ibkr, { baseUrl, conversionLimits: [structuredClone(fxLimit)] });
  return config;
}
export const endpoints = {
  session: '/iserver/accounts',
  accounts: '/portfolio/accounts',
  pairs: '/iserver/currency/pairs',
  ledger: '/portfolio/DU1/ledger',
  summary: '/portfolio/DU1/summary',
  positions: '/portfolio/DU1/positions/0',
  estimate: '/iserver/account/DU1/orders/whatif',
  quote: '/iserver/marketdata/snapshot',
  book: '/iserver/account/orders',
  submit: '/iserver/account/DU1/orders',
  reply: '/iserver/reply/',
  cancel: '/iserver/account/DU1/order/191',
};
export function listed(client, patch = {}) {
  return {
    orderId: '191',
    order_ref: client,
    acct: 'DU1',
    account: 'DU1',
    conid: 12087792,
    secType: 'CASH',
    ticker: 'EUR.USD',
    cashCcy: 'USD',
    side: 'BUY',
    timeInForce: 'DAY',
    orderType: 'Market',
    origOrderType: 'MKT',
    isCcyConv: true,
    totalSize: '80',
    filledQuantity: '0',
    remainingQuantity: '80',
    avgPrice: '0',
    status: 'Submitted',
    ...patch,
  };
}
export const filled = {
  status: 'Filled',
  filledQuantity: '80',
  remainingQuantity: '0',
  avgPrice: '1.25',
};
export const partial = {
  status: 'PartiallyFilled',
  filledQuantity: '12.50',
  remainingQuantity: '67.50',
  avgPrice: '1.24',
};
export const question = [{ id: 'private-message', message: ['Review first question'] }];
export function fxResponses(now, client) {
  const e = endpoints;
  return {
    [e.session]: { accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true },
    [e.accounts]: [{ accountId: 'DU1', id: 'DU1', currency: 'USD' }],
    [e.pairs]: {
      EUR: [{ symbol: 'EUR.USD', ccyPair: 'USD', conid: 12087792 }],
      GBP: [{ symbol: 'GBP.USD', ccyPair: 'USD', conid: 4545 }],
    },
    [e.ledger]: {
      USD: {
        currency: 'USD',
        acctcode: 'DU1',
        settledcash: '18000.129',
        cashbalance: '19000.99',
        timestamp: Math.floor(now / 1000),
        exchangerate: 1,
      },
    },
    [e.summary]: {
      accountcode: { value: 'DU1', isNull: false, timestamp: now },
      availablefunds: { currency: 'USD', isNull: false, amount: '17500.98', timestamp: now },
    },
    [e.positions]: [
      { acctId: 'DU1', assetClass: 'STK', position: 15, conid: 111, currency: 'USD' },
    ],
    [e.estimate]: {
      amount: { commission: '1.991 USD' },
      warn: 'Simulated market order estimate',
      error: null,
    },
    [e.quote]: [{ conid: 12087792, 84: '1.24', 86: '1.25', 6509: 'RpB', _updated: now }],
    [e.book]: { snapshot: true, orders: [] },
    [e.submit]: [{ order_id: '191', local_order_id: client, order_status: 'Submitted' }],
    [e.cancel]: { account: 'DU1', order_id: 191, conid: 12087792, msg: 'Request was submitted' },
  };
}
export function fxFixture(now, config = conversionConfig()) {
  const e = endpoints;
  const state = { calls: [], actions: [], answers: [], client: '', observed: null };
  const use = async (url, init) => {
    if (
      url.origin !== new URL(config.execution.ibkr.baseUrl).origin ||
      !url.pathname.startsWith('/v1/api/')
    )
      throw Error('Forbidden network');
    const path = url.pathname.slice('/v1/api'.length);
    const q = {
      method: init.method,
      path,
      body: init.body ? JSON.parse(init.body) : null,
      query: Object.fromEntries(url.searchParams),
    };
    state.calls.push(q);
    if (init.method !== 'GET' && path !== e.estimate) state.actions.push(q);
    if (path === e.submit) state.client = q.body.orders[0].cOID;
    const data = fxResponses(now(), state.client);
    if (path.startsWith(e.reply))
      data[path] = state.answers.shift() ?? (q.body.confirmed ? data[e.submit] : []);
    if (path === e.submit && state.first !== undefined) data[path] = state.first;
    if (path === e.book && state.observed)
      data[path].orders = [listed(state.client, state.observed)];
    if (state.patch) await state.patch(data, q);
    if (!(path in data)) throw Error('Unexpected request ' + path);
    return Response.json(data[path]);
  };
  const gateway = new IbkrPaperGateway(config.execution.ibkr, {
    now,
    pacing: false,
    fetchImpl: use,
  });
  return { state, gateway };
}
export function fxRelease(card) {
  const { challengeId, accountId, selectionRevision, revision } = card;
  return { challengeId, accountId, selectionRevision, revision };
}
export const fxApproval = (card) => ({
  ...fxRelease(card),
  allowedScopes: fxScopes,
  humanConfirmed: true,
  acknowledgeMarket: true,
});
export function setupFx(t) {
  const dir = mkdtempSync(join(tmpdir(), 'currency-'));
  const db = join(dir, 'conversion.sqlite');
  const config = conversionConfig();
  let clock = Date.parse(instant);
  const now = () => clock;
  const { state, gateway } = fxFixture(now, config);
  const stores = [];
  const open = () => {
    const store = new TradingStore(db);
    stores.push(store);
    const orders = new TradeFlow(store, config, {
      gateway,
      now,
      readAccounts: () => (state.denied ? [] : ['DU1', 'DU2']),
    }).application;
    const api = orders.human.conversions;
    const status = (ctx = observer) => api.status(fxSelection, ctx);
    const request = () => ({ ...fxSelection, revision: status().revision });
    const ref = () => ({ ...request(), conversionId: status().latest?.conversionId });
    const review = (patch = {}, ctx = observer) =>
      api.review({ ...request(), ...fxIntent, ...patch }, ctx);
    const decide = (action, ctx = observer) => api.review({ ...ref(), action }, ctx);
    const confirm = (card, ctx = observer) => api.confirm(fxApproval(card), ctx);
    const reconcile = (ctx = observer) => api.reconcile(ref(), ctx);
    return { store, orders, api, status, request, ref, review, decide, confirm, reconcile };
  };
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    ...open(),
    config,
    gateway,
    open,
    state,
    now,
    tick: (ms) => {
      clock += ms;
    },
  };
}
