import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskRuntime } from '../task-composition.js';
import { createProviders } from '../providers.js';
import { period, filingSample, amended } from './filing-fixture.js';
import { readLatestFiling } from '../../infrastructure/src/sec-latest.ts';
import { matchesCompanyFiling } from '../../contracts/src/company-brief.ts';
import { createNativeToolBridge } from '../../agent-runtime/src/native-tool-bridge.ts';
import { currentTurnAnswer } from '../../agent-runtime/src/conversation-result.ts';

const identity = { symbol: 'AAPL', cik: '0000320193' };
const query = { ...identity, view: 'ANNUAL' };
const lookup = {
  question: 'Latest annual report',
  companyBrief: { symbol: 'AAPL', view: 'ANNUAL' },
};
function fixture(change) {
  const paths = [];
  const sample = filingSample({ ...period, ...identity });
  change?.(sample);
  const transport = {
    get: async (source, path) => {
      paths.push(path);
      assert.equal(source, 'sec');
      return path.startsWith('/submissions/') ? sample.index : sample.facts;
    },
  };
  return { transport, paths, sample };
}
function market(allowedScopes = ['market', 'compute']) {
  const f = fixture();
  const accesses = [];
  const providers = {
    async request(name, input) {
      accesses.push(name);
      assert.equal(name, 'market.companyBrief');
      assert.deepEqual(input, query);
      return readLatestFiling(f.transport, input);
    },
  };
  const host = createTaskRuntime({ providers });
  const tools = host.modelTools({ allowedScopes });
  const research = tools.find((t) => t.name === 'research_market');
  return { tools, accesses, ...f, research };
}
test('an annual report needs no model-generated period or CIK and is tied to exactly two public observations', async () => {
  const f = market();
  assert.equal(f.tools.length, 10);
  const response = await f.research.execute('sample-1', lookup);
  const result = response.details;
  assert.equal(result.submitted, false);
  assert.deepEqual(result.effects, []);
  assert.equal(result.status, 'PARTIAL');
  assert.deepEqual(f.paths, [
    '/submissions/CIK0000320193.json',
    '/api/xbrl/companyfacts/CIK0000320193.json',
  ]);
  const company = result.data.filingReport.companies[0];
  assert.equal(company.packet.requested.to, period.to);
  assert.equal(company.packet.facts.find((i) => i.id === 'netIncome').value, '20');
  assert.ok(
    Date.parse(company.packet.indexReceivedAt) <= Date.parse(company.packet.factsReceivedAt),
  );
  assert.equal(matchesCompanyFiling(query, company.packet), true);
  for (const patch of [{ cik: '0000320194' }, { symbol: 'MSFT' }, { view: 'QUARTERLY' }])
    assert.equal(matchesCompanyFiling({ ...query, ...patch }, company.packet), false);
  assert.ok(JSON.parse(response.content[0].text).data.filingReport);
  const interrupted = currentTurnAnswer(
    [
      { role: 'user' },
      { role: 'assistant', content: [{ type: 'text', text: 'prior answer' }] },
      { role: 'user' },
      { role: 'toolResult', toolName: 'research_market', isError: false, details: result },
      { role: 'assistant', content: [], stopReason: 'length' },
    ],
    'zh',
  );
  assert.match(interrupted, /SEC|10-K/);
  assert.doesNotMatch(interrupted, /prior answer/);
});
test('deny missing grants, unknown ticker, ambiguous period or mixing a read with document and write capabilities', async () => {
  for (const scopes of [[], ['market'], ['compute']]) {
    const f = market(scopes);
    const response = await f.research.execute('bad', lookup);
    assert.equal(response.isError, true);
    assert.deepEqual(f.paths, []);
  }
  const f = market();
  const unknown = await f.research.execute('foreign', {
    question: 'lookup',
    companyBrief: { symbol: 'ZZZZZZZ', view: 'LATEST' },
  });
  assert.equal(unknown.details.status, 'PARTIAL');
  assert.deepEqual(f.accesses, []);
  for (const patch of [
    { fileIds: ['file'] },
    { symbols: ['AAPL'] },
    { saveReport: true },
    { url: 'https://invalid.example' },
  ]) {
    const response = await f.research.execute('mixed', { ...lookup, ...patch });
    assert.equal(response.isError, true);
  }
  assert.equal(f.paths.length, 0);
  const opts = { sec: { enabled: true } };
  const provider = createProviders(opts, {
    fetchImpl: () => {
      throw Error('unexpected');
    },
  });
  await assert.rejects(
    provider.request('market.companyBrief', { ...query, cik: 'X' }),
    (e) => e.code === 'INVALID_INPUT',
  );
});
test('latest filing refuses amendments, missing matches, future acceptances, issuer and year mismatches', async () => {
  const cases = [
    [
      'CHOOSE_REVISION',
      ({ recent }) => {
        for (const column of Object.keys(recent)) recent[column].push(recent[column][0]);
        recent.form[1] = '10-K/A';
        recent.accessionNumber[1] = amended;
      },
    ],
    [
      'CHOOSE_REVISION',
      ({ recent }) => {
        recent.form[0] = '10-K/A';
      },
    ],
    [
      'ISSUER_MISMATCH',
      ({ index }) => {
        index.tickers = ['OTHER'];
      },
    ],
    [
      'ISSUER_MISMATCH',
      ({ facts }) => {
        facts.cik += 1;
      },
    ],
    [
      'FUTURE_FILING',
      ({ recent }) => {
        recent.acceptanceDateTime[0] = '2999-01-01T00:00:00Z';
      },
    ],
    [
      'AMBIGUOUS_PERIOD',
      ({ gaap }) => {
        for (const m of Object.values(gaap))
          for (const row of Object.values(m.units).flat()) row.end = '2024-09-30';
      },
    ],
    [
      'REPORT_UNAVAILABLE',
      ({ recent }) => {
        recent.form[0] = '8-K';
      },
    ],
  ];
  for (const [code, edit] of cases) {
    const f = fixture(edit);
    await assert.rejects(
      readLatestFiling(f.transport, query),
      (e) => e.code === code,
      'expected ' + code,
    );
  }
});
test('multiple requests for the same company period reuse only the current turn public lookup, still count budget', async () => {
  const f = market();
  const signal = new AbortController().signal;
  const create = () =>
    createNativeToolBridge([f.research], 3, signal, {
      sanitize: (x) => x,
      failure: () => undefined,
      rememberFailure: () => {},
      closed: () => false,
    });
  const gate = create();
  const result = await gate.tools[0].execute('q1', lookup);
  const second = await gate.tools[0].execute('q2', {
    ...lookup,
    question: 'Check that annual report again',
  });
  assert.deepEqual(second.details, result.details);
  assert.equal(gate.usage().toolCalls, 2);
  assert.equal(gate.usage().executedToolCalls, 1);
  await create().tools[0].execute('q3', lookup);
  assert.equal(f.accesses.length, 2);
});
test('DeepSeek-facing deterministic cost scenario accepts totals or net, never joins a private account or sends an order', async () => {
  const f = market(['compute']);
  const assess = f.tools.find((t) => t.name === 'assess_position');
  const flows = {
    openingNet: '0',
    shortSales: '500',
    shortBuybacks: '50',
    longBuys: '300',
    longSales: '400',
    optionFees: '10',
  };
  const input = {
    symbol: 'AAPL',
    costScenario: { currency: 'USD', shares: '100', nominalCost: '20000', optionCash: flows },
  };
  const run = async (patch = {}, extra = {}) =>
    assess.execute('scenario', {
      ...input,
      costScenario: { ...input.costScenario, ...patch },
      ...extra,
    });
  const first = (await run()).details;
  assert.equal(first.data.costAnalysis.actualPerShare, '194.6');
  assert.equal(first.data.costAnalysis.netPremium, '540');
  assert.equal(first.data.accountId, null);
  assert.deepEqual(first.effects, []);
  assert.equal(first.submitted, false);
  assert.equal(
    (await run({ optionCash: { netPremium: '350' } })).details.data.costAnalysis.actualPerShare,
    '196.5',
  );
  assert.equal(
    (await run({ shares: '0', nominalCost: '0' })).details.data.costAnalysis.actualPerShare,
    null,
  );
  assert.equal(
    (await run({ shares: '0.5', nominalCost: '110.01', optionCash: { netPremium: '-0.02' } }))
      .details.data.costAnalysis.actualPerShare,
    '220.06',
  );
  for (const patch of [
    { optionCash: { netPremium: '12', ...flows } },
    { optionCash: { ...flows, longSales: undefined } },
    { currency: 'EUR' },
    { nominalCost: '2.001' },
    { shares: '-1' },
  ])
    assert.equal((await run(patch)).isError, true);
  assert.equal((await run({}, { accountId: 'DU1' })).isError, true);
  assert.deepEqual(f.accesses, []);
});

