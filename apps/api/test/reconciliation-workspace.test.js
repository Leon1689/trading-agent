import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStandaloneRuntime } from '../../trading-agent/runtime.js';
import { createApiPorts } from '../composition.js';
import { createTradingApi } from '../src/app.ts';
import { seedReconciliationFixture } from '../../../packages/trading/test/reconciliation-workspace-fixture.js';
async function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'reconciliation-workspace-'));
  const runtime = await createStandaloneRuntime({
    home,
    config: { scheduler: { enabled: false } },
  });
  t.after(async () => {
    await runtime.close();
    rmSync(home, { recursive: true, force: true });
  });
  const input = seedReconciliationFixture(runtime);
  const ports = createApiPorts(runtime);
  const origin = 'http://127.0.0.1:3100';
  const token = 'synthetic-reconciliation-launch-token-32';
  const app = createTradingApi({ ports, security: { origin, launchToken: token } });
  const raw = (path, init = {}) =>
    app.request(origin + path, { ...init, headers: { host: '127.0.0.1:3100', ...init.headers } });
  const login = await raw('/auth?token=' + token);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const csrf = (await (await raw('/api/session', { headers: { cookie } })).json()).data.csrfToken;
  return {
    runtime,
    ports,
    input,
    raw,
    post: (path, body, headers = {}) =>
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
      }),
  };
}
test('human opt-in registers cross-snapshot conflicts without widening tools or notification scopes', async (t) => {
  const f = await fixture(t);
  const input = {
    ...f.input,
    executionNamespace: {
      provider: 'IBKR',
      environment: 'LOCAL_SIM',
      namespace: 'api-fixture',
      confirmed: true,
    },
  };
  const first = await f.post('/api/human/reconciliations', input);
  assert.equal(first.status, 201);
  const old = (await first.json()).data;
  const source = f.runtime.service.store.require('snapshot', input.snapshotId);
  f.runtime.service.store.put(
    'snapshot',
    'conflicting-snapshot',
    {
      ...source,
      data: { ...source.data, executions: [{ ...source.data.executions[0], quantity: '3' }] },
    },
    0,
  );
  const conflict = await f.post('/api/human/reconciliations', {
    ...input,
    snapshotId: 'conflicting-snapshot',
  });
  assert.equal(conflict.status, 201);
  const report = (await conflict.json()).data;
  assert.equal(report.executionConflictCount, 1);
  assert.equal(report.executionObservations.items[0].variants.length, 2);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(f.runtime.ledger.read().revision, input.ledgerRevision);
  assert.equal(Object.keys(f.ports.tasks).length, 10);
  for (const scopes of [['portfolio'], ['portfolio', 'broker'], ['portfolio', 'ledger']]) {
    const list = await f.runtime.service.execute(
      'notifications.list',
      {},
      { actor: 'model', allowedScopes: scopes },
    );
    assert.equal(list.length, 0);
  }
  const visible = await f.runtime.service.execute(
    'notifications.list',
    {},
    { actor: 'model', allowedScopes: ['portfolio', 'broker', 'ledger'] },
  );
  assert.equal(visible.length, 1);
  const response = await f.post(`/api/reconciliations/${old.id}/query`, {
    allowedScopes: input.allowedScopes,
  });
  assert.equal((await response.json()).data.observationHistoryChanged, true);
});
test('cross-snapshot registration rejects absent human scope, CSRF and declaration before any write', async (t) => {
  const f = await fixture(t);
  const input = {
    ...f.input,
    executionNamespace: {
      provider: 'IBKR',
      environment: 'LOCAL_SIM',
      namespace: 'api-fixture',
      confirmed: true,
    },
  };
  for (const patch of [
    { allowedScopes: ['broker'] },
    { actor: 'human' },
    { executionNamespace: { ...input.executionNamespace, confirmed: false } },
  ])
    assert.ok((await f.post('/api/human/reconciliations', { ...input, ...patch })).status >= 400);
  assert.equal(
    (await f.post('/api/human/reconciliations', input, { 'x-trading-csrf': 'wrong' })).status,
    403,
  );
  assert.equal(
    (await f.post('/api/human/reconciliations', input, { origin: 'https://unrelated.invalid' }))
      .status,
    403,
  );
  assert.equal(f.runtime.service.store.list('executionObservation').length, 0);
  assert.equal(f.runtime.service.store.list('reconciliation').length, 0);
});
test('human reconciliation creates exact fixed evidence and review changes only the report', async (t) => {
  const f = await fixture(t);
  const before = JSON.stringify(f.runtime.ledger.read());
  const response = await f.post('/api/human/reconciliations', f.input);
  assert.equal(response.status, 201);
  const report = (await response.json()).data;
  assert.equal(report.positions[0].difference, '-1');
  assert.equal(report.positions[1].status, 'UNMAPPED_BROKER');
  assert.equal(report.executions[0].status, 'UNLINKED_ORDER_REF');
  assert.equal(report.asOf, '2026-12-08T10:00:00.000Z');
  assert.equal(report.stale, false);
  const read = await f.post(`/api/reconciliations/${report.id}/query`, {
    allowedScopes: f.input.allowedScopes,
  });
  assert.equal((await read.json()).data.id, report.id);
  const reviewed = await f.post(`/api/human/reconciliations/${report.id}/review`, {
    revision: report.revision,
    note: '已查看差异，等待核验；不是账本更正。',
    reviewed: true,
    allowedScopes: f.input.allowedScopes,
  });
  assert.equal(reviewed.status, 200);
  const next = (await reviewed.json()).data;
  assert.equal(next.status, 'REVIEWED');
  assert.equal(next.ledgerUpdated, false);
  assert.equal(next.orderSubmissionEnabled, false);
  assert.equal(next.positions[0].difference, '-1');
  assert.equal(JSON.stringify(f.runtime.ledger.read()), before);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  const repeated = await f.post(`/api/human/reconciliations/${report.id}/review`, {
    revision: next.revision,
    note: 'second',
    reviewed: true,
    allowedScopes: f.input.allowedScopes,
  });
  assert.equal(repeated.status, 409);
});
test('scope, CSRF, human attestation, account identity and duplicate maps are required before report creation', async (t) => {
  const f = await fixture(t);
  for (const body of [
    { ...f.input, allowedScopes: ['ledger'] },
    { ...f.input, allowedScopes: ['ledger', 'ledger'] },
    { ...f.input, accountScopeConfirmed: false },
    { ...f.input, actor: 'human' },
    { ...f.input, ledgerRevision: 99 },
    { ...f.input, accountId: 'DU2' },
    { ...f.input, bindings: [...f.input.bindings, ...f.input.bindings] },
  ])
    assert.ok((await f.post('/api/human/reconciliations', body)).status >= 400);
  assert.equal(
    (await f.post('/api/human/reconciliations', f.input, { 'x-trading-csrf': 'wrong' })).status,
    403,
  );
  assert.equal((await f.post('/api/reconciliations', f.input)).status, 404);
  assert.equal((await f.post('/api/tasks/reconciliation_review', { input: f.input })).status, 404);
  assert.equal(f.runtime.service.store.list('reconciliation').length, 0);
  assert.equal(Object.keys(f.ports.tasks).length, 10);
});
test('stale ledger and report revisions cannot be reviewed or silently refreshed into a new report', async (t) => {
  const f = await fixture(t);
  const report = (await (await f.post('/api/human/reconciliations', f.input)).json()).data;
  const base = { note: 'observed', reviewed: true, allowedScopes: f.input.allowedScopes };
  assert.equal(
    (await f.post(`/api/human/reconciliations/${report.id}/review`, { ...base, revision: 99 }))
      .status,
    409,
  );
  f.runtime.ledger.change({
    action: 'savePosition',
    revision: f.input.ledgerRevision,
    data: {
      symbol: 'TEST',
      shares: '101',
      nominalCost: '5050',
      openingNetPremium: '10',
      asOf: '2026-12-08',
      note: 'Explicit fixture changed',
    },
  });
  const read = (
    await (
      await f.post(`/api/reconciliations/${report.id}/query`, {
        allowedScopes: f.input.allowedScopes,
      })
    ).json()
  ).data;
  assert.equal(read.stale, true);
  assert.equal(read.ledgerRevision, f.input.ledgerRevision);
  assert.equal(
    (
      await f.post(`/api/human/reconciliations/${report.id}/review`, {
        ...base,
        revision: report.revision,
      })
    ).status,
    409,
  );
  assert.equal(f.runtime.service.store.require('reconciliation', report.id).review, null);
});
test('review requires explicit attestation and bounded nonempty note; read ports enforce independent scopes and cancellation', async (t) => {
  const f = await fixture(t);
  const report = (await (await f.post('/api/human/reconciliations', f.input)).json()).data;
  for (const patch of [
    { reviewed: false },
    { note: '   ' },
    { note: 'x'.repeat(4001) },
    { allowedScopes: ['broker'] },
  ])
    assert.equal(
      (
        await f.post(`/api/human/reconciliations/${report.id}/review`, {
          revision: report.revision,
          note: 'observed',
          reviewed: true,
          allowedScopes: f.input.allowedScopes,
          ...patch,
        })
      ).status,
      400,
    );
  assert.throws(
    () => f.ports.reconciliation.get(report.id, { allowedScopes: ['ledger'] }, { actor: 'human' }),
    { code: 'SCOPE_DENIED' },
  );
  const controller = new AbortController();
  controller.abort();
  assert.throws(() =>
    f.ports.reconciliation.get(
      report.id,
      { allowedScopes: f.input.allowedScopes },
      { actor: 'human', signal: controller.signal },
    ),
  );
});

