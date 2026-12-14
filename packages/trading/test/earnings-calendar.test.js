import test from 'node:test';
import { earningsTiming } from '../../domain/src/earnings-timing.ts';
import { declaredEarningsCalendar } from '../../application/src/earnings-snapshot.ts';
import { calendar, declaration, file, rows } from './earnings-calendar-fixture.js';
import assert from 'node:assert/strict';
import {
  EarningsCalendarQuerySchema,
  EarningsCalendarReportSchema,
} from '../../contracts/src/earnings-calendar.ts';
import { earningsCalendarReport } from '../../application/src/earnings-calendar.ts';
import { createProviders } from '../providers.js';
import { createTaskRuntime } from '../task-composition.js';
const query = (extra = {}) =>
  EarningsCalendarQuerySchema.parse({
    from: '2026-12-01',
    to: '2026-12-20',
    timeZone: 'America/New_York',
    ...extra,
  });
const row = (extra = {}) => ({
  symbol: 'AAA',
  date: '2026-12-12',
  epsActual: 0,
  epsEstimated: '0.00000001',
  revenueActual: null,
  revenueEstimated: '9007199254740993.123456789',
  lastUpdated: '2026-12-11',
  ...extra,
});
const envelope = (data, extra = {}) => ({
  source: 'synthetic',
  asOf: null,
  receivedAt: '2026-12-12T00:30:00Z',
  data,
  complete: true,
  missing: [],
  ...extra,
});

test('calendar keeps source dates fixed across timezones, exact text, zero, unknowns and same-date revisions', () => {
  const data = [
    row(),
    row({ epsActual: 1, lastUpdated: '2026-12-12' }),
    row({ symbol: 'BBB', date: '2026-12-13' }),
    row({ date: '2026-11-30' }),
  ];
  const before = structuredClone(data);
  for (const timeZone of ['UTC', 'Asia/Shanghai', 'America/New_York']) {
    const result = earningsCalendarReport(query({ symbols: ['AAA'], timeZone }), envelope(data));
    assert.equal(result.status, 'ROWS');
    assert.equal(result.items.length, 2);
    assert.deepEqual(
      result.items.map((x) => x.date),
      ['2026-12-12', '2026-12-12'],
    );
    assert(result.items.every((x) => x.sameDateRows === 2));
    assert.equal(result.items[0].epsActual, '0');
    assert.equal(result.items[0].revenueActual, null);
    assert.equal(result.items[0].revenueEstimated, '9007199254740993.123456789');
    assert.equal(result.sourceAsOf, null);
  }
  assert.deepEqual(data, before);
  const tiny = earningsCalendarReport(query(), envelope([row({ epsActual: -1e-8 })]));
  assert.equal(tiny.items[0].epsActual, '-0.00000001');
});

test('calendar distinguishes unavailable, empty source and no match without claiming complete event absence', () => {
  assert.equal(earningsCalendarReport(query(), null).status, 'UNAVAILABLE');
  assert.equal(earningsCalendarReport(query(), envelope([])).status, 'EMPTY_SOURCE_RESPONSE');
  const value = earningsCalendarReport(
    query({ symbols: ['BBB'] }),
    envelope([row()], { complete: false }),
  );
  assert.equal(value.status, 'NO_MATCH_IN_RETURNED');
  assert.equal(value.sourceRows, 1);
  assert.equal(value.truncated, true);
  assert.equal(value.coverage, 'SOURCE_PAGE_ONLY_UNVERIFIED_TOTAL');
  for (const patch of [{ matchedRows: 2 }, { status: 'ROWS' }, { sourceRows: 0 }])
    assert.equal(EarningsCalendarReportSchema.safeParse({ ...value, ...patch }).success, false);
  const valid = earningsCalendarReport(query(), envelope([row()]));
  for (const item of [
    { ...valid.items[0], date: '2026-11-01' },
    { ...valid.items[0], sourceIndex: 4 },
    { ...valid.items[0], sameDateRows: 2 },
    { ...valid.items[0], epsActual: 'NaN' },
  ])
    assert.equal(
      EarningsCalendarReportSchema.safeParse({ ...valid, items: [item] }).success,
      false,
    );
});

