import { mixedAllocation } from './allocation-mixed-fixture.js';
import { seedAllocationStrategies } from './strategy-allocation-fixture.js';
import { instant } from './wheel-collateral-fixture.js';
import { createStrategyAllocationAdapter } from '../../infrastructure/src/strategy-allocation-adapters.ts';
import { createAllocationFunding } from '../../infrastructure/src/allocation-funding-adapter.ts';

export const fundingScopes = ['portfolio', 'compute', 'trade', 'broker'];
export function fundingSnapshot(time = instant) {
  const { snapshot } = mixedAllocation();
  return {
    accountId: 'DU1',
    immutable: true,
    mode: 'synthetic',
    source: 'Synthetic independent allocation read',
    receivedAt: time,
    asOf: time,
    missing: [],
    inputAuthority: 'SYNTHETIC_FIXTURE',
    data: {
      accountId: 'DU1',
      cash: [{ currency: 'USD', cash: '10000.00', settledCash: '9900.00', asOf: time }],
      positions: [
        {
          accountId: 'DU1',
          assetClass: 'STK',
          symbol: 'AAA',
          quantity: '130',
          instrumentId: '101',
          marketValue: '1313.00',
          currency: 'USD',
        },
        {
          accountId: 'DU1',
          assetClass: 'STK',
          symbol: 'BBB',
          quantity: '10',
          instrumentId: '102',
          marketValue: '100.00',
          currency: 'USD',
        },
        ...snapshot.mixed.options.map((row, i) => ({
          instrumentId: String(103 + i),
          symbol: row.symbol,
          assetClass: 'OPT',
          underlyingSymbol: row.underlyingSymbol,
          quantity: String(row.quantity),
          currency: 'USD',
          right: row.right,
          strike: String(Number(row.strikeMinor) / 100),
          expiration: row.expiration,
          multiplier: '100',
          deliverableShares: '100',
          settlementType: 'PHYSICAL',
          standardDeliverableVerified: true,
          marketValue: String(Number(row.priceMinor) * row.quantity),
        })),
      ],
      summary: {
        availablefunds: { amount: '5500.00', currency: 'USD', asOf: time },
        buyingpower: { amount: '80000.00', currency: 'USD', asOf: time },
        privateMemo: 'hidden text',
      },
      orders: snapshot.mixed.orders.map((q) => ({
        accountId: 'DU1',
        orderId: q.orderId,
        side: q.side,
        symbol: q.symbol,
        positionEffect: q.positionEffect,
        remainingQuantity: String(q.remainingQuantity),
        filledQuantity: '0',
        totalSize: String(q.remainingQuantity),
        price: String(Number(q.limitPriceMinor) / 100),
        orderType: 'LMT',
        currency: 'USD',
        status: 'Submitted',
        asOf: time,
      })),
      coverage: {
        cashComplete: true,
        positionsComplete: true,
        ordersComplete: true,
        accountAtomic: true,
      },
      executions: [],
    },
  };
}
export function fundingWork(
  store,
  orders,
  { time = instant, create = true, configure = true } = {},
) {
  const user = { authority: 'HUMAN_UI', allowedScopes: fundingScopes };
  const now = () => Date.parse(time);
  const app = createStrategyAllocationAdapter({
    store,
    now,
    allowedAccount: (id) => id === 'DU1',
    schedulingEnabled: () => false,
    createDraft: ({ accountId, adjustment }) =>
      orders.upsert(
        {
          fields: {
            accountId,
            assetClass: 'STOCK',
            symbol: adjustment.symbol,
            quantity: adjustment.quantity,
            side: adjustment.side,
            positionEffect: 'OPEN',
            currency: 'USD',
            type: 'LIMIT',
            limitPrice: '25.00',
            ...(configure ? { conid: 106, timeInForce: 'DAY', session: 'REGULAR' } : {}),
          },
        },
        { actor: 'human' },
      ),
  });
  const service = createAllocationFunding({
    store,
    now,
    readAccounts: () => ['DU1'],
    liveAccounts: () => ['DU1'],
    executionAccounts: () => ['DU1'],
    fixture: true,
  });
  const { plan: configuration, snapshot } = mixedAllocation();
  snapshot.asOf = time;
  if (!store.get('taskStrategyVersion', 'v1')) seedAllocationStrategies(store);
  let plan = app.human.save(
    { configuration, expectedRevision: 0, allowedScopes: fundingScopes },
    user,
  );
  const arg = () => ({
    id: plan.id,
    expectedRevision: plan.revision,
    allowedScopes: fundingScopes,
  });
  plan = app.human.snapshot({ ...arg(), snapshot }, user);
  plan = app.human.resume(arg(), user);
  const report = app.human.run(arg(), user);
  plan = app.list(user).plans[0];
  const params = { ...arg(), symbol: 'FUND', reportId: report.id };
  const draft = create ? app.human.draft(params, user) : null;
  const input = { ...params, accountId: 'DU1', selectionRevision: 1 };
  const inspect = (patch = {}) => service.review({ ...input, ...patch }, { actor: 'human' });
  const bind = (view = inspect()) =>
    inspect({
      snapshotId: view.snapshotId,
      record: { digest: view.digest, draftId: view.draftId, acknowledgeCoverage: true },
    });
  return {
    app,
    service,
    plan,
    report,
    draft,
    input,
    inspect,
    bind,
    pause: () => app.human.pause(arg(), user),
  };
}