test('human cash evidence persists exact comparison and every conflicting source without ledger posting', async (t) => {
  const f = await fixture(t);
  const old = f.runtime.service.store.require('snapshot', f.input.snapshotId);
  const cashSnapshot = f.runtime.service.store.put(
    'snapshot',
    'fixed-cash',
    {
      ...old,
      data: {
        ...old.data,
        cash: [
          {
            currency: 'USD',
            cash: '1029.99',
            asOf: '2026-12-08T10:00:00Z',
            semantic: 'broker_cash_balance_not_csp_available_cash',
          },
        ],
      },
    },
    0,
  );
  const cashEvidence = [
    {
      currency: 'USD',
      opening: {
        balance: '1000',
        asOf: '2026-12-08T00:00:00Z',
        sourceRef: 'explicit opening fixture',
      },
      basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
      declaredComplete: true,
      events: [
        {
          eventId: 'deposit',
          accountId: 'DU1',
          currency: 'USD',
          at: '2026-12-08T09:00:00Z',
          netAmount: '29.99',
          kind: 'DEPOSIT',
          sourceRef: 'explicit posted fixture',
        },
      ],
    },
  ];
  const before = JSON.stringify(f.runtime.ledger.read());
  const response = await f.post('/api/human/reconciliations', {
    ...f.input,
    snapshotId: cashSnapshot.id,
    cashEvidence,
  });
  assert.equal(response.status, 201);
  const report = (await response.json()).data;
  assert.equal(report.cash[0].status, 'MATCH_DECLARED');
  assert.equal(report.cash[0].expectedCash, '1029.99');
  assert.ok(report.limitations.includes('CASH_USER_DECLARATION_NOT_BROKER_VERIFIED'));
  const reread = await f.post(`/api/reconciliations/${report.id}/query`, {
    allowedScopes: f.input.allowedScopes,
  });
  assert.deepEqual((await reread.json()).data.cash, report.cash);
  assert.ok(!Object.hasOwn(f.runtime.service.reconciliation.list()[0], 'cash'));
  cashEvidence[0].events.push({ ...cashEvidence[0].events[0], netAmount: '-29.99' });
  const conflict = await f.post('/api/human/reconciliations', {
    ...f.input,
    snapshotId: cashSnapshot.id,
    cashEvidence,
  });
  assert.equal(conflict.status, 201);
  const cash = (await conflict.json()).data.cash[0];
  assert.equal(cash.status, 'UNRESOLVED');
  assert.equal(cash.events[0].observations.length, 2);
  assert.equal(cash.expectedCash, null);
  assert.equal(JSON.stringify(f.runtime.ledger.read()), before);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
});
test('cash evidence still requires existing human scopes/CSRF and rejects unsupported input before saving', async (t) => {
  const f = await fixture(t);
  const bad = {
    ...f.input,
    cashEvidence: [
      {
        currency: 'USD',
        opening: { balance: '1000', asOf: '2026-12-08T00:00:00Z', sourceRef: 'fixture' },
        basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
        declaredComplete: false,
        events: [],
      },
    ],
  };
  assert.equal(
    (await f.post('/api/human/reconciliations', bad, { 'x-trading-csrf': '' })).status,
    403,
  );
  assert.equal(
    (await f.post('/api/human/reconciliations', { ...bad, allowedScopes: ['broker'] })).status,
    400,
  );
  assert.equal(
    (
      await f.post('/api/human/reconciliations', {
        ...bad,
        cashEvidence: [{ ...bad.cashEvidence[0], basis: 'UNREALIZED_PREMIUM' }],
      })
    ).status,
    400,
  );
  assert.equal(f.runtime.service.store.list('reconciliation').length, 0);
  const response = await f.post('/api/human/reconciliations', bad);
  assert.equal(response.status, 201);
  const report = (await response.json()).data;
  assert.equal(report.cash[0].status, 'UNRESOLVED');
  assert.ok(report.cash[0].issues.includes('CASH_BALANCE_BASIS_UNKNOWN'));
});

