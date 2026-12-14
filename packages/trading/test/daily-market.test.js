import test from 'node:test';
import assert from 'node:assert/strict';
import { board, overview, query, ctx, runTask, sources, sample } from './daily-market-fixture.js';
import {
  DailyReportSchema,
  DailyQuerySchema,
  BoardReadSchema,
  matchesDailyResponse,
} from '../../contracts/src/daily-market.ts';
import {
  taiwanDay,
  localDay,
  curveUrl,
  fixedCurveRequest,
  curvePath,
  curveParams,
  dailyPaths,
  twseRoot,
} from '../../contracts/src/daily-sources.ts';
import { rankListed } from '../../domain/src/stock-rank.ts';
import { parseCurve } from '../../infrastructure/src/treasury-curve.ts';
import { createDailyStocks } from '../../infrastructure/src/daily-market.ts';
const read = (s, q = board()) => s.run(query(q), ctx);
const result = async (s, q) => (await read(s, q)).data.daily;
const list = (r) => r.stocks.rows.map((x) => x.code);
test('stock board matches listing dates to one Taiwan session, excludes unknown products and keeps the master private', async () => {
  const s = sources();
  const task = await read(s);
  assert.equal(task.status, 'COMPLETE');
  const p = task.data.daily.stocks;
  assert.equal(p.day, '2024-05-08');
  assert.equal(p.rosterDay, '2024-05-09');
  assert.deepEqual(
    [
      p.rosterSize,
      p.stockFileSize,
      p.memberCount,
      p.unmatched,
      p.excludedProducts,
      p.notYetListed,
      p.filtered,
    ],
    [13, 14, 9, 1, 3, 1, 9],
  );
  assert.equal(p.unit, 'TWD');
  assert.deepEqual(list(task.data.daily), ['1103', '1101', '1102', '1104', '1105']);
  assert.deepEqual(
    s.calls.map((c) => c.url),
    [twseRoot + dailyPaths.companies, twseRoot + dailyPaths.stocks],
  );
  assert(
    s.calls.every((c) => c.init.method === 'GET' && c.init.redirect === 'error' && !c.init.body),
  );
  assert.doesNotMatch(JSON.stringify(task), /never-copy|電子郵件|3456 · |Example-DR/);
  assert.deepEqual(
    task.sources.map((r) => [r.source, r.asOf]),
    [
      ['twse', p.day],
      ['twse', p.rosterDay],
    ],
  );
});
test('one immutable daily snapshot supports seven precise orders, code ties, filters and stable rank across pages', async () => {
  const s = sources();
  const initial = await result(s);
  const { snapshot } = initial.stocks;
  const get = (q) => result(s, board({ snapshot, ...q }));
  assert.deepEqual(list(await get({ page: 2 })), ['1122', '1123', '1200', '1201']);
  assert.equal((await get({ page: 2 })).stocks.rows[0].rank, 6);
  for (const [order, codes] of Object.entries({
    SHARES: ['1101', '1201', '1200'],
    AMOUNT: ['1102', '1101', '1201'],
    GAIN: ['1200', '1102', '1101'],
    LOSS: ['1103', '1123', '1104'],
    GAIN_PCT: ['1200', '1102', '1101'],
    LOSS_PCT: ['1103', '1123', '1201'],
  })) {
    const r = await get({ order });
    assert.deepEqual(list(r).slice(0, 3), codes, order);
  }
  assert.deepEqual(
    list(
      await get({
        industry: '01',
        search: 'eNtRY 110',
        minTrades: '239',
        minShares: '201',
        minAmount: '9007199254740993',
      }),
    ),
    ['1102'],
  );
  const empty = await read(s, board({ snapshot, minTrades: '261' }));
  assert.equal(empty.status, 'PARTIAL');
  assert.equal(empty.data.daily.stocks.filtered, 0);
  assert.equal(s.calls.length, 2);
});
test('stock deltas sort as fractions before rounding and skip nonpositive reference prices without float coercion', () => {
  const row = (code, close, change) => ({
    code,
    name: 'Test',
    close,
    change,
    industry: '10',
    trades: '1',
    shares: '1',
    amount: '1',
  });
  const values = [
    row('1100', '1000', '1.00000000'),
    row('1102', '1000', '1.00000001'),
    row('1101', '1000', '1.00000000'),
    row('1103', '1', '1.00'),
    row('1104', null, '1.20'),
    row('1105', '2000001', '1'),
    row('1106', '1999999', '-1'),
    row('1107', '100000000', '-0.000001'),
  ];
  const gain = rankListed(values, board({ order: 'GAIN_PCT' }));
  assert.deepEqual(
    gain.rows.map((r) => [r.code, r.estimatedChangePercent]),
    [
      ['1102', '0.1001'],
      ['1100', '0.1001'],
      ['1101', '0.1001'],
      ['1105', '0.0001'],
    ],
  );
  const loss = rankListed(values, board({ order: 'LOSS_PCT' }));
  assert.deepEqual(
    loss.rows.map((r) => r.estimatedChangePercent),
    ['-0.0001', '0.0000'],
  );
});
test('report validation rejects fabricated moves, incompatible order, page count, source records and snapshot ids', async () => {
  const r = await result(sources());
  assert(DailyReportSchema.safeParse(r).success);
  for (const touch of [
    (p) => (p.rows[0].rank = 5),
    (p) => (p.rows[0].estimatedChangePercent = '-11.4999'),
    (p) => (p.rows[0].estimatedChangePercent = null),
    (p) => (p.rows[0].estimatedChangePercent = '-011.5000'),
    (p) => (p.rows[1].trades = '999'),
    (p) => (p.rows[1].code = '1103'),
    (p) => (p.rows[1].shares = '9e12'),
    (p) => (p.rows[0].change = 'invalid'),
    (p) => p.memberCount++,
    (p) => (p.filtered = 3),
    (p) => (p.stocksUrl = 'https://other.invalid/'),
    (p) => (p.day = '2099-10-13'),
    (p) => (p.rows[1].name = 'ABC-DR'),
    (p) => (p.rows[0].industry = '91'),
    (p) => (p.rows[2].trades = '0'),
  ]) {
    const v = structuredClone(r);
    touch(v.stocks);
    assert(!DailyReportSchema.safeParse(v).success, String(touch));
  }
  for (const q of [
    { snapshot: 'f'.repeat(64) },
    { search: 'absent' },
    { industry: '99' },
    { minShares: '9007199254740999' },
    { order: 'AMOUNT' },
  ])
    assert(!DailyReportSchema.safeParse({ ...r, query: board(q) }).success);
});
test('missing closes, zero shares and partial turnover are reported, never filled from other fields', async () => {
  const sample0 = sample();
  sample0.tape[0].ClosingPrice = '0.00';
  sample0.tape[1].TradeVolume = '0';
  sample0.tape[2].TradeValue = '';
  sample0.tape[3].Change = '';
  const s = sources(sample0);
  const v = await read(s);
  assert.equal(v.status, 'PARTIAL');
  const p = v.data.daily.stocks;
  assert.deepEqual([p.missingClose, p.notTraded, p.filtered], [1, 1, 8]);
  assert.equal(p.rows.find((x) => x.code === '1101').estimatedChangePercent, null);
  assert.equal(p.rows.find((x) => x.code === '1103').amount, null);
  for (const [order, id] of [
    ['GAIN_PCT', '1101'],
    ['LOSS', '1104'],
    ['AMOUNT', '1103'],
    ['SHARES', '1102'],
  ]) {
    const value = await result(s, board({ order, snapshot: p.snapshot, size: 20 }));
    assert(!list(value).includes(id));
  }
});
test('duplicate or mixed sessions, malformed source fields, future dates and overflows isolate the board', async () => {
  for (const change of [
    (s) => s.companies.push(s.companies[0]),
    (s) => s.tape.push(s.tape[0]),
    (s) => (s.tape[0].Date = '1130507'),
    (s) => (s.companies[1].出表日期 = '1130508'),
    (s) => s.tape.forEach((v) => (v.Date = '1881201')),
    (s) => (s.companies[0].上市日期 = '20230229'),
    (s) => (s.tape[0].Change = '+0.5'),
    (s) => (s.tape[1].TradeValue = '1'.repeat(29)),
    (s) => (s.tape[0].ClosingPrice = '=1+4'),
    (s) => (s.tape[2].TradeVolume = '2,600'),
    (s) => (s.tape = []),
  ]) {
    const v = sample();
    change(v);
    const t = await read(sources(v));
    assert.equal(t.status, 'PARTIAL', String(change));
    assert.equal(t.data.daily.stocks, null);
  }
});
test('refresh expires old pages and restarts do not refetch on a snapshot miss', async () => {
  const inputs = sample();
  const s = sources(inputs);
  const a = await result(s);
  const id = a.stocks.snapshot;
  inputs.tape[0].Transaction = '1000';
  const b = await result(s);
  assert.notEqual(b.stocks.snapshot, id);
  assert.equal(list(b)[0], '1101');
  const q = board({ page: 2, snapshot: id });
  const restarted = sources();
  for (const service of [s, restarted]) {
    const t = await read(service, q);
    assert.equal(t.status, 'PARTIAL');
    assert.equal(t.data.daily.stocks, null);
    assert(t.missing.some((v) => v.reason === 'REFRESH_SNAPSHOT'));
  }
  assert.equal(s.calls.length, 4);
  assert.equal(restarted.calls.length, 0);
});
test('concurrent refresh, cancellation and mutation cannot overwrite the newest completed page', async () => {
  const first = sample();
  const second = sample();
  second.tape[0].Change = '2.5';
  let next = 0;
  const gate = Promise.withResolvers();
  const get = async () => {
    next++;
    if (next === 1) return gate.promise;
    if (next === 2) return second.companies;
    return next === 3 ? second.tape : first.tape;
  };
  const run = createDailyStocks({ get });
  const slow = run({});
  const newest = await run({});
  gate.resolve(first.companies);
  const older = await slow;
  const id = newest.data.snapshot;
  newest.data.rows[0].change = '0';
  assert.equal((await run({ snapshot: id })).data.rows[0].change, '2.5');
  await assert.rejects(run({ snapshot: older.data.snapshot }));
  const cancelled = createDailyStocks({
    get: async (_, p) => (p === dailyPaths.companies ? second.companies : second.tape),
  });
  await assert.rejects(cancelled({}, AbortSignal.abort()), (e) => e.code === 'ABORTED');
  assert.equal(next, 4);
});
test('daily overview preserves index units and par yields from distinct years, zones and official paths', async () => {
  const s = sources();
  const t = await read(s, overview());
  assert.equal(t.status, 'COMPLETE');
  const v = t.data.daily;
  assert.deepEqual(
    [v.index.data.day, v.index.data.points, v.index.data.change, v.index.data.unit],
    ['2024-05-08', '19000.10', '-345.02', 'POINTS'],
  );
  assert.deepEqual(v.rates.data.observation, {
    day: '2024-05-08',
    values: { '3 Mo': '5.22', '2 Yr': '4.4', '5 Yr': '4.5', '10 Yr': '4.6', '30 Yr': '4.7' },
  });
  assert.equal(v.rates.data.unit, 'PERCENT_PER_ANNUM');
  assert.deepEqual(
    s.calls.map((v) => v.url),
    [twseRoot + dailyPaths.index, curveUrl(2024)],
  );
  for (const p of [v.index, v.rates]) {
    assert.equal(p.asOf, null);
    assert.equal(p.mode, 'delay_unverified');
  }
  assert(matchesDailyResponse('market.twseIndex', {}, v.index));
  assert(matchesDailyResponse('market.parCurve', { year: 2024 }, v.rates));
  assert(!matchesDailyResponse('market.parCurve', { year: 2025 }, v.rates));
  assert(!DailyReportSchema.safeParse({ ...v, query: overview(2023) }).success);
  assert(!DailyReportSchema.safeParse({ ...v, query: { ...overview(), index: false } }).success);
});
test('Treasury series accepts missing tenors as null and negative published values, rejects duplicate or malformed observations', async () => {
  const v = sample();
  v.csv = v.csv.replace('5.22,4.4,4.5', '-0.02,N/A,');
  const t = await read(sources(v), overview());
  assert.equal(t.status, 'PARTIAL');
  const obs = t.data.daily.rates;
  assert.equal(obs.complete, false);
  assert.equal(obs.data.observation.values['3 Mo'], '-0.02');
  assert.equal(obs.data.observation.values['2 Yr'], null);
  assert.equal(obs.data.observation.values['5 Yr'], null);
  const csv = sample().csv;
  for (const [a, b] of [
    ['05/08', '05/07'],
    ['05/08', '02/30'],
    ['05/08/2024', '05/08/2025'],
    ['10 Yr', '3 Mo'],
    ['Date', '<html>'],
    ['5.22', '=8+2'],
    ['4.6,4.7', '4.7'],
    ['4.6', '5e1'],
    ['4.51', '0.123456789'],
    ['5.22,4.4,4.5,4.6,4.7', ',,,,'],
  ]) {
    assert.throws(() => parseCurve(Buffer.from(csv.replace(a, b)), 2024));
  }
  assert.throws(() => parseCurve(new Uint8Array(256 * 1024 + 1), 2024));
  assert.throws(() => parseCurve(new Uint8Array([255]), 2024));
});
test('dates use civil calendars at the named exchange and rate source even when UTC differs', () => {
  assert.equal(taiwanDay('1130229'), '2024-02-29');
  for (const s of ['1120229', '1131131', '113012', '20240508']) assert.equal(taiwanDay(s), null);
  const at = '2024-05-08T17:00:01Z';
  assert.equal(localDay(at, 'Asia/Taipei'), '2024-05-09');
  assert.equal(localDay(at, 'America/New_York'), '2024-05-08');
  assert.equal(localDay('bad-date', 'Asia/Taipei'), '');
  const path = curvePath(2024);
  const params = curveParams(2024);
  assert(fixedCurveRequest(path, params));
  for (const p of [
    { ...params, host: 'proxy' },
    { ...params, type: 'weekly' },
    curveParams(2025),
    { ...params, page: '1' },
  ])
    assert(!fixedCurveRequest(path, p));
  assert(!fixedCurveRequest(path + '/../', params));
});
test('each disabled, empty or malformed daily feed leaves the other side available', async () => {
  const v = sample();
  v.series.push(v.series[0]);
  for (const invalid of [
    v,
    { ...sample(), series: [] },
    { ...sample(), series: [{ ...v.series[0], Date: '1880123' }] },
  ]) {
    const report = await result(sources(invalid), overview());
    assert.equal(report.index, null);
    assert(report.rates);
  }
  const s = sources(sample(), { twse: { enabled: true } });
  const o = await result(s, overview());
  assert(o.index);
  assert.equal(o.rates, null);
  assert.equal(s.calls.length, 1);
  const future = await result(sources(), overview(2098));
  assert(future.index);
  assert.equal(future.rates, null);
  const disabled = sources(sample(), {});
  assert.equal((await result(disabled)).stocks, null);
  assert.deepEqual(disabled.calls, []);
});
test('unverified, synthetic or mismatched market port data cannot supply an apparently current overview or stock page', async () => {
  const s = sources();
  const b = await s.provider.request('market.twseStocks', {});
  assert(BoardReadSchema.safeParse(b).success);
  assert(matchesDailyResponse('market.twseStocks', { snapshot: b.data.snapshot }, b));
  assert(!matchesDailyResponse('market.twseStocks', { snapshot: '0'.repeat(64) }, b));
  const o = await result(s, overview());
  const run = runTask({
    twseStocks: async () => ({ ...b, source: 'synthetic' }),
    twseIndex: async () => ({ ...o.index, mode: 'realtime' }),
    parCurve: async () => o.rates,
  });
  assert.equal((await run(query(), ctx)).data.daily.stocks, null);
  const y = await run(query(overview(2023)), ctx);
  assert.equal(y.data.daily.index, null);
  assert.equal(y.data.daily.rates, null);
  assert.equal(y.status, 'PARTIAL');
});
test('daily research requires market scope, a single purpose and constrained page, quantity, year and source inputs', async () => {
  const s = sources();
  for (const invalid of [
    board({ page: 2 }),
    board({ page: 0 }),
    board({ size: 1 }),
    board({ order: 'SCORE' }),
    board({ url: 'http://other.invalid' }),
    board({ minShares: '01' }),
    board({ minAmount: '-1' }),
    board({ minTrades: '1.5' }),
    board({ minTrades: '1'.repeat(29) }),
    board({ snapshot: 'x' }),
    overview(2019),
    { kind: 'OVERVIEW', index: false },
  ])
    assert(!DailyQuerySchema.safeParse(invalid).success);
  for (const allowedScopes of [[], ['compute'], ['broker']]) {
    const t = await s.run(query(), { allowedScopes });
    assert.equal(t.status, 'BLOCKED');
  }
  for (const extra of [
    { symbols: ['AAA'] },
    { fileIds: ['a'] },
    { publicEvents: { categories: ['MACRO'] } },
  ]) {
    const t = await s.run({ ...query(), ...extra }, ctx);
    assert.equal(t.status, 'BLOCKED');
  }
  assert.deepEqual(s.calls, []);
});
