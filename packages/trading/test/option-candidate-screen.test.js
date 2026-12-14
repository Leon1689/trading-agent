import test from 'node:test';
import assert from 'node:assert/strict';
import { screenOptionCandidates } from '../../application/src/option-candidate-screen.ts';
import {
  assessCandidateLiquidity,
  compareCandidateLiquidity,
  sameCandidateDecimal,
} from '../../domain/src/option-candidate-screen.ts';
import { OptionCandidateRulesSchema } from '../../contracts/src/option-candidate-screen.ts';
import { createTradingTasks } from '../../application/src/trading-tasks.ts';

const now = Date.parse('2026-12-11T15:00:00Z');
const query = { symbol: 'TEST', from: '2026-12-18', to: '2027-01-15', right: 'CALL', limit: 20 };
const rules = {
  maxPages: 3,
  maxResults: 10,
  maxQuoteAgeSeconds: 120,
  maxRelativeSpread: '0.1',
  minOpenInterest: '100',
  openInterestOnOrAfter: '2026-12-10',
};
const context = { allowedScopes: ['market', 'compute'] };
function candidate(strike = 100, patch = {}) {
  const contract = `TEST261218C${String(strike * 1000).padStart(8, '0')}`;
  return {
    contract,
    underlying: 'TEST',
    expiration: '2026-12-18',
    right: 'CALL',
    strike: String(strike),
    bid: '1.00',
    ask: '1.05',
    asOf: '2026-12-11T14:59:00Z',
    supplierMetrics: {
      source: 'alpaca',
      feed: 'opra',
      receivedAt: '2026-12-11T14:59:01Z',
      quoteAsOf: '2026-12-11T14:59:00Z',
      openInterest: {
        value: '200',
        dataDate: '2026-12-10',
        receivedAt: '2026-12-11T14:59:01Z',
        unit: 'CONTRACTS',
        source: 'alpaca_contract_metadata',
        reason: null,
      },
    },
    ...patch,
  };
}
const page = (data, nextCursor = null, patch = {}) => ({
  source: 'alpaca',
  mode: 'live',
  asOf: '2026-12-11T14:59:00Z',
  receivedAt: '2026-12-11T14:59:01Z',
  data,
  nextCursor,
  complete: nextCursor === null,
  ...patch,
});
async function run(pages, { input = query, criteria = rules, ctx = context } = {}) {
  const calls = [];
  const result = await screenOptionCandidates(input, criteria, ctx, {
    now: () => now,
    read: async (q) => {
      calls.push(q);
      const value = pages[calls.length - 1];
      if (value instanceof Error) throw value;
      return structuredClone(value);
    },
  });
  return { ...result, calls };
}
test('liquidity threshold and ranking use exact decimal ratios and big integer OI', () => {
  const q = { contract: 'a', bid: '1', ask: '3', openInterest: '900719925474099301' };
  assert.deepEqual(
    assessCandidateLiquidity(q, { maxRelativeSpread: '1', minOpenInterest: '900719925474099301' }),
    { reasons: [], relativeSpread: 1 },
  );
  assert.deepEqual(
    assessCandidateLiquidity(
      { ...q, ask: '3.000000000000000001' },
      { maxRelativeSpread: '1', minOpenInterest: '0' },
    ).reasons,
    ['SPREAD_TOO_WIDE'],
  );
  assert.ok(compareCandidateLiquidity(q, { ...q, contract: 'b', ask: '3.000000000000000001' }) < 0);
  assert.ok(compareCandidateLiquidity(q, { ...q, openInterest: '900719925474099300' }) < 0);
  assert.equal(sameCandidateDecimal('100.000000000000000001', '100'), false);
  assert.equal(sameCandidateDecimal('1e2', '100'), true);
  for (const bid of ['0', '-1', '1e-999', null])
    assert.ok(
      assessCandidateLiquidity({ ...q, bid }, { maxRelativeSpread: '1', minOpenInterest: '0' })
        .reasons.length > 0,
    );
  assert.ok(
    Number.isFinite(
      assessCandidateLiquidity(
        {
          ...q,
          bid: '1e-100',
          ask: '999999999999999999999999999999999999999999999999999999999999999999999999e100',
        },
        { maxRelativeSpread: '2', minOpenInterest: '0' },
      ).relativeSpread,
    ),
  );
});
test('bounded pages are explicitly traversed, deduplicated and ranked without mutating source evidence', async () => {
  const a = candidate();
  const b = candidate(105, { bid: '2', ask: '2.01' });
  const pages = [page([a], 'next'), page([a, b])];
  const original = structuredClone(pages);
  const result = await run(pages, { criteria: { ...rules, maxResults: 1 } });
  assert.deepEqual(
    result.calls.map((x) => x.cursor),
    [undefined, 'next'],
  );
  assert.deepEqual(pages, original);
  const s = result.screening;
  assert.equal(s.pagesRead, 2);
  assert.equal(s.rowsRead, 3);
  assert.equal(s.duplicatesCollapsed, 1);
  assert.equal(s.eligibleCount, 2);
  assert.equal(s.ranked.length, 1);
  assert.equal(s.ranked[0].contract, b.contract);
  assert.equal(s.ranked[0].quoteAgeSeconds, 60);
  assert.equal(s.sourceExhausted, true);
  assert.equal(s.startedFromCursor, false);
  assert.equal(s.orderSubmitted, false);
  assert.deepEqual(result.firstPage, pages[0]);
});
test('missing, future or stale evidence, OCC identity and unsupported liquidity never become ranked candidates', async () => {
  const cases = [
    [
      (r) => ({ ...r, contract: r.contract.replace('TEST', 'OTHER') }),
      'CONTRACT_IDENTITY_MISMATCH',
    ],
    [(r) => ({ ...r, strike: '100.000000000000000001' }), 'CONTRACT_IDENTITY_MISMATCH'],
    [(r) => ({ ...r, expiration: '2027-02-19' }), 'OUTSIDE_REQUESTED_CONTRACT_RANGE'],
    [(r) => ({ ...r, asOf: null }), 'QUOTE_TIME_MISSING_OR_CONFLICT'],
    [
      (r) => ({
        ...r,
        asOf: '2026-12-11T15:01:00Z',
        supplierMetrics: { ...r.supplierMetrics, quoteAsOf: '2026-12-11T15:01:00Z' },
      }),
      'QUOTE_TIME_IN_FUTURE',
    ],
    [
      (r) => ({
        ...r,
        asOf: '2026-12-11T14:00:00Z',
        supplierMetrics: { ...r.supplierMetrics, quoteAsOf: '2026-12-11T14:00:00Z' },
      }),
      'QUOTE_TOO_OLD',
    ],
    [
      (r) => ({
        ...r,
        supplierMetrics: {
          ...r.supplierMetrics,
          openInterest: { ...r.supplierMetrics.openInterest, dataDate: null },
        },
      }),
      'OPEN_INTEREST_DATE_MISSING',
    ],
    [
      (r) => ({
        ...r,
        supplierMetrics: {
          ...r.supplierMetrics,
          openInterest: { ...r.supplierMetrics.openInterest, dataDate: '2026-12-09' },
        },
      }),
      'OPEN_INTEREST_DATE_OUTSIDE_RANGE',
    ],
    [
      (r) => ({
        ...r,
        supplierMetrics: {
          ...r.supplierMetrics,
          openInterest: { ...r.supplierMetrics.openInterest, value: '99' },
        },
      }),
      'OPEN_INTEREST_TOO_LOW',
    ],
    [(r) => ({ ...r, bid: '2', ask: '1' }), 'QUOTE_INVALID_OR_PRECISION_UNSUPPORTED'],
    [(r) => ({ ...r, ask: null }), 'QUOTE_MISSING'],
    [
      (r) => ({ ...r, supplierMetrics: { ...r.supplierMetrics, feed: 'indicative' } }),
      'FEED_MODE_MISMATCH',
    ],
  ];
  for (const [change, reason] of cases) {
    const result = await run([page([change(candidate())])]);
    assert.equal(result.screening.ranked.length, 0, reason);
    assert.ok(
      result.screening.excluded[0].reasons.includes(reason),
      JSON.stringify(result.screening.excluded),
    );
  }
  const invalid = await run([page([{ contract: 'TEST-broken' }])]);
  assert.equal(invalid.screening.excluded[0].contract, 'TEST-broken');
  assert.equal(invalid.screening.excluded[0].disposition, 'REVIEW');
});
test('conflicting cross-page duplicates exclude the contract; mixed feeds cannot share ranking', async () => {
  const a = candidate();
  const result = await run([page([a], 'two'), page([{ ...a, bid: '1.01' }])]);
  assert.equal(result.screening.ranked.length, 0);
  assert.deepEqual(result.screening.excluded[0].reasons, ['DUPLICATE_CONFLICT']);
  const mixed = await run([
    page([a, candidate(105, { supplierMetrics: { ...a.supplierMetrics, feed: 'indicative' } })]),
  ]);
  assert.equal(mixed.screening.ranked.length, 0);
  assert.ok(mixed.screening.excluded.every((x) => x.reasons.includes('FEED_CONFLICT')));
});
test('pagination limits, cycles, missing cursors and failed pages retain honest partial coverage', async () => {
  const a = candidate();
  const limited = await run([page([a], 'two')], { criteria: { ...rules, maxPages: 1 } });
  assert.equal(limited.screening.stopReason, 'PAGE_LIMIT');
  assert.equal(limited.screening.sourceExhausted, false);
  assert.equal(limited.screening.nextCursor, 'two');
  const cycle = await run([page([a], 'two'), page([a], 'two')]);
  assert.equal(cycle.calls.length, 2);
  assert.equal(cycle.screening.stopReason, 'REPEATED_CURSOR');
  const missing = await run([page([a], null, { complete: false })]);
  assert.equal(missing.screening.stopReason, 'INCOMPLETE_WITHOUT_CURSOR');
  const failed = await run([page([a], 'two'), new Error('private source error')]);
  assert.equal(failed.screening.stopReason, 'PAGE_FAILED');
  assert.equal(failed.screening.pagesRead, 1);
  assert.equal(failed.screening.ranked.length, 1);
  assert.ok(!JSON.stringify(failed.screening).includes('private source error'));
  const other = await run([page([a], 'two'), page([a], null, { source: 'other' })]);
  assert.equal(other.screening.stopReason, 'PAGE_FAILED');
  const resumed = await run([page([a])], { input: { ...query, cursor: 'two' } });
  assert.equal(resumed.screening.startedFromCursor, true);
  await assert.rejects(run([page([a, a])], { input: { ...query, limit: 1 } }), {
    code: 'OPTION_SCREEN_SOURCE',
  });
});
test('invalid user criteria and cancelled/revoked scopes cannot start or complete a screen', async () => {
  for (const patch of [
    { maxPages: 0 },
    { maxPages: 6 },
    { maxResults: 0 },
    { maxRelativeSpread: '2.0001' },
    { maxRelativeSpread: '-1' },
    { minOpenInterest: '0.1' },
    { minOpenInterest: '01' },
    { maxQuoteAgeSeconds: 0 },
    { extra: true },
  ])
    assert.equal(OptionCandidateRulesSchema.safeParse({ ...rules, ...patch }).success, false);
  await assert.rejects(
    run([page([candidate()])], { criteria: { ...rules, openInterestOnOrAfter: '2026-12-12' } }),
    { code: 'OPTION_SCREEN_DATE' },
  );
  for (const allowedScopes of [[], ['market'], ['compute']])
    await assert.rejects(run([], { ctx: { allowedScopes } }), { code: 'SCOPE_DENIED' });
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    screenOptionCandidates(
      query,
      rules,
      { ...context, signal: controller.signal },
      {
        now: () => now,
        read: async () => {
          calls++;
          controller.abort();
          return page([candidate()], 'two');
        },
      },
    ),
  );
  assert.equal(calls, 1);
  await assert.rejects(
    screenOptionCandidates(
      query,
      rules,
      {
        ...context,
        assertCurrent: () => {
          throw new Error('revoked');
        },
      },
      {
        now: () => now,
        read: async () => {
          throw new Error('must not read');
        },
      },
    ),
    /revoked/,
  );
});
test('research task composes explicit source screening with permissions and does not call other providers', async () => {
  let calls = 0;
  const tasks = createTradingTasks({
    now: () => now,
    createId: () => 'screen-task',
    market: {
      options: async () => {
        calls++;
        return page([candidate()]);
      },
    },
  });
  const result = await tasks.research_market(
    { question: '筛选本次期权来源页', options: query, optionScreening: rules },
    context,
  );
  assert.equal(calls, 1);
  assert.equal(result.data.optionScreening.ranked.length, 1);
  assert.equal(result.data.optionScreening.orderSubmitted, false);
  assert.equal(result.data.optionChain.data[0].contract, candidate().contract);
  const denied = await tasks.research_market(
    { question: 'screen', options: query, optionScreening: rules },
    { allowedScopes: ['market'] },
  );
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
  assert.equal(calls, 1);
  const absent = await tasks.research_market(
    { question: 'screen', optionScreening: rules },
    context,
  );
  assert.equal(absent.status, 'BLOCKED');
  assert.equal(absent.missing[0].field, 'OPTION_SCREEN_QUERY_REQUIRED');
});

