import test from 'node:test';
import assert from 'node:assert/strict';
import {
  company,
  revision,
  original,
  policySample,
  sampleIndex,
  title,
  query,
  ctx,
  sources,
  runTask,
} from './public-event-fixture.js';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { policyReleases } from '../../infrastructure/src/policy-releases.ts';
import { ReadTransportRequestSchema } from '../../contracts/src/read-transport.ts';
import { matchesProviderResponse } from '../../contracts/src/provider-response.ts';
import {
  EventReadSchema,
  PublicEventQuerySchema,
  PublicEventsReportSchema,
  matchesEventFilter,
} from '../../contracts/src/public-events.ts';
import { presentTaskResult } from '../../agent-runtime/src/task-tools.ts';

const disclosures = 'market.disclosures';
const policy = 'market.policy';
const mac = { category: 'MACRO' };
const ind = { category: 'INDUSTRY' };
const path = '/feeds/press_monetary.xml';
const check = (src) => policyReleases(Buffer.from(src), path);
const bad = (code) => (error) => error.code === code;
const result = (r, i = 0) => r.data.publicEvents.results[i];
test('policy and issuer operations require explicit independent enablement and reject unrequested network features before access', async () => {
  const provider = createProviders(
    { sec: { enabled: false }, federalreserve: { enabled: false } },
    { fetchImpl: async () => assert.fail('no I/O') },
  );
  for (const [op, q] of [
    [disclosures, company],
    [policy, mac],
  ]) {
    await assert.rejects(provider.request(op, q), bad('UNCONFIGURED'));
    await assert.rejects(
      provider.request(op, { ...q, url: 'https://invalid.example/' }),
      bad('INVALID_INPUT'),
    );
    assert.equal(provider.capabilities().find((c) => c.operation === op).configured, false);
  }
  const value = { source: 'federalreserve', path, params: {}, headers: {} };
  for (const mutation of [
    { path: '/feeds/feeds.htm' },
    { path: '/other/../feeds/press_monetary.xml' },
    { path: '/feeds/press_monetary.xml?mode=1' },
    { headers: { accept: 'other' } },
    { params: { id: 'A' } },
  ])
    assert(!ReadTransportRequestSchema.safeParse({ ...value, ...mutation }).success);
  assert(ReadTransportRequestSchema.safeParse(value).success);
});

test('two distinct Board channels have allowlisted GETs, no credential and no synthesized effective date', async () => {
  const { calls, run } = sources();
  const b = await run(query(['INDUSTRY', 'MACRO']), ctx);
  assert.equal(b.status, 'COMPLETE');
  assert.deepEqual(b.effects, []);
  assert(!b.submitted);
  assert.deepEqual(
    calls.map((v) => v.url),
    [
      'https://www.federalreserve.gov/feeds/press_bcreg.xml',
      'https://www.federalreserve.gov/feeds/press_monetary.xml',
    ],
  );
  for (const { init } of calls) {
    assert.equal(init.redirect, 'error');
    assert.equal(init.method, 'GET');
    assert.deepEqual(Object.keys(init.headers), ['accept']);
  }
  for (const i of [0, 1]) {
    const p = result(b, i).read;
    assert.equal(p.source, 'federalreserve');
    assert(!p.asOf);
    assert.equal(p.mode, 'live');
    assert(Number.isSafeInteger(p.data.readDurationMs));
    const r = p.data.rows[0];
    assert.equal(r.title, 'Official & public A B "test"');
    assert.equal(r.category, i ? 'MACRO' : 'INDUSTRY');
    assert.equal(r.publishedAt, '2024-05-08T19:00:00.000Z');
    assert.equal(r.url, r.sourceId);
    assert.equal('occurredOn' in r, false);
    assert(!JSON.stringify(p).includes('untrusted'));
  }
});

