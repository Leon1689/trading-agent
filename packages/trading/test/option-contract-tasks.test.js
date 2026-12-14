import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOptionContractLookup } from '../../infrastructure/src/option-contract-adapters.ts';
import { TASK_INPUT_SCHEMAS } from '../../contracts/src/trading-tasks.ts';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { TradeFlow } from '../trade-flow.js';
import { IbkrPaperGateway } from '../ibkr-execution.js';
import { resolveConfig } from '../config.js';

const now = () => Date.parse('2026-12-06T04:00:00Z');
const context = { allowedScopes: ['trade'] };
const query = { symbol: 'AAPL', expiration: '2026-12-18', right: 'CALL', strike: '180.00' };
const contract = {
  conid: 200,
  symbol: 'AAPL',
  secType: 'OPT',
  maturityDate: '20261218',
  right: 'C',
  strike: 180,
  multiplier: '100',
  currency: 'USD',
  tradingClass: 'AAPL',
};
function lookupFixture({
  underlyings = [{ conid: 100, symbol: 'AAPL' }],
  contracts = [contract],
} = {}) {
  const calls = [];
  const lookup = createOptionContractLookup(
    {
      async search(symbol) {
        calls.push(['search', symbol]);
        return underlyings;
      },
      async options(input) {
        calls.push(['options', input]);
        return { contracts };
      },
    },
    now,
  );
  return { lookup, calls };
}

test('exact option conditions select only matching contracts and never assume missing multiplier or currency', async () => {
  const { lookup, calls } = lookupFixture({
    contracts: [
      contract,
      { ...contract, conid: 201, maturityDate: '20261224' },
      { ...contract, conid: 202, right: 'P' },
      { ...contract, conid: 203, strike: 185 },
      { ...contract, conid: 204, multiplier: undefined, currency: undefined },
    ],
  });
  const result = await lookup(query, context);
  assert.deepEqual(
    result.contracts.map((row) => row.conid),
    [200, 204],
  );
  assert.equal(result.contracts[1].multiplier, null);
  assert.equal(result.contracts[1].currency, null);
  assert.equal(result.filteredCount, 3);
  assert.equal(result.selectionRequired, true);
  assert.equal(calls[1][1].month, 'DEC26');
  assert.equal(calls[1][1].strike, '180.00');
  assert.equal(result.receivedAt, '2026-12-06T04:00:00.000Z');
});

test('ambiguous underlying requires explicit selection and rejects an unrelated supplied identifier', async () => {
  const { lookup, calls } = lookupFixture({
    underlyings: [
      { conid: 100, symbol: 'AAPL' },
      { conid: 101, symbol: 'AAPL' },
      { conid: 102, symbol: 'APPLE' },
    ],
  });
  const unresolved = await lookup(query, context);
  assert.equal(unresolved.query.underlyingConid, null);
  assert.equal(unresolved.underlyings.length, 2);
  assert.equal(unresolved.contracts.length, 0);
  assert.equal(calls.length, 1);
  await assert.rejects(lookup({ ...query, underlyingConid: 102 }, context), {
    code: 'CONTRACT_MISMATCH',
  });
  const selected = await lookup({ ...query, underlyingConid: 101 }, context);
  assert.equal(selected.query.underlyingConid, 101);
  assert.equal(selected.contracts[0].conid, 200);
});

test('lookup rejects contradictory metadata and malformed providers while cancellation cannot proceed to options', async () => {
  await assert.rejects(
    lookupFixture({ contracts: [contract, { ...contract, multiplier: '10' }] }).lookup(
      query,
      context,
    ),
    { code: 'CONTRACT_MISMATCH' },
  );
  await assert.rejects(
    lookupFixture({ contracts: [{ ...contract, maturityDate: '20260230' }] }).lookup(
      query,
      context,
    ),
  );
  let invalid = false;
  let queried = false;
  const lookup = createOptionContractLookup(
    {
      async search() {
        invalid = true;
        return [{ conid: 100, symbol: 'AAPL' }];
      },
      async options() {
        queried = true;
        return { contracts: [contract] };
      },
    },
    now,
  );
  await assert.rejects(
    lookup(query, {
      assertCurrent() {
        if (invalid) throw Error('superseded');
      },
    }),
    /superseded/,
  );
  assert.equal(queried, false);
  const result = await lookupFixture({
    contracts: [{ ...contract, apiKey: 'must-not-leak' }],
  }).lookup(query, context);
  assert.equal(JSON.stringify(result).includes('must-not-leak'), false);
});

