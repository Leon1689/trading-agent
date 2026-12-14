import test from 'node:test';
import assert from 'node:assert/strict';
import { query, ctx, sources, runTask, defaults, op, sample } from './taifex-fixture.js';
import {
  TaifexPageSchema,
  TaifexQuerySchema,
  matchesTaifex,
} from '../../contracts/src/taifex-options.ts';
import { ReadTransportRequestSchema } from '../../contracts/src/read-transport.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import { createTaifexOptions } from '../../infrastructure/src/taifex-options.ts';
const ids = (p) => p.rows.map((r) => r.strike);
const direct = async (set, query = {}) => (await set.get(query)).data;

test('TAIFEX full daily session preserves provenance, unknown Greeks and unmatched contracts without next-day inference', async () => {
  const s = sources();
  const t = await s.run(query({ size: 10 }), ctx);
  assert.equal(t.status, 'PARTIAL');
  assert(!t.submitted);
  assert.deepEqual(t.effects, []);
  assert.deepEqual(
    t.sources.map((x) => [x.source, x.asOf]),
    [
      ['taifex', '2024-05-08'],
      ['taifex', null],
    ],
  );
  const v = t.data.taifex;
  assert.deepEqual(
    [
      v.quoteRows,
      v.deltaRows,
      v.regularRows,
      v.metricRows,
      v.unmapped,
      v.unusedMetrics,
      v.missingDelta,
    ],
    [13, 12, 10, 10, 1, 1, 2],
  );
  assert.deepEqual(
    [v.query.product, v.underlying, v.multiplier, v.multiplierUnit, v.session],
    ['TXO', 'TAIEX', 50, 'TWD_PER_INDEX_POINT', 'REGULAR'],
  );
  assert.equal(v.quantityUnit, 'CONTRACTS');
  assert.equal(v.oiPrecision, 'REPORT_DAY_ONLY');
  assert.equal(v.deltaUnit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(v.quotePrecision, 'DAY');
  for (const k of ['iv', 'gamma', 'theta', 'vega', 'deltaAsOf']) assert.equal(v[k], null);
  const [a, b] = v.rows;
  assert.equal(a.id, 'TAIFEX:TXO:202405:100:CALL');
  assert.equal(a.delta, '0.0000');
  assert.equal(a.volume, '0');
  assert.equal(a.close, null);
  assert.equal(a.dte, 7);
  assert.equal(b.volume, null);
  assert.equal(b.delta, null);
  assert.equal(b.expiry, '2024-05-15');
  assert.equal(v.rows.at(-1).expiry, null);
  assert.deepEqual(
    v.terms.map((r) => [r.expiry, r.dte, r.count]),
    [
      ['2024-05-15', 7, 7],
      ['2024-06-19', 42, 2],
      [null, null, 1],
    ],
  );
  assert(t.missing.some((x) => x.reason === 'EFFECTIVE_TIME_UNCONFIRMED'));
  assert.doesNotMatch(JSON.stringify(t), /never-copy|123456"|202405:110:/);
  assert.deepEqual(
    s.calls.map((c) => c.url),
    [v.quoteUrl, v.deltaUrl],
  );
  assert(
    s.calls.every(
      ({ init }) =>
        init.method === 'GET' &&
        init.redirect === 'error' &&
        !init.body &&
        Object.keys(init.headers).join('') === 'accept',
    ),
  );
});
test('TAIFEX standard TSMC contracts exclude adjusted series and use shares per contract', async () => {
  const p = await direct(sources(), { product: 'CDO' });
  assert.deepEqual(
    [p.underlying, p.multiplier, p.multiplierUnit, p.matched],
    ['2330', 2000, 'SHARES_PER_CONTRACT', 1],
  );
  assert.deepEqual(ids(p), ['111']);
  assert.equal(p.rows[0].delta, '-0.4900');
  assert.equal(p.rows[0].id, 'TAIFEX:CDO:202406:111:PUT');
});
test('TAIFEX stable snapshot ranks exact OI and volume before limiting, with no second fetch', async () => {
  const s = sources();
  const first = await direct(s);
  const get = (opts) => direct(s, { snapshot: first.snapshot, ...opts });
  const orig = structuredClone(first.rows);
  first.rows.splice(0);
  assert.deepEqual((await get({})).rows, orig);
  assert.deepEqual(ids(await get({ sort: 'VOLUME', limit: 7 })), [
    '109',
    '108',
    '107',
    '106',
    '105',
  ]);
  assert.deepEqual(ids(await get({ sort: 'VOLUME', limit: 7, page: 2 })), ['104', '103']);
  assert.deepEqual(ids(await get({ sort: 'OI', minOI: '9007199254740993' })), ['102']);
  assert.deepEqual(ids(await get({ sort: 'OI', limit: 2 })), ['102', '103']);
  assert.deepEqual(ids(await get({ sort: 'STRIKE', page: 2 })), [
    '105',
    '106',
    '107',
    '108',
    '109',
  ]);
  assert.equal((await get({ minVolume: '0', size: 10 })).matched, 9);
  assert.equal(s.calls.length, 2);
});
test('TAIFEX term and exact spread filters retain inclusive bounds and exclude halted or one-sided books', async () => {
  const s = sources();
  const { snapshot } = await direct(s);
  const get = async (q) => ids(await direct(s, { snapshot, size: 10, ...q }));
  assert.deepEqual(
    await get({
      minDte: 7,
      maxDte: 7,
      expiryFrom: '2024-05-15',
      expiryThrough: '2024-05-15',
      side: 'PUT',
    }),
    ['101', '103', '105'],
  );
  assert.deepEqual(await get({ series: '202405W1' }), ['107']);
  assert.deepEqual(await get({ series: '202405W1', minDte: 0 }), []);
  assert.deepEqual(await get({ twoSided: true }), ['103', '104', '105', '108', '109', '107']);
  assert.deepEqual(await get({ maxSpread: '0.10000000' }), ['103', '104', '108', '109', '107']);
  assert.deepEqual(await get({ maxSpread: '0.09999999' }), ['104']);
  assert.deepEqual(
    await get({
      twoSided: true,
      maxSpread: '1',
      minVolume: '7',
      minOI: '8',
      minDte: 1,
      maxDte: 42,
    }),
    ['108', '109'],
  );
  assert.deepEqual(await get({ maxSpread: '0' }), []);
  assert.deepEqual(await get({ side: 'CALL', minDte: 42 }), ['108']);
});
test('TAIFEX rejects unconfigured, synthetic and cross-provider claims and keeps transport fixed', async () => {
  const s = sources(sample(), {});
  await assert.rejects(s.get(), { code: 'UNCONFIGURED' });
  assert.deepEqual(s.calls, []);
  const m = s.provider.capabilities().find((x) => x.operation === op);
  assert.deepEqual(
    [m.configured, m.provider, m.access, m.credentialsValidated],
    [false, 'taifex', 'READ_ONLY', false],
  );
  const fx = sources(sample(), { mode: 'synthetic', fixtures: { [op]: { origin: 'fake' } } });
  assert.equal((await fx.run(query(), ctx)).data.taifex, null);
  assert.equal(fx.calls.length, 0);
  const req = { source: 'taifex', path: '/DailyOptionsDelta', params: {}, headers: {} };
  assert(ReadTransportRequestSchema.safeParse(req).success);
  for (const x of [
    { params: { month: '202412' } },
    { headers: { Authorization: 'a' } },
    { path: '/users' },
    { path: '/DailyOptionsDelta?x=1' },
    { path: '/DailyOptionsDelta/other' },
  ])
    assert(!ReadTransportRequestSchema.safeParse({ ...req, ...x }).success);
  const p = await sources().get();
  assert(matchesProviderResponse(op, defaults, p));
  assert(!matchesTaifex({ ...defaults, product: 'CDO' }, p));
  for (const alt of [
    { source: 'alpaca' },
    { mode: 'synthetic' },
    { asOf: p.receivedAt },
    { complete: true },
    { receivedAt: '2001-01-01T00:00:00Z' },
  ]) {
    const v = { ...p, ...alt };
    assert(!matchesProviderResponse(op, defaults, v));
    const task = await runTask({ taifexOptions: async () => v })(query(), ctx);
    assert.equal(task.data.taifex, null);
    assert.deepEqual(task.sources, []);
  }
});
test('TAIFEX query is market-only and forbids account, file, URL or execution fields', async () => {
  const s = sources();
  for (const bad of [
    { product: 'CDA' },
    { size: 1 },
    { limit: 0 },
    { limit: 25001 },
    { page: 2 },
    { minDte: 2, maxDte: 1 },
    { maxDte: 731 },
    { minDte: -1 },
    { twoSided: 1 },
    { expiryFrom: '2024-02-30' },
    { series: '202413' },
    { minOI: '1e3' },
    { minVolume: '1.2' },
    { maxSpread: '0.000000001' },
    { limit: 1, page: 2, snapshot: 'a'.repeat(64) },
    { expiryFrom: '2025-01-01', expiryThrough: '2024-01-01' },
    { path: '/broker' },
    { accountId: 'other' },
    { submit: true },
  ])
    assert(!TaifexQuerySchema.safeParse({ ...defaults, ...bad }).success);
  for (const scopes of [[], ['broker'], ['compute']])
    assert.equal((await s.run(query(), { allowedScopes: scopes })).status, 'BLOCKED');
  for (const extra of [
    { symbols: ['ABC'] },
    { fileIds: ['abc'] },
    { inspectEventFiles: true },
    { daily: { kind: 'OVERVIEW', index: true } },
    { screen: { category: 'active' } },
  ])
    assert.equal((await s.run({ ...query(), ...extra }, ctx)).status, 'BLOCKED');
  assert.deepEqual(s.calls, []);
});
test('TAIFEX source rejects duplicate composite keys, crossed quotes, mixed days and unverified strikes before filtering', async () => {
  const s = sample();
  const clock = '2024-05-16T00:01:00Z';
  const read = (input) =>
    createTaifexOptions({
      get: async (_name, path) => (path.includes('Delta') ? input.metrics : input.quotes),
    });
  for (const mutate of [
    (a) => a.quotes.push({ ...a.quotes[0], StrikePrice: '100.00000000' }),
    (a) => a.metrics.push({ ...a.metrics[1], StrikePrice: '101.0' }),
    (a) => (a.quotes[1].Date = '20240509'),
    (a) => (a.quotes[0].Date = '20240231'),
    (a) => (a.quotes[5].OpenInterest = '-12'),
    (a) => (a.quotes[1].BestAsk = '1e2'),
    (a) => (a.quotes[9].BestBid = '1'),
    (a) => (a.quotes[0].CallPut = 'C'),
    (a) => (a.quotes[6].TradingSession = ''),
    (a) => (a.metrics[1].ContractSettlementDay = '20240514'),
    (a) => (a.metrics[3].ContractSettlementDay = '20240401'),
    (a) => (a.metrics[2].Delta = '-0.10'),
    (a) => (a.metrics[0].Delta = '1.00000001'),
    (a) => (a.metrics[0].StrikePrice = 100),
    (a) => (a.quotes[0].StrikePrice = '0'),
    (a) => a.quotes.forEach((q) => (q.Date = '20990101')),
    (a) => (a.metrics = []),
    (a) => (a.quotes = []),
    (a) => (a.quotes[0].Volume = '01'),
    (a) => (a.metrics[0].Contract = 'invalid'),
    (a) => (a.quotes[8].TradingSession = clock),
  ]) {
    const copy = structuredClone(s);
    mutate(copy);
    await assert.rejects(read(copy)({ ...defaults, limit: 1 }), { code: 'UPSTREAM_SCHEMA' });
  }
});
test('TAIFEX report wire rejects fabricated identity, provenance, dates, counts, ranking, units and filters', async () => {
  const p = await direct(sources());
  for (const mutate of [
    (v) => (v.query.product = 'CDO'),
    (v) => (v.multiplier = 2000),
    (v) => (v.multiplierUnit = 'SHARES_PER_CONTRACT'),
    (v) => (v.specs = 'https://invalid.example/'),
    (v) => (v.deltaUrl = 'https://example.invalid'),
    (v) => (v.oiPrecision = 'REALTIME'),
    (v) => (v.tradingDay = '2099-04-30'),
    (v) => (v.right = 'SUBSCRIBED'),
    (v) => (v.deltaAsOf = v.quoteReceivedAt),
    (v) => (v.deltaReceivedAt = '2001-03-15T00:00:00Z'),
    (v) => v.regularRows++,
    (v) => v.unusedMetrics++,
    (v) => v.missingDelta++,
    (v) => v.rows.reverse(),
    (v) => (v.terms[0].expiry = '2024-05-16'),
    (v) => v.terms.push(v.terms[0]),
    (v) => v.terms[0].dte++,
    (v) => (v.rows[0].id = 'TAIFEX:CDO:202405:100:CALL'),
    (v) => (v.rows[0].strike = '100.00'),
    (v) => (v.rows[0].delta = '-0.50'),
    (v) => (v.rows[1].delta = '0.99'),
    (v) => (v.rows[2].expiry = null),
    (v) => v.rows[3].dte++,
    (v) => (v.rows[0].strike = '1e4'),
    (v) => (v.rows[0].bid = '9'),
    (v) => (v.query.minOI = '5'),
    (v) => (v.query.minVolume = '1'),
    (v) => (v.query.maxSpread = '0.5'),
    (v) => (v.query.minDte = 8),
    (v) => (v.query.side = 'PUT'),
    (v) => (v.query.snapshot = '0'.repeat(64)),
    (v) => (v.query.limit = 1),
    (v) => (v.query.page = 2),
    (v) => (v.rows[0].approval = true),
    (v) => (v.rows[2].openInterest = 'invalid'),
    (v) => (v.rows[1].volume = {}),
    (v) => (v.rows[0].strike = 0),
  ]) {
    const v = structuredClone(p);
    mutate(v);
    assert(!TaifexPageSchema.safeParse(v).success, String(mutate));
  }
});
test('TAIFEX provider enforces Denied, RateLimited, too-large and cancelled reads without fallback', async () => {
  for (const [status, code] of [
    [401, 'AUTH_REQUIRED'],
    [403, 'ACCESS_DENIED'],
    [429, 'RATE_LIMITED'],
    [503, 'UPSTREAM_HTTP'],
  ]) {
    const s = sources(sample(), undefined, () => new Response('no', { status }));
    await assert.rejects(s.get(), { code });
    assert.equal(s.calls.length, 1);
  }
  const s = sources(sample(), { taifex: { enabled: true }, limits: { maxBytes: 256 } });
  await assert.rejects(s.get(), { code: 'RESPONSE_TOO_LARGE' });
  assert.equal(s.calls.length, 1);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(s.provider.request(op, defaults, { signal: aborted.signal }), {
    code: 'ABORTED',
  });
  assert.equal(s.calls.length, 1);
});
test('TAIFEX cached pages expire at fifteen minutes and cannot cross a product, failed refresh or restart', async (t) => {
  const source = sample();
  let calls = 0;
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2024-05-09T00:00:00Z') });
  const transport = {
    get: async (_source, path) => {
      calls++;
      return path.includes('Delta') ? source.metrics : source.quotes;
    },
  };
  const read = createTaifexOptions(transport);
  const r = await read(defaults);
  const q = { ...defaults, snapshot: r.data.snapshot };
  const stale = { code: 'SNAPSHOT_EXPIRED' };
  await assert.rejects(read({ ...q, product: 'CDO' }), stale);
  await assert.rejects(createTaifexOptions(transport)(q), stale);
  t.mock.timers.tick(899999);
  assert.deepEqual((await read(q)).data.rows, r.data.rows);
  t.mock.timers.tick(1);
  await assert.rejects(read(q), stale);
  assert.equal(calls, 2);
  const reload = await read(defaults);
  source.metrics[1].Delta = 'bad';
  await assert.rejects(read(defaults), { code: 'UPSTREAM_SCHEMA' });
  await assert.rejects(read({ ...q, snapshot: reload.data.snapshot }), stale);
  assert.equal(calls, 6);
});
test('TAIFEX overlapping refreshes cannot restore old pages or populate cache after cancellation', async () => {
  const source = sample();
  let count = 0;
  let resolve;
  const wait = new Promise((ok) => {
    resolve = ok;
  });
  const read = createTaifexOptions({
    get: async (_s, path) => {
      if (++count === 1) await wait;
      return path.includes('Delta') ? source.metrics : source.quotes;
    },
  });
  const old = read(defaults);
  const latest = await read({ ...defaults, product: 'CDO' });
  resolve();
  await assert.rejects(old, { code: 'ABORTED' });
  const q = { ...defaults, product: 'CDO', snapshot: latest.data.snapshot };
  assert.deepEqual((await read(q)).data.rows, latest.data.rows);
  const c = new AbortController();
  const cancelled = read(defaults, c.signal);
  c.abort();
  await assert.rejects(cancelled, { code: 'ABORTED' });
  await assert.rejects(read(q), { code: 'SNAPSHOT_EXPIRED' });
});