test('flat RSS requires well-formed, unique, unambiguous and bounded fields, XML entities and UTF-8', () => {
  const v = policySample();
  assert.equal(check('\ufeff' + v)[0].title, 'Official & public A B "test"');
  assert.equal(
    check(v.replace(title, '<![CDATA[Quoted &amp; text]]>'))[0].title,
    'Quoted &amp; text',
  );
  const item = v.match(/<item>.*<\/item>/)[0];
  for (const text of [
    v.replace('<rss', '<!DOCTYPE rss [<!ENTITY x "data">]><rss'),
    v.replace(title, '&bad;'),
    v.replace(title, '&#xDFFF;'),
    v.replace(title, 'text <b>nested</b>'),
    v.replace('Wed, 8', 'Fri, 8'),
    v.replace('8 May', '31 Feb'),
    v.replace(' GMT', ' PST'),
    v.replace('19:00:00', '19:60:00'),
    v.replace('guid>', 'guid x="1">'),
    v.replace('monetary2024', 'foo2024'),
    v.replaceAll('www.federalreserve.gov/newsevents', 'www.federalreserve.gov.example/newsevents'),
    v.replaceAll('monetary2024', 'bcreg2024'),
    v.replace('Monetary Policy', 'Other'),
    v.replace('monetary20240508', 'monetary20240401'),
    v.replace('<item>', '<item><title>hidden</title>'),
    v.replace(item, item + item),
    v + '</rss>',
    v.replace('</channel>', ''),
    v.replace(title, 'x'.repeat(1001)),
    policySample(true),
  ])
    assert.throws(() => check(text));
  assert.throws(() => policyReleases(new Uint8Array([255]), path));
  assert.throws(() => policyReleases(new Uint8Array(524289), path));
  assert.throws(() => policyReleases(Buffer.from(v), '/other'));
});

test('recent disclosure identity, filing, earliest event and amendment remain independent of publication', async () => {
  const { provider, calls } = sources();
  const x = await provider.request(disclosures, company);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://data.sec.gov/submissions/CIK0000000123.json');
  assert.equal(x.source, 'sec');
  assert.equal(x.asOf, null);
  assert.equal(x.data.matched, 2);
  const [a, b] = x.data.rows;
  assert.deepEqual([a.form, b.form], ['8-K/A', '8-K']);
  assert.deepEqual([a.sourceId, b.sourceId], [revision, original]);
  assert.equal(a.occurredOn, '2024-01-17');
  assert.equal(a.filedOn, '2024-03-08');
  assert.equal(a.revisedAt, a.acceptedAt);
  assert(!b.revisedAt);
  assert(!('publishedAt' in a));
  assert(!('original' in a));
  assert.deepEqual(a.items, ['1.05', '7.01', '9.01']);
  assert.equal(a.url, 'https://www.sec.gov/Archives/edgar/data/123/000000012324000099/change.htm');
});

test('issuer mismatch, duplicate accession, and uneven recent filing arrays cannot return official cards', async () => {
  for (const patch of [
    (v) => {
      v.cik = '0000000124';
    },
    (v) => {
      v.tickers = ['BBB'];
    },
    (v) => {
      v.filings.recent.items.pop();
    },
    (v) => {
      v.filings.recent.primaryDocument.pop();
    },
    (v) => {
      v.filings.recent.accessionNumber[0] = original;
    },
  ]) {
    const index = sampleIndex();
    patch(index);
    await assert.rejects(
      sources({ index }).provider.request(disclosures, company),
      bad('UPSTREAM_SCHEMA'),
    );
  }
});
test('unsafe filenames, malformed item codes and unusable dates count as gaps, never as events', async () => {
  for (const [key, value] of [
    ['primaryDocument', '../else.htm'],
    ['items', '<1.05>'],
    ['reportDate', '2024-02-31'],
    ['reportDate', '2025-01-01'],
    ['acceptanceDateTime', '2024-01-01'],
    ['accessionNumber', ''],
  ]) {
    const index = sampleIndex();
    index.filings.recent[key][0] = value;
    const b = await sources({ index }).run(query(['COMPANY']), ctx);
    assert.equal(b.status, 'PARTIAL');
    const p = result(b).read;
    assert.equal(p.complete, false);
    assert.equal(p.data.skipped, 1);
    assert.deepEqual(
      p.data.rows.map((r) => r.sourceId),
      [original],
    );
  }
  const index = sampleIndex();
  index.filings.recent.reportDate[0] = '';
  delete index.filings.recent.items;
  const r = await sources({ index }).provider.request(disclosures, company);
  assert.equal(r.data.rows[0].occurredOn, null);
  assert.deepEqual(r.data.rows[0].items, []);
});