test('a personal cost request returns only a local display instruction, never an account lookup or private amounts', async () => {
  const f = market(['compute']);
  const tool = f.tools.find((t) => t.name === 'assess_position');
  const input = { symbol: 'AAPL', showStockCost: true };
  const { details } = await tool.execute('local-view', input);
  assert.equal(details.status, 'COMPLETE');
  assert.deepEqual(details.effects, []);
  assert.deepEqual(details.data, {
    symbol: 'AAPL',
    localDisplay: 'STOCK_COST',
    accountId: null,
    snapshotId: null,
    brokerPositions: [],
    ledger: null,
    wheel: null,
    valuation: null,
    scenarios: null,
  });
  assert.equal(details.submitted, false);
  for (const patch of [
    { accountId: 'DU1' },
    { snapshotId: 'other' },
    { strategy: 'CSP' },
    {
      costScenario: {
        currency: 'USD',
        shares: '1',
        nominalCost: '2',
        optionCash: { netPremium: '0' },
      },
    },
  ])
    assert.equal((await tool.execute('invalid', { ...input, ...patch })).isError, true);
  const denied = market([]).tools.find((t) => t.name === 'assess_position');
  assert.equal((await denied.execute('no-scope', input)).isError, true);
  assert.deepEqual(f.accesses, []);
});