test('human execution resolution requires scoped fixed preview and explicit confirmation without changing orders or ledger', async (t) => {
  const f = await fixture(t);
  const input = {
    ...f.input,
    executionNamespace: {
      provider: 'IBKR',
      environment: 'LOCAL_SIM',
      namespace: 'resolution-api',
      confirmed: true,
    },
  };
  await f.post('/api/human/reconciliations', input);
  const original = f.runtime.service.store.require('snapshot', input.snapshotId);
  f.runtime.service.store.put(
    'snapshot',
    'resolution-conflict',
    {
      ...original,
      data: {
        ...original.data,
        executions: [
          { ...original.data.executions[0], quantity: '2.00000001', commission: '0.01' },
        ],
      },
    },
    0,
  );
  const conflict = (
    await (
      await f.post('/api/human/reconciliations', { ...input, snapshotId: 'resolution-conflict' })
    ).json()
  ).data;
  const item = conflict.executionObservations.items[0];
  const prepare = {
    reportId: conflict.id,
    reportRevision: conflict.revision,
    key: item.key,
    observationRevision: item.revision,
    resolutionRevision: 0,
    action: 'SELECT',
    selectedFingerprint: item.variants[1].fingerprint,
    note: 'Explicit synthetic selection, not broker evidence.',
    allowedScopes: input.allowedScopes,
  };
  const before = JSON.stringify(f.runtime.ledger.read());
  for (const patch of [
    { actor: 'human' },
    { allowedScopes: ['broker'] },
    { action: 'REVOKE' },
    { note: '' },
  ])
    assert.ok(
      (await f.post('/api/human/execution-resolutions/preview', { ...prepare, ...patch })).status >=
        400,
    );
  assert.equal(
    (
      await f.post('/api/human/execution-resolutions/preview', prepare, {
        'x-trading-csrf': 'wrong',
      })
    ).status,
    403,
  );
  assert.equal(
    (await f.post('/api/human/execution-resolutions/preview', prepare, { cookie: '' })).status,
    401,
  );
  const response = await f.post('/api/human/execution-resolutions/preview', prepare);
  assert.equal(response.status, 200);
  const preview = (await response.json()).data;
  assert.equal(preview.observation.variants.length, 2);
  assert.ok(!Object.hasOwn(preview, 'owner'));
  const apply = {
    id: preview.id,
    digest: preview.digest,
    humanReviewed: true,
    allowedScopes: input.allowedScopes,
  };
  assert.equal(
    (await f.post('/api/human/execution-resolutions/apply', { ...apply, humanReviewed: false }))
      .status,
    400,
  );
  assert.equal(
    (
      await f.post('/api/human/execution-resolutions/apply', apply, {
        origin: 'https://unrelated.invalid',
      })
    ).status,
    403,
  );
  const saved = await f.post('/api/human/execution-resolutions/apply', apply);
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).data.authority, 'HUMAN_DECLARED');
  const repeat = await f.post('/api/human/execution-resolutions/apply', apply);
  assert.equal(repeat.status, 409);
  assert.equal((await repeat.json()).error.code, 'EXECUTION_RESOLUTION_STALE');
  const reread = await f.post(`/api/reconciliations/${conflict.id}/query`, {
    allowedScopes: input.allowedScopes,
  });
  assert.equal((await reread.json()).data.stale, true);
  const next = (
    await (
      await f.post('/api/human/reconciliations', { ...input, snapshotId: 'resolution-conflict' })
    ).json()
  ).data;
  assert.equal(next.executions[0].evidenceBasis, 'HUMAN_DECLARED_SELECTION');
  assert.equal(next.executions[0].quantity, '2.00000001');
  assert.equal(next.executions[0].status, 'UNLINKED_ORDER_REF');
  assert.equal(f.runtime.service.store.list('executionResolutionEvent').length, 1);
  assert.equal(f.runtime.service.store.list('tradeIntent').length, 0);
  assert.equal(JSON.stringify(f.runtime.ledger.read()), before);
  assert.equal(Object.keys(f.ports.tasks).length, 10);
  assert.equal((await f.post('/api/tasks/execution_resolution', { input: apply })).status, 404);
});

