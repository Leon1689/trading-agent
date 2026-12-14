import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { resolveConfig } from '../config.js';
import { createProviders } from '../providers.js';
import { TradeFlow } from '../trade-flow.js';
import { importFile } from '../files.js';

const now = Date.parse('2026-12-06T04:00:00.000Z');
const allowed = (...allowedScopes) => ({ allowedScopes });
const answers = {
  name: 'Allocation',
  objective: 'Maintain capital',
  budget: 1000,
  currency: 'USD',
  riskTolerance: 'CONSERVATIVE',
  horizonMonths: 12,
  maxPositionWeight: 1,
  weights: { AAPL: 1 },
};
const intent = {
  symbol: 'AAPL',
  assetClass: 'STOCK',
  side: 'BUY',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '100.00',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 100,
};
const envelope = (data) => ({
  source: 'fixture',
  asOf: '2026-12-06T03:59:00.000Z',
  receivedAt: '2026-12-06T03:59:00.000Z',
  mode: 'synthetic',
  data,
  missing: [],
});
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function setup(t, options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'trading-task-composition-'));
  const store = new TradingStore(join(directory, 'tasks.sqlite'));
  const limits = resolveConfig().limits;
  const runtime = createTaskRuntime({ store, limits, now: () => now, ...options });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, limits, runtime };
}

test('real strategy repository keeps immutable versions, reads heads, and refuses stale updates', async (t) => {
  const { runtime, store } = setup(t);
  const preview = await runtime.tasks.design_strategy(
    { intent: 'Allocate', answers },
    allowed('portfolio'),
  );
  assert.equal(preview.data.strategy.persisted, false);
  assert.equal(store.list('taskStrategyVersion').length, 0);
  const first = await runtime.tasks.design_strategy(
    { intent: 'Allocate', answers, previewOnly: false },
    allowed('portfolio', 'researchWrite'),
  );
  const firstId = first.data.strategy.id;
  const headId = first.data.strategy.strategyId;
  assert.equal(firstId, `${headId}:v1`);
  const updated = await runtime.tasks.design_strategy(
    {
      intent: 'Increase budget',
      strategyId: headId,
      expectedVersion: 1,
      answers: { budget: 1200 },
      previewOnly: false,
    },
    allowed('portfolio', 'researchWrite'),
  );
  assert.equal(updated.data.strategy.id, `${headId}:v2`);
  assert.equal(store.require('taskStrategyVersion', firstId).fields.budget, 1000);
  assert.equal(store.require('taskStrategyHead', headId).versionId, `${headId}:v2`);
  const stale = await runtime.tasks.design_strategy(
    {
      intent: 'Stale edit',
      strategyId: firstId,
      expectedVersion: 1,
      answers: { budget: 3000 },
      previewOnly: false,
    },
    allowed('portfolio', 'researchWrite'),
  );
  assert.equal(stale.status, 'BLOCKED');
  assert.equal(store.list('taskStrategyVersion').length, 2);
});

test('real provider decimal history passes through task calculations without dropping the requested capital or dates', async (t) => {
  const urls = [];
  const providers = createProviders(
    {
      fmp: { apiKeyEnv: 'TEST_KEY' },
      limits: { minIntervalMs: 0, timeoutMs: 2000, maxBytes: 100000, maxItems: 5000, maxPages: 2 },
    },
    {
      env: { TEST_KEY: 'test-only-key' },
      fetchImpl: async (url) => {
        urls.push(url);
        return Response.json([
          { date: '2026-01-02', adjClose: 100 },
          { date: '2026-01-05', adjClose: 110 },
        ]);
      },
    },
  );
  const { runtime } = setup(t, { providers });
  const result = await runtime.tasks.backtest_strategy(
    {
      weights: { AAPL: 1 },
      capital: 2000,
      range: { from: '2026-01-02', to: '2026-01-05' },
      costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
      rebalance: 'NONE',
    },
    allowed('compute', 'market'),
  );
  assert.equal(result.data.executed, true);
  assert.ok(Math.abs(result.data.result.metrics.finalValue - 2200) < 1e-8);
  assert.equal(urls[0].searchParams.get('from'), '2026-01-02');
  assert.equal(urls[0].searchParams.get('to'), '2026-01-05');
  assert.equal(JSON.stringify(result).includes('test-only-key'), false);
});

