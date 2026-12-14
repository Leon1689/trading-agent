import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  env,
  settings,
  ctx,
  request,
  rules,
  study,
  op,
  metadata,
  symbolAt,
  reply,
  sources,
  idAt,
} from './us-option-fixture.js';
import {
  consistentReportedEquity,
  OptionReportingSchema,
} from '../../contracts/src/option-reporting.ts';
import { SupplierOptionMetricsSchema } from '../../contracts/src/option-metrics.ts';
import { OptionCandidateScreenSchema } from '../../contracts/src/option-candidate-screen.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import { ReadTransportRequestSchema } from '../../contracts/src/read-transport.ts';
const report = (row) => row.supplierMetrics.reporting;
const single = (fn) =>
  sources({
    respond: (u, feed) => {
      if (u.hostname === 'data.alpaca.markets') return reply(u, feed);
      const rows = [metadata(), metadata('TEST', 1)];
      fn(rows);
      return Response.json({ option_contracts: rows });
    },
  });
test('US option metadata traverses separate fixed GET pages and preserves native values, delivery and independent receipt times', async () => {
  const s = sources();
  const res = await s.get();
  assert.deepEqual(
    s.calls.map((x) => x.url.hostname),
    ['data.alpaca.markets', 'paper-api.alpaca.markets', 'paper-api.alpaca.markets'],
  );
  for (const [i, { url, init }] of s.calls.entries()) {
    assert(!init.body);
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers['APCA-API-KEY-ID'], i ? env.US_SAMPLE_TERMS : env.US_SAMPLE_FEED);
    assert.equal(
      init.headers['APCA-API-SECRET-KEY'],
      i ? env.US_SAMPLE_RECORDS : env.US_SAMPLE_SECRET,
    );
    assert.equal(url.searchParams.get('page_token'), i === 2 ? 'NEXT-CONTRACT' : null);
    assert.equal(url.searchParams.get('show_deliverables'), i ? 'true' : null);
    assert.equal(url.searchParams.get('feed'), i ? null : 'opra');
    assert.equal(url.searchParams.get('type'), 'call');
    assert.equal(url.searchParams.get('expiration_date_gte'), '2031-01-01');
    assert.equal(url.searchParams.get('expiration_date_lte'), '2031-01-31');
  }
  const [a, b] = res.data;
  const m = a.supplierMetrics;
  assert.deepEqual(
    [report(a).pages, report(a).sourceRows, report(a).matchPage, report(b).matchPage],
    [2, 3, 1, 2],
  );
  assert.equal(report(a).terms.id, idAt(0));
  assert.equal(report(b).terms.id, idAt(1));
  assert.equal(report(a).terms.multiplier, '100');
  assert.equal(report(b).terms.multiplier, '10');
  assert.equal(report(b).terms.size, '100.0');
  assert.equal(report(b).terms.deliverables[0].amount, '100.00');
  assert.equal(report(a).terms.receivedAt, m.openInterest.receivedAt);
  assert.equal(report(a).terms.reportedAt, null);
  assert.equal(m.openInterest.value, '900719925474099301');
  assert.equal(m.openInterest.unit, 'CONTRACTS');
  assert.equal(m.impliedVolatility, '0.32123456789123456789');
  assert.equal(m.greeks.rho, '0');
  assert.equal(m.greeks.gamma, '0.0000012300');
  assert.equal(m.greeksAsOf, null);
  assert.equal(m.ivAsOf, null);
  assert.equal(m.greekUnits, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(m.ivUnit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(m.meanings.gamma, 'DELTA_CHANGE_PER_UNDERLYING_PRICE_CHANGE');
  assert.equal(m.meanings.theta, 'OPTION_PRICE_CHANGE_PER_TIME_CHANGE');
  assert.match(report(a).quoteNativeTime, /456789Z$/);
  assert.equal(Date.parse(report(a).quoteNativeTime), Date.parse(m.quoteAsOf));
  assert.equal(report(a).feedRequested, 'opra');
  assert.equal(report(a).feedReported, 'opra');
  assert(!report(a).subscriptionVerified);
  assert(!report(a).executionAuthorized);
  assert.equal(a.multiplier, null);
  assert.equal(a.deliverables, null);
  assert(!report(a).terms.approvedForExecution);
  assert(!res.complete);
  assert.equal(res.nextCursor, 'NEXT-SNAPSHOT');
  assert.doesNotMatch(
    JSON.stringify(res),
    /must-be-omitted|opaque contract|NEXT-CONTRACT|synthetic-prices|sample-a-private|sample-b-private/,
  );
  assert(consistentReportedEquity(report(a)));
  assert(!consistentReportedEquity(report(b)));
});
test('US option source preserves numeric JSON lexemes and never merges close but unequal decimal strikes', async () => {
  const s = sources({
    respond: (u) =>
      u.hostname === 'data.alpaca.markets'
        ? new Response(
            '{"snapshots":{"TEST310117C00100000":{"latestQuote":{"bp":1.00000000000000000010,"ap":1.0100000},"impliedVolatility":0.123456789123456789,"greeks":{"delta":0.50000000000000000001,"rho":0.0000,"gamma":1.23000e-8}}}}',
          )
        : new Response(
            '{"option_contracts":[{"symbol":"TEST310117C00100000","underlying_symbol":"TEST","expiration_date":"2031-01-17","strike_price":100.0000000000000000001,"type":"call","open_interest":9007199254740993123}]}',
          ),
  });
  const r = (await s.get()).data[0];
  assert.equal(r.bid, '1.00000000000000000010');
  assert.equal(r.ask, '1.0100000');
  assert.equal(r.impliedVolatility, '0.123456789123456789');
  assert.equal(r.greeks.rho, '0.0000');
  assert.equal(r.greeks.gamma, '1.23000e-8');
  assert.equal(r.greeks.delta, '0.50000000000000000001');
  assert.equal(r.openInterest, null);
  assert.equal(report(r).reason, 'CONTRACT_METADATA_MISMATCH');
  const ok = single((rows) => (rows[0].strike_price = '1e2'));
  assert.equal((await ok.get()).data[0].openInterest, '900719925474099301');
});
test('US option metadata rejects duplicate symbols and UUIDs, wrong OCC root, and malformed identities across pages', async () => {
  for (const code of ['STRIKE', 'DUP']) {
    const s = sources();
    const result = await s.get(request(code));
    const which = code === 'STRIKE' ? 1 : 0;
    assert.equal(result.data[which].openInterest, null);
    assert.equal(report(result.data[which]).terms, null);
    assert.equal(report(result.data[which]).matchPage, null);
    assert.equal(
      report(result.data[which]).reason,
      code === 'STRIKE' ? 'CONTRACT_METADATA_MISMATCH' : 'AMBIGUOUS_CONTRACT_METADATA',
    );
    assert.equal(report(result.data[1 - which]).status, 'COMPLETE');
  }
  const dup = single((rows) => (rows[1].id = idAt(0).toUpperCase()));
  assert(
    (await dup.get()).data.every(
      (r) => report(r).reason === 'AMBIGUOUS_CONTRACT_METADATA' && r.openInterest === null,
    ),
  );
  const root = single((rows) => (rows[0].root_symbol = 'OTHER'));
  assert.equal((await root.get()).data[0].openInterest, null);
  const bad = single((rows) => rows.push({}));
  assert(
    (await bad.get()).data.every(
      (r) => report(r).reason === 'METADATA_UPSTREAM_SCHEMA' && r.openInterest === null,
    ),
  );
});
test('US option metadata fails closed on incomplete walks, permission denial and repeated tokens even after an apparent match', async () => {
  for (const [symbol, limit, expectedStatus, reason, n] of [
    ['TEST', 1, 'PAGE_LIMIT', 'METADATA_PAGE_INCOMPLETE', 2],
    ['LATE', 3, 'FAILED', 'METADATA_ACCESS_DENIED', 3],
    ['REPEAT', 3, 'REPEATED_CURSOR', 'METADATA_PAGE_INCOMPLETE', 3],
  ]) {
    const s = sources({ config: settings('opra', limit) });
    const p = await s.get(request(symbol));
    assert.equal(s.calls.length, n);
    for (const r of p.data) {
      assert.equal(report(r).status, expectedStatus);
      assert.equal(report(r).reason, reason);
      assert.equal(report(r).matchPage, null);
      assert.equal(r.openInterest, null);
      assert.equal(r.supplierMetrics.openInterest.source, 'UNAVAILABLE');
      assert.equal(r.greeks.vega, '0.047');
    }
    assert(p.missing.includes('option_metadata_page_incomplete'));
  }
});
test('US option source rejects feed conflicts, oversized responses and denied OPRA without falling back to indicative', async () => {
  for (const [symbol, code] of [
    ['CONFLICT', 'UPSTREAM_SCHEMA'],
    ['DENIED', 'ACCESS_DENIED'],
  ]) {
    const s = sources();
    await assert.rejects(s.get(request(symbol)), { code });
    assert.equal(s.calls.length, 1);
    assert.equal(s.calls[0].url.searchParams.get('feed'), 'opra');
  }
  const absent = sources({ bindings: {} });
  await assert.rejects(absent.get(), { code: 'UNCONFIGURED' });
  assert.equal(absent.calls.length, 0);
  const huge = sources();
  await assert.rejects(huge.get({ ...request(), limit: 1 }), { code: 'UPSTREAM_SCHEMA' });
  assert.equal(huge.calls.length, 1);
  const r = (await sources({ config: settings('indicative') }).get(request('NOFEED'))).data[0];
  assert.equal(report(r).feedRequested, 'indicative');
  assert.equal(report(r).feedReported, null);
  assert.equal(report(r).subscriptionVerified, false);
});
test('US option contractual delivery never inferred from size, adjusted amount, missing allocation, conflict or unsupported cash', async () => {
  const mutations = [
    (r) => delete r.deliverables,
    (r) => delete r.multiplier,
    (r) => (r.status = 'inactive'),
    (r) => (r.tradable = false),
    (r) => (r.deliverables[0].symbol = 'OTHER'),
    (r) => (r.deliverables[0].amount = '99.9999999999999999'),
    (r) => (r.deliverables[0].allocation_percentage = '99'),
    (r) => (r.deliverables[0].allocation_percentage = '100.0000000000000001'),
    (r) => (r.deliverables[0].allocation_percentage = 'invalid'),
    (r) => (r.deliverables[0].delayed_settlement = true),
    (r) => delete r.deliverables[0].delayed_settlement,
    (r) => r.deliverables.push({ type: 'cash', amount: '1' }),
    (r) => r.deliverables.push(r.deliverables[0]),
    (r) => (r.size = '100.0001'),
    (r) => (r.id = 'not-valid'),
    (r) => (r.multiplier = '-1'),
    (r) => {
      r.underlying_asset_id = idAt(1);
      r.deliverables[0].asset_id = idAt(2);
    },
  ];
  for (const mutation of mutations) {
    const row = (await single((rows) => mutation(rows[0])).get()).data[0];
    assert.equal(row.openInterest, '900719925474099301');
    assert.equal(row.multiplier, null);
    assert.equal(row.deliverables, null);
    assert.equal(consistentReportedEquity(report(row)), false, String(mutation));
  }
});
test('US option snapshots and terms enforce disjoint paths, cursor syntax, feed and exact credential header sets', async () => {
  const s = sources();
  await s.get();
  for (const [i, { url, init }] of s.calls.entries()) {
    const params = Object.fromEntries(url.searchParams);
    params.limit = Number(params.limit);
    if (i) params.show_deliverables = true;
    const request = {
      source: i ? 'alpaca_contracts' : 'alpaca',
      path: i ? '/options/contracts' : '/options/snapshots/TEST',
      params,
      headers: {
        'APCA-API-KEY-ID': init.headers['APCA-API-KEY-ID'],
        'APCA-API-SECRET-KEY': init.headers['APCA-API-SECRET-KEY'],
      },
    };
    assert(ReadTransportRequestSchema.safeParse(request).success);
    for (const x of [
      { path: '/orders' },
      { path: '/options/snapshots/TEST/orders' },
      { path: '/options/contracts?secret=1' },
      { path: i ? '/options/snapshots/TEST' : '/options/contracts' },
      { params: { ...params, account: 'DU1' } },
      { params: { ...params, page_token: 'bad token' } },
      { params: { ...params, feed: 'unapproved' } },
      { params: { ...params, limit: 1001 } },
      { params: { ...params, expiration_date_gte: '2032-05-12' } },
      { params: { ...params, show_deliverables: false } },
      { headers: {} },
      { headers: { ...request.headers, cookie: 'no' } },
    ])
      assert(
        !ReadTransportRequestSchema.safeParse({ ...request, ...x }).success,
        JSON.stringify(Object.keys(x)),
      );
  }
});
test('US option contract page cursor never enters the quote cursor and malformed cursors cannot open a new page', async () => {
  const s = sources();
  const page = await s.get({ ...request(), cursor: 'FEED2' });
  assert.equal(s.calls[0].url.searchParams.get('page_token'), 'FEED2');
  assert.equal(s.calls[1].url.searchParams.get('page_token'), null);
  assert.equal(s.calls[2].url.searchParams.get('page_token'), 'NEXT-CONTRACT');
  assert.equal(page.nextCursor, null);
  assert(page.complete);
  assert.equal(report(page.data[0]).terms.delivery, 'UNSUPPORTED_OR_CONFLICTING');
  for (const next_page_token of ['', '\n', '?other', 'q x', 'a'.repeat(2001)]) {
    const invalid = sources({
      respond: (url, feed) =>
        url.hostname === 'data.alpaca.markets'
          ? reply(url, feed)
          : Response.json({ option_contracts: [metadata()], next_page_token }),
    });
    const r = (await invalid.get()).data[0];
    assert.equal(report(r).reason, 'METADATA_UPSTREAM_SCHEMA');
    assert.equal(invalid.calls.length, 2);
  }
});
test('US option page abort after the first contract response stops all joins and later reads', async () => {
  const ctrl = new AbortController();
  const s = sources({
    respond: (u, feed) => {
      if (u.hostname === 'paper-api.alpaca.markets')
        ctrl.abort(new DOMException('Stopped', 'AbortError'));
      return reply(u, feed);
    },
  });
  await assert.rejects(s.provider.request(op, request(), { signal: ctrl.signal }), {
    name: 'AbortError',
  });
  assert.equal(s.calls.length, 2);
});
test('US option response schema binds source, timestamps, contract identity and typed metadata while retaining legacy reads', async () => {
  const response = await sources().get();
  assert(matchesProviderResponse(op, request(), response));
  for (const key of [
    { right: 'PUT' },
    { symbol: 'OTHER' },
    { limit: 1 },
    { from: '2031-01-18' },
    { to: '2031-01-16' },
  ])
    assert(!matchesProviderResponse(op, { ...request(), ...key }, response));
  for (const mutate of [
    (x) => (x.mode = 'delayed'),
    (x) => (x.feed = 'indicative'),
    (x) => (x.missing = []),
    (x) => (x.complete = true),
    (x) => (x.asOf = null),
    (x) => (x.data[0].openInterest = '0'),
    (x) => (x.data[0].multiplier = '100'),
    (x) => (x.data[0].strike = '100.00000001'),
    (x) => (x.data[0].contract = x.data[1].contract),
    (x) => (x.data[0].supplierMetrics.meanings.gamma = 'UNVERIFIED'),
    (x) => (x.data[0].supplierMetrics.greeks.theta = '1'),
    (x) => (x.data[0].supplierMetrics.greeksAsOf = x.receivedAt),
    (x) => (x.data[0].supplierMetrics.reporting.quoteNativeTime = '1998-01-01T10:00:00.000Z'),
    (x) => (x.data[0].supplierMetrics.reporting = report(x.data[1])),
    (x) => (x.data[0].supplierMetrics.reporting.terms.approvedForExecution = true),
    (x) => (x.data[0].supplierMetrics.reporting.terms.receivedAt = '2035-01-01T12:00:00Z'),
  ]) {
    const c = structuredClone(response);
    mutate(c);
    assert(!matchesProviderResponse(op, request(), c), String(mutate));
  }
  const m = structuredClone(response.data[0].supplierMetrics);
  const v = m.reporting;
  for (const patch of [
    { feedReported: 'indicative' },
    { subscriptionVerified: true },
    { executionAuthorized: true },
    { side: 'PUT' },
    { expiry: '2031-01-18' },
    { matchPage: 3 },
    { status: 'FAILED' },
    { sourceRows: 3000 },
    { contract: 'OTHER' },
    { strike: 'bad' },
  ])
    assert(!OptionReportingSchema.safeParse({ ...v, ...patch }).success);
  delete m.reporting;
  delete m.meanings;
  assert(SupplierOptionMetricsSchema.safeParse(m).success);
});
test('US option screening separates quote exhaustion from the state of all contract joins', async () => {
  for (const [name, expected, covered] of [
    ['TEST', 3, 'COMPLETE'],
    ['LATE', 0, 'FAILED'],
    ['DUP', 2, 'COMPLETE'],
    ['REPEAT', 0, 'REPEATED_CURSOR'],
    ['STRIKE', 2, 'COMPLETE'],
  ]) {
    const s = sources();
    const r = await s.run(study(name), ctx);
    assert.equal(r.status, 'PARTIAL');
    const screen = r.data.optionScreening;
    assert.equal(screen.sourceExhausted, true);
    assert.equal(screen.ranked.length, expected);
    assert.equal(screen.pagesRead, 2);
    assert.equal(screen.rowsRead, 3);
    assert(screen.contractCoverage.every((x) => x.status === covered));
    assert.equal(
      screen.contractCoverage.reduce((n, x) => n + x.matched, 0),
      expected,
    );
    assert.equal(s.calls.length, 6);
    assert.equal(r.submitted, false);
    assert.deepEqual(r.effects, []);
  }
});
test('US option strict equity screening is explicit, exact and cannot be asserted by forged result rows', async () => {
  const s = sources();
  const r = await s.run(study('TEST', true), ctx);
  const screen = r.data.optionScreening;
  assert.deepEqual(
    screen.ranked.map((r) => r.contract),
    [symbolAt('TEST', 0)],
  );
  assert.equal(screen.eligibleCount, 1);
  assert.equal(screen.excluded.length, 2);
  assert(screen.excluded.every((r) => r.reasons.includes('REPORTED_EQUITY_NOT_VERIFIED')));
  assert.equal(screen.ranked[0].supplierMetrics.reporting.terms.multiplier, '100');
  assert(OptionCandidateScreenSchema.safeParse(screen).success);
  for (const mutate of [
    (x) => delete x.ranked[0].supplierMetrics.reporting,
    (x) => (x.ranked[0].supplierMetrics.reporting.terms.deliverables[0].amount = '101'),
    (x) => (x.contractCoverage[0].matched = 30),
    (x) => x.contractCoverage[0].rows++,
    (x) => (x.contractCoverage[0].page = 3),
    (x) => x.contractCoverage.pop(),
  ]) {
    const fake = structuredClone(screen);
    mutate(fake);
    assert(!OptionCandidateScreenSchema.safeParse(fake).success);
  }
});
test('US option strict screening requires market and compute scopes and never reads any real broker', async () => {
  const s = sources();
  for (const allowedScopes of [[], ['market'], ['compute'], ['broker']]) {
    const t = await s.run(study('TEST', true), { allowedScopes });
    assert.equal(t.status, 'BLOCKED');
  }
  assert.deepEqual(s.calls, []);
  const bad = { ...study(), optionScreening: { ...rules(), requireReportedEquity: 'yes' } };
  assert.equal((await s.run(bad, ctx)).status, 'BLOCKED');
  assert.deepEqual(s.calls, []);
});

test('US option rankings keep the winning later quote page and all original metrics without fetching again', async () => {
  const s = sources({
    respond: async (u, feed) => {
      const response = reply(u, feed);
      if (u.searchParams.get('page_token') !== 'NEXT-SNAPSHOT') return response;
      const data = await response.json();
      const winner = data.snapshots[symbolAt('TEST', 2)];
      winner.latestQuote.ap = '1.001';
      winner.impliedVolatility = '0.12345678912345678901';
      winner.greeks.delta = null;
      winner.greeks.gamma = '1.200e-9';
      return Response.json(data);
    },
  });
  const q = study();
  q.optionScreening.maxResults = 1;
  const result = await s.run(q, ctx);
  const { optionScreening: screened, optionChain: first } = result.data;
  assert.equal(screened.eligibleCount, 3);
  assert.equal(screened.ranked.length, 1);
  const winner = screened.ranked[0];
  assert.equal(winner.contract, symbolAt('TEST', 2));
  assert(!first.data.some((row) => row.contract === winner.contract));
  assert.equal(winner.sourcePage, 2);
  const m = winner.supplierMetrics;
  assert.equal(m.impliedVolatility, '0.12345678912345678901');
  assert.equal(m.greeks.delta, null);
  assert.equal(m.greeks.rho, '0');
  assert.equal(m.greeks.gamma, '1.200e-9');
  assert.equal(m.greeksAsOf, null);
  assert.equal(m.ivAsOf, null);
  assert.equal(m.ivUnit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(m.greekUnits, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(m.derivation, 'SUPPLIER_REPORTED');
  assert.equal(m.reporting.terms.id, idAt(2));
  assert.equal(m.reporting.feedReported, 'opra');
  assert.match(m.reporting.quoteNativeTime, /456789Z$/);
  assert.equal(m.quoteAsOf, winner.asOf);
  assert.equal(m.openInterest.value, '98');
  assert.doesNotMatch(JSON.stringify(screened), /must-be-omitted|opaque contract|sample-a-private/);
  assert.equal(s.calls.length, 6);
  assert(s.calls.every(({ init }) => init.method === 'GET'));
  assert.deepEqual(result.effects, []);
  assert.equal(result.submitted, false);
});

test('US option rankings quarantine both sides of a cross-snapshot contract ID conflict', async () => {
  let secondPage = false;
  const s = sources({
    respond: (u, feed) => {
      if (u.hostname === 'data.alpaca.markets') {
        secondPage = u.searchParams.has('page_token');
        return reply(u, feed);
      }
      const rows = secondPage
        ? [{ ...metadata('TEST', 2), id: idAt(0).toUpperCase() }]
        : [metadata(), metadata('TEST', 1)];
      return Response.json({ option_contracts: rows });
    },
  });
  const { optionScreening: screen } = (await s.run(study(), ctx)).data;
  assert.deepEqual(
    screen.ranked.map((row) => row.contract),
    [symbolAt('TEST', 1)],
  );
  assert.deepEqual(
    screen.excluded.map((row) => row.contract),
    [symbolAt('TEST', 0), symbolAt('TEST', 2)],
  );
  assert(
    screen.excluded.every(
      (row) => row.disposition === 'REVIEW' && row.reasons.includes('DUPLICATE_CONFLICT'),
    ),
  );
});

test('US option ranked metrics reject broken evidence instead of silently treating it as a legacy row', async () => {
  const { optionScreening: screen } = (await sources().run(study(), ctx)).data;
  for (const change of [
    (x) => delete x.ranked[0].sourcePage,
    (x) => (x.ranked[0].sourcePage = 3),
    (x) => (x.ranked[0].sourcePage = 2),
    (x) => (x.ranked[0].supplierMetrics.greekUnits = 'PER_DAY'),
    (x) => (x.ranked[0].supplierMetrics.ivAsOf = x.evaluatedAt),
    (x) => (x.ranked[0].supplierMetrics.greeks.gamma = 'NaN'),
    (x) => (x.ranked[0].supplierMetrics.reporting.terms.id = idAt(2)),
    (x) => (x.ranked[0].asOf = x.evaluatedAt),
    (x) => (x.ranked[0].quoteAgeSeconds = 0),
    (x) => (x.mode = 'delayed'),
    (x) => (x.symbol = 'OTHER'),
  ]) {
    const bad = structuredClone(screen);
    change(bad);
    assert(!OptionCandidateScreenSchema.safeParse(bad).success, String(change));
  }
  for (const row of screen.ranked) {
    delete row.sourcePage;
    const { source, feed, quoteAsOf, receivedAt, openInterest, reporting } = row.supplierMetrics;
    row.supplierMetrics = { source, feed, quoteAsOf, receivedAt, openInterest, reporting };
  }
  assert.deepEqual(OptionCandidateScreenSchema.parse(screen), screen);
});
