import { studyRules } from '../../../apps/web/src/features/chat/study-rules.ts';
import { leg, option, study, combo, oco } from './order-study-fixture.js';
import { observeIbkrOrderTypes } from '../../infrastructure/src/ibkr-rule-observation.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createProviders } from '../providers.js';
import { createTaskRuntime } from '../task-composition.js';
import { quoteData } from '../../infrastructure/src/ibkr-option-fields.ts';
import {
  IbkrOptionQuerySchema,
  IbkrListedOptionSchema,
  IbkrOptionReportSchema,
} from '../../contracts/src/ibkr-option-research.ts';

const year = new Date().getUTCFullYear() + 1;
const month = 'JAN' + String(year).slice(-2);
const id = 'DU1';
const settings = {
  ibkr: { baseUrl: 'https://localhost:5001/v1/api', paperOnly: true, accountIds: [id] },
  limits: { minIntervalMs: 0 },
};
const q = {
  symbol: 'AAPL',
  month,
  right: 'CALL',
  strike: '200',
  limit: 1,
  minOpenInterest: 5,
  minVolume: 1,
  maxRelativeSpread: 0.3,
};
const quote = {
  conid: '17',
  84: '2.1',
  86: '2.5',
  6509: 'RpB',
  7308: '0.5',
  7309: '0.001',
  7310: '-0.01',
  7311: '0.02',
  7633: '30.12%',
  7638: '50',
  7762: '12',
};
const candidate = {
  conid: '17',
  expiration: year + '-01-15',
  calendarDays: 20,
  right: 'CALL',
  strike: '200',
  multiplier: '100',
  currency: 'USD',
};
const security = {
  symbol: 'AAPL',
  description: 'NASDAQ',
  conid: 10,
  sections: [{ secType: 'STK' }, { secType: 'OPT', months: month + ';' }],
};
const rows = [
  { ...security, conid: 11, description: 'TSE' },
  { ...security, conid: 12, description: 'MEXI' },
  security,
];
const contract = {
  symbol: 'AAPL',
  maturityDate: year + '0115',
  right: 'C',
  secType: 'OPT',
  strike: 200,
  conid: 17,
  currency: 'USD',
  multiplier: '100',
};
const options = ['broker', 'market', 'compute'];
function setup(edit = {}, config = settings) {
  const calls = [];
  let status = 0;
  let snapshots = 0;
  const providers = createProviders(config, {
    env: {},
    fetchImpl: async (url, init) => {
      assert.equal(init.method, 'GET');
      assert.equal(init.redirect, 'error');
      assert.equal(init.body, undefined);
      const u = new URL(url);
      assert.equal(u.origin, 'https://localhost:5001');
      assert.ok(!u.searchParams.has('regulatorySnapshot'));
      const op = u.pathname.slice('/v1/api/iserver/'.length);
      calls.push(op);
      if (op === 'accounts') {
        status++;
        return Response.json({
          accounts: [id],
          selectedAccount: id,
          isPaper: true,
          ...(status === 1 ? edit.initial : edit.final),
        });
      }
      if (op === 'secdef/search') return Response.json(edit.stocks ?? rows);
      if (op === 'secdef/strikes') {
        assert.equal(u.searchParams.get('conid'), '10');
        return Response.json({ call: [200, 205], put: [200] });
      }
      if (op === 'secdef/info')
        return Response.json(
          edit.contracts ?? [contract, { ...contract, conid: 18, maturityDate: year + '0122' }],
        );
      if (op === 'marketdata/snapshot') {
        assert.equal(u.searchParams.get('conids'), '17');
        snapshots++;
        if (snapshots === 1) return Response.json([{ conid: 17 }]);
        return Response.json(edit.quotes ?? [{ ...quote, _updated: Date.now() }]);
      }
      if (edit.rules && op === 'contract/' + String(edit.rules.con_id) + '/info-and-rules') {
        assert.deepEqual([...u.searchParams], [['isBuy', edit.buy ? 'true' : 'false']]);
        return Response.json(edit.rules);
      }
      throw Error('Unapproved route');
    },
  });
  const rt = createTaskRuntime({ providers });
  const call = async (scopes = options, selected = id, params = q, extra = {}) => {
    const reader = rt
      .modelTools({ allowedScopes: scopes, binding: { selectedAccountId: selected } })
      .find((t) => t.name === 'research_market');
    return await reader.execute('ibkr-lookup', { question: 'AAPL', ibkrOptions: params, ...extra });
  };
  return { calls, call };
}
test('PAPER option tool disambiguates US ticker and verifies identity both sides of a paced read. No account, trade or credential fields in model data', async () => {
  const f = setup();
  const result = await f.call();
  const data = result.details.data?.ibkrOptions;
  assert.equal(result.details.submitted, false);
  assert.ok(!JSON.stringify(result.content).includes(id));
  assert.equal(data.metricBasis.iv, '7633_PERCENT');
  assert.equal(data.metricBasis.theta, '7310_RAW_TIME_INTERVAL_UNVERIFIED');
  assert.equal(data.metricBasis.greekMultiplierApplied, false);
  assert.equal(
    IbkrOptionReportSchema.safeParse({
      ...data,
      metricBasis: { ...data.metricBasis, theta: 'PER_DAY' },
    }).success,
    false,
  );
  assert.deepEqual(result.details.effects, []);
  assert.deepEqual(f.calls, [
    'accounts',
    'secdef/search',
    'secdef/strikes',
    'secdef/info',
    'marketdata/snapshot',
    'marketdata/snapshot',
    'accounts',
  ]);
  assert.ok(IbkrOptionReportSchema.safeParse(data).success);
  assert.equal(data.truncated, true);
  assert.equal(data.candidates, 2);
  assert.equal(data.listing, 'NASDAQ');
  assert.equal(data.underlyingConid, '10');
  assert.equal(data.contracts[0].filter, 'WITHIN_FILTER');
  assert.equal(data.contracts[0].ivPercent, '30.12');
  assert.equal(data.contracts[0].openInterestExact, 50);
  assert.equal(data.contracts[0].theta, '-0.01');
  assert.equal(data.orderSubmissionEnabled, false);
});
test('option permissions and account context are enforced before any request or mixed-mode side effect', async () => {
  const f = setup();
  for (const exclude of options)
    assert.equal((await f.call(options.filter((s) => s !== exclude))).isError, true);
  for (const account of ['', null, 'U1', 'DU2'])
    assert.equal((await f.call(options, account)).isError, true);
  for (const patch of [
    { strike: '1e4' },
    { right: undefined },
    { conid: 11 },
    { accountId: 'DU1' },
    { regulatorySnapshot: true },
    { limit: 17 },
    { minDays: 200, maxDays: 12 },
  ]) {
    assert.equal(IbkrOptionQuerySchema.safeParse({ ...q, ...patch }).success, false);
    assert.equal((await f.call(options, id, { ...q, ...patch })).isError, true);
  }
  assert.equal((await f.call(options, id, q, { symbols: ['AAPL'] })).isError, true);
  assert.deepEqual(f.calls, []);
});
test('reject changed selection, duplicate US stocks, wrong strike and mixed snapshot rows', async () => {
  for (const opts of [
    { initial: { isPaper: false } },
    { initial: { accounts: [id, 'DU2'] } },
    { stocks: [...rows, { ...security, conid: 19 }] },
    { stocks: rows.slice(0, 2) },
    { contracts: [{ ...contract, strike: 201 }] },
    { quotes: [{ conid: 18 }] },
    { quotes: [quote, quote] },
    { final: { selectedAccount: 'DU2' } },
  ]) {
    const f = setup(opts);
    const response = await f.call();
    assert.equal(response.isError, true, JSON.stringify(opts));
    assert.ok(!response.details.data?.ibkrOptions);
  }
});
test('zero OI, formatted interest, frozen, stale, crossed and absent option quotes are never promoted to passing data', () => {
  const now = Date.now();
  const make = (patch) => quoteData({ ...quote, _updated: now, ...patch }, candidate, q, now);
  assert.equal(make({ 7638: '0' }).openInterestExact, 0);
  assert.equal(make({ 7638: '0' }).filter, 'EXCLUDED');
  assert.equal(make({ 7638: '11.2K' }).openInterestExact, null);
  assert.equal(make({ 7638: '11.2K' }).filter, 'INCOMPLETE');
  assert.equal(make({ 6509: 'ZBd' }).feed, 'FROZEN');
  for (const values of [
    { 6509: 'DpB' },
    { 6509: 'ZBd' },
    { _updated: now - 61000 },
    { _updated: now + 1 },
    { 84: '2.6' },
    { 84: null },
    { 7762: undefined },
  ]) {
    assert.equal(make(values).filter, 'INCOMPLETE', JSON.stringify(values));
  }
  assert.equal(make({ 86: '6' }).filter, 'EXCLUDED');
  assert.equal(make({ 7633: '0%' }).ivPercent, '0');
  assert.equal(make({ 7308: '999' }).delta, null);
  assert.equal(make({ 7308: '0' }).delta, '0');
  assert.equal(quoteData(undefined, candidate, q, now).filter, 'INCOMPLETE');
});