test('response binding rejects mismatched issuer, category, URL, source and invented as-of time or revision', async () => {
  const sec = await sources().provider.request(disclosures, company);
  const fed = await sources().provider.request(policy, mac);
  assert(matchesProviderResponse(disclosures, company, sec));
  assert(matchesProviderResponse(policy, mac, fed));
  assert(!matchesProviderResponse(policy, ind, fed));
  assert(!matchesProviderResponse(disclosures, { ...company, symbol: 'BAD' }, sec));
  for (const patch of [
    (p) => {
      p.data.rows[0].revisedAt = null;
    },
    (p) => {
      p.data.rows[0].cik = '0000000124';
    },
    (p) => {
      p.data.rows[0].url = 'https://example.com';
    },
    (p) => {
      p.data.feed = 'https://invalid.example';
    },
    (p) => {
      p.asOf = p.receivedAt;
    },
    (p) => {
      p.source = 'federalreserve';
    },
    (p) => {
      p.mode = 'synthetic';
    },
    (p) => {
      p.receivedAt = '2020-01-01T00:00:00Z';
    },
    (p) => {
      p.data.rows.push(p.data.rows[0]);
      p.data.matched++;
    },
    (p) => {
      p.data.readDurationMs = -1;
    },
  ]) {
    const copy = structuredClone(sec);
    patch(copy);
    assert(!EventReadSchema.safeParse(copy).success);
  }
});

test('event searches require strict categories and a company identity only for issuer queries', () => {
  for (const categories of [[], ['MACRO', 'MACRO'], ['OTHER']])
    assert(!PublicEventQuerySchema.safeParse({ categories }).success);
  for (const payload of [
    { categories: ['COMPANY'] },
    { categories: ['INDUSTRY'], company },
    { categories: ['COMPANY'], company: { ...company, cik: '0000000000' } },
    { categories: ['COMPANY'], company: { ...company, symbol: 'a/../b' } },
  ])
    assert(!PublicEventQuerySchema.safeParse(payload).success);
  for (const filter of [
    { keyword: '  ' },
    { from: '2024-01-02', to: '2024-01-01' },
    { from: '2024-02-31' },
    { dateField: 'receivedAt' },
    { url: 'other' },
  ])
    assert(!PublicEventQuerySchema.safeParse(query(['MACRO'], filter).publicEvents).success);
});

test('market scope, exclusive requests, missing feeds and untrusted fixture modes are handled independently', async () => {
  const { calls, run } = sources();
  const q = query(['COMPANY']);
  for (const [input, allowedScopes] of [
    [q, []],
    [q, ['compute', 'trade']],
    [{ ...q, symbols: ['AAA'] }, ['market']],
    [{ ...q, screen: { category: 'active' } }, ['market']],
    [{ ...q, calendarFile: true }, ['market', 'files']],
    [{ ...q, securityReview: true }, ['market']],
  ]) {
    const r = await run(input, { allowedScopes });
    assert.equal(r.status, 'BLOCKED');
    assert.equal(r.data, null);
    assert(!r.submitted);
  }
  assert.equal(calls.length, 0);
  const missing = await runTask({})(query(), ctx);
  assert.equal(missing.status, 'PARTIAL');
  assert(missing.data.publicEvents.results.every((s) => s.issue === 'UNAVAILABLE'));
  const source = await sources().provider.request(disclosures, company);
  for (const [pick, expected] of [
    [{ ...source, mode: 'synthetic' }, 'UNVERIFIED'],
    [{ ...source, asOf: source.receivedAt }, 'INVALID_SOURCE'],
    [{ ...source, source: 'fmp' }, 'INVALID_SOURCE'],
  ]) {
    const b = await runTask({ disclosures: async () => pick })(q, ctx);
    assert.equal(result(b).issue, expected);
    assert.equal(result(b).read, null);
    assert.deepEqual(b.sources, []);
  }
});

