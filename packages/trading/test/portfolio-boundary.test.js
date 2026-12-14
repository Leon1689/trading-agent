import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { TradingError } from '../errors.js';
import { backtestPortfolio } from '../quant.js';
import { createPortfolioService } from '../portfolio-service.js';
const input = {
  initialCapital: 10_000,
  weights: { TEST: 1 },
  from: '2026-01-01',
  to: '2026-01-03',
  rebalance: 'MONTHLY',
  costBps: 10,
  annualRiskFreeRate: 0.04,
  periodsPerYear: 252,
};
function fixture(t, overrides = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'portfolio-ports-'));
  const store = new TradingStore(join(directory, 'data.sqlite'));
  const requests = [];
  const service = createPortfolioService({
    store,
    history: async (args) => {
      requests.push(args);
      return {
        mode: 'live',
        source: 'test-provider',
        complete: true,
        priceBasis: 'split_and_dividend_adjusted_eod',
        data: [
          { date: '2026-01-02', adjustedClose: '100' },
          { date: '2026-01-03', adjustedClose: '110' },
        ],
      };
    },
    calculate: backtestPortfolio,
    fail: (code, message, status) => new TradingError(code, message, status),
    listLimit: 200,
    historyLimit: 5000,
    ...overrides,
  });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { service, store, requests };
}

test('live portfolio backtest preserves explicitly requested capital, fee, rebalance and date range', async (t) => {
  const f = fixture(t);
  const result = await f.service.backtestLive(input);
  assert.equal(result.metrics.initialCapital, 10_000);
  assert.equal(result.assumptions.costBps, 10);
  assert.equal(result.assumptions.rebalance, 'MONTHLY');
  assert.deepEqual(result.requestedRange, { from: input.from, to: input.to });
  assert.deepEqual(f.requests[0], { symbol: 'TEST', from: input.from, to: input.to, limit: 5000 });
  assert.equal(result.orderSubmissionEnabled, false);
  assert.equal(f.store.list('tradeIntent').length, 0);
});

test('incompatible frequency and caller-supplied series are refused instead of silently overwritten', async (t) => {
  const f = fixture(t);
  await assert.rejects(f.service.backtestLive({ ...input, dataFrequency: 'ANNUAL' }), {
    code: 'UNSUPPORTED_FREQUENCY',
  });
  await assert.rejects(f.service.backtestLive({ ...input, series: {} }), {
    code: 'HISTORY_SOURCE_CONFLICT',
  });
  assert.equal(f.requests.length, 0);
  assert.equal(f.store.list('backtest').length, 0);
});

test('a cancellation after provider response does not calculate or persist a completed backtest', async (t) => {
  const controller = new AbortController();
  let computed = false;
  const f = fixture(t, {
    history: async () => {
      controller.abort(new DOMException('cancelled', 'AbortError'));
      return { data: [], complete: true };
    },
    calculate: () => {
      computed = true;
      return {};
    },
  });
  await assert.rejects(f.service.backtestLive(input, controller.signal), { name: 'AbortError' });
  assert.equal(computed, false);
  assert.equal(f.store.list('backtest').length, 0);
});

test('malformed numerical engine output cannot become a saved performance result', async (t) => {
  const f = fixture(t, {
    calculate: (args) => ({
      ...backtestPortfolio(args),
      metrics: { totalReturn: Infinity },
    }),
  });
  await assert.rejects(f.service.backtestLive(input), { code: 'BACKTEST_RESULT_INVALID' });
  assert.equal(f.store.list('backtest').length, 0);
});
