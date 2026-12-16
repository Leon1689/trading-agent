import assert from 'node:assert/strict';
import test from 'node:test';
import { createProviders } from '../providers.js';
import { createTaskRuntime } from '../task-composition.js';
import { quoteData } from '../../infrastructure/src/ibkr-option-fields.ts';
import {
  IbkrOptionQuerySchema,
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