test('one failed feed leaves other verified sources available and never substitutes samples', async () => {
  const { run } = sources({ industry: 'invalid' });
  const b = await run(query(), ctx);
  assert.equal(b.status, 'PARTIAL');
  assert(result(b).read);
  assert(!result(b, 1).read);
  assert(result(b, 2).read);
  assert.deepEqual(
    b.sources.map((s) => s.source),
    ['federalreserve', 'sec'],
  );
  assert(b.sources.every((s) => s.asOf === null));
  assert(!b.submitted);
  assert.deepEqual(b.effects, []);
});
test('same-day and amended filings remain separate on both sides of inclusive date windows', async () => {
  const { run } = sources();
  const b = await run(query(['COMPANY']), ctx);
  const [a, d] = result(b).read.data.rows;
  const on = (row, dateField, day) => matchesEventFilter(row, { dateField, from: day, to: day });
  assert(on(a, 'OCCURRENCE', '2024-01-17') && on(d, 'OCCURRENCE', '2024-01-17'));
  assert(!on(a, 'FILING', '2024-01-17') && on(a, 'FILING', '2024-03-08'));
  assert(!on(a, 'PUBLICATION', '2024-03-08') && on(a, 'ACCEPTANCE', '2024-03-08'));
  assert(!on(d, 'REVISION', '2024-01-18') && on(a, 'REVISION', '2024-03-08'));
  const early = { ...a, occurredOn: null };
  assert(!matchesEventFilter(early, { dateField: 'OCCURRENCE' }));
  assert(matchesEventFilter(early, {}));
});
test('task search accepts multiple literal terms, item codes and labels and preserves exclusion counts for the agent', async () => {
  const { run } = sources();
  const filtered = { keyword: 'AAA 重大网络安全 7.01', dateField: 'REVISION' };
  const b = await run(query(['COMPANY'], filtered), { ...ctx, fromModel: true });
  const packet = result(b).read;
  assert.equal(packet.data.matched, 2);
  assert.equal(packet.data.excluded, 1);
  assert.equal(packet.data.skipped, 0);
  assert.equal(packet.data.rows[0].sourceId, revision);
  assert(matchesEventFilter(packet.data.rows[0], { keyword: '監管' }) === false);
  assert(matchesEventFilter(packet.data.rows[0], { keyword: 'regulation FD' }));
  assert(matchesEventFilter(packet.data.rows[0], { keyword: '公平揭露' }));
  const shown = presentTaskResult(b, 32768, 0);
  assert(shown.includes(revision) && !shown.includes(original));
  assert.equal(
    result(await run(query(['COMPANY'], { keyword: '.*' }), ctx)).read.data.rows.length,
    0,
  );
});
test('public task output cannot be relabeled for a different category, source query or search condition', async () => {
  const { run } = sources();
  const b = await run(query(['COMPANY']), ctx);
  const report = b.data.publicEvents;
  assert(PublicEventsReportSchema.safeParse(report).success);
  for (const patch of [
    (v) => {
      v.query.company.symbol = 'BBB';
    },
    (v) => {
      v.results[0].category = 'MACRO';
    },
    (v) => {
      v.results[0].issue = 'UNVERIFIED';
    },
    (v) => {
      v.results.pop();
    },
    (v) => {
      v.query.filter = { dateField: 'REVISION' };
    },
  ]) {
    const copy = structuredClone(report);
    patch(copy);
    assert(!PublicEventsReportSchema.safeParse(copy).success);
  }
});
test('cancellation between public categories prevents later source reads', async () => {
  const controller = new AbortController();
  let extra = 0;
  const run = runTask({
    policy: async () => {
      controller.abort();
      return {};
    },
    disclosures: async () => {
      extra++;
      return {};
    },
  });
  await assert.rejects(run(query(['MACRO', 'COMPANY']), { ...ctx, signal: controller.signal }));
  assert.equal(extra, 0);
});
