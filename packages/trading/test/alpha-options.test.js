import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sources,
  sample,
  defaults,
  op,
  ctx,
  both,
  demo,
  personal,
  personalKey,
  query,
} from './alpha-fixture.js';
import {
  AlphaOptionsQuerySchema,
  AlphaPageSchema,
  AlphaReadSchema,
  matchesAlpha,
} from '../../contracts/src/alpha-options.ts';
import { ReadOnlyTransport } from '../../infrastructure/src/read-transport.ts';
import { ProviderSettingsSchema } from '../../contracts/src/provider-settings.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import { independentModelKey } from '../../contracts/src/model-credential.ts';

test('historical options keep native IV, five Greeks, OI and source dates separate from reception, execution and subscription', async () => {
  const f = sources();
  const v = await f.run(query(), ctx);
  assert.equal(v.status, 'PARTIAL');
  const p = v.data.alphaOptions;
  assert.equal(p.access, 'DEMO');
  assert.equal(p.total, 12);
  assert.deepEqual(
    p.terms.map((t) => [t.expiry, t.count]),
    [
      ['2024-05-17', 8],
      ['2027-01-15', 4],
    ],
  );
  assert.equal(p.tradingDay, '2024-05-08');
  assert.equal(p.metricUnit, 'PROVIDER_NATIVE_UNVERIFIED');
  assert.equal(p.derivation, 'SUPPLIER_REPORTED');
  for (const k of ['quoteAsOf', 'tradeAsOf', 'greeksAsOf', 'ivAsOf', 'oiAsOf', 'multiplier'])
    assert.equal(p[k], null);
  assert(!p.executionAuthorized && !p.subscriptionVerified);
  const r = p.rows[0];
  assert.equal(r.iv, '0.50800');
  assert.equal(r.delta, '0.12001');
  assert.equal(r.gamma, '0.01000');
  assert.equal(r.theta, '-0.08000');
  assert.equal(r.vega, '0.21423');
  assert.equal(r.rho, '-0.00000');
  assert.equal(r.volume, null);
  assert.equal(r.openInterest, '0');
  assert.equal(p.rows[2].openInterest, '9007199254740993');
  assert.equal(
    f.calls[0].url,
    'https://www.alphavantage.co/query?function=HISTORICAL_OPTIONS&symbol=IBM&apikey=demo',
  );
  assert.equal(f.calls[0].init.method, 'GET');
  assert.equal(f.calls[0].init.redirect, 'error');
  assert(!JSON.stringify(v).includes('do-not-export'));
  assert(!v.submitted);
  assert.deepEqual(v.effects, []);
});
test('historical option sort uses integer and decimal text before limiting and paging without another request', async () => {
  const f = sources();
  const first = (await f.get({ sort: 'OI', limit: 7 })).data;
  assert.deepEqual(
    first.rows.slice(0, 2).map((r) => r.openInterest),
    ['9007199254740993', '9007199254740992'],
  );
  const snapshot = first.snapshot;
  const next = (await f.get({ snapshot, sort: 'OI', limit: 7, page: 2 })).data;
  assert.equal(next.snapshot, snapshot);
  assert.equal(next.rows.length, 2);
  assert.equal(new Set([...first.rows, ...next.rows].map((r) => r.id)).size, 7);
  const narrowed = (
    await f.get({
      snapshot,
      maxSpread: '0.10000000',
      minDte: 9,
      maxDte: 9,
      minVolume: '0',
      minOI: '0',
      strikeFrom: '100.00',
      strikeThrough: '105.00',
      minBidSize: '4',
      minAskSize: '5',
    })
  ).data;
  assert.deepEqual(
    narrowed.rows.map((r) => r.strike),
    ['101.00', '103.00', '104.00', '105.00'],
  );
  assert.equal((await f.get({ snapshot, minDte: 731 })).data.matched, 4);
  assert.equal((await f.get({ snapshot, minOI: '9007199254740993' })).data.matched, 1);
  assert.equal(f.calls.length, 1);
  await assert.rejects(f.get({ snapshot, page: 999 }), { code: 'INVALID_INPUT' });
});
test('historical option unknowns never become zero for minimum filters or supplier fields', async () => {
  const sampleData = sample();
  Object.assign(sampleData.data[0], {
    bid: null,
    ask: null,
    open_interest: null,
    bid_size: null,
    ask_size: null,
    delta: null,
    theta: null,
    gamma: null,
    rho: null,
    vega: null,
    implied_volatility: null,
  });
  const f = sources(sampleData);
  const p = (await f.get()).data;
  assert(Object.values(p.missing).every((n) => n === 1));
  assert.equal(p.rows[0].iv, null);
  for (const filter of [
    { minVolume: '0' },
    { minOI: '0' },
    { minBidSize: '0' },
    { minAskSize: '0' },
    { twoSided: true },
  ]) {
    assert.equal((await f.get({ ...filter, snapshot: p.snapshot })).data.matched, 11);
  }
});
test('historical option request checks market permission and independent calculation permission before reading', async () => {
  const f = sources();
  for (const scope of [[], ['compute'], ['broker']])
    assert.equal((await f.run(query(), { allowedScopes: scope })).status, 'BLOCKED');
  for (const opts of [
    { minOI: '1' },
    { minVolume: '0' },
    { minDte: 0 },
    { maxDte: 7 },
    { maxSpread: '0' },
    { sort: 'VOLUME' },
    { twoSided: true },
  ]) {
    assert.equal((await f.run(query(opts), ctx)).status, 'BLOCKED');
  }
  assert.equal(f.calls.length, 0);
  assert.equal((await f.run(query({ sort: 'VOLUME' }), both)).data.alphaOptions.matched, 12);
});
test('historical option authorization is fixed at deployment, with demo restrictions, no token sharing and no fallback', async () => {
  const f = sources();
  for (const filter of [{ symbol: 'AAPL' }, { tradingDay: '2024-05-08' }])
    await assert.rejects(f.get(filter), { code: 'DEMO_SCOPE' });
  assert.equal(f.calls.length, 0);
  for (const config of [
    { access: 'DEMO', apiKeyEnv: personalKey },
    { access: 'PERSONAL', apiKeyEnv: 'OTHER' },
    { access: 'DEMO', host: 'https://example.invalid' },
  ])
    assert(!ProviderSettingsSchema.safeParse({ alphavantage: config }).success);
  assert(!ProviderSettingsSchema.safeParse({ fmp: { apiKeyEnv: personalKey } }).success);
  assert(!independentModelKey(personalKey));
  await assert.rejects(sources(sample(), {}).get(), { code: 'UNCONFIGURED' });
  await assert.rejects(sources(sample(), personal).get(), { code: 'UNCONFIGURED' });
  await assert.rejects(sources(sample(), personal, null, { [personalKey]: 'demo' }).get(), {
    code: 'UNCONFIGURED',
  });
  const env = { [personalKey]: 'synthetic-test-key' };
  const personalRead = sources(sample('TEST'), personal, null, env);
  const opts = { symbol: 'TEST', tradingDay: '2024-05-08' };
  const p = (await personalRead.get(opts)).data;
  assert.equal(p.access, 'PERSONAL');
  assert(!p.subscriptionVerified);
  assert.equal(
    personalRead.calls[0].url,
    'https://www.alphavantage.co/query?function=HISTORICAL_OPTIONS&symbol=TEST&date=2024-05-08&apikey=synthetic-test-key',
  );
  assert(!JSON.stringify(p).includes(env[personalKey]));
  env[personalKey] = 'synthetic-rotated-key';
  await assert.rejects(personalRead.get({ ...opts, snapshot: p.snapshot }), {
    code: 'SNAPSHOT_EXPIRED',
  });
  assert.equal(personalRead.calls.length, 1);
});
test('historical option reads reject unknown transport routes, body fields and out-of-scope provider arguments', async () => {
  let attempts = 0;
  const fixed = new ReadOnlyTransport(
    { timeoutMs: 1000, maxBytes: 1024, minIntervalMs: 0 },
    {
      fetchImpl: async () => {
        attempts++;
        return new Response();
      },
    },
  );
  const params = { function: 'HISTORICAL_OPTIONS', symbol: 'IBM', apikey: 'demo' };
  for (const [path, patch, headers] of [
    ['/trade', {}, {}],
    ['/query', { symbol: 'TSLA' }, {}],
    ['/query', { function: 'OTHER' }, {}],
    ['/query', { date: '2023-01-01' }, {}],
    ['/query', { redirect: 'https://example.invalid' }, {}],
    ['/query', {}, { authorization: 'x' }],
  ]) {
    await assert.rejects(fixed.get('alphavantage', path, { ...params, ...patch }, headers), {
      code: 'INVALID_INPUT',
    });
  }
  assert.equal(attempts, 0);
  for (const extra of [
    { side: 'call' },
    { minOI: 4 },
    { strikeFrom: '0' },
    { expiryFrom: '2024-02-30' },
    { page: 2 },
    { size: 200 },
    { limit: 0 },
    { maxDte: 7301 },
    { minDte: 4, maxDte: 3 },
    { url: 'x' },
    { provider: 'TEST' },
    { token: 'x' },
    { apikey: 'x' },
    { accountId: 'DU1' },
  ])
    assert(!AlphaOptionsQuerySchema.safeParse({ ...defaults, ...extra }).success);
});
test('historical option chain refuses duplicate codes, cross-day rows and invalid identity even outside the filtered page', async () => {
  for (const patch of [
    (s) => (s.data[11].strike = '111.0001'),
    (s) => (s.data[11].contractID = 'IBM270115C00111000'),
    (s) => (s.data[11].expiration = '2026-01-01'),
    (s) => (s.data[11].date = '2024-05-09'),
    (s) => (s.data[11].delta = '0.8000'),
    (s) => (s.data[11].implied_volatility = '-0.1'),
    (s) => (s.data[11].bid = '2'),
    (s) => (s.data[11].volume = 0),
    (s) => (s.data[11].open_interest = '1.0'),
    (s) => s.data.push(s.data[0]),
    (s) => (s.data[11].symbol = 'X'),
    (s) => (s.data[11].gamma = 'NaN'),
    (s) => (s.data[11].rho = '1e3'),
    (s) => (s.data[11].contractID = 'IBM1270115P00111000'),
    (s) => s.data.forEach((r) => (r.date = '2099-01-01')),
    (s) => (s.next_cursor = 'opaque'),
  ]) {
    const row = sample();
    patch(row);
    await assert.rejects(sources(row).get({ side: 'CALL' }), { code: 'UPSTREAM_SCHEMA' });
  }
  const configured = sources(sample(), personal, null, { [personalKey]: 'synthetic-key' });
  await assert.rejects(configured.get({ tradingDay: '2024-05-09' }), { code: 'UPSTREAM_SCHEMA' });
  await assert.rejects(configured.get({ tradingDay: '2099-05-09' }), { code: 'INVALID_INPUT' });
});
test('historical option response rejects changed query, quote time, metric units, sorting and inflated counts', async () => {
  const value = await sources().get();
  assert(matchesAlpha(defaults, value));
  assert(!matchesAlpha({ ...defaults, side: 'PUT' }, value));
  assert(matchesProviderResponse(op, defaults, value));
  assert(!matchesProviderResponse('market.options', defaults, value));
  assert(!AlphaReadSchema.safeParse({ ...value, missing: [] }).success);
  for (const mutate of [
    (p) => (p.query.snapshot = 'a'.repeat(64)),
    (p) => (p.subscriptionVerified = true),
    (p) => (p.ivAsOf = p.receivedAt),
    (p) => (p.metricUnit = 'PERCENT'),
    (p) => (p.multiplier = 100),
    (p) => p.terms[0].count++,
    (p) => p.rows.pop(),
    (p) => p.rows.reverse(),
    (p) => (p.rows[0].strike = '101'),
    (p) => (p.rows[0].dte = 0),
    (p) => (p.missing.delta = 12),
    (p) => (p.selected = 1),
    (p) => (p.matched = 13),
    (p) => (p.rows[1] = p.rows[0]),
    (p) => (p.query.maxDte = 2),
  ]) {
    const page = structuredClone(value.data);
    mutate(page);
    assert(!AlphaPageSchema.safeParse(page).success, String(mutate));
  }
});

