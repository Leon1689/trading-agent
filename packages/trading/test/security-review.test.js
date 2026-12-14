import test from 'node:test';
import { createProviders } from '../providers.js';
import { createTaskProviderPorts } from '../../infrastructure/src/task-capability-adapters.ts';
import assert from 'node:assert/strict';
import { reviewSecurity } from '../../application/src/security-review.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';
import { SecurityReviewSchema } from '../../contracts/src/security-review.ts';
import { sample, query, read, request } from './security-review-fixture.js';
const get = (report, id) => report.periods[0].values.find((v) => v.id === id);
const issues = (report, kind) => report.sources.find((s) => s.kind === kind).issues;
function run(work) {
  const input = sample();
  work?.(input);
  return reviewSecurity(query(), input);
}
test('security detail connects eight independent sources, period evidence, historical indicators and three distinct event times', () => {
  const result = run();
  assert.equal(result.symbol, 'AAA');
  assert.equal(result.quote.price, '100.20');
  assert.equal(result.profile.name, 'Synthetic AAA');
  assert.equal(result.sources.length, 8);
  assert.equal(result.prices.observations, 40);
  assert.equal(result.prices.lastClose, 139);
  assert.equal(result.prices.sma5, 137);
  assert(result.prices.macdSignal > 0);
  assert(result.prices.rsi14 > 0);
  assert.equal(result.prices.peak, sample().history.data[19].date);
  assert.equal(result.prices.trough, sample().history.data[20].date);
  assert.equal(result.prices.maxDrawdown, 80 / 119 - 1);
  assert.equal(result.prices.worstDay, result.prices.trough);
  assert.equal(result.periods[0].currency, 'USD');
  assert.equal(result.periods[0].evidence[0].filedAtRaw, '2026-02-13');
  assert.equal(get(result, 'priceToEarningsRatio').value, '15.8700');
  assert.equal(result.periods[1].values.find((v) => v.id === 'currentRatio').status, 'MISSING');
  assert.notEqual(result.news[0].publishedAt, result.news[0].happenedAt);
  assert.notEqual(result.news[0].revisedAt, result.news[0].publishedAt);
  assert.equal(result.executionAllowed, false);
});
test('security detail computes risk on adjacent observed closes only and respects all warm-up windows', () => {
  const limited = (values) =>
    run((input) => {
      input.history.data = input.history.data
        .slice(0, values.length)
        .map((r, i) => ({ ...r, adjustedClose: values[i] }))
        .reverse();
    }).prices;
  const p = limited([100, 120, 90]);
  assert.equal(p.maxDrawdown, -0.25);
  assert(Math.abs(p.returnStdDev - Math.SQRT1_2 * 0.45) < 1e-10);
  for (const key of ['macd', 'macdSignal', 'sma5', 'sma20', 'rsi14', 'ema12'])
    assert.equal(p[key], null, key);
  assert.equal(limited([1, 2]).returnStdDev, null);
  assert.equal(limited([1]).maxDrawdown, null);
  assert.equal(limited([2, 3]).peak, null);
  for (const [n, key] of [
    [5, 'sma5'],
    [20, 'sma20'],
    [12, 'ema12'],
    [15, 'rsi14'],
    [26, 'macd'],
    [34, 'macdSignal'],
  ]) {
    assert.equal(limited(Array(n - 1).fill(2))[key], null);
    assert.notEqual(limited(Array(n).fill(2))[key], null);
  }
});
test('security detail quarantines duplicate sessions, wrong tickers, invalid dates, future instants, wrong basis and observations outside the requested range', () => {
  for (const [change, issue] of [
    [(r) => r.data.push(r.data[0]), 'DUPLICATE'],
    [(r) => (r.data[0].symbol = 'BBB'), 'WRONG_SYMBOL'],
    [(r) => (r.data[0].date = '2026-02-30'), 'INVALID'],
    [(r) => (r.receivedAt = '2026-12-12T14:00:00Z'), 'FUTURE'],
    [(r) => (r.data[0].adjustedClose = '0'), 'INVALID'],
    [(r) => (r.data[0].adjustedClose = '1e3'), 'INVALID'],
    [(r) => (r.data[0].date = '2026-08-01'), 'OUT_OF_RANGE'],
    [(r) => (r.priceBasis = 'raw'), 'UNKNOWN_BASIS'],
    [(r) => (r.data = []), 'EMPTY'],
  ]) {
    const result = run((input) => change(input.history));
    assert.equal(result.prices, null, issue);
    assert(issues(result, 'history').includes(issue), issue);
    assert.equal(result.periods.length, 2);
  }
  const partial = run((input) => (input.history.complete = false));
  assert(issues(partial, 'history').includes('INCOMPLETE'));
  assert(partial.prices);
});
test('security detail keeps missing identity and contradictory revisions separate from real zeros and loss-making financials', () => {
  const result = run((input) => {
    const s = input.statements;
    s.income.data[0].revenue = '9007199254740993.0001';
    s.income.data[0].netIncome = '-12.50';
    s.cashflow.data[0].freeCashFlow = 0;
    s.ratios.data.push({ ...s.ratios.data[0], priceToEarningsRatio: '18' });
    s.balance.data[0].reportedCurrency = 'EUR';
  });
  const usd = result.periods.find((g) => g.currency === 'USD' && g.date === '2025-12-31');
  assert.equal(result.periods.length, 3);
  const value = (id) => usd.values.find((v) => v.id === id);
  assert.equal(value('priceToEarningsRatio').status, 'CONFLICT');
  assert.equal(value('priceToEarningsRatio').value, null);
  assert.equal(value('revenue').value, '9007199254740993.0001');
  assert.equal(value('netIncome').value, '-12.50');
  assert.equal(value('freeCashFlow').value, '0');
  assert.equal(value('totalAssets').status, 'MISSING');
  const missing = run((input) => {
    delete input.statements.income.data[0].reportedCurrency;
    input.statements.ratios.data[0].period = 'Q3';
  });
  assert.equal(get(missing, 'revenue').status, 'MISSING');
  assert(issues(missing, 'ratios').includes('INVALID_PERIOD'));
});
test('security detail never borrows another security or treats a retrieval timestamp as a publication, filing or quote time', () => {
  const output = run((input) => {
    input.quote.asOf = null;
    input.news.data[0].publishedAt = null;
    input.news.data[0].url = 'javascript:alert(1)';
    input.statements.income.data[0].finalLink = 'https://user:password@example.com';
    input.statements.balance.data[0].symbol = 'BBB';
    input.profile.data[0].symbol = 'BBB';
  });
  assert.equal(output.quote.asOf, null);
  assert.equal(output.news[0].publishedAt, null);
  assert.equal(output.news[0].url, null);
  assert(issues(output, 'income').includes('UNSAFE_LINK'));
  assert.equal(output.profile, null);
  assert.equal(get(output, 'totalAssets').status, 'MISSING');
  assert(issues(output, 'balance').includes('WRONG_SYMBOL'));
  const foreign = reviewSecurity(query('BBB'), sample());
  assert.equal(foreign.prices, null);
  assert.equal(foreign.quote, null);
  assert.equal(foreign.news.length, 0);
  assert.equal(foreign.periods.length, 0);
  const disabled = reviewSecurity(query(), {});
  assert(disabled.sources.every((s) => s.issues.includes('NO_SOURCE')));
});
test('security review result contract rejects fabricated identity groups, inconsistent evidence, timers and execution grants', () => {
  for (const change of [
    (v) => (v.symbol = 'not valid'),
    (v) => (v.prices.observations = 2),
    (v) => (v.prices.trough = null),
    (v) => v.sources.reverse(),
    (v) => v.periods[0].values.reverse(),
    (v) => v.periods.push(v.periods[0]),
    (v) => (v.periods[0].evidence[0].rowIndex = 77),
    (v) => (v.news[0].url = 'file:///private'),
    (v) => (v.executionAllowed = true),
  ]) {
    const result = run();
    change(result);
    assert.equal(SecurityReviewSchema.safeParse(result).success, false);
  }
});
test('security review task requires independent market and compute scopes, validates its purpose before provider reads and never saves or trades', async () => {
  const calls = [];
  const market = Object.fromEntries(
    ['quote', 'profile', 'financials', 'history', 'news'].map((k) => [
      k,
      async (args) => {
        calls.push(k);
        return read(k, args);
      },
    ]),
  );
  const service = createTradingTasks({
    now: () => query().now,
    createId: () => 'fixture-241',
    market,
  });
  for (const allowedScopes of [['market'], ['compute'], []]) {
    const result = await service.research_market(request(), { allowedScopes });
    assert.notEqual(result.status, 'COMPLETE');
    assert.equal(result.data, null);
  }
  const ctx = { allowedScopes: ['market', 'compute'] };
  for (const input of [
    { symbols: [] },
    { symbols: ['AAA', 'BBB'] },
    { history: undefined },
    { financialStatements: undefined },
    { fileIds: ['other'] },
  ]) {
    const blocked = await service.research_market({ ...request(), ...input }, ctx);
    assert.equal(blocked.status, 'BLOCKED');
    assert.equal(blocked.data, null);
    assert.deepEqual(blocked.effects, []);
    assert.equal(blocked.submitted, false);
  }
  assert.equal(calls.length, 0);
  const result = await service.research_market(request(), ctx);
  assert.equal(result.data.securityReview.symbol, 'AAA');
  assert.equal(result.data.securityReview.prices.sma5, 137);
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  assert.deepEqual(calls, [
    'quote',
    'profile',
    'financials',
    'financials',
    'financials',
    'financials',
    'history',
    'news',
  ]);
});