test('an unreadable duplicate or inconsistent supplier Greeks invalidate the previously seen contract', async () => {
  const a = candidate();
  const m = {
    ...a.supplierMetrics,
    schemaVersion: 1,
    derivation: 'SUPPLIER_REPORTED',
    tradeAsOf: null,
    ivAsOf: null,
    greeksAsOf: null,
    greekUnits: 'PROVIDER_NATIVE_UNVERIFIED',
    ivUnit: 'PROVIDER_NATIVE_UNVERIFIED',
    impliedVolatility: '0.333',
    greeks: { delta: '0.50', gamma: '0', theta: null, vega: null, rho: null },
  };
  a.supplierMetrics = m;
  for (const delta of ['0.55', 'NaN']) {
    const b = structuredClone(a);
    b.supplierMetrics.greeks.delta = delta;
    for (const [first, second] of [
      [a, b],
      [b, a],
    ]) {
      const { screening } = await run([page([first], 'next'), page([second])]);
      assert.equal(screening.ranked.length, 0);
      assert.equal(screening.duplicatesCollapsed, 0);
      assert(
        screening.excluded.some(
          (r) => r.contract === a.contract && r.reasons.includes('DUPLICATE_CONFLICT'),
        ),
      );
    }
  }
  const { screening } = await run([page([a], 'next'), page([a])]);
  assert.equal(screening.duplicatesCollapsed, 1);
  assert.equal(screening.ranked[0].sourcePage, 1);
  assert.deepEqual(screening.ranked[0].supplierMetrics, m);
});