test('unlisted ticker discovery uses one public directory and revalidates the symbol with the same SEC accession', async () => {
  const ticker = { symbol: 'TEST', cik: '0000012345' };
  const sample = filingSample({ ...period, ...ticker });
  const urls = [];
  const feed = {
    fields: ['cik', 'name', 'ticker', 'exchange'],
    data: [
      [12345, 'Test', 'TEST', 'Nasdaq'],
      [54321, 'Other', 'MIXED', 'NYSE'],
      [9999, 'Changed', 'MIXED', 'NYSE'],
    ],
  };
  const provider = createProviders(
    { sec: { enabled: true }, limits: { minIntervalMs: 0 } },
    {
      env: {},
      fetchImpl: async (url, options) => {
        const u = new URL(url);
        urls.push(u.href);
        assert.equal(options.redirect, 'error');
        assert.equal(u.search, '');
        if (u.hostname === 'www.sec.gov') return Response.json(feed);
        assert.equal(u.hostname, 'data.sec.gov');
        assert.ok(u.pathname.endsWith('CIK0000012345.json'));
        return Response.json(u.pathname.startsWith('/submissions/') ? sample.index : sample.facts);
      },
    },
  );
  const ask = async (symbol) =>
    createTaskRuntime({ providers: provider })
      .modelTools({ allowedScopes: ['market', 'compute'] })
      .find((t) => t.name === 'research_market')
      .execute('dir-' + symbol, {
        question: 'annual report',
        companyBrief: { symbol, view: 'ANNUAL' },
      });
  const result = await ask('TEST');
  assert.equal(result.details.data?.filingReport?.companies[0].packet.requested.cik, ticker.cik);
  assert.equal(urls.length, 3);
  assert.equal(urls[0], 'https://www.sec.gov/files/company_tickers_exchange.json');
  assert.equal((await ask('MIXED')).details.status, 'PARTIAL');
  assert.equal((await ask('UNKNOWN')).details.status, 'PARTIAL');
  assert.equal(urls.length, 3);
  sample.index.tickers = ['OTHER'];
  const mismatch = await ask('TEST');
  assert.ok(!mismatch.details.data?.filingReport);
  assert.equal(urls.length, 4);
});
test('an unavailable issuer directory does not guess a business, skip cancellation, or dispatch a disabled read', async () => {
  let attempts = 0;
  const dep = {
    fetchImpl: async () => {
      attempts++;
      return new Response('', { status: 403 });
    },
    env: {},
  };
  for (const config of [{}, { mode: 'synthetic', sec: { enabled: true } }]) {
    assert.equal(await createProviders(config, dep).secIssuer('TEST'), null);
  }
  const provider = createProviders({ sec: { enabled: true } }, dep);
  assert.equal(await provider.secIssuer('../'), null);
  const stop = AbortSignal.abort();
  await assert.rejects(provider.secIssuer('TEST', stop));
  assert.equal(attempts, 0);
  const m = createTaskRuntime({ providers: provider }).modelTools({
    allowedScopes: ['market', 'compute'],
  });
  const r = await m
    .find((t) => t.name === 'research_market')
    .execute('issuer', {
      question: 'lookup',
      companyBrief: { symbol: 'TEST', view: 'DISCLOSURES' },
    });
  assert.equal(r.details.status, 'PARTIAL');
  assert.match(JSON.stringify(r.details.missing), /CIK/);
  assert.equal(attempts, 1);
});
