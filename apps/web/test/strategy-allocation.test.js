import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocationConfiguration,
  allocationMinor,
  allocationSnapshot,
} from '../src/features/positions/allocation-input.ts';
const config = {
  name: 'Explicit test',
  accountId: 'DU1',
  capitalMinor: '1000.00',
  pauseBelowNavMinor: '500',
  cashReserveMinor: '100',
  feePerOrderMinor: '1',
  minimumTradeMinor: '0',
  maxSnapshotAgeSeconds: '3600',
  'strategy-0': 'version-1',
  'weight-0': '100',
  'targets-0': 'AAA,75\nBBB,25',
  acknowledged: 'on',
  daily: 'on',
  timeZone: 'Asia/Shanghai',
  localTime: '09:00',
};
const form = (values) => {
  const value = new FormData();
  for (const [k, v] of Object.entries(values)) value.set(k, v);
  return value;
};
test('allocation form converts explicit dollars and percent exactly without guessing missing inputs', () => {
  const value = allocationConfiguration(form(config), 1);
  assert.equal(value.capitalMinor, '100000');
  assert.equal(value.sleeves[0].targets[0].weightBps, 7500);
  assert.equal(allocationMinor('90071992547409.91'), '9007199254740991');
  for (const key of Object.keys(config).filter((k) => k !== 'daily'))
    assert.throws(() => allocationConfiguration(form({ ...config, [key]: '' }), 1));
  for (const input of ['0x10', '-1', '1e3', '1.001', 'NaN'])
    assert.throws(() => allocationMinor(input));
  assert.throws(() =>
    allocationConfiguration(form({ ...config, 'targets-0': 'AAA,80\nBBB,30' }), 1),
  );
});
test('allocation snapshot requires whole-account declarations, explicit time/source and unique priced positions', () => {
  const input = {
    asOf: '2026-12-08T00:00:00Z',
    source: 'Explicit synthetic snapshot',
    cash: '1000',
    positions: 'AAA,0,10.01\nBBB,1,20',
    complete: 'on',
    obligations: 'on',
  };
  const result = allocationSnapshot(form(input), 'DU1');
  assert.equal(result.positions[0].priceMinor, '1001');
  assert.equal(result.accountId, 'DU1');
  for (const key of Object.keys(input))
    assert.throws(() => allocationSnapshot(form({ ...input, [key]: '' }), 'DU1'));
  assert.throws(() => allocationSnapshot(form({ ...input, positions: 'AAA,1.5,10' }), 'DU1'));
});

test('allocation report view shows optional run diagnostics without upgrading user snapshot to broker proof', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { allocationConfiguration: configuration, allocationSnapshot: snapshot } =
    await import('../../../packages/trading/test/strategy-allocation-fixture.js');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { AllocationReportView } = await vite.ssrLoadModule(
      '/src/features/positions/StrategyAllocation.tsx',
    );
    const report = {
      id: 'report',
      planId: 'plan',
      planRevision: 1,
      accountId: 'DU1',
      createdAt: '2026-12-08T00:30:00.000Z',
      occurrenceAt: null,
      status: 'BLOCKED',
      reason: 'ALLOCATION_STALE_SNAPSHOT',
      configuration: configuration(),
      snapshot: snapshot(),
      calculation: null,
      requiredScopes: ['portfolio'],
      orderSubmitted: false,
      diagnostics: {
        traceId: 'http-allocation',
        taskId: 'allocation-run',
        startedAt: '2026-12-08T00:30:00.000Z',
        trigger: 'MANUAL',
        accounts: [{ accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
      },
    };
    const html = renderToStaticMarkup(
      createElement(AllocationReportView, {
        report,
        canDraft: false,
        busy: false,
        onDraft: () => assert.fail('no draft'),
      }),
    );
    for (const value of [
      'http-allocation',
      'allocation-run',
      'UNKNOWN',
      '尚未核验环境',
      '不是实时券商余额',
      '不代表交易授权',
    ])
      assert(html.includes(value));
    assert.doesNotMatch(html, /<button|<input/);
    const legacy = renderToStaticMarkup(
      createElement(AllocationReportView, {
        report: { ...report, diagnostics: undefined },
        canDraft: false,
        busy: false,
        onDraft() {},
      }),
    );
    assert.doesNotMatch(legacy, /http-allocation|运行诊断/);
  } finally {
    await vite.close();
  }
});