test('cash identity and human dispute route preserve separate scopes and never post or submit', async (t) => {
  const f = await fixture(t);
  const store = f.runtime.service.store;
  const fixed = store.require('snapshot', f.input.snapshotId);
  const snapshotId = store.put(
    'snapshot',
    'verified-cash-fixture',
    {
      ...fixed,
      data: {
        ...fixed.data,
        cash: [
          {
            currency: 'USD',
            cash: '1025',
            settledCash: '1000',
            asOf: fixed.asOf,
            semantic: 'broker_cash_balance_not_csp_available_cash',
          },
        ],
      },
    },
    0,
  ).id;
  const statement = {
    currency: 'USD',
    basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
    opening: { balance: '1000', asOf: '2026-12-08T00:00:00Z', sourceRef: 'synthetic' },
    declaredComplete: true,
  };
  const params = (amount) => ({
    ...f.input,
    snapshotId,
    observeCash: true,
    executionNamespace: {
      provider: 'IBKR',
      environment: 'LOCAL_SIM',
      namespace: 'local-bank',
      confirmed: true,
    },
    cashEvidence: [
      {
        ...statement,
        events: [
          {
            eventId: 'corporate-event',
            accountId: 'DU1',
            currency: 'USD',
            at: '2026-12-08T03:00:00Z',
            netAmount: amount,
            kind: 'CORPORATE_ACTION',
            sourceRef: 'synthetic event',
          },
        ],
      },
    ],
  });
  const create = (body) => f.post('/api/human/reconciliations', body);
  for (const patch of [
    { allowedScopes: ['ledger'] },
    { observeCash: false },
    { executionNamespace: undefined },
    { statementLinks: { confirmed: false, items: [] } },
  ])
    assert((await create({ ...params('25'), ...patch })).status >= 400);
  assert.equal(store.list('statementObservation').length, 0);
  const first = (await (await create(params('25'))).json()).data;
  assert.equal(first.fixed.cashCoverage[0].status, 'MATCH_DECLARED');
  const second = (await (await create(params('25.01'))).json()).data;
  assert.equal(second.cash[0].netMovements, null);
  const row = second.fixed.observations[0];
  const body = {
    reportId: second.id,
    reportRevision: 1,
    key: row.key,
    observationRevision: 2,
    resolutionRevision: 0,
    action: 'SELECT',
    selectedFingerprint: row.variants[0].fingerprint,
    note: 'synthetic account entry',
    allowedScopes: f.input.allowedScopes,
  };
  const path = '/api/human/execution-resolutions/';
  assert.equal((await f.post(path + 'preview', body, { 'x-trading-csrf': '' })).status, 403);
  assert((await f.post(path + 'preview', { ...body, allowedScopes: ['broker'] })).status >= 400);
  const p = (await (await f.post(path + 'preview', body)).json()).data;
  assert.equal(p.observation.identity.kind, 'CASH_MOVEMENT');
  const apply = {
    id: p.id,
    digest: p.digest,
    humanReviewed: true,
    allowedScopes: f.input.allowedScopes,
  };
  assert((await f.post(path + 'apply', { ...apply, humanReviewed: false })).status >= 400);
  assert.equal((await f.post(path + 'apply', apply)).status, 200);
  assert.equal((await f.post(path + 'apply', apply)).status, 409);
  const resolved = (await (await create(params('25.01'))).json()).data;
  assert.equal(resolved.cash[0].netMovements, '25');
  assert.equal(resolved.fixed.observations[0].submitted[0].netAmount, '25.01');
  assert.equal(f.runtime.ledger.read().revision, f.input.ledgerRevision);
  assert.equal(store.list('tradeIntent').length, 0);
  assert.equal(store.list('notification').length, 1);
  assert.equal(store.list('notification')[0].reportId, second.id);
  assert.deepEqual(Object.keys(f.ports.tasks).length, 10);
  assert.equal(
    f.runtime.service.reconciliation.list().some((summary) => 'fixed' in summary),
    false,
  );
});