test('calendar boundaries reject impossible dates, unknown zones, excessive ranges and unsafe source fields', () => {
  for (const patch of [
    { from: '2026-02-30' },
    { to: '2026-11-01' },
    { timeZone: 'Mars/Base' },
    { from: '2026-01-01' },
    { page: -1 },
    { page: 1001 },
    { limit: 0 },
    { symbols: ['AAPL;DROP'] },
    { unexpected: true },
  ])
    assert.equal(EarningsCalendarQuerySchema.safeParse({ ...query(), ...patch }).success, false);
  for (const patch of [
    { date: '2026-02-30' },
    { symbol: 7 },
    { epsActual: Infinity },
    { revenueActual: 9007199254740992 },
    { epsEstimated: '0x10' },
    { lastUpdated: '2026-12-11 09:00:00' },
  ])
    assert.throws(() => earningsCalendarReport(query(), envelope([row(patch)])));
});
function fixture({ data = [row()], enabled = true } = {}) {
  const calls = [];
  const provider = createProviders(
    {
      ...(enabled ? { fmp: { apiKeyEnv: 'CALENDAR_TEST_KEY' } } : {}),
      limits: { minIntervalMs: 0, maxItems: 2 },
    },
    {
      env: { CALENDAR_TEST_KEY: 'S188-synthetic-only' },
      fetchImpl: async (url, init) => {
        calls.push({
          host: url.host,
          path: url.pathname,
          params: Object.fromEntries(url.searchParams),
          method: init.method,
        });
        return Response.json(data);
      },
    },
  );
  const runtime = createTaskRuntime({ providers: provider });
  return {
    calls,
    run: (calendar = query({ limit: 2 }), scopes = ['market']) =>
      runtime.tasks.research_market(
        { question: 'Synthetic calendar boundary', calendar },
        { allowedScopes: scopes },
      ),
  };
}

test('calendar uses the existing scoped task and fixed public-data route with explicit source page', async () => {
  const f = fixture({ data: [row(), row({ symbol: 'BBB' }), row({ symbol: 'CCC' })] });
  const denied = await f.run(query({ limit: 2 }), []);
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(f.calls.length, 0);
  const result = await f.run(query({ symbols: ['BBB'], page: 3, limit: 2 }));
  assert.equal(result.status, 'PARTIAL');
  assert.deepEqual(f.calls, [
    {
      host: 'financialmodelingprep.com',
      path: '/stable/earnings-calendar',
      params: { from: '2026-12-01', to: '2026-12-20', page: '3', includeReportTimes: 'true' },
      method: 'GET',
    },
  ]);
  assert.equal(result.data.calendarView.truncated, true);
  assert.equal(result.data.calendarView.items[0].symbol, 'BBB');
  assert.equal(result.data.calendarView.sourceRows, 2);
  assert.equal(result.data.calendar.data[0].revenueEstimated, '9007199254740993.123456789');
  assert.deepEqual(result.effects, []);
  assert.equal(result.submitted, false);
});

test('unconfigured and invalid rows outside the returned slice cannot masquerade as an empty calendar', async () => {
  const absent = fixture({ enabled: false });
  const unavailable = await absent.run();
  assert.equal(unavailable.data.calendarView.status, 'UNAVAILABLE');
  assert.equal(absent.calls.length, 0);
  assert(unavailable.missing.some((x) => x.reason === 'UNCONFIGURED'));
  const malformed = await fixture({ data: [row(), row(), row({ date: 'bad' })] }).run();
  assert.equal(malformed.data.calendarView.status, 'UNAVAILABLE');
  assert.equal(malformed.data.calendar, null);
  assert(malformed.missing.some((x) => x.reason === 'UPSTREAM_SCHEMA'));
  const empty = await fixture({ data: [] }).run();
  assert.equal(empty.data.calendarView.status, 'EMPTY_SOURCE_RESPONSE');
});

