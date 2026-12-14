import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { seedResearchFollow } from '../../../packages/trading/test/research-follow-fixture.js';
import { researchWeightBasisPoints } from '../../../packages/domain/src/research-follow.ts';
async function fixture(t, paper = false) {
  const home = mkdtempSync(join(tmpdir(), 'research-follow-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: {
      scheduler: { enabled: false },
      ...(paper
        ? {
            execution: {
              mode: 'IBKR_PAPER',
              ibkr: {
                baseUrl: 'http://127.0.0.1:59999/v1/api',
                environment: 'PAPER',
                accountIds: ['DU1'],
              },
            },
          }
        : {}),
    },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const seed = await seedResearchFollow(runtime);
  const ports = createApiPorts(runtime);
  const origin = 'http://127.0.0.1:3100';
  const app = createTradingApi({
    ports,
    security: { origin, launchToken: 'synthetic-research-follow-launch-token-32' },
  });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=synthetic-research-follow-launch-token-32');
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  const post = (path, body, headers = {}) =>
    raw(path, {
      method: 'POST',
      headers: {
        cookie,
        origin,
        'x-trading-csrf': csrf,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    });
  return { runtime, seed, ports, post, raw };
}
const preview = async (f) => {
  const response = await f.post('/api/research-follow/preview', f.seed.request);
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  return (await response.json()).data;
};
const draftInput = (report, change = {}) => ({
  id: report.id,
  revision: report.revision,
  symbol: 'BBB',
  accountId: 'DU1',
  reviewedSourceAndAccount: true,
  allowedScopes: ['portfolio', 'compute', 'trade'],
  ...change,
});
test('share projection exposes approved structural fields only and never creates a public share', async (t) => {
  const f = await fixture(t);
  for (const source of [f.seed.portfolio, f.seed.strategy]) {
    const response = await f.post('/api/research-share/preview', {
      source,
      allowedScopes: ['portfolio'],
    });
    assert.equal(response.status, 200);
    const data = (await response.json()).data;
    assert.equal(data.document.published, false);
    assert.equal(data.document.executable, false);
    assert.deepEqual(data.document.weights, [
      { symbol: 'AAA', weight: 0.6 },
      { symbol: 'BBB', weight: 0.4 },
    ]);
    assert.doesNotMatch(
      JSON.stringify(data),
      /DU123|api_key|synthetic-private-text|Private research/,
    );
    for (const field of ['budget', 'capitalMinor', 'cashMinor', 'accountId', 'notes'])
      assert.ok(!Object.hasOwn(data.document, field));
    assert.ok(!JSON.stringify(data).includes(source.id));
  }
  assert.equal(f.runtime.service.store.list('share').length, 0);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('proportional preview persists exact targets and only estimated differences without brokerage configuration', async (t) => {
  const f = await fixture(t);
  const ledger = JSON.stringify(f.runtime.ledger.read());
  const report = await preview(f);
  assert.equal(report.calculation.allocatedMinor, '500000');
  assert.equal(report.calculation.unallocatedMinor, '500000');
  assert.deepEqual(
    report.calculation.adjustments.map((r) => [r.symbol, r.side, r.quantity]),
    [
      ['AAA', 'SELL', 10],
      ['BBB', 'BUY', 10],
    ],
  );
  assert.equal(report.calculation.cashAfterBuysMinor, '599900');
  assert.equal(report.orderSubmitted, false);
  assert.equal((await preview(f)).id, report.id);
  assert.equal(f.runtime.service.store.list('researchFollowReport').length, 1);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(JSON.stringify(f.runtime.ledger.read()), ledger);
  const read = await f.post('/api/research-follow/query', {
    id: report.id,
    allowedScopes: ['portfolio', 'compute'],
  });
  assert.deepEqual((await read.json()).data, report);
});
test('PAPER draft uses the original confirmation path, stays incomplete and repeated handoff returns one draft', async (t) => {
  const f = await fixture(t, true);
  const report = await preview(f);
  const response = await f.post('/api/research-follow/draft', draftInput(report));
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const result = (await response.json()).data;
  assert.equal(result.orderSubmitted, false);
  const row = f.runtime.service.store.require('tradeIntent', result.draftId);
  assert.equal(row.status, 'NEEDS_INPUT');
  assert.equal(row.fields.quantity, 10);
  assert.equal(row.fields.accountId, 'DU1');
  assert.equal(row.fields.limitPrice, undefined);
  assert.equal(row.fields.conid, undefined);
  assert.equal(row.approval, null);
  assert.equal(row.receipt, null);
  const repeated = (await (await f.post('/api/research-follow/draft', draftInput(report))).json())
    .data;
  assert.equal(repeated.reused, true);
  assert.equal(repeated.draftId, result.draftId);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 1);
});
test('authorization, real-account identifiers and READ_ONLY execution fail before a draft is written', async (t) => {
  const f = await fixture(t);
  const report = await preview(f);
  for (const change of [
    { allowedScopes: ['portfolio', 'compute'] },
    { accountId: 'U123' },
    { reviewedSourceAndAccount: false },
    {},
  ]) {
    const r = await f.post('/api/research-follow/draft', draftInput(report, change));
    assert.ok(r.status >= 400);
  }
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  const noScope = await f.post('/api/research-follow/preview', {
    ...f.seed.request,
    allowedScopes: ['portfolio'],
  });
  assert.equal(noScope.status, 403);
  const csrf = await f.post('/api/research-follow/preview', f.seed.request, {
    'x-trading-csrf': 'wrong',
  });
  assert.equal(csrf.status, 403);
  const publicRead = await f.raw('/api/research-follow/query', {
    method: 'POST',
    body: JSON.stringify({ id: report.id, allowedScopes: ['portfolio', 'compute'] }),
  });
  assert.ok(publicRead.status >= 400);
});
test('mutable portfolio changes invalidate new previews and old report drafting while retaining the historical calculation', async (t) => {
  const f = await fixture(t, true);
  const report = await preview(f);
  f.runtime.service.portfolios.save({
    id: f.seed.portfolio.id,
    revision: 1,
    name: 'Changed',
    weights: { AAA: 1 },
  });
  assert.equal((await f.post('/api/research-follow/preview', f.seed.request)).status, 409);
  assert.equal((await f.post('/api/research-follow/draft', draftInput(report))).status, 409);
  const old = (
    await (
      await f.post('/api/research-follow/query', {
        id: report.id,
        allowedScopes: ['portfolio', 'compute'],
      })
    ).json()
  ).data;
  assert.deepEqual(old.calculation, report.calculation);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('stale/future data, incomplete obligations and missing zero-position target prices cannot become a report', async (t) => {
  const f = await fixture(t);
  for (const change of [
    { asOf: '2000-01-01T00:00:00Z' },
    { asOf: '2099-01-01T00:00:00Z' },
    { noOpenOrdersOrOtherObligations: false },
    { completeLongOnlyStocks: false },
    { positions: [f.seed.request.snapshot.positions[0]] },
    { currency: 'EUR' },
  ]) {
    const response = await f.post('/api/research-follow/preview', {
      ...f.seed.request,
      snapshot: { ...f.seed.request.snapshot, ...change },
    });
    assert.ok(response.status >= 400, JSON.stringify(change));
  }
  assert.equal(f.runtime.service.store.list('researchFollowReport').length, 0);
});
test('existing cash alone funds buys; hypothetical sales cannot supply missing cash', async (t) => {
  const f = await fixture(t);
  f.seed.request = {
    ...f.seed.request,
    capitalMinor: '400000',
    participationBps: 10000,
    cashReserveMinor: '0',
    snapshot: { ...f.seed.request.snapshot, cashMinor: '0' },
  };
  const report = await preview(f);
  assert.equal(
    report.calculation.adjustments.some((r) => r.side === 'BUY'),
    false,
  );
  assert.ok(
    report.calculation.skipped.some((r) => r.symbol === 'BBB' && r.reason === 'CURRENT_CASH_ONLY'),
  );
});
test('source-scoped history cannot be read or shared after removing a required scope', async (t) => {
  const f = await fixture(t);
  const raw = f.runtime.service.store.require('portfolio', f.seed.portfolio.id);
  f.runtime.service.store.put(
    'portfolio',
    raw.id,
    { ...raw, requiredScopes: ['portfolio', 'ledger'] },
    raw.revision,
  );
  f.seed.request.source.version = 2;
  f.seed.request.allowedScopes.push('ledger');
  const report = await preview(f);
  assert.equal(
    (
      await f.post('/api/research-follow/query', {
        id: report.id,
        allowedScopes: ['portfolio', 'compute'],
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await f.post('/api/research-share/preview', {
        source: f.seed.request.source,
        allowedScopes: ['portfolio'],
      })
    ).status,
    403,
  );
});
test('basis point conversion is exact for decimal 0.07 and refuses finer precision, negative and nonfinite inputs', () => {
  assert.equal(researchWeightBasisPoints(0.07), 700);
  assert.equal(researchWeightBasisPoints(0.0001), 1);
  assert.equal(researchWeightBasisPoints(1), 10000);
  for (const v of [0.00001, 0.333333, -1, Infinity, NaN, 0])
    assert.equal(researchWeightBasisPoints(v), null);
});