test('security detail reads all eight stable adapter paths with synthetic GETs and retains incomplete upstream coverage', async () => {
  const source = sample();
  const rows = {
    quote: [
      { symbol: 'AAA', price: 100.2, currency: 'USD', timestamp: Math.floor(query().now / 1000) },
    ],
    profile: source.profile.data,
    'dividend-adjusted': source.history.data.map(({ adjustedClose, ...v }) => ({
      ...v,
      adjClose: adjustedClose,
    })),
    'income-statement': source.statements.income.data,
    'cash-flow-statement': source.statements.cashflow.data,
    'balance-sheet-statement': source.statements.balance.data,
    ratios: source.statements.ratios.data,
    stock: [{ symbol: 'AAA', title: 'A', publishedDate: '2026-11-01T12:30:00Z' }],
  };
  const calls = [];
  const provider = createProviders(
    { fmp: { apiKeyEnv: 'REVIEW_FIXTURE' }, limits: { minIntervalMs: 0, maxItems: 100 } },
    {
      env: { REVIEW_FIXTURE: 'offline-only' },
      fetchImpl: async (url, opt) => {
        assert.equal(opt.method, 'GET');
        const target = new URL(url);
        const name = target.pathname.split('/').at(-1);
        assert.equal(target.searchParams.get(name === 'stock' ? 'symbols' : 'symbol'), 'AAA');
        calls.push(name);
        return Response.json(rows[name]);
      },
    },
  );
  const service = createTradingTasks({
    now: () => Math.max(Date.now() + 1000, query().now + 1000),
    createId: () => 'security-details-stub',
    ...createTaskProviderPorts(provider),
  });
  const result = await service.research_market(request(), { allowedScopes: ['market', 'compute'] });
  assert.equal(calls.length, 8);
  assert.equal(result.status, 'PARTIAL');
  const r = result.data.securityReview;
  assert.equal(r.prices?.sma5, 137);
  assert.equal(get(r, 'priceToEarningsRatio').value, '15.8700');
  assert.equal(r.quote?.price, '100.2');
  assert.equal(r.profile?.name, 'Synthetic AAA');
  assert.equal(r.news[0]?.title, 'A');
  assert(r.sources.every((s) => s.provider === 'fmp' && s.issues.includes('INCOMPLETE')));
  assert.equal(r.prices.to, '2026-10-26');
  assert.equal(r.sources[2].asOf, null);
});
test('security detail refuses re-used row references, changed statement origins, synthetic price times and repeated event numbers', () => {
  for (const change of [
    (r) => (r.periods[0].evidence[0].source = 'other'),
    (r) => (r.periods[0].evidence[0].mode = 'other'),
    (r) => (r.periods[1].evidence[0].rowIndex = 0),
    (r) => (r.quote.asOf = '2026-11-01T09:30:00Z'),
    (r) => (r.news[0].rowIndex = 5),
    (r) => (r.news[0].revisedAt = '2026-10-01T08:30:00Z'),
    (r) => (r.sources[1].provider = null),
  ]) {
    const report = run();
    change(report);
    assert(!SecurityReviewSchema.safeParse(report).success);
  }
});
