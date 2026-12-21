import { createStrategyAllocationAdapter } from '../../infrastructure/src/strategy-allocation-adapters.ts';
import { createExecutionBudgets } from '../../infrastructure/src/execution-budget-adapters.ts';
import { createAllocationFunding } from '../../infrastructure/src/allocation-funding-adapter.ts';
import {
  allocationConfiguration,
  allocationSnapshot,
  seedAllocationStrategies,
} from './strategy-allocation-fixture.js';
import { sample, instant, fields } from './execution-protection-fixture.js';
import { setupCollateral } from './wheel-collateral-fixture.js';
export const grant = {
  accountId: 'DU1',
  selectionRevision: 1,
  allowedScopes: ['portfolio', 'compute', 'trade', 'broker'],
};
export const actor = {
  actor: 'human',
  humanSessionId: 'fixed-test-tab',
  selectedAccountId: 'DU1',
  signal: new AbortController().signal,
};
export function dataPoint(at = instant) {
  return { ...sample(at), immutable: true, accountId: 'DU1', inputAuthority: 'SYNTHETIC_FIXTURE' };
}
export function seedFunding(store, now, orders, patch = {}) {
  seedAllocationStrategies(store);
  const { allowedScopes } = grant;
  const ctx = { allowedScopes, authority: 'HUMAN_UI' };
  const app = createStrategyAllocationAdapter({
    store,
    now,
    allowedAccount: (v) => v === 'DU1',
    schedulingEnabled: () => false,
    createDraft: ({ accountId, adjustment }) =>
      orders.upsert(
        {
          fields: {
            ...fields,
            accountId,
            symbol: adjustment.symbol,
            side: adjustment.side,
            quantity: adjustment.quantity,
            conid: 102,
            limitPrice: '10.00',
          },
        },
        { actor: 'human' },
      ),
  });
  const configuration = {
    ...allocationConfiguration(),
    schedule: null,
    maxSnapshotAgeSeconds: 300,
    ...patch,
  };
  let plan = app.human.save({ configuration, expectedRevision: 0, allowedScopes }, ctx);
  const arg = () => ({ id: plan.id, expectedRevision: plan.revision, allowedScopes });
  const source = allocationSnapshot();
  const snapshot = {
    ...source,
    asOf: new Date(now()).toISOString(),
    cashMinor: '900000',
    positions: [...source.positions, { symbol: 'TEST', quantity: 10, priceMinor: '10000' }],
  };
  plan = app.human.snapshot({ ...arg(), snapshot }, ctx);
  plan = app.human.resume(arg(), ctx);
  const report = app.human.run(arg(), ctx);
  plan = app.list(ctx).plans[0];
  const params = { ...arg(), reportId: report.id, symbol: 'AAA' };
  return {
    app,
    ctx,
    configuration,
    plan,
    report,
    snapshot,
    arg,
    params,
    create: () => app.human.draft(params, ctx),
  };
}
export function startRequest(status, capitalMinor = status.plan.capitalMinor) {
  return {
    ...grant,
    planId: status.plan.id,
    planRevision: status.plan.revision,
    trackingRevision: status.trackingRevision,
    ...(capitalMinor === null
      ? { action: 'PAUSE' }
      : { action: 'SET', snapshotId: status.observation?.snapshotId, capitalMinor }),
  };
}
export const sign = ({ challengeId }) => ({
  ...grant,
  challengeId,
  humanConfirmed: true,
  acknowledgeNoTransfer: true,
});
export function trackingWork(t, options = {}) {
  const f = setupCollateral(t, { withSource: false });
  const state = { time: Date.parse(instant), ids: ['DU1'], endpoints: ['', ''], n: 0, read: 0 };
  const now = () => state.time;
  const tick = (ms) => {
    state.time += ms;
    f.advance(ms);
  };
  const save = (value = dataPoint(new Date(now()).toISOString())) => {
    const id = 'read-' + String(++state.n);
    f.save(value, id);
    return id;
  };
  const source = {
    connectionIdentity: () => state.endpoints,
    allowFixture: true,
    readAccounts: () => state.ids,
    liveAccounts: () => [],
    capture: async () => {
      state.read++;
      if (state.pause) await state.pause();
      return save();
    },
  };
  const policies = (store) =>
    createExecutionBudgets({ store, now, source, allowedAccounts: () => ['DU1'] });
  const open = (store = f.store, fixture = true) => {
    const budgets = policies(store);
    return createAllocationFunding({
      reviewedProtection: budgets.reviewedProtection.bind(budgets),
      store,
      now,
      fixture,
      trackingSource: source,
      readAccounts: source.readAccounts,
      liveAccounts: source.liveAccounts,
      executionAccounts: () => ['DU1'],
    });
  };
  const service = open();
  const api = service.tracking;
  const seed = seedFunding(f.store, now, f.orders, options);
  const status = (refresh = false) => api.status({ ...grant, refresh }, actor);
  const review = async (capital) => api.review(startRequest(await status(), capital), actor);
  const confirm = (card) => api.confirm(sign(card), actor);
  const approve = async (capital) => confirm(await review(capital));
  async function prepare() {
    const { draftId } = seed.create();
    const draft = await f.orders.prepare(f.version(f.orders.get(draftId)));
    const input = { ...seed.params, ...grant };
    const v = service.review(input, actor);
    if (v.status !== 'REVIEW_REQUIRED') throw Error(JSON.stringify(v.issues));
    service.review(
      {
        ...input,
        snapshotId: v.snapshotId,
        record: { digest: v.digest, draftId, acknowledgeCoverage: true },
      },
      actor,
    );
    return draft;
  }
  return {
    ...f,
    ...seed,
    budgets: policies(f.store),
    api,
    open,
    state,
    service,
    tick,
    save,
    now,
    status,
    review,
    confirmCard: confirm,
    approve,
    prepare,
  };
}
