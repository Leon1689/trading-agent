import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProviders } from '../providers.js';
import {
  FilingQuerySchema,
  FilingReportSchema,
  SecPacketSchema,
} from '../../contracts/src/filings.ts';
import { ReadTransportRequestSchema } from '../../contracts/src/read-transport.ts';
import { filingMeasures } from '../../domain/src/filing-metrics.ts';
import {
  period,
  seller,
  second,
  primary,
  amended,
  price,
  query,
  request,
  accepted,
  filingSample,
  packet,
  run,
} from './filing-fixture.js';
const lookup = { ...period, ...seller };
const op = 'market.filings';
const scenario = (c = seller, p = price) => ({ ...c, valuation: p });
const cell = (p, key) => p.data.facts.find((f) => f.id === key);
const code = (expected) => (e) => e.code === expected;
test('filing reads require deployment opt-in, fixed SEC paths, bounded bodies and no caller credentials', async () => {
  let attempts = 0;
  const fetchImpl = async () => {
    attempts++;
    return new Response('{}');
  };
  await assert.rejects(
    createProviders({}, { fetchImpl }).request(op, lookup),
    code('UNCONFIGURED'),
  );
  const provider = createProviders({ sec: { enabled: true } }, { fetchImpl });
  for (const extra of [
    { cik: '../10' },
    { symbol: 'AAA/USD' },
    { baseUrl: 'https://invalid.test' },
    { valuation: price },
    { accession: 'x' },
    { from: '2024-02-30' },
  ])
    await assert.rejects(provider.request(op, { ...lookup, ...extra }), code('INVALID_INPUT'));
  assert.equal(attempts, 0);
  const ref = { source: 'sec', path: '/submissions/CIK0000000001.json', params: {}, headers: {} };
  assert(ReadTransportRequestSchema.safeParse(ref).success);
  for (const change of [
    { path: '/submissions/CIK0000000001.json?a=b' },
    { path: '/api/xbrl/frames/test.json' },
    { params: { key: 'x' } },
    { headers: { accept: 'text/html' } },
    { headers: { 'user-agent': 'alternate' } },
  ])
    assert(!ReadTransportRequestSchema.safeParse({ ...ref, ...change }).success);
  const tooLarge = createProviders(
    { sec: { enabled: true } },
    { fetchImpl: async () => new Response('{}', { headers: { 'content-length': '100000000' } }) },
  );
  await assert.rejects(tooLarge.request(op, lookup), code('RESPONSE_TOO_LARGE'));
});
test('filing provider keeps exact raw decimal lexemes and ties the filing to issuer, accepted time and row number', async () => {
  const { index, facts, gaap } = filingSample();
  gaap.NetIncomeLoss.units.USD[0].val = 'replace-raw';
  const calls = [];
  const provider = createProviders(
    { sec: { enabled: true } },
    {
      fetchImpl: async (url, opts) => {
        calls.push([url, opts]);
        return new Response(
          url.pathname.includes('submissions')
            ? JSON.stringify(index)
            : JSON.stringify(facts).replace(
                '"replace-raw"',
                '9007199254740993.123456789012345678901234',
              ),
        );
      },
    },
  );
  const v = await provider.request(op, lookup);
  assert.equal(v.asOf, accepted);
  assert.equal(v.complete, true);
  assert.deepEqual(
    calls.map((r) => r[0].href),
    [
      'https://data.sec.gov/submissions/CIK0000000001.json',
      'https://data.sec.gov/api/xbrl/companyfacts/CIK0000000001.json',
    ],
  );
  for (const [, opts] of calls) {
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'error');
    assert.deepEqual(Object.keys(opts.headers).sort(), ['accept', 'user-agent']);
    assert.match(opts.headers['user-agent'], /^trading-agent\//);
  }
  assert.equal(cell(v, 'netIncome').value, '9007199254740993.123456789012345678901234');
  assert.equal(cell(v, 'eps').value, '1.200');
  assert.equal(cell(v, 'cash').value, '0');
  assert.equal(cell(v, 'netIncome').index, 0);
  assert.equal(v.data.selected, primary);
  assert.equal(
    v.data.candidates[0].url,
    'https://www.sec.gov/Archives/edgar/data/1/000000000125000001/report-2024.htm',
  );
});
test('filing issuer, disclosure metadata, links and report dates never fall back to unrelated rows', async () => {
  for (const change of [
    (s) => (s.index.cik = second.cik),
    (s) => (s.index.tickers = ['BBB']),
    (s) => (s.facts.cik = 2),
  ])
    await assert.rejects(packet(lookup, change), code('ISSUER_MISMATCH'));
  for (const change of [
    (s) => (s.recent.primaryDocument = []),
    (s) => (s.recent.primaryDocument = ['../../secret']),
    (s) => (s.recent.filingDate = ['2025-02-30']),
    (s) => (s.facts.facts = {}),
  ])
    await assert.rejects(packet(lookup, change), code('UPSTREAM_SCHEMA'));
  await assert.rejects(
    packet(lookup, (s) => (s.recent.acceptanceDateTime = ['2099-02-01T10:00:00Z'])),
    code('FUTURE_FILING'),
  );
  const different = await packet(lookup, (s) => (s.recent.reportDate = ['2023-12-31']));
  assert.equal(different.data.state, 'NO_PERIOD');
  assert.deepEqual(different.data.otherPeriods, ['2023-12-31']);
  assert.equal(different.data.factsReceivedAt, null);
  const annual = await packet(lookup, (s) => (s.recent.form = ['10-Q']));
  assert.equal(annual.data.selected, null);
  const q = await packet(
    { ...lookup, period: 'Q2', from: '2024-04-01', to: '2024-06-30' },
    (s) => (s.gaap.NetIncomeLoss.units.USD[0].start = '2024-01-01'),
  );
  assert.equal(cell(q, 'netIncome').status, 'PERIOD_MISMATCH');
  assert.equal(cell(q, 'currentAssets').status, 'AVAILABLE');
});
test('filing amendment selection requires an explicit accession and does not backfill from the base report', async () => {
  const revise = ({ recent, gaap }) => {
    for (const values of Object.values(recent)) values.push(values[0]);
    recent.accessionNumber[1] = amended;
    recent.form[1] = '10-K/A';
    recent.primaryDocument[1] = 'amend.htm';
    const rows = gaap.NetIncomeLoss.units.USD;
    rows.push({ ...rows[0], val: '19.6', accn: amended, form: '10-K/A' });
  };
  const ambiguous = await packet(lookup, revise);
  assert.equal(ambiguous.data.state, 'CHOOSE_REVISION');
  assert.equal(ambiguous.data.candidates.length, 2);
  assert.equal(ambiguous.data.facts.length, 0);
  assert.equal(
    (await packet({ ...lookup, accession: '0000000001-25-999999' }, revise)).data.state,
    'UNKNOWN_ACCESSION',
  );
  const revised = await packet({ ...lookup, accession: amended }, revise);
  assert.equal(cell(revised, 'netIncome').value, '19.6');
  assert.equal(cell(revised, 'revenue').status, 'MISSING');
  const initial = await packet({ ...lookup, accession: primary }, revise);
  assert.equal(cell(initial, 'netIncome').value, '20');
  const task = await run(request([{ ...seller, accession: amended }]), (q) => packet(q, revise));
  assert(task.data.filingReport.companies[0].findings.includes('MULTIPLE_FILINGS'));
});
test('filing cells distinguish absent, wrong units, dates, conflicting tags, duplicate observations and malformed values', async () => {
  const v = await packet(lookup, ({ gaap: g }) => {
    delete g.Assets;
    g.NetIncomeLoss.units.CAD = g.NetIncomeLoss.units.USD;
    delete g.NetIncomeLoss.units.USD;
    g.Revenues = g.RevenueFromContractWithCustomerExcludingAssessedTax;
    g.StockholdersEquity.units.USD[0].start = period.from;
    g.Liabilities.units.USD[0].val = '4.5e5';
    g.CashAndCashEquivalentsAtCarryingValue.units.USD[0].accn = amended;
    g.EarningsPerShareDiluted.units['USD/shares'].push({
      ...g.EarningsPerShareDiluted.units['USD/shares'][0],
    });
    g.AssetsCurrent.units.USD[0].filed = '2025-02-12';
  });
  for (const [metric, want] of Object.entries({
    totalAssets: 'MISSING',
    netIncome: 'CURRENCY_MISMATCH',
    revenue: 'CONFLICT',
    equity: 'PERIOD_MISMATCH',
    totalLiabilities: 'INVALID',
    cash: 'MISSING',
    eps: 'CONFLICT',
    currentAssets: 'INVALID',
  })) {
    const fact = cell(v, metric);
    assert.equal(fact.status, want);
    assert.equal(fact.value, null);
  }
  assert.deepEqual(cell(v, 'netIncome').otherUnits, ['CAD']);
  assert.equal(v.complete, false);
  const alt = await packet(lookup, ({ gaap: g }) => {
    g.PaymentsToAcquireProductiveAssets = g.PaymentsToAcquirePropertyPlantAndEquipment;
    delete g.PaymentsToAcquirePropertyPlantAndEquipment;
  });
  assert.equal(cell(alt, 'capex').tag, 'PaymentsToAcquireProductiveAssets');
});
test('filing query keeps exact dates, unique issuers and positive time-stamped market cap scenarios', () => {
  for (const v of [
    query([]),
    query([seller, seller]),
    query([{ ...seller, symbol: 'BBB' }, seller]),
    query([{ ...seller, cik: second.cik }, second]),
    query([scenario(seller, { ...price, marketCap: '0.0' })]),
    query([scenario(seller, { ...price, marketCap: '-1' })]),
    query([scenario(seller, { ...price, asOf: '2025-02-14T16:05:00' })]),
    { ...query(), to: '2024-06-30' },
    { ...query(), period: 'Q3' },
    { ...query(), currency: 'EUR/USD' },
    { ...query(), from: '2024-01-00' },
  ])
    assert(!FilingQuerySchema.safeParse(v).success);
  const many = Array.from({ length: 9 }, (_, i) => ({
    symbol: 'X' + i,
    cik: String(i + 8).padStart(10, '0'),
  }));
  assert(FilingQuerySchema.safeParse(query(many.slice(0, 8))).success);
  assert(!FilingQuerySchema.safeParse(query(many)).success);
});
test('filing measures use exact signed arithmetic, six-place half-up ratios and do not substitute zero for missing facts', () => {
  const m = (overrides) =>
    filingMeasures(
      Object.entries(overrides).map(([id, value]) => ({ id, value, tag: null })),
      {
        currency: 'USD',
        annual: true,
        acceptedAt: accepted,
        now: Date.parse(price.asOf),
        multiple: false,
        valuation: price,
      },
    );
  const a = m({
    revenue: '2000000',
    netIncome: '-1',
    operatingIncome: '1',
    operatingCashFlow: '9007199254740993.01',
    capex: '9007199254740993.02',
  });
  assert.equal(a.ratios[0].value, '0.000001');
  assert.equal(a.ratios[1].value, '-0.000001');
  assert.equal(a.freeCashFlow, '-0.01');
  assert.equal(a.ratios[4].status, 'MISSING');
  assert.equal(a.ratios[6].status, 'NON_POSITIVE_DENOMINATOR');
  const b = m({
    revenue: '200',
    operatingIncome: '-1',
    netIncome: '12',
    operatingCashFlow: '-1',
    currentAssets: '10',
    currentLiabilities: '11',
    equity: '0',
    capex: '-1',
  });
  for (const flag of [
    'OPERATING_LOSS',
    'CASH_BELOW_EARNINGS',
    'NEGATIVE_CASH_FLOW',
    'NON_POSITIVE_EQUITY',
    'CURRENT_COVERAGE_BELOW_ONE',
    'INVALID_OUTFLOW',
    'VALUATION_UNVERIFIED',
  ])
    assert(b.findings.includes(flag), flag);
  assert.equal(b.freeCashFlow, null);
  assert.equal(b.ratios[7].status, 'NON_POSITIVE_DENOMINATOR');
});
test('filing valuation separates non-annual, foreign, earlier, future and nonpositive denominators from comparable multiples', async () => {
  for (const [override, reason] of [
    [{ currency: 'CAD' }, 'CURRENCY_MISMATCH'],
    [{ asOf: '2025-02-14T16:04:59Z' }, 'VALUATION_TIME'],
    [{ asOf: '2099-01-01T00:00:00Z' }, 'VALUATION_TIME'],
  ]) {
    const r = await run(request([scenario(seller, { ...price, ...override })]));
    const report = r.data.filingReport;
    assert(!report.complete && !report.valuationComparable);
    assert(
      report.companies[0].ratios.slice(6).every((v) => v.status === reason && v.value === null),
    );
  }
  const quarterly = await run({
    question: 'Q2',
    filingResearch: { ...query([scenario()]), period: 'Q2', from: '2024-04-01', to: '2024-06-30' },
  });
  assert(
    quarterly.data.filingReport.companies[0].ratios
      .slice(6)
      .every((m) => m.status === 'NOT_ANNUAL'),
  );
  const noIncome = await run(request([scenario()]), (q) =>
    packet(q, (s) => (s.gaap.NetIncomeLoss.units.USD[0].val = '0')),
  );
  assert.equal(noIncome.data.filingReport.valuationComparable, false);
  assert.equal(
    noIncome.data.filingReport.companies[0].ratios[6].status,
    'NON_POSITIVE_DENOMINATOR',
  );
});
test('filing comparison requires the same instant for all issuers, keeps time zones and never sends scenarios upstream', async () => {
  const calls = [];
  const r = await run(
    request([scenario(), scenario(second, { ...price, asOf: '2025-02-14T11:05:01-05:00' })]),
    (q) => {
      calls.push(q);
      return packet(q);
    },
  );
  assert.equal(r.status, 'COMPLETE');
  assert.equal(r.submitted, false);
  assert.deepEqual(r.effects, []);
  assert.deepEqual(calls, [lookup, { ...period, ...second }]);
  const report = r.data.filingReport;
  assert(report.valuationComparable);
  assert.equal(report.companies[0].freeCashFlow, '18');
  assert.deepEqual(
    report.companies[0].ratios.map((v) => v.value),
    [
      '0.120000',
      '0.100000',
      '0.150000',
      '1.500000',
      '1.500000',
      '0.833333',
      '50.025025',
      '20.010010',
      '5.002503',
    ],
  );
  const other = await run(
    request([scenario(), scenario(second, { ...price, asOf: '2025-02-14T16:05:02Z' })]),
  );
  assert.equal(other.status, 'PARTIAL');
  assert(!other.data.filingReport.valuationComparable);
  assert(!other.data.filingReport.complete);
  assert(other.missing.some((v) => v.reason === 'VALUATION_AS_OF_MISMATCH'));
});
test('filing task isolates one broken provider response, untrusted source and selection leakage', async () => {
  const broken = await run(request(), async (q) => {
    if (q.symbol === 'BBB') throw Error('private provider text');
    return packet(q);
  });
  assert.equal(broken.status, 'PARTIAL');
  assert.equal(broken.data.filingReport.companies[0].packet.selected, primary);
  assert.equal(broken.data.filingReport.companies[1].reason, 'DATA_UNAVAILABLE');
  assert(!JSON.stringify(broken).includes('private provider text'));
  for (const change of [
    (p) => (p.data.requested.symbol = 'ZZZ'),
    (p) => (p.data.candidates[0].url = 'https://example.org/file'),
    (p) => (p.mode = 'live'),
    (p) => {
      p.mode = 'live';
      p.source = 'sec';
      p.asOf = price.asOf;
    },
    (p) => (p.data.factsReceivedAt = '2099-02-01T00:00:00Z'),
  ]) {
    const r = await run(request([seller]), async (q) => {
      const v = await packet(q);
      change(v);
      return v;
    });
    assert.equal(r.data.filingReport.companies[0].packet, null);
    assert.equal(r.data.filingReport.companies[0].mode, 'UNAVAILABLE');
    assert.equal(r.sources.length, 0);
  }
});
test('filing result rejects mismatched issuers, phantom values, links, ratio order, timestamps and execution flags', async () => {
  const r = (await run()).data.filingReport;
  assert(FilingReportSchema.safeParse(r).success);
  for (const change of [
    (v) => (v.executionAllowed = true),
    (v) => (v.generatedAt = '2024-01-01T00:00:00Z'),
    (v) => v.companies.reverse(),
    (v) => (v.complete = true),
    (v) => (v.valuationComparable = true),
    (v) => (v.companies[0].packet.facts[0].index = null),
    (v) => (v.companies[0].packet.facts[0].tag = 'Assets'),
    (v) => (v.companies[0].packet.candidates[0].url = 'https://invalid.test'),
    (v) => (v.companies[0].packet.facts[1].status = 'INVALID'),
    (v) => v.companies[0].ratios.reverse(),
    (v) => Object.assign(v.companies[0].ratios[6], { status: 'AVAILABLE', value: '2.000000' }),
    (v) => (v.companies[0].findings = []),
  ]) {
    const c = structuredClone(r);
    change(c);
    assert(!FilingReportSchema.safeParse(c).success, String(change));
  }
  const candidate = structuredClone(r.companies[0].packet);
  candidate.selected = null;
  assert(!SecPacketSchema.safeParse(candidate).success);
});

