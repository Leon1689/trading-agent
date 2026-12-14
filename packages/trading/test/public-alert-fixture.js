import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError, errorBody } from '../errors.js';
import { createAlertService } from '../alert-service.js';

import { publicRoute } from '../../contracts/src/public-alerts.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { sources as daily } from './daily-market-fixture.js';
import { sources as events, company } from './public-event-fixture.js';
export const now = Date.parse('2024-05-09T08:00:00Z');
export const iso = (dt = 0) => new Date(now + dt).toISOString();
export const stockTarget = {
  kind: 'TWSE_CLOSE',
  code: '1102',
  maxLagDays: 2,
  thresholdText: '104.00',
};
export const fedTarget = {
  kind: 'EVENTS',
  requested: { category: 'MACRO' },
  since: '2024-01-01T00:00:00-05:00',
  lookbackHours: 7200,
  keyword: 'official',
};
export const secTarget = { ...fedTarget, requested: company, keyword: '1.05' };
export const bookTarget = {
  kind: 'CLOB',
  marketId: '531',
  outcomeLabel: 'Yes',
  outcomeIndex: 0,
  side: 'ask',
  thresholdText: '0.5',
};
export function rule(target, patch = {}) {
  return {
    name: 'Alert example',
    timezone: 'America/New_York',
    intervalMs: 60000,
    maxAgeMs: 120000,
    once: false,
    comparator: target.kind === 'CLOB' ? 'lte' : 'gte',
    threshold: target.kind === 'EVENTS' ? 1 : Number(target.thresholdText),
    ...publicRoute(target),
    publicTarget: target,
    ...patch,
  };
}
export const conditionId = '0x' + 'a'.repeat(64);
export function bookWire() {
  const gamma = {
    id: '531',
    outcomes: '["Yes","No"]',
    outcomePrices: '["0.45","0.55"]',
    clobTokenIds: '["123","456"]',
    conditionId,
    active: true,
    closed: false,
    acceptingOrders: true,
    enableOrderBook: true,
    endDate: iso(86400000),
  };
  const book = {
    asset_id: '123',
    market: conditionId,
    bids: [
      { price: '0.2', size: '30' },
      { price: '0.25', size: '1' },
    ],
    asks: [
      { price: '0.6', size: '2' },
      { price: '0.50', size: '8' },
    ],
    timestamp: String(now - 500),
  };
  const requests = [];
  const provider = createProviders(
    { predict: { enabled: true }, limits: { minIntervalMs: 0, maxBytes: 100000, timeoutMs: 1500 } },
    {
      fetchImpl: async (u, init) => {
        requests.push([String(u), init.method]);
        if (u.hostname === 'gamma-api.polymarket.com') return Response.json(gamma);
        if (u.hostname === 'clob.polymarket.com') return Response.json(book);
        throw Error('unexpected source');
      },
    },
  );
  return { gamma, book, provider, requests };
}

export async function sampleRead(target) {
  const { sourceOperation, sourceArgs } = publicRoute(target);
  const src =
    target.kind === 'TWSE_CLOSE' ? daily() : target.kind === 'EVENTS' ? events() : bookWire();
  const r = await src.provider.request(sourceOperation, sourceArgs);
  r.receivedAt = iso();
  return r;
}
export function alertHarness(t, response, enabled = true) {
  const dir = mkdtempSync(join(tmpdir(), 'public-alert-test-'));
  const path = join(dir, 'test.sqlite');
  let store = new TradingStore(path);
  let clock = now;
  let gate;
  const calls = [];
  async function readPublic(operation, args, signal, diagnostics) {
    calls.push({ operation, args, signal, diagnostics });
    if (gate) await gate;
    return response;
  }
  const fail = async () => {
    throw Error('unexpected legacy operation');
  };
  const make = () =>
    createAlertService({
      store,
      active: new Set(),
      settings: { enabled, minIntervalMs: 60000, listLimit: 300 },
      publicRead: readPublic,
      stockQuote: fail,
      marketNews: fail,
      predictionDetail: fail,
      now: () => clock,
      fail: (code, message, status) => new TradingError(code, message, status),
      failure: errorBody,
    });
  t.after(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    service: make(),
    get store() {
      return store;
    },
    readPublic,
    calls,
    advance(ms) {
      clock += ms;
    },
    hold(p) {
      gate = p;
    },
    restart() {
      store.close();
      store = new TradingStore(path);
      return make();
    },
    notices() {
      return store.list('notification');
    },
  };
}