test('one IBKR tick retains the six supplied fields, zero, precision and unknown field ages without a position conversion', () => {
  const now = Date.parse('2026-01-12T17:00:00Z');
  const data = (value) =>
    quoteData(
      {
        ...quote,
        6509: 'ZBd',
        7633: '31.2%',
        7308: '0.8',
        7309: '0.004',
        7310: '-0.072',
        7311: '0.06',
        7638: value,
        _updated: now - 3200,
      },
      candidate,
      q,
      now,
    );
  for (const [raw, exact] of [
    ['703', 703],
    ['0', 0],
    ['1.23K', null],
    ['8.0', null],
    ['003', null],
    [null, null],
  ]) {
    const item = data(raw);
    assert.deepEqual(
      [item.ivPercent, item.delta, item.gamma, item.theta, item.vega],
      ['31.2', '0.8', '0.004', '-0.072', '0.06'],
    );
    assert.equal(item.openInterestRaw, raw);
    assert.equal(item.openInterestExact, exact);
    assert.equal(item.updatedAt, '2026-01-12T16:59:56.800Z');
    assert.equal(item.feed, 'FROZEN');
    assert.ok(IbkrListedOptionSchema.safeParse(item).success);
    for (const patch of [
      { feed: 'REALTIME' },
      { openInterestExact: 1230 },
      { filter: 'WITHIN_FILTER' },
      { issues: [] },
      { ivPercent: '-3' },
      { delta: '1.1' },
      { updatedAt: null },
    ]) {
      assert.equal(IbkrListedOptionSchema.safeParse({ ...item, ...patch }).success, false);
    }
  }
  const absent = quoteData(undefined, candidate, q, now);
  assert.ok(IbkrListedOptionSchema.safeParse(absent).success);
  assert.equal(absent.updatedAt, null);
});