test('filing sign anomaly invalidates completeness without suppressing the disclosed purchase amount', async () => {
  const r = await run(request([scenario()]), (q) =>
    packet(q, (s) => (s.gaap.PaymentsToAcquirePropertyPlantAndEquipment.units.USD[0].val = '-5')),
  );
  assert.equal(r.status, 'PARTIAL');
  assert(r.missing.some((x) => x.reason === 'CASH_FLOW_DIFFERENCE_UNAVAILABLE'));
  const row = r.data.filingReport.companies[0];
  assert.equal(row.freeCashFlow, null);
  assert.equal(row.packet.facts.find((f) => f.id === 'capex').value, '-5');
  assert(row.findings.includes('INVALID_OUTFLOW'));
  assert.equal(r.data.filingReport.complete, false);
  await assert.rejects(
    packet(lookup, (s) => (s.recent.filingDate = ['2024-12-29'])),
    code('UPSTREAM_SCHEMA'),
  );
});

test('filing calculation provenance binds all ten measures to actual inputs, keeps old reports and rejects substituted per-share formulas', async () => {
  const outcome = await run(request([scenario(seller, { ...price, marketCap: '1000' })]));
  const r = outcome.data.filingReport;
  assert.deepEqual(r.calculations, {
    operatingMargin: 'operatingIncome / revenue',
    netMargin: 'netIncome / revenue',
    cashMargin: 'operatingCashFlow / revenue',
    cashConversion: 'operatingCashFlow / netIncome',
    currentRatio: 'currentAssets / currentLiabilities',
    liabilitiesToAssets: 'totalLiabilities / totalAssets',
    priceEarnings: 'valuation.marketCap / netIncome',
    priceBook: 'valuation.marketCap / equity',
    priceSales: 'valuation.marketCap / revenue',
    freeCashFlow: 'operatingCashFlow - capex',
  });
  const c = r.companies[0];
  const disclosed = Object.fromEntries(c.packet.facts.map((row) => [row.id, row.value]));
  const raw = { ...disclosed, 'valuation.marketCap': r.requested.companies[0].valuation.marketCap };
  for (const ratio of c.ratios) {
    const [numerator, denominator] = r.calculations[ratio.id].split(' / ');
    assert.equal((Number(raw[numerator]) / Number(raw[denominator])).toFixed(6), ratio.value);
  }
  assert.equal(c.freeCashFlow, String(Number(raw.operatingCashFlow) - Number(raw.capex)));
  assert.equal(c.ratios.find((v) => v.id === 'priceEarnings').value, '50.000000');
  for (const change of [
    (v) => {
      v.priceEarnings = 'sharePrice / eps';
    },
    (v) => {
      delete v.cashMargin;
    },
    (v) => {
      v.ignored = 'untrusted';
    },
    (v) => {
      v.priceBook = v.priceSales;
    },
    (v) => {
      v.currentRatio = 'currentLiabilities / currentAssets';
    },
  ]) {
    const bad = structuredClone(r);
    change(bad.calculations);
    assert.equal(FilingReportSchema.safeParse(bad).success, false);
  }
  const legacy = structuredClone(r);
  delete legacy.calculations;
  assert.deepEqual(FilingReportSchema.parse(legacy), legacy);
});

