import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewMonitorSession } from '../../application/src/strategy-session.ts';
import {
  MonitorSessionRequestSchema,
  MonitorSessionReportSchema,
  matchesMonitorSession,
} from '../../contracts/src/strategy-session.ts';
import { createProviders } from '../../infrastructure/src/read-providers.ts';
import { createBrokerReadConnectionAdapter } from '../../infrastructure/src/broker-read-connection-adapter.ts';
const at = '2026-01-06T21:31:00.000Z';
const input = {
  id: 'monitor',
  accountId: 'DU1',
  selectionRevision: 4,
  expectedRevision: 3,
  allowedScopes: ['portfolio', 'trade', 'broker'],
  humanReviewed: true,
};
const context = { authority: 'HUMAN_UI', allowedScopes: input.allowedScopes };
const row = {
  id: 'monitor',
  mode: 'PAPER_DRAFT_ONLY',
  status: 'RUNNING',
  accountId: 'DU1',
  revision: 3,
  requiredScopes: ['trade', 'portfolio'],
};
const observation = { source: 'IBKR_ISERVER_ACCOUNTS', status: 'PAPER_REPORTED', observedAt: at };
function fixture() {
  const state = { row, observations: 0, permitted: true };
  return {
    state,
    ports: {
      monitor: () => state.row,
      executionAllowed: () => state.permitted,
      async observe(id) {
        assert.equal(id, 'DU1');
        state.observations++;
        state.action?.();
        return { observation, readRevision: 9 };
      },
    },
  };
}
test('monitor review only grants a scoped observation and binds both revisions', async () => {
  const { ports, state } = fixture();
  const report = await reviewMonitorSession(input, context, ports);
  assert.equal(state.observations, 1);
  assert.deepEqual(report.observation, observation);
  assert.equal(report.requiresHumanConfirmation, true);
  assert.equal(report.submissionAuthorized, false);
  assert.equal(report.readRevision, 9);
  assert(matchesMonitorSession(input, report));
  for (const patch of [
    { id: 'other' },
    { selectionRevision: 3 },
    { expectedRevision: 5 },
    { accountId: 'DU2' },
  ])
    assert(!matchesMonitorSession(input, { ...report, ...patch }));
  for (const patch of [
    { submissionAuthorized: true },
    { requiresHumanConfirmation: false },
    { observation: { ...observation, observedAt: null } },
    { observation: { ...observation, source: 'LOCAL' } },
    { observation: { ...observation, status: 'SYNTHETIC' } },
    { approvalToken: 'secret' },
  ])
    assert(!MonitorSessionReportSchema.safeParse({ ...report, ...patch }).success);
  for (const patch of [
    { submissionAuthorized: true },
    { humanReviewed: false },
    { accountId: 'U1' },
    { url: 'http://localhost' },
    { id: '' },
    { selectionRevision: 0 },
    { expectedRevision: -1 },
  ]) {
    assert(!MonitorSessionRequestSchema.safeParse({ ...input, ...patch }).success);
  }
});
test('monitor review refuses workers, omitted scopes, local or ended monitors and lost permission without an upstream read', async () => {
  const { state, ports } = fixture();
  for (const authority of ['SYSTEM', null, undefined, 'MODEL'])
    await assert.rejects(reviewMonitorSession(input, { authority }, ports), {
      code: 'SCOPE_DENIED',
    });
  for (const omit of input.allowedScopes)
    await assert.rejects(
      reviewMonitorSession(
        { ...input, allowedScopes: input.allowedScopes.filter((s) => s !== omit) },
        context,
        ports,
      ),
      { code: 'SCOPE_DENIED' },
    );
  for (const patch of [
    { mode: 'LOCAL_MONITOR' },
    { accountId: 'DU2' },
    { status: 'ENDED' },
    { revision: 4 },
    { id: 'x' },
    { requiredScopes: ['files'] },
  ]) {
    state.row = { ...row, ...patch };
    await assert.rejects(reviewMonitorSession(input, context, ports));
  }
  state.row = row;
  state.permitted = false;
  await assert.rejects(reviewMonitorSession(input, context, ports), {
    code: 'PAPER_EXECUTION_DENIED',
  });
  assert.equal(state.observations, 0);
});
test('concurrent stop, edit, account change, revocation or abort discards a delayed monitor observation', async () => {
  for (const patch of [
    { status: 'ENDED' },
    { revision: 4 },
    { accountId: 'DU3' },
    { requiredScopes: ['ledger'] },
    { permitted: false },
    { aborted: true },
  ]) {
    const { state, ports } = fixture();
    const ac = new AbortController();
    state.action = () => {
      state.row = { ...row, ...patch };
      if (patch.permitted === false) state.permitted = false;
      if (patch.aborted) ac.abort();
    };
    await assert.rejects(reviewMonitorSession(input, { ...context, signal: ac.signal }, ports));
    assert.equal(state.observations, 1);
  }
});
const baseUrl = 'http://127.0.0.1:59999/v1/api';
const other = 'http://127.0.0.1:59998/v1/api';
const live = { mode: 'live', ibkr: { accountIds: ['DU1'], baseUrl } };
const ok = {
  isPaper: true,
  selectedAccount: 'DU1',
  accounts: ['DU1', 'DU223'],
  sessionId: 'hidden-session',
  acctProps: { secret: 33 },
};
function probe(status = ok, settings = live) {
  const calls = [];
  const raw = createProviders(settings, {
    fetchImpl: async (url, init) => {
      calls.push([url.toString(), init.method, init.body, init.redirect]);
      return Response.json(status);
    },
  });
  const gate = createBrokerReadConnectionAdapter({
    store: { get: () => null },
    raw,
    settings,
    now: () => Date.parse(at),
  });
  return {
    raw,
    gate,
    calls,
    run: (expectedBase = baseUrl, accountId = 'DU1') =>
      gate.control.observeSession(accountId, expectedBase, context),
  };
}
test('session reads project one selected account through GET only and withhold identity, aliases and session identifiers', async () => {
  for (const [status, change] of [
    ['PAPER_REPORTED', {}],
    ['NOT_PAPER', { isPaper: false }],
    ['NOT_SELECTED', { selectedAccount: 'DU223' }],
    ['NOT_LISTED', { selectedAccount: 'DU223', accounts: ['DU223'] }],
  ]) {
    const f = probe({ ...ok, ...change });
    assert.equal(f.gate.providers.observeIbkrSession, undefined);
    const result = await f.run();
    assert.deepEqual(result, { observation: { ...observation, status }, readRevision: 0 });
    assert.doesNotMatch(JSON.stringify(result), /DU223|hidden-session|secret/);
    assert.deepEqual(f.calls, [[baseUrl + '/iserver/accounts', 'GET', undefined, 'error']]);
    await assert.rejects(f.raw.request('broker.session', { accountId: 'DU1' }));
    assert.equal(f.calls.length, 1);
  }
});
test('unknown, duplicated, unlisted selection and malformed upstream sessions are never PAPER evidence', async () => {
  for (const value of [
    { isPaper: null },
    { isPaper: 'true' },
    { accounts: ['DU1', 'DU1'] },
    { selectedAccount: 'DU3' },
    { accounts: [] },
  ]) {
    const f = probe({ ...ok, ...value });
    await assert.rejects(f.run(), { code: 'UPSTREAM_SCHEMA' });
    assert.equal(f.calls.length, 1);
  }
});
test('synthetic, mismatched and unconfigured gateways return local status without any broker contact', async () => {
  for (const [settings, base, id, status] of [
    [{ mode: 'synthetic', fixtures: {} }, baseUrl, 'DU1', 'SYNTHETIC'],
    [live, other, 'DU1', 'GATEWAY_MISMATCH'],
    [live, baseUrl, 'DU2', 'READ_UNCONFIGURED'],
    [{ mode: 'live' }, baseUrl, 'DU1', 'READ_UNCONFIGURED'],
  ]) {
    const f = probe(ok, settings);
    assert.deepEqual((await f.run(base, id)).observation, {
      source: 'LOCAL',
      status,
      observedAt: null,
    });
    await assert.rejects(f.raw.observeIbkrSession(id, base));
    assert.equal(f.calls.length, 0);
  }
});
test('read gate rejects incomplete scope, disabled reads and changed configuration even with a delayed provider', async () => {
  const f = probe();
  for (const s of input.allowedScopes)
    await assert.rejects(
      f.gate.control.observeSession('DU1', baseUrl, {
        ...context,
        allowedScopes: input.allowedScopes.filter((k) => k !== s),
      }),
    );
  assert.equal(f.calls.length, 0);
  const settings = structuredClone(live);
  const raw = {
    readAccountIds: () => ['DU1'],
    observeIbkrSession: async () => {
      settings.ibkr.baseUrl = other;
      return { accountId: 'DU1', listed: true, selected: true, isPaper: true };
    },
  };
  const gate = createBrokerReadConnectionAdapter({
    store: { get: () => null },
    raw,
    settings,
    now: Date.now,
  });
  await assert.rejects(gate.control.observeSession('DU1', baseUrl, context), {
    code: 'BROKER_CONNECTION_CHANGED',
  });
  gate.close();
  await assert.rejects(gate.control.observeSession('DU1', baseUrl, context), { code: 'ABORTED' });
});