function conversation(t) {
  const directory = mkdtempSync(join(tmpdir(), 'option-contract-tasks-'));
  const store = new TradingStore(join(directory, 'state.sqlite'));
  const requests = [];
  const state = {
    underlyings: [{ conid: 100, symbol: 'AAPL' }],
    contract: {
      con_id: 200,
      symbol: 'AAPL',
      instrument_type: 'OPT',
      currency: 'USD',
      multiplier: '100',
      local_symbol: 'AAPL  261218C00180000',
    },
  };
  const ibkr = {
    baseUrl: 'http://127.0.0.1:59999/v1/api',
    environment: 'PAPER',
    accountIds: ['DU1'],
  };
  const gateway = new IbkrPaperGateway(ibkr, {
    pacing: false,
    now,
    fetchImpl: async (url, init) => {
      const path = url.pathname.replace('/v1/api', '');
      requests.push({ path, method: init.method, query: Object.fromEntries(url.searchParams) });
      if (path === '/iserver/secdef/search') return Response.json(state.underlyings);
      if (path === '/iserver/secdef/strikes') return Response.json({ call: [180], put: [180] });
      if (path === '/iserver/secdef/info') return Response.json([contract]);
      if (path === '/iserver/accounts')
        return Response.json({ accounts: ['DU1'], selectedAccount: 'DU1', isPaper: true });
      if (path.includes('/info-and-rules')) return Response.json(state.contract);
      if (path === '/iserver/account/orders') return Response.json({ orders: [], snapshot: true });
      if (path === '/portfolio/accounts') return Response.json([{ accountId: 'DU1' }]);
      if (path.includes('/positions/')) return Response.json([]);
      if (path === '/iserver/marketdata/snapshot')
        return Response.json([{ conid: 200, 31: '2.5', 84: '2.4', 86: '2.6' }]);
      if (path.endsWith('/whatif'))
        return Response.json({ amount: { amount: '250 USD', commission: '1 USD' } });
      throw Error(`Unexpected endpoint ${path}`);
    },
  });
  const config = resolveConfig({ execution: { mode: 'IBKR_PAPER', ibkr } });
  const trades = new TradeFlow(store, config, { gateway, now });
  const runtime = createTaskRuntime({ store, trades, limits: config.limits, now });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { runtime, requests, store, state };
}

test('conversation with option conditions returns selectable exact contracts and selected contract still needs verified preview', async (t) => {
  const { runtime, requests } = conversation(t);
  const first = await runtime.tasks.draft_order(
    { intent: { ...query, assetClass: 'OPTION' } },
    context,
  );
  assert.equal(first.status, 'NEEDS_INPUT');
  assert.deepEqual(
    first.data.contractCandidates.contracts.map((row) => row.conid),
    [200],
  );
  assert.equal(first.data.draft.fields.conid, undefined);
  assert.equal(first.data.draft.fields.multiplier, undefined);
  assert.equal(first.data.draft.fields.accountId, undefined);
  assert.ok(first.missing.some((row) => row.field === 'order.multiplier'));
  assert.equal(
    requests.every((row) => row.method === 'GET'),
    true,
  );
  const second = await runtime.tasks.draft_order(
    {
      accountId: 'DU1',
      draftId: first.data.draft.id,
      expectedRevision: first.data.draft.revision,
      intent: {
        conid: 200,
        multiplier: 100,
        currency: 'USD',
        side: 'BUY',
        positionEffect: 'OPEN',
        quantity: 1,
        type: 'LIMIT',
        limitPrice: '2.50',
        timeInForce: 'DAY',
        session: 'REGULAR',
      },
    },
    context,
  );
  assert.equal(second.data.draft.status, 'PREVIEWED');
  assert.equal(second.submitted, false);
  assert.ok(requests.some((row) => row.path === '/iserver/contract/200/info-and-rules'));
  assert.equal(
    requests.some((row) => row.path === '/iserver/account/DU1/orders'),
    false,
  );
});

test('underlying selection reuses draft parameters while mismatched selected option cannot reach preview', async (t) => {
  const { runtime, requests, state } = conversation(t);
  state.underlyings.push({ conid: 101, symbol: 'AAPL' });
  const first = await runtime.tasks.draft_order(
    {
      accountId: 'DU1',
      intent: {
        ...query,
        assetClass: 'OPTION',
        side: 'BUY',
        positionEffect: 'OPEN',
        quantity: 1,
        type: 'LIMIT',
        limitPrice: '2.50',
        currency: 'USD',
        timeInForce: 'DAY',
        session: 'REGULAR',
      },
    },
    context,
  );
  assert.equal(first.data.contractCandidates.query.underlyingConid, null);
  const second = await runtime.tasks.draft_order(
    {
      draftId: first.data.draft.id,
      expectedRevision: first.data.draft.revision,
      contractQuery: { underlyingConid: 101 },
    },
    context,
  );
  assert.equal(second.data.contractCandidates.query.underlyingConid, 101);
  assert.equal(second.data.contractCandidates.query.expiration, query.expiration);
  state.contract.local_symbol = 'AAPL  261224C00180000';
  const selected = await runtime.tasks.draft_order(
    {
      draftId: second.data.draft.id,
      expectedRevision: second.data.draft.revision,
      intent: { conid: 200, multiplier: 100 },
    },
    context,
  );
  assert.notEqual(selected.data.draft.status, 'PREVIEWED');
  assert.ok(selected.missing.some((row) => row.field === 'order.preview'));
  assert.equal(
    requests.some((row) => row.path.endsWith('/whatif')),
    false,
  );
});

test('contract lookup obeys trade scope and strict query cannot carry broker calls or confirmation fields', async (t) => {
  const { runtime, requests, store } = conversation(t);
  assert.equal(
    TASK_INPUT_SCHEMAS.draft_order.safeParse({
      contractQuery: { underlyingConid: 100, operation: 'submit' },
    }).success,
    false,
  );
  const result = await runtime.tasks.draft_order(
    { intent: { ...query, assetClass: 'OPTION' } },
    { allowedScopes: ['market'] },
  );
  assert.equal(result.status, 'BLOCKED');
  assert.equal(requests.length, 0);
  assert.equal(store.list('tradeIntent').length, 0);
});

test('an option-only query cannot create a contradictory stock draft as a side effect', async (t) => {
  const { runtime, store, requests } = conversation(t);
  const result = await runtime.tasks.draft_order(
    { intent: { symbol: 'AAPL', assetClass: 'STOCK' }, contractQuery: { underlyingConid: 100 } },
    context,
  );
  assert.equal(result.status, 'BLOCKED');
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(requests.length, 0);
});