const ruleWire = {
  con_id: 10,
  symbol: 'AAPL',
  instrument_type: 'STK',
  currency: 'USD',
  multiplier: null,
  rules: {
    orderTypes: ['limit', 'stop_limit', 'trailing_stop', 'not-an-action'],
    tifTypes: ['GTC/o,a', 'DAY/o', 'IOC/LIMIT'],
    canTradeAcctIds: [id],
    accountName: 'omitted-owner',
    displayMessage: 'not for model',
  },
};
test('a user-requested buy-side stock rule observation uses the research tool and discloses neither account permissions nor native OCO approval', async () => {
  const f = setup({ rules: ruleWire, buy: true });
  const r = await f.call(options, id, { symbol: 'AAPL', rulesSide: 'BUY' });
  const data = r.details.data?.ibkrOptions;
  assert.ok(data);
  assert.equal(r.details.submitted, false);
  assert.deepEqual(data.rules, {
    conid: '10',
    asset: 'STOCK',
    side: 'BUY',
    types: ['limit', 'stop_limit', 'trailing_stop'],
    timeInForce: ['DAY', 'GTC'],
    approvalAvailable: false,
    ocoVerified: false,
    multiLegVerified: false,
    orderSubmitted: false,
  });
  assert.deepEqual(f.calls, [
    'accounts',
    'secdef/search',
    'contract/10/info-and-rules',
    'accounts',
  ]);
  assert.doesNotMatch(
    JSON.stringify(data),
    /canTradeAcctIds|not-an-action|omitted-owner|not for model/,
  );
  for (const patch of [
    { side: 'SELL' },
    { conid: '44' },
    { approvalAvailable: true },
    { multiLegVerified: true },
    { ocoVerified: true },
    { orderSubmitted: true },
    { asset: 'OPTION' },
    { types: ['other'] },
  ]) {
    assert.equal(
      IbkrOptionReportSchema.safeParse({ ...data, rules: { ...data.rules, ...patch } }).success,
      false,
    );
  }
  assert.equal(IbkrOptionReportSchema.safeParse({ ...data, rules: undefined }).success, false);
  assert.equal(IbkrOptionQuerySchema.safeParse({ ...q, rulesSide: 'SELL' }).success, false);
});
test('a sell-side option rule lookup binds one OCC contract and refuses unknown terms, conflicting sides, and disallowed accounts', async () => {
  const rules = {
    ...ruleWire,
    con_id: 17,
    instrument_type: 'OPT',
    local_symbol: 'AAPL  ' + String(year).slice(-2) + '0115C00200000',
    multiplier: '100',
  };
  const target = { conid: '17', symbol: 'AAPL', side: 'SELL', accountId: id, option: candidate };
  const parsed = observeIbkrOrderTypes(rules, target);
  assert.equal(parsed.side, 'SELL');
  for (const patch of [
    { symbol: 'MSFT' },
    { currency: 'EUR' },
    { instrument_type: 'STK' },
    { multiplier: null },
    { multiplier: 10 },
    { local_symbol: rules.local_symbol.replace('AAPL', 'TEST') },
    { local_symbol: rules.local_symbol.replace('C00', 'P00') },
    { local_symbol: rules.local_symbol.replace('0115', '0116') },
    { local_symbol: rules.local_symbol.slice(0, -1) + '1' },
    { rules: { ...ruleWire.rules, canTradeAcctIds: ['OTHER'] } },
    { rules: { ...ruleWire.rules, error: 'private error' } },
  ]) {
    assert.throws(() => observeIbkrOrderTypes({ ...rules, ...patch }, target));
  }
  const f = setup({ rules, buy: false });
  const result = await f.call(options, id, {
    ...q,
    expiration: candidate.expiration,
    rulesSide: 'SELL',
  });
  assert.deepEqual(result.details.data?.ibkrOptions.rules, parsed);
  assert.equal(result.details.submitted, false);
  assert.ok(f.calls.includes('contract/17/info-and-rules'));
  assert.equal(f.calls.at(-1), 'accounts');
});