test('historical option data reject error documents, credential echoes, corrupt bytes and oversized responses', async () => {
  const env = { [personalKey]: 'private-test-key' };
  for (const [reply, code] of [
    [() => Response.json({ Information: env[personalKey] }), 'UPSTREAM_REJECTED'],
    [() => Response.json({ Note: 'quota' }), 'UPSTREAM_REJECTED'],
    [() => new Response('{"data":[],"data":[]}'), 'UPSTREAM_SCHEMA'],
    [() => new Response(Uint8Array.from([255])), 'UPSTREAM_SCHEMA'],
    [() => new Response(env[personalKey], { status: 403 }), 'ACCESS_DENIED'],
    [() => new Response('[]', { headers: { 'content-length': '2097153' } }), 'RESPONSE_TOO_LARGE'],
    [
      () => {
        throw new Error(env[personalKey]);
      },
      'UPSTREAM_UNAVAILABLE',
    ],
    [
      () => {
        const s = sample();
        s.data[0].echo = env[personalKey];
        return Response.json(s);
      },
      'UPSTREAM_SCHEMA',
    ],
  ]) {
    await assert.rejects(sources(sample(), personal, reply, env).get(), (e) => {
      assert(!String(e).includes(env[personalKey]));
      assert.equal(e.code, code);
      return true;
    });
  }
});
test('historical option snapshot expires and a failed refresh never revives stale data', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-03-01T00:00:00.000Z') });
  const data = sample();
  const f = sources(data);
  const snapshot = (await f.get()).data.snapshot;
  t.mock.timers.tick(899999);
  assert.equal((await f.get({ snapshot })).data.snapshot, snapshot);
  t.mock.timers.tick(1);
  await assert.rejects(f.get({ snapshot }), { code: 'SNAPSHOT_EXPIRED' });
  const fresh = (await f.get()).data.snapshot;
  assert.notEqual(fresh, snapshot);
  data.data[0].symbol = 'BAD';
  await assert.rejects(f.get(), { code: 'UPSTREAM_SCHEMA' });
  await assert.rejects(f.get({ snapshot: fresh }), { code: 'SNAPSHOT_EXPIRED' });
  await assert.rejects(sources().get({ snapshot: fresh }), { code: 'SNAPSHOT_EXPIRED' });
});
test('historical option page refresh races reject superseded and aborted requests', async () => {
  let release;
  let started;
  const began = new Promise((resolve) => {
    started = resolve;
  });
  const f = sources(sample(), demo, async (_url, _init, value) => {
    if (!release) {
      started();
      await new Promise((resolve) => {
        release = resolve;
      });
    }
    return Response.json(value);
  });
  const old = assert.rejects(f.get(), { code: 'ABORTED' });
  await began;
  const fresh = f.get();
  release();
  await old;
  const current = await fresh;
  assert.equal(current.data.total, 12);
  const stopped = AbortSignal.abort();
  await assert.rejects(f.get({ snapshot: current.data.snapshot }, stopped), { code: 'ABORTED' });
  assert.equal(f.calls.length, 2);
});
