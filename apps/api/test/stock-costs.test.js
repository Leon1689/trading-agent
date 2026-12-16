import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
async function fixture(t, broker = false) {
  const home = mkdtempSync(join(tmpdir(), 'ledger-option-open-http-'));
  const runtime = await createStandaloneRuntime({
    home,
    personalJournal: !broker,
    config: {
      scheduler: { enabled: false },
      providers: broker
        ? {
            mode: 'synthetic',
            ibkr: { baseUrl: 'http://127.0.0.1:5000/v1/api', accountIds: ['DU1', 'DU2'] },
            fixtures: { 'broker.accounts': [{ accountId: 'DU1' }, { accountId: 'DU2' }] },
          }
        : {},
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  runtime.service.store.put(
    'profile',
    'local',
    { displayName: 'Private fixture name', bio: 'Private fixture bio', mode: 'LOCAL_SINGLE_USER' },
    0,
  );
  const origin = 'http://127.0.0.1:3100';
  const token = 'personal-data-synthetic-fixture-token-32';
  const app = createTradingApi({
    ports: createApiPorts(runtime),
    security: { origin, launchToken: token },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const auth = await raw('/auth?token=' + token);
  const cookie = auth.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, headers = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'content-type': 'application/json',
        'x-trading-csrf': csrf,
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const ok = async (path, input) => {
    const r = await post(path, input);
    const result = await r.json();
    assert.equal(r.status, 200, path + ' ' + JSON.stringify(result.error));
    return result.data;
  };
  return { runtime, post, ok };
}

const path = '/api/human/stock-costs/';
const local = 'PERSONAL-USD';
const request = {
  selection: { accountId: null, revision: 0 },
  allowedScopes: ['ledger'],
  symbol: 'AAPL',
};
const input = {
  revision: 0,
  symbol: 'AAPL',
  currency: 'USD',
  shares: '100',
  nominalCost: '20000',
  openingNetPremium: '445',
  asOf: '2025-01-02',
  throughDate: '2025-01-01',
  sourceRef: 'private synthetic basis reference',
};
const receipt = {
  revision: 1,
  bindingRevision: 1,
  symbol: 'AAPL',
  side: 'BUY_OPEN',
  contractRef: 'synthetic 2027 call',
  contracts: 2,
  grossCents: 30000,
  feesCents: 200,
  asOf: '2025-01-04',
  source: {
    kind: 'HUMAN_RECONCILED',
    accountId: local,
    eventId: 'unique-synthetic-1',
    sourceRef: 'private synthetic receipt',
  },
};
const write = {
  accountId: local,
  expectedBindingRevision: 1,
  allowedScopes: ['ledger', 'broker'],
  input: receipt,
};
const open = async (f) => {
  const p = await f.ok(path + 'preview', input);
  assert.equal(p.cost.actualPerShare, '195.55');
  const data = { ...input, humanReviewed: true, coverageConfirmed: true, digest: p.digest };
  assert.equal((await f.post(path + 'save', { ...data, nominalCost: '9' })).status, 409);
  assert.equal((await f.post(path + 'save', { ...data, coverageConfirmed: false })).status, 400);
  assert.equal((await f.ok(path + 'save', data)).revision, 1);
  assert.equal((await f.post(path + 'save', data)).status, 409);
};
test('standalone journal binds only a human-declared local book. Automatic per-symbol projection is independent from model and account reads', async (t) => {
  const f = await fixture(t);
  const bind = (revision, version) =>
    f.ok('/api/human/ledger-bindings', {
      symbol: 'AAPL',
      ledgerRevision: revision,
      expectedBindingRevision: version,
      currency: 'USD',
      accountId: local,
    });
  assert.deepEqual((await f.ok(path + 'view', request)).rows, []);
  await open(f);
  assert.deepEqual((await f.ok(path + 'view', request)).rows, []);
  await bind(1, 0);
  const report = await f.ok(path + 'view', request);
  assert.equal(report.scope, 'LOCAL_ONLY');
  assert.equal(report.rows[0].cost.actualPerShare, '195.55');
  assert.equal(report.rows[0].broker, null);
  assert.ok(!JSON.stringify(report).includes('private synthetic'));
  assert.equal(
    (await f.post(path + 'view', { ...request, allowedScopes: ['broker'] })).status,
    403,
  );
  assert.equal(
    (await f.post(path + 'view', { ...request, selection: { accountId: 'DU1', revision: 0 } }))
      .status,
    409,
  );
  assert.deepEqual((await f.ok(path + 'view', { ...request, symbol: 'MSFT' })).rows, []);
  const long = '/api/human/long-options/';
  assert.equal(
    (await f.post(long + 'preview', { ...write, allowedScopes: ['ledger'] })).status,
    403,
  );
  const p = await f.ok(long + 'preview', write);
  const data = {
    ...write,
    input: { ...receipt, actualReceiptConfirmed: true, humanReviewed: true, digest: p.digest },
  };
  assert.equal(
    (await f.post(long + 'save', { ...data, input: { ...data.input, contracts: 1 } })).status,
    409,
  );
  assert.equal(
    (
      await f.post(long + 'save', {
        ...data,
        input: { ...data.input, source: { ...receipt.source, accountId: 'DU1' } },
      })
    ).status,
    409,
  );
  assert.equal((await f.ok(long + 'save', data)).revision, 2);
  const stale = await f.ok(path + 'view', request);
  assert.equal(stale.rows[0].status, 'REBIND');
  assert.equal(stale.rows[0].cost, null);
  await bind(2, 1);
  const result = await f.ok(path + 'view', request);
  assert.equal(result.rows[0].cost.actualPerShare, '198.57');
  assert.equal(result.rows[0].cost.flows.longBuys, '300');
  assert.equal(result.rows[0].cost.flows.optionFees, '2');
  assert.equal(result.rows[0].longContracts, 2);
  assert.equal(result.rows[0].cost.netPremium, '143');
  assert.ok(!JSON.stringify(result).includes('private synthetic'));
  assert.equal((await f.post(long + 'save', data)).status, 409);
  const context = await f.ok(long + 'context', {
    ...write,
    expectedBindingRevision: 2,
    input: { symbol: 'AAPL' },
  });
  assert.equal(context.receipts.length, 1);
  assert.equal(context.receipts[0].contractRef, receipt.contractRef);
  await f.ok('/api/human/ledger-bindings/AAPL/unbind', {
    ledgerRevision: 2,
    expectedBindingRevision: 2,
  });
  assert.equal(
    (
      await f.post('/api/human/ledger-bindings', {
        symbol: 'AAPL',
        ledgerRevision: 2,
        expectedBindingRevision: 3,
        accountId: local,
        currency: 'EUR',
      })
    ).status,
    409,
  );
});
test('PAPER needs current matching selection and binding. A cost view never captures an account snapshot', async (t) => {
  const f = await fixture(t, true);
  await open(f);
  const body = {
    symbol: 'AAPL',
    ledgerRevision: 1,
    expectedBindingRevision: 0,
    currency: 'USD',
    accountId: 'DU1',
  };
  assert.equal(
    (await f.post('/api/human/ledger-bindings', { ...body, accountId: local })).status,
    403,
  );
  await f.ok('/api/human/ledger-bindings', body);
  const view = (selection) =>
    f.ok(path + 'view', { ...request, selection, allowedScopes: ['broker', 'ledger'] });
  assert.deepEqual((await view(request.selection)).rows, []);
  const first = await f.ok('/api/session/account-selection', { accountId: 'DU1', revision: 0 });
  assert.equal((await view(first)).rows[0].cost.actualPerShare, '195.55');
  const second = await f.ok('/api/session/account-selection', {
    accountId: 'DU2',
    revision: first.revision,
  });
  assert.deepEqual((await view(second)).rows, []);
  assert.equal((await f.post(path + 'view', { ...request, selection: first })).status, 409);
  assert.equal(f.runtime.service.accounts.listSnapshots({}, { actor: 'human' }).length, 0);
});

test('saved broker per-share amount stays separate from adjusted cost and account-scoped share mismatches remain visible', async (t) => {
  const f = await fixture(t, true);
  await open(f);
  await f.ok('/api/human/ledger-bindings', {
    symbol: 'AAPL',
    ledgerRevision: 1,
    expectedBindingRevision: 0,
    currency: 'USD',
    accountId: 'DU1',
  });
  const selection = await f.ok('/api/session/account-selection', { accountId: 'DU1', revision: 0 });
  const save = (id, accountId, day, quantity, brokerCostBasis) => {
    const asOf = '2025-02-' + day + 'T20:00:00Z';
    f.runtime.service.store.put(
      'snapshot',
      id,
      {
        accountId,
        immutable: true,
        asOf,
        receivedAt: asOf,
        mode: 'synthetic',
        source: 'explicit synthetic',
        data: {
          accountId,
          positions: [
            {
              assetClass: 'STK',
              instrumentId: '1',
              symbol: 'AAPL',
              currency: 'USD',
              quantity,
              brokerCostBasis,
              costBasisUnit: 'PER_SHARE',
            },
          ],
          cash: [],
        },
      },
      0,
    );
  };
  const body = { ...request, selection, allowedScopes: ['ledger', 'broker'] };
  const view = async (extra = {}) => (await f.ok(path + 'view', { ...body, ...extra })).rows[0];
  save('first', 'DU1', '01', '100', '202.01');
  save('other', 'DU2', '07', '100', '900.02');
  const row = await view();
  assert.equal(row.broker.costBasis, '202.01');
  assert.equal(row.broker.unit, 'PER_SHARE');
  assert.equal(row.broker.mode, 'synthetic');
  assert.equal(row.status, 'READY');
  assert.equal(row.cost.actualPerShare, '195.55');
  save('second', 'DU1', '03', '99', '212.02');
  const update = await view();
  assert.equal(update.status, 'QUANTITY_MISMATCH');
  assert.equal(update.cost.shares, '100');
  assert.equal(update.broker.shares, '99');
  assert.equal(update.broker.costBasis, '212.02');
  assert.equal((await view({ snapshotId: 'first' })).broker.costBasis, '202.01');
  const denied = await f.post(path + 'view', { ...body, snapshotId: 'other' });
  assert.ok(
    denied.status >= 400 && denied.status < 500,
    'other account refused without an internal error',
  );
  assert.ok(!(await denied.text()).includes('900.02'));
});