const plannedStock = { ...leg, symbol: 'AAPL', side: 'SELL', ratio: 1 };
const plannedCall = {
  ...option,
  symbol: 'AAPL',
  strike: '200.00',
  conid: 17,
  expiration: year + '-01-15',
};
const plannedCombo = study({ ...combo, legs: [plannedStock, plannedCall] }).spec;
const confirmedScopes = ['trade', 'portfolio', 'broker', 'market', 'compute'];
const selected = { accountId: 'DU1', revision: 4 };
function lookup() {
  const requests = [];
  const client = {
    async write(url, body, schema, method, signal) {
      assert.equal(url, '/api/tasks/research_market');
      assert.equal(method, 'POST');
      assert.deepEqual(body.selection, selected);
      assert.deepEqual([...body.allowedScopes].sort(), ['broker', 'compute', 'market']);
      assert.equal(signal.aborted, false);
      assert.deepEqual(Object.keys(body.input).sort(), ['ibkrOptions', 'question']);
      assert.doesNotMatch(
        JSON.stringify(body.input),
        /trigger|netSide|positionEffect|accountId|quantity|"ratio"|fees|Local scenario|DU1/,
      );
      const query = body.input.ibkrOptions;
      const isOption = Boolean(query.month);
      const rule = isOption
        ? {
            ...ruleWire,
            con_id: 17,
            instrument_type: 'OPT',
            local_symbol: 'AAPL  ' + String(year).slice(-2) + '0115C00200000',
            multiplier: '100',
          }
        : ruleWire;
      const f = setup({ rules: rule, buy: isOption });
      requests.push(query);
      const result = await f.call(options, id, query);
      assert.ok(f.calls.includes('contract/' + rule.con_id + '/info-and-rules'));
      assert.equal(f.calls.at(-1), 'accounts');
      return schema.parse(result.details);
    },
  };
  return { client, requests };
}
test('saved combo studies can request read-only rules per leg through the existing market tool without disclosing the plan or inferring approvals', async () => {
  const { client, requests } = lookup();
  const progress = [];
  const result = await studyRules(
    client,
    plannedCombo,
    selected,
    confirmedScopes,
    new AbortController().signal,
    (i, n) => progress.push([i, n]),
  );
  assert.deepEqual(progress, [
    [1, 2],
    [2, 2],
  ]);
  assert.deepEqual(requests, [
    { symbol: 'AAPL', limit: 1, rulesSide: 'SELL' },
    {
      symbol: 'AAPL',
      month,
      strike: '200.00',
      right: 'CALL',
      expiration: year + '-01-15',
      limit: 1,
      rulesSide: 'BUY',
    },
  ]);
  assert.deepEqual(
    result.map((x) => x.observation.conid),
    ['10', '17'],
  );
  for (const { observation: o } of result) {
    assert.equal(
      o.approvalAvailable || o.orderSubmitted || o.multiLegVerified || o.ocoVerified,
      false,
    );
  }
  assert.doesNotMatch(JSON.stringify(result), /DU1|canTradeAcctIds|netLimit|accountName|trigger/);
  const single = study({ ...oco, leg: plannedStock }).spec;
  const rules = await studyRules(
    client,
    single,
    selected,
    confirmedScopes,
    new AbortController().signal,
    () => {},
  );
  assert.equal(rules.length, 1);
  assert.equal(rules[0].observation.ocoVerified, false);
});
test('wrong account, missing scopes and an interrupted multi-leg read cannot reuse partial results', async () => {
  const { client, requests } = lookup();
  const call = (binding, scopes, signal = new AbortController().signal, c = client) =>
    studyRules(c, plannedCombo, binding, scopes, signal, () => {});
  for (const removed of confirmedScopes)
    await assert.rejects(
      call(
        selected,
        confirmedScopes.filter((x) => x !== removed),
      ),
    );
  await assert.rejects(call({ ...selected, accountId: 'DU2' }, confirmedScopes));
  await assert.rejects(call({ ...selected, revision: 0 }, confirmedScopes));
  await assert.rejects(call(selected, confirmedScopes, AbortSignal.abort()), {
    name: 'AbortError',
  });
  assert.equal(requests.length, 0);
  const controller = new AbortController();
  await assert.rejects(
    call(selected, confirmedScopes, controller.signal, {
      write: async (...args) => {
        const result = await client.write(...args);
        controller.abort();
        return result;
      },
    }),
    { name: 'AbortError' },
  );
  assert.equal(requests.length, 1);
});
test('a different conid, multiplier, agency, source instant or side invalidates the entire study read', async () => {
  const { client } = lookup();
  const cached = new Map();
  for (const mutate of [
    (r) => {
      r.data.ibkrOptions.rules.conid = '23';
    },
    (r) => {
      r.data.ibkrOptions.contracts[0].multiplier = '10';
    },
    (r) => {
      r.data.ibkrOptions.rules.side = 'SELL';
    },
    (r) => {
      r.sources = [];
    },
    (r) => {
      r.sources.find((s) => s.label === 'IBKR.PAPER.contractRules').asOf = null;
    },
    (r) => {
      r.data.ibkrOptions.rules.approvalAvailable = true;
    },
    (r) => {
      r.status = 'BLOCKED';
    },
    (r) => {
      r.effects = ['SAVED_DRAFT'];
    },
  ]) {
    const altered = {
      async write(...args) {
        const key = args[1].input.ibkrOptions.rulesSide;
        if (!cached.has(key)) cached.set(key, await client.write(...args));
        const result = structuredClone(cached.get(key));
        if (key === 'BUY') mutate(result);
        return result;
      },
    };
    await assert.rejects(
      studyRules(
        altered,
        plannedCombo,
        selected,
        confirmedScopes,
        new AbortController().signal,
        () => {},
      ),
      /未核实/,
    );
  }
});