test('document research uses the existing event parser and saves an explicit report without ledger mutation', async (t) => {
  const { runtime, store, limits } = setup(t);
  const file = importFile(
    store,
    {
      name: 'events.csv',
      content: 'event_id,currency,amount\nfill-1,USD,10.20\nfill-1,USD,10.20\nfill-2,USD,-2.10',
    },
    limits,
  );
  const result = await runtime.tasks.research_market(
    {
      question: 'Inspect event cash',
      fileIds: [file.id],
      inspectEventFiles: true,
      saveReport: { name: 'review.md', content: 'Explicit review' },
    },
    allowed('files', 'researchWrite'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.documents[0].eventInspection.totals.USD, '8.10');
  assert.equal(result.data.documents[0].eventInspection.duplicates, 1);
  assert.equal(result.data.documents[0].eventInspection.ledgerUpdated, false);
  assert.equal(store.list('file').length, 2);
});

test('task runtime audit records successful and denied tasks without storing arguments or report contents', async (t) => {
  const { runtime, store } = setup(t);
  await runtime.tasks.research_market(
    {
      question: 'private-question-value',
      saveReport: { name: 'private.md', content: 'private-report-value' },
    },
    allowed('files', 'researchWrite'),
  );
  await runtime.tasks.design_strategy({ intent: 'private-strategy-value', answers }, allowed());
  const events = store.events(20);
  assert.ok(events.some((row) => row.task === 'research_market' && row.status === 'COMPLETE'));
  assert.ok(
    events.some(
      (row) => row.task === 'design_strategy' && ['BLOCKED', 'DENIED'].includes(row.status),
    ),
  );
  assert.ok(events.some((row) => typeof row.inputHash === 'string' && row.inputHash.length === 64));
  assert.equal(JSON.stringify(events).includes('private-question-value'), false);
  assert.equal(JSON.stringify(events).includes('private-report-value'), false);
  assert.equal(JSON.stringify(events).includes('private-strategy-value'), false);
});

test('registered model task returns a structured denied result as a tool error and preserves original scopes', async (t) => {
  const { runtime } = setup(t);
  const scopes = ['compute'];
  const tool = runtime
    .modelTools({ allowedScopes: scopes })
    .find((row) => row.name === 'draft_order');
  scopes.push('trade');
  const result = await tool.execute('call-1', { intent: { symbol: 'AAPL' } });
  assert.equal(result.isError, true);
  assert.equal(result.details.status, 'BLOCKED');
  assert.ok(result.details.missing.some((row) => row.field === 'SCOPE_DENIED'));
});

test('invalidated runtime guard prevents persisting a strategy after reading its previous version', async (t) => {
  const { runtime, store } = setup(t);
  const first = await runtime.tasks.design_strategy(
    { intent: 'Allocate', answers, previewOnly: false },
    allowed('portfolio', 'researchWrite'),
  );
  let stale = false;
  const originalGet = store.get.bind(store);
  store.get = (kind, id) => {
    const row = originalGet(kind, id);
    if (kind === 'taskStrategyVersion') stale = true;
    return row;
  };
  const runGuard = () => {
    if (stale) throw Object.assign(new Error('stale run'), { code: 'STALE_RUN' });
  };
  const tool = runtime
    .modelTools({ allowedScopes: ['portfolio', 'researchWrite'], runGuard })
    .find((row) => row.name === 'design_strategy');
  const result = await tool.execute('call-1', {
    intent: 'Change',
    strategyId: first.data.strategy.strategyId,
    expectedVersion: 1,
    answers: { budget: 5000 },
    previewOnly: false,
  });
  assert.equal(result.isError, true);
  assert.equal(store.list('taskStrategyVersion').length, 1);
});

test('a late snapshot cannot persist after runtime invalidation without an AbortSignal', async (t) => {
  const started = deferred();
  const response = deferred();
  const providers = {
    request: async () => {
      started.resolve();
      return response.promise;
    },
  };
  const { runtime, store } = setup(t, { providers, accountIds: ['DU1'] });
  let stale = false;
  const runGuard = () => {
    if (stale) throw Object.assign(new Error('stale run'), { code: 'STALE_RUN' });
  };
  const tool = runtime
    .modelTools({ allowedScopes: ['broker', 'compute'], runGuard })
    .find((row) => row.name === 'assess_position');
  const pending = tool.execute('call-1', { symbol: 'AAPL', accountId: 'DU1' });
  await started.promise;
  stale = true;
  response.resolve(envelope({ accountId: 'DU1', positions: [], cash: [], executions: [] }));
  const result = await pending;
  assert.equal(result.isError, true);
  assert.equal(store.list('snapshot').length, 0);
});

test('real TradeFlow only previews through task ports and binds drafts to the originating chat', async (t) => {
  const { store, limits } = setup(t);
  const calls = [];
  const config = resolveConfig({
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
  });
  const gateway = {
    preview: async (fields) => {
      calls.push(['preview', fields.accountId]);
      return { amount: '100 USD' };
    },
    submit: async () => assert.fail('Model task must not submit'),
    search: async () => [],
  };
  const trades = new TradeFlow(store, config, { gateway, now: () => now });
  const runtime = createTaskRuntime({ store, trades, limits, now: () => now });
  const tool = runtime
    .modelTools({
      allowedScopes: ['trade'],
      binding: { chatId: 'chat-1', sourceMessage: 'Buy one share after my review' },
    })
    .find((row) => row.name === 'draft_order');
  const result = await tool.execute('call-1', { accountId: 'DU1', intent });
  assert.equal(result.details.data.draft.status, 'PREVIEWED');
  assert.deepEqual(calls, [['preview', 'DU1']]);
  const record = store.require('tradeIntent', result.details.data.draft.id);
  assert.equal(record.chatId, 'chat-1');
  assert.equal(record.sources[0].actor, 'model');
  assert.equal(record.approval, null);
  assert.equal(result.details.submitted, false);
  assert.equal(JSON.stringify(result).includes('tokenHash'), false);
});

test('late broker preview cannot replace a READY draft after the runtime guard becomes stale', async (t) => {
  const { store, limits } = setup(t);
  const started = deferred();
  const response = deferred();
  const config = resolveConfig({
    execution: {
      mode: 'IBKR_PAPER',
      ibkr: { baseUrl: 'http://127.0.0.1:59999/v1/api', environment: 'PAPER', accountIds: ['DU1'] },
    },
  });
  const trades = new TradeFlow(store, config, {
    gateway: {
      preview: async () => {
        started.resolve();
        return response.promise;
      },
    },
    now: () => now,
  });
  const runtime = createTaskRuntime({ store, trades, limits, now: () => now });
  let stale = false;
  const runGuard = () => {
    if (stale) throw Object.assign(new Error('stale run'), { code: 'STALE_RUN' });
  };
  const tool = runtime
    .modelTools({ allowedScopes: ['trade'], runGuard })
    .find((row) => row.name === 'draft_order');
  const pending = tool.execute('call-1', { accountId: 'DU1', intent });
  await started.promise;
  stale = true;
  response.resolve({ amount: '100 USD' });
  const result = await pending;
  assert.equal(result.isError, true);
  const draft = store.list('tradeIntent')[0];
  assert.equal(draft.status, 'READY');
  assert.equal(draft.preview, null);
});

test('research task preserves technicals, event rules, rebalance and prediction depth through fixed calculation inputs', async (t) => {
  const { runtime, store } = setup(t);
  const predictionMarket = {
    id: 'event-1',
    platform: 'kalshi',
    outcome: 'YES',
    eventKey: 'same-event',
    resolutionRules: 'One explicit rule',
    asOf: '2026-12-06T03:59:00.000Z',
    source: 'scenario',
    synthetic: true,
    priceUnit: 'USD_PER_CONTRACT',
    payoutPerContract: 1,
    orderbook: { bids: [{ price: 0.4, quantity: 10 }], asks: [{ price: 0.5, quantity: 10 }] },
    feePerContract: 0.01,
  };
  const result = await runtime.tasks.research_market(
    {
      question: 'Compare explicit scenarios',
      calculation: {
        technicals: {
          symbol: 'AAPL',
          asOf: '2026-12-06T04:00:00.000Z',
          priceBasis: 'ADJUSTED_TOTAL_RETURN',
          smaPeriods: [2],
          emaPeriods: [2],
          rsiPeriod: 2,
          macd: { fast: 1, slow: 2, signal: 1 },
          series: [
            { date: '2026-12-01', close: 100 },
            { date: '2026-12-02', close: 110 },
            { date: '2026-12-03', close: 120 },
          ],
        },
        events: {
          asOf: '2026-12-06T04:00:00.000Z',
          limit: 10,
          articles: [
            {
              id: 'n1',
              title: 'CPI inflation report',
              source: 'scenario',
              publishedAt: '2026-12-05T00:00:00.000Z',
            },
          ],
        },
        rebalance: {
          currency: 'USD',
          cash: '1000',
          positions: [{ symbol: 'AAPL', quantity: 0, price: '100' }],
          targetWeights: { AAPL: 1 },
          estimatedFeePerOrder: '1',
          minimumTradeValue: '0',
        },
        predictionComparison: {
          asOf: '2026-12-06T04:00:00.000Z',
          quantity: 2,
          maxAgeMs: 120000,
          markets: [predictionMarket],
        },
      },
    },
    allowed('compute'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.calculation.technicals.latest.sma2, 115);
  assert.equal(result.data.calculation.technicals.latest.rsi, 100);
  assert.equal(result.data.calculation.events.items[0].category, 'MACRO');
  assert.equal(result.data.calculation.events.items[0].classification.confirmed, false);
  assert.equal(result.data.calculation.rebalance.orders[0].quantity, 9);
  assert.equal(result.data.calculation.rebalance.projectedCash, '99.00');
  assert.equal(
    result.data.calculation.predictionComparison.rows[0].buy.costIncludingExplicitFees,
    1.02,
  );
  assert.equal(result.data.calculation.predictionComparison.arbitrageVerified, false);
  assert.ok(result.sources.every((row) => row.source === 'USER_SUPPLIED_SCENARIO'));
  assert.equal(store.list('tradeIntent').length, 0);
});

test('analyst research uses only explicit ticker and selected provider fields, without adding another model tool', async (t) => {
  const calls = [];
  const providers = {
    request: async (operation, args) => {
      calls.push({ operation, args });
      return envelope([{ symbol: args.symbol }]);
    },
  };
  const { runtime } = setup(t, { providers });
  const result = await runtime.tasks.research_market(
    {
      question: 'AAPL estimates',
      symbols: ['AAPL'],
      analysts: { kind: 'estimates', period: 'quarter' },
    },
    allowed('market'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.deepEqual(calls.find((row) => row.operation === 'market.analysts').args, {
    symbol: 'AAPL',
    kind: 'estimates',
    period: 'quarter',
  });
  assert.equal(result.data.securities[0].analysts.source, 'fixture');
  assert.equal(runtime.modelTools({ allowedScopes: ['market'] }).length, 10);
});

test('selected conversation account rejects cross-account task arguments before any snapshot, ledger or order call', async (t) => {
  const { runtime, store } = setup(t, {
    providers: { request: () => assert.fail('No cross-account read') },
  });
  const options = {
    allowedScopes: ['compute', 'trade', 'broker', 'ledger', 'portfolio', 'market'],
    binding: { selectedAccountId: 'DU1' },
  };
  const tools = runtime.modelTools(options);
  assert.equal(tools.length, 10);
  for (const [name, body] of [
    ['prepare_portfolio_brief', { accountIds: ['DU1', 'DU2'], includeWheel: true }],
    ['assess_position', { symbol: 'AAA', accountId: 'DU2' }],
    ['reconcile_account', { accountId: 'DU2' }],
    ['draft_order', { accountId: 'DU2', intent }],
  ]) {
    const result = await tools.find((tool) => tool.name === name).execute('t', body);
    assert.equal(result.details.status, 'BLOCKED', name);
    assert.equal(result.details.submitted, false);
    assert.deepEqual(result.details.effects, []);
    assert.ok(JSON.stringify(result.details.missing).includes('ACCOUNT_MISMATCH'));
    assert.ok(!JSON.stringify(result.details).includes('DU2'));
  }
  assert.equal(store.list('tradeIntent').length, 0);
});