const declared = (payload = declaration(), q = calendar) =>
  declaredEarningsCalendar(q, file(payload), Date.parse('2026-11-12T13:00:00Z'));
test('earnings civil time resolves explicit offsets and named zones without inferring a time for labels or DST gaps and folds', () => {
  const rel = (patch) =>
    earningsTiming({ date: '2026-11-01', timeZone: 'America/New_York', ...patch });
  assert.equal(rel({ time: '01:30' }).method, 'AMBIGUOUS');
  assert.equal(rel({ date: '2026-03-08', time: '02:30' }).method, 'NONEXISTENT');
  assert.equal(rel({ time: '01:30-04:00' }).instant, '2026-11-01T05:30:00.000Z');
  assert.equal(rel({ time: '01:30-05:00' }).instant, '2026-11-01T06:30:00.000Z');
  assert.equal(rel({ time: '16:00:03.02' }).instant, '2026-11-01T21:00:03.020Z');
  assert.equal(
    rel({ time: '06:45:00', timeZone: 'Asia/Kathmandu' }).instant,
    '2026-11-01T01:00:00.000Z',
  );
  for (const [patch, method] of [
    [{}, 'NO_TIME'],
    [{ time: 'bmo' }, 'LABEL'],
    [{ time: 'AMc' }, 'LABEL'],
    [{ time: '01:30', timeZone: undefined }, 'NO_ZONE'],
    [{ time: '16:45-00:00' }, 'NO_ZONE'],
    [{ time: '15:00', timeZone: 'EST' }, 'INVALID'],
    [{ time: '24:01' }, 'INVALID'],
    [{ time: '12:00', timezone: 'Asia/Shanghai' }, 'CONFLICT'],
    [{ time: '01:30+09:00' }, 'CONFLICT'],
    [{ time: '06:30', reportTime: '08:00' }, 'CONFLICT'],
    [{ releaseAt: '2026-11-02T01:30:00Z' }, 'CONFLICT'],
    [{ confirmed: true, estimatedReportTime: '16:00' }, 'CONFLICT'],
    [{ reportedCurrency: 'USD', currency: 'EUR' }, 'CONFLICT'],
  ]) {
    const r = rel(patch);
    assert.equal(r.method, method, JSON.stringify(patch));
    assert.equal(r.instant, null);
  }
});
test('earnings file scope ties exact no-event claims to one indexed source, symbols, range, coverage and as-of instant', () => {
  const result = declared();
  assert.equal(result.status, 'ROWS');
  assert.equal(result.items[0].timing.certainty, 'ESTIMATED');
  const none = declared(declaration(), { ...calendar, symbols: ['BBB'] });
  assert.equal(none.status, 'NO_EVENTS_IN_DECLARED_RANGE');
  assert.equal(none.sourceRows, 1);
  assert.equal(declared(declaration([])).status, 'NO_EVENTS_IN_DECLARED_RANGE');
  assert.equal(
    declared(declaration(), { ...calendar, to: '2026-11-04' }).status,
    'NO_EVENTS_IN_DECLARED_RANGE',
  );
  for (const change of [
    (v) => delete v.declaration,
    (v) => (v.source = 'FAKE'),
    (v) => (v.declaration.index[0].symbol = 'BBB'),
    (v) => (v.declaration.sourceUrl = 'file:///tmp/a'),
    (v) => (v.declaration.coverage.complete = false),
    (v) => (v.requested.symbols = []),
    (v) => (v.requested.from = '2026-10-30'),
    (v) => (v.requested.page = 1),
    (v) => (v.requested.symbols = ['AAA']),
    (v) => (v.truncated = true),
    (v) => (v.declaration.asOf = '2026-11-01T00:00:00Z'),
    (v) => (v.receivedAt = null),
    (v) => (v.window = { offset: 0, next: null }),
    (v) => (v.sourceRows = 0),
  ]) {
    const value = structuredClone(none);
    change(value);
    assert(!EarningsCalendarReportSchema.safeParse(value).success, String(change));
  }
  const empty = earningsCalendarReport(query(), envelope([]));
  assert(!EarningsCalendarReportSchema.safeParse({ ...empty, status: none.status }).success);
});
test('earnings file rejects ambiguous JSON, out-of-range facts, unsafe links and incomplete or future evidence', () => {
  for (const change of [
    (d) => (d.asOf = '2030-11-11T20:00:00Z'),
    (d) => (d.sourceUrl = 'https://user:pass@example.com/'),
    (d) => (d.sourceUrl = 'https://example.com/?token=foo'),
    (d) => (d.coverage.nextPage = 1),
    (d) => (d.coverage.recordCount = 0),
    (d) => (d.coverage.symbols = ['AAA', 'AAA']),
    (d) => (d.coverage.complete = false),
    (d) => (d.rows[0].symbol = 'CCC'),
    (d) => (d.rows[0].date = '2026-11-31'),
    (d) => (d.rows[0].lastUpdated = '2026-11-01'),
    (d) => (d.rows[0].extra = 'inject'),
    (d) => (d.rows[0].epsEstimated = '1e20'),
    (d) => (d.rows[0].currency = 'dollars'),
    (d) => d.rows.push(d.rows[0]),
  ]) {
    const value = declaration();
    change(value);
    assert.throws(() => declared(value), { code: 'INVALID_CALENDAR_FILE' });
  }
  const f = file();
  f.content = f.content.replace('"version":1', '"version":2,"version":1');
  assert.throws(() => declaredEarningsCalendar(calendar, f, Date.now()), {
    code: 'INVALID_CALENDAR_FILE',
  });
  const exact = file();
  exact.content = exact.content.replace('"1.2080"', '9007199254740993.1234');
  assert.equal(
    declaredEarningsCalendar(calendar, exact, Date.parse('2026-11-01T00:00:00Z')).items[0]
      .epsEstimated,
    '9007199254740993.1234',
  );
});
test('earnings source page slices honor a tighter deployment cap, bind content and never skip rows between local segments', async () => {
  const data = rows();
  const f = fixture({ data });
  const all = [];
  let after;
  for (const offset of [0, 2, 4]) {
    const r = await f.run({ ...calendar, symbols: [], ...(after ? { after } : {}) });
    const report = r.data.calendarView;
    assert.equal(report.window.offset, offset);
    assert.equal(report.truncated, true);
    all.push(...report.items.map((item) => [item.sourceIndex + offset, item.symbol]));
    after = report.window.next;
  }
  assert.equal(after, null);
  assert.deepEqual(
    all.sort(),
    data.map((item, i) => [i, item.symbol]),
  );
  assert.equal(f.calls.length, 3);
  assert(f.calls.every((o) => o.params.page === '0' && !o.params.after));
});
test('earnings changed source page, stale cursor and date mismatch stop continuation until the user restarts from the top', async () => {
  const data = rows();
  const f = fixture({ data });
  const first = (await f.run(calendar)).data.calendarView;
  const after = first.window.next;
  assert(after);
  assert(!EarningsCalendarQuerySchema.safeParse({ ...calendar, after: '1' }).success);
  assert(
    !EarningsCalendarReportSchema.safeParse({
      ...first,
      window: { offset: 0, next: after.replace('ec1.2.', 'ec1.3.') },
    }).success,
  );
  for (const patch of [
    { page: 1 },
    { from: '2026-11-02' },
    { after: after.replace('ec1.2.', 'ec1.9.') },
  ]) {
    const result = await f.run({ ...calendar, after, ...patch });
    assert.equal(result.data.calendarView.status, 'UNAVAILABLE');
    assert(result.missing.some((x) => x.reason === 'CALENDAR_PAGE_CHANGED'));
  }
  data.reverse();
  const changed = await f.run({ ...calendar, after });
  assert.equal(changed.data.calendarView.status, 'UNAVAILABLE');
  assert.equal(changed.data.calendar, null);
  const restarted = await f.run({ ...calendar, symbols: [] });
  assert.equal(restarted.data.calendarView.status, 'ROWS');
});
