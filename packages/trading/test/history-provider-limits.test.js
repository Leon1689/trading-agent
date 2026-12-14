import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProviders } from '../providers.js';
import { TradingService } from '../service.js';
const range = { from: '2026-12-01', to: '2026-12-03' };
const historyRows = Array.from({ length: 3 }, (_, index) => ({
  symbol: 'TEST',
  date: `2026-12-0${index + 1}`,
  adjClose: `${100 + index}.00000001`,
  volume: '0',
}));
function fixture(t, maxItems) {
  const home = mkdtempSync(join(tmpdir(), 'history-provider-limits-'));
  const calls = [];
  const config = {
    fmp: { apiKeyEnv: 'HISTORY_FIXTURE_KEY' },
    limits: { minIntervalMs: 0, ...(maxItems === undefined ? {} : { maxItems }) },
  };
  const providers = createProviders(config, {
    env: { HISTORY_FIXTURE_KEY: 'synthetic-only' },
    fetchImpl: async (url, options) => {
      const parsed = new URL(url);
      assert.equal(options.method, 'GET');
      calls.push({ path: parsed.pathname, query: Object.fromEntries(parsed.searchParams) });
      if (parsed.pathname.endsWith('/historical-price-eod/dividend-adjusted'))
        return Response.json(historyRows);
      if (parsed.pathname.endsWith('/quote'))
        return Response.json([
          {
            symbol: 'TEST',
            price: '100.00000001',
            volume: '0',
            currency: 'USD',
            timestamp: 1796126400,
          },
        ]);
      if (parsed.pathname.endsWith('/profile'))
        return Response.json([{ symbol: 'TEST', companyName: 'Explicit synthetic company' }]);
      if (
        ['/news/stock', '/income-statement', '/grades-consensus'].some((path) =>
          parsed.pathname.endsWith(path),
        )
      )
        return Response.json([]);
      throw Error('Unexpected synthetic path: ' + parsed.pathname);
    },
  });
  const service = new TradingService({
    path: join(home, 'state.sqlite'),
    providers,
    config: { providers: config, scheduler: { enabled: false } },
  });
  t.after(() => {
    service.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { service, providers, calls };
}
const researchInput = {
  question: 'Read explicitly synthetic historical observations',
  symbols: ['TEST'],
  history: range,
  financialStatements: { statements: [], period: 'annual', limit: 1 },
};
const backtestInput = {
  weights: { TEST: 1 },
  range,
  capital: 1000,
  costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
  rebalance: 'NONE',
};
function unchanged(service) {
  assert.deepEqual(service.store.list('tradeIntent'), []);
  assert.deepEqual(service.store.list('order'), []);
}
test('assembled research reads adjusted history with the default provider cap and retains source precision and provenance', async (t) => {
  const f = fixture(t);
  const result = await f.service.taskRuntime.tasks.research_market(researchInput, {
    allowedScopes: ['market'],
  });
  const history = result.data.securities[0].history;
  assert(history, JSON.stringify(result.missing));
  assert.deepEqual(
    history.data.map((row) => row.adjustedClose),
    historyRows.map((row) => row.adjClose),
  );
  assert.equal(history.complete, true);
  assert.equal(history.priceBasis, 'split_and_dividend_adjusted_eod');
  assert.equal(history.source, 'fmp');
  assert.equal(
    f.calls.filter((call) => call.path.endsWith('/historical-price-eod/dividend-adjusted')).length,
    1,
  );
  assert(!JSON.stringify(result).includes('synthetic-only'));
  unchanged(f.service);
});
test('assembled provider-backed backtest uses configured bounded history without requiring maxItems5000', async (t) => {
  const f = fixture(t);
  const result = await f.service.taskRuntime.tasks.backtest_strategy(backtestInput, {
    allowedScopes: ['market', 'compute'],
  });
  assert.equal(result.data.executed, true, JSON.stringify(result.missing));
  assert.equal(result.data.result.equityCurve.length, 3);
  assert.deepEqual(
    f.calls.map((call) => call.path),
    ['/stable/historical-price-eod/dividend-adjusted'],
  );
  assert.equal(result.submitted, false);
  unchanged(f.service);
});
test('configured history truncation remains visible in research and blocks provider-backed backtest', async (t) => {
  const f = fixture(t, 2);
  const research = await f.service.taskRuntime.tasks.research_market(researchInput, {
    allowedScopes: ['market'],
  });
  const history = research.data.securities[0].history;
  assert(history, JSON.stringify(research.missing));
  assert.equal(history.data.length, 2);
  assert.equal(history.complete, false);
  assert(history.missing.includes('response_truncated_to_configured_limit'));
  const backtest = await f.service.taskRuntime.tasks.backtest_strategy(backtestInput, {
    allowedScopes: ['market', 'compute'],
  });
  assert.equal(backtest.data.executed, false);
  assert.equal(backtest.status, 'BLOCKED');
  assert(
    backtest.missing.some((item) => item.field === 'history.TEST' && item.reason.includes('完整')),
  );
  unchanged(f.service);
});
test('legacy assembled stock research also delegates its history cap to the provider', async (t) => {
  const f = fixture(t);
  const result = await f.service.research.stock({ symbol: 'TEST', ...range });
  assert.equal(result.technical.source, 'fmp', JSON.stringify(result.technical));
  assert.equal(result.technical.complete, true);
  assert.equal(result.orderSubmissionEnabled, false);
  assert(f.calls.some((call) => call.path.endsWith('/historical-price-eod/dividend-adjusted')));
  unchanged(f.service);
});
test('explicit history limits are honored and out-of-policy limits still fail before transport', async (t) => {
  const f = fixture(t);
  const result = await f.providers.request('market.history', {
    symbol: 'TEST',
    ...range,
    limit: 1,
  });
  assert.equal(result.data.length, 1);
  assert.equal(result.complete, false);
  assert(result.missing.includes('response_truncated_to_configured_limit'));
  const before = f.calls.length;
  for (const limit of [0, 101, 5000, 1.5, '2', Infinity])
    await assert.rejects(
      f.providers.request('market.history', { symbol: 'TEST', ...range, limit }),
      { code: 'INVALID_INPUT' },
    );
  assert.equal(f.calls.length, before);
});
test('history fixes do not bypass market scope or caller cancellation', async (t) => {
  const f = fixture(t);
  const denied = await f.service.taskRuntime.tasks.research_market(researchInput, {
    allowedScopes: [],
  });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(f.calls.length, 0);
  const controller = new AbortController();
  controller.abort(new DOMException('Stopped', 'AbortError'));
  await assert.rejects(
    f.providers.request(
      'market.history',
      { symbol: 'TEST', ...range },
      { signal: controller.signal },
    ),
    { code: 'ABORTED' },
  );
  assert.equal(f.calls.length, 0);
  unchanged(f.service);
});