test('stock order form requires explicit total-cash, complete coverage and fee declarations without changing legacy snapshots', () => {
  const input = {
    asOf: '2026-12-08T00:00:00Z',
    source: 'Synthetic pending orders',
    cash: '1000',
    positions: 'AAA,0,10\nBBB,5,20',
    complete: 'on',
    obligations: 'on',
    hasOpenOrders: 'on',
    totalCashConfirmed: 'on',
    orderCoverage: 'on',
    orderFees: 'on',
    orderReservations: 'broker-1,AAA,BUY,5,10,51\nbroker-2,BBB,SELL,2,20,0.65',
  };
  const value = allocationSnapshot(form(input), 'DU1');
  assert.equal(value.noOpenOrdersOrOtherObligations, false);
  assert.equal(value.openStockOrders.orders[0].cashReservedMinor, '5100');
  assert.equal(value.openStockOrders.orders[1].cashReservedMinor, '65');
  for (const key of [
    'totalCashConfirmed',
    'orderCoverage',
    'orderFees',
    'obligations',
    'orderReservations',
  ])
    assert.throws(() => allocationSnapshot(form({ ...input, [key]: '' }), 'DU1'));
  for (const row of [
    'same,AAA,BUY,1,10,11\nsame,BBB,BUY,1,20,21',
    'x,AAA,BUY,1.5,10,11',
    'x,AAA,MARKET,1,10,11',
  ])
    assert.throws(() => allocationSnapshot(form({ ...input, orderReservations: row }), 'DU1'));
});

test('reservation report keeps source IDs and exact cash holds, discloses authority and only offers free-symbol drafts', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { calculateAllocation } =
    await import('../../../packages/domain/src/strategy-allocation.ts');
  const { allocationConfiguration: configuration, allocationSnapshot: snapshot } =
    await import('../../../packages/trading/test/strategy-allocation-fixture.js');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { AllocationReportView } = await vite.ssrLoadModule(
      '/src/features/positions/StrategyAllocation.tsx',
    );
    const data = {
      ...snapshot(),
      noOpenOrdersOrOtherObligations: false,
      openStockOrders: {
        cashBasis: 'TOTAL_BEFORE_OPEN_ORDER_RESERVATIONS',
        coverageConfirmed: true,
        noOtherObligations: true,
        cashIncludesFees: true,
        orders: [
          {
            orderId: 'source-<raw>',
            symbol: 'AAA',
            side: 'BUY',
            remainingQuantity: 5,
            limitPriceMinor: '1000',
            cashReservedMinor: '5100',
          },
        ],
      },
    };
    const report = {
      id: 'r',
      planId: 'p',
      planRevision: 1,
      accountId: 'DU1',
      createdAt: '2026-12-08T00:00:00Z',
      status: 'REVIEW_REQUIRED',
      reason: null,
      snapshot: data,
      calculation: calculateAllocation(configuration(), data),
    };
    const html = renderToStaticMarkup(
      createElement(AllocationReportView, { report, canDraft: true, busy: false, onDraft() {} }),
    );
    for (const value of [
      '51.00',
      '949.00',
      'source-&lt;raw&gt;',
      '未与券商核验',
      '买入后总现金仍包含挂单预留',
      '转交 BBB 草稿',
      'tabindex="0"',
    ])
      assert(html.includes(value), value);
    assert.doesNotMatch(html, /转交 AAA 草稿/);
  } finally {
    await vite.close();
  }
});