test('filing arithmetic guard rejects substituted values even when the ratio status and units remain correct', async () => {
  const r = (await run(request([scenario(), scenario(second)]))).data.filingReport;
  for (let i = 0; i < 9; i++) {
    const altered = structuredClone(r);
    altered.companies[0].ratios[i].value = '22222.111111';
    assert.equal(FilingReportSchema.safeParse(altered).success, false, 'index ' + i);
  }
  for (const amount of ['17.999999999999999999999999', '19', '1e30', '--2', '3'.repeat(150)]) {
    const altered = structuredClone(r);
    altered.companies[0].freeCashFlow = amount;
    assert.equal(FilingReportSchema.safeParse(altered).success, false, amount);
  }
  const malformed = structuredClone(r);
  malformed.companies[0].packet.facts[1].value = 'bad';
  assert.equal(FilingReportSchema.safeParse(malformed).success, false);
});
test('wire ratios use signed half-up intervals and exact outflows at 24 fractional digits', async () => {
  const { cashDifferenceMatches, sixPlaceRatioMatches: accept } =
    await import('../../contracts/src/filing-arithmetic.ts');
  for (const [n, d, want] of [
    ['-0.0000005', '1', '-0.000001'],
    ['0.0000005', '1', '0.000001'],
    ['-0.000000499999999999999999', '1', '0.000000'],
    ['0.1234565', '1', '0.123457'],
    ['0', '1', '0.000000'],
    [
      '23456789012345678901234567890123',
      '0.000000000000000000000001',
      '23456789012345678901234567890123' + '0'.repeat(24) + '.000000',
    ],
  ])
    assert(accept(n, d, want), n);
  for (const [n, d, value] of [
    ['-0.0000005', '1', '0.000000'],
    ['1', '3', '0.333334'],
    ['0', '1', '-0.000000'],
    ['1', '0', '1.000000'],
    ['1', '-2', '-0.500000'],
    [null, '2', '0.000000'],
    ['1', '2', 'bad'],
  ])
    assert(!accept(n, d, value));
  assert(cashDifferenceMatches('0.000000000000000000000001', '1', '-0.999999999999999999999999'));
  assert(!cashDifferenceMatches('1', '-1', '2'));
  assert(cashDifferenceMatches(null, '2', null));
});
