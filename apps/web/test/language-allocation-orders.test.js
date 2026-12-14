import test, { before, after } from 'node:test';
import { mixedAllocation } from '../../../packages/trading/test/allocation-mixed-fixture.js';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { calculateAllocation } from '../../../packages/domain/src/strategy-allocation.ts';
import { planRebalance } from '../../../packages/application/src/research-analysis.ts';
import {
  allocationConfiguration as configuration,
  allocationSnapshot as snapshot,
} from '../../../packages/trading/test/strategy-allocation-fixture.js';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let allocationConfiguration;
let allocationSnapshot;
let buildRebalanceInput;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  ({ allocationConfiguration, allocationSnapshot } = await vite.ssrLoadModule(
    '/src/features/positions/allocation-input.ts',
  ));
  ({ buildRebalanceInput } = await vite.ssrLoadModule(
    '/src/features/positions/rebalance-input.ts',
  ));
  for (const name of [
    'AllocationPlanForm',
    'AllocationOrderReservations',
    'AllocationMixed',
    'StrategyAllocation',
    'RebalanceWorkbench',
    'RebalanceReport',
  ])
    Object.assign(components, await vite.ssrLoadModule('/src/features/positions/' + name + '.tsx'));
  Object.assign(components, await vite.ssrLoadModule('/src/features/chat/OrderCandidates.tsx'));
  components.ErrorNotice = (await vite.ssrLoadModule('/src/shared/ui.tsx')).ErrorNotice;
});
after(async () => {
  await vite?.close();
});
const noAction = () => assert.fail('Rendering cannot read, save, prepare or submit orders');
const client = { get: noAction, write: noAction };
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const languages = ['zh', 'en', 'zh-TW'];
function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}
function localizedFailure(work) {
  assert.throws(work, (error) => {
    assert(error instanceof UiInputError);
    for (const language of languages)
      assert(
        render(language, 'ErrorNotice', { error }).includes(
          renderToStaticMarkup(h('span', {}, translator(language)(error.key, error.values))).slice(
            6,
            -7,
          ),
        ),
      );
    return true;
  });
}
const config = {
  name: '原名 {field} <b>',
  accountId: 'DU1',
  capitalMinor: '90071992547409.93',
  pauseBelowNavMinor: '0.01',
  cashReserveMinor: '100.01',
  feePerOrderMinor: '0.01',
  minimumTradeMinor: '0.01',
  maxSnapshotAgeSeconds: '3600',
  'strategy-0': 'raw:v1',
  'weight-0': '50.07',
  'targets-0': 'AAA,75.01\nBBB,24.99',
  acknowledged: 'on',
  daily: 'on',
  timeZone: 'Asia/Shanghai',
  localTime: '09:01',
};
const snap = {
  asOf: '2026-12-12T00:00:00Z',
  source: '原始来源 {field} <script>',
  cash: '1000.01',
  positions: 'AAA,0,10.01\nBBB,5,20.01',
  complete: 'on',
  obligations: 'on',
  hasOpenOrders: 'on',
  totalCashConfirmed: 'on',
  orderCoverage: 'on',
  orderFees: 'on',
  orderReservations: 'source-<raw>,AAA,BUY,5,10.01,50.06\nsecond,BBB,SELL,2,20.01,0.01',
};
const scenario = {
  currency: 'USD',
  cash: '1000.01',
  estimatedFeePerOrder: '0.01',
  minimumTradeValue: '0.01',
  asOf: snap.asOf,
  inputSource: snap.source,
  assets: 'AAA,10,100.01,0.5007\nBBB,0,50.01,0.4993',
};
test('allocation and rebalance entry views translate while all permissions and confirmations remain explicit', () => {
  for (const language of languages) {
    const t = translator(language);
    for (const [name, title] of [
      ['StrategyAllocation', '跨策略资金与再平衡'],
      ['RebalanceWorkbench', '核对目标权重与调整差额'],
    ]) {
      const html = render(language, name, { client });
      assert(html.includes(t(title)));
      assert.doesNotMatch(html, /checked=|Human in the loop<\/button>/);
    }
    const html = render(language, 'AllocationPlanForm', {
      strategies: [{ id: 's1', versionId: 'raw:v1', name: '原名 {field} <b>' }],
      busy: false,
      onSave: noAction,
      onError: noAction,
    });
    assert(html.includes(t('保存资金配置并暂停')));
    assert(html.includes('原名 {field} &lt;b&gt;'));
    assert.match(html, /<input(?=[^>]*name="acknowledged")(?=[^>]*required)[^>]*>/);
    assert.doesNotMatch(html, /checked=|value="1000"|value="DU1"/);
  }
});
test('option choices retain exact broker identities, raw classes and unknown multiplier without creating approval', () => {
  const initial = {
    task: 'draft_order',
    data: {
      draft: { id: 'draft-{id}<b>', revision: 2 },
      contractCandidates: {
        kind: 'OPTION',
        query: {
          symbol: 'AAA',
          expiration: '2026-12-18',
          right: 'CALL',
          strike: '180.0001',
          underlyingConid: 100,
        },
        underlyings: [{ conid: 100, symbol: 'AAA', description: '来源 <b>' }],
        contracts: [
          {
            conid: 200,
            symbol: 'AAA',
            expiration: '2026-12-18',
            right: 'CALL',
            strike: '180.0001',
            multiplier: null,
            currency: null,
            tradingClass: '原类 {field} <b>',
          },
        ],
        filteredCount: 3,
        source: 'IBKR',
        receivedAt: '2026-12-12T00:00:00.000Z',
        selectionRequired: true,
      },
    },
  };
  const before = structuredClone(initial);
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'OrderCandidates', {
      client,
      initial,
      scopes: ['trade'],
      onResult: noAction,
      onOpenOrder: noAction,
    });
    for (const text of [
      'draft-{id}&lt;b&gt;',
      '180.0001',
      '2026-12-18',
      '原类 {field} &lt;b&gt;',
      t('未知'),
      t('币种未知'),
      t('有 {count} 个不完全匹配的候选被排除。', { count: 3 }),
    ])
      assert(html.includes(text), text);
    assert.match(html, /<input(?=[^>]*name="reviewed")(?=[^>]*required)[^>]*>/);
    assert.doesNotMatch(
      html,
      /checked=|name="multiplier"[^>]*value=|<script>|Human in the loop<\/button>/,
    );
  }
  assert.deepEqual(initial, before);
});
test('allocation parsers preserve cents above safe-number precision and localize strict rejection paths', () => {
  const value = allocationConfiguration(form(config), 1);
  assert.equal(value.capitalMinor, '9007199254740993');
  assert.equal(value.sleeves[0].weightBps, 5007);
  assert.deepEqual(
    value.sleeves[0].targets.map((row) => row.weightBps),
    [7501, 2499],
  );
  assert.equal(value.name, config.name);
  for (const patch of [
    { acknowledged: '' },
    { accountId: 'LIVE1' },
    { timeZone: 'Invalid/Zone' },
    { maxSnapshotAgeSeconds: '0' },
    { 'weight-0': '100.01' },
    { 'targets-0': 'AAA,70\nBBB,40' },
    { 'targets-0': 'AAA,70,extra' },
    { capitalMinor: '1e3' },
    { feePerOrderMinor: '' },
  ])
    localizedFailure(() => allocationConfiguration(form({ ...config, ...patch }), 1));
  const data = allocationSnapshot(form(snap), 'DU1');
  assert.equal(data.source, snap.source);
  assert.equal(data.cashMinor, '100001');
  assert.deepEqual(
    data.openStockOrders.orders.map((row) => row.cashReservedMinor),
    ['5006', '1'],
  );
  for (const patch of [
    { complete: '' },
    { obligations: '' },
    { totalCashConfirmed: '' },
    { orderFees: '' },
    { orderCoverage: '' },
    { asOf: '2026-12-12T00:00:00' },
    { positions: 'AAA,9007199254740993,10' },
    { orderReservations: 'source,AAA,BUY,1.5,10,11' },
    { orderReservations: 'source,AAA,BUY,9007199254740993,10,11' },
    { orderReservations: 'source,AAA,BUY,1,10,11\nsource,BBB,BUY,1,10,11' },
  ])
    localizedFailure(() => allocationSnapshot(form({ ...snap, ...patch }), 'DU1'));
});
test('allocation reports translate known reasons and preserve raw sources, exact cash reservations and draft gating', () => {
  const data = allocationSnapshot(form(snap), 'DU1');
  const conf = configuration();
  conf.sleeves[1].targets = [{ symbol: 'CCC', weightBps: 10000 }];
  data.positions.push({ symbol: 'CCC', quantity: 0, priceMinor: '1001' });
  const calculation = calculateAllocation(conf, data);
  const report = {
    id: 'r1',
    planId: 'p1',
    planRevision: 1,
    accountId: 'DU1',
    createdAt: snap.asOf,
    status: 'REVIEW_REQUIRED',
    reason: null,
    configuration: conf,
    snapshot: data,
    calculation,
  };
  const before = structuredClone(report);
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'AllocationReportView', {
      report,
      canDraft: false,
      busy: false,
      onDraft: noAction,
    });
    for (const text of [
      '50.07',
      '949.94',
      'source-&lt;raw&gt;',
      '原始来源 {field} &lt;script&gt;',
      t('已有股票挂单占用'),
      t('转交 {symbol} 草稿', { symbol: 'CCC' }),
    ])
      assert(html.includes(text), text);
    assert.match(html, /<button disabled=""/);
    assert.doesNotMatch(html, /<script>|转交 AAA 草稿|转交 BBB 草稿/);
    const blocked = render(language, 'AllocationReportView', {
      report: { ...report, calculation: null, status: 'BLOCKED', reason: 'FUTURE_RAW_CODE' },
      canDraft: false,
      busy: false,
      onDraft: noAction,
    });
    assert(blocked.includes('FUTURE_RAW_CODE'));
    assert.doesNotMatch(blocked, /<button/);
  }
  assert.deepEqual(report, before);
});
test('rebalance scenario errors translate without changing source text or deterministic results and hidden reports omit private values', () => {
  const input = buildRebalanceInput(form(scenario));
  assert.equal(input.calculation.rebalance.cash, '1000.01');
  assert.equal(input.calculation.rebalance.inputSource, snap.source);
  assert.equal(input.calculation.rebalance.targetWeights.AAA, 0.5007);
  for (const patch of [
    { currency: 'HKD' },
    { cash: '' },
    { assets: 'AAA,1,10,0.5\nAAA,2,10,0.5' },
    { assets: 'AAA,1,10,50' },
    { assets: 'AAA,1,10' },
    { assets: 'AAA,9007199254740993,10,1' },
    { asOf: '2026-12-12T00:00:00' },
    { assets: Array.from({ length: 201 }, (_, i) => `A${i},0,10,0.001`).join('\n') },
  ])
    localizedFailure(() => buildRebalanceInput(form({ ...scenario, ...patch })));
  const report = planRebalance(input.calculation.rebalance);
  const before = structuredClone(report);
  for (const language of languages) {
    const html = render(language, 'RebalanceReport', { value: report });
    assert(html.includes(translator(language)('研究中的买卖差异')));
    assert(html.includes('原始来源 {field} &lt;script&gt;'));
    assert(html.includes(report.projectedCash));
    assert.doesNotMatch(html, /<button|<input|<script>/);
    const hidden = render(language, 'RebalanceReport', { value: report, hidden: true });
    assert.doesNotMatch(hidden, /原始来源|AAA|1000.01/);
    const corrupt = render(language, 'RebalanceReport', {
      value: { ...report, projectedCash: '0.00' },
    });
    assert(
      corrupt.includes(
        translator(language)(
          '历史再平衡结果缺少核对字段或金额不一致；请重新运行明确情景，原记录仍保留。',
        ),
      ),
    );
  }
  assert.deepEqual(report, before);
  const rawError = new Error('服务原文 {field} <b>');
  for (const language of languages)
    assert(
      render(language, 'ErrorNotice', { error: rawError }).includes('服务原文 {field} &lt;b&gt;'),
    );
});

test('mixed form preserves exact premiums, contract units and dates and requires fresh declarations', () => {
  const data = {
    mixed: 'on',
    asOf: snap.asOf,
    source: 'Synthetic',
    cash: '10000.00',
    mixedEquities: 'STOCK,AAA,130,10\nETF,FUND,0,25.00',
    mixedOptions: 'AAA990115C00050000,AAA,2099-01-15,CALL,50,100,-1,2.00',
    mixedOrders: 'A,AAA,SELL,CLOSE,5,9.00,0.25',
    grossConfirmed: 'on',
    mixedConfirmed: 'on',
    deliveryConfirmed: 'on',
    mixedFees: 'on',
    otherConfirmed: 'on',
  };
  const result = allocationSnapshot(form(data), 'DU1');
  assert.equal(result.positions[1].assetClass, 'ETF');
  assert.equal(result.mixed.options[0].quantity, -1);
  assert.equal(result.mixed.orders[0].cashReservedMinor, '25');
  assert.equal(result.mixed.options[0].strikeMinor, '5000');
  for (const name of [
    'grossConfirmed',
    'deliveryConfirmed',
    'mixedConfirmed',
    'mixedFees',
    'otherConfirmed',
  ])
    localizedFailure(() => allocationSnapshot(form({ ...data, [name]: '' }), 'DU1'));
  for (const patch of [
    { mixedOrders: 'A,AAA,BUY,OPEN,1.1,5,5' },
    { mixedEquities: 'STOCK,AAA,0.01,10' },
    { hasOpenOrders: 'on' },
    { mixedOptions: 'A,AAA,2099-01-15,PUT,1,50,0,1' },
  ])
    localizedFailure(() => allocationSnapshot(form({ ...data, ...patch }), 'DU1'));
  const plan = allocationConfiguration(
    form({
      ...config,
      frequency: 'WEEKLY',
      weekday: 5,
      'targets-0': 'FUND,30,ETF\nAAA990115C00050000,5,OPTION',
    }),
    1,
  );
  assert.equal(plan.schedule.weekday, 5);
  assert.equal(plan.sleeves[0].targets[1].assetClass, 'OPTION');
  assert.equal(
    allocationConfiguration(form({ ...config, frequency: 'MONTHLY', monthDay: 31 }), 1).schedule
      .monthDay,
    31,
  );
  localizedFailure(() =>
    allocationConfiguration(form({ ...config, frequency: 'WEEKLY', weekday: 0 }), 1),
  );
});
test('mixed delivery details and terms remain explicit and localized without granting order permissions', () => {
  const { plan, snapshot } = mixedAllocation();
  const report = {
    configuration: plan,
    snapshot,
    accountId: 'DU1',
    status: 'REVIEW_REQUIRED',
    calculation: calculateAllocation(plan, snapshot),
  };
  for (const language of languages) {
    const t = translator(language);
    const html = render(language, 'AllocationReportView', {
      report,
      busy: false,
      canDraft: false,
      onDraft: noAction,
    });
    for (const value of [
      'USD -275.00',
      'USD 119.75',
      'USD 4000.00',
      'USD 2228.25',
      'FUND990115C00020000',
      t('交割和挂单占用'),
      t('核对各策略权重和合并目标'),
    ])
      assert(html.includes(value), value);
    assert.equal((html.match(/<button disabled/g) ?? []).length, 3);
    assert(!html.includes('>Human in the loop</button>'));
    const fields = render(language, 'AllocationMixedFields', { declarationKey: 0 });
    assert.equal((fields.match(/type="checkbox"/g) ?? []).length, 5);
    assert.doesNotMatch(fields, /checked=/);
  }
});

test('funding comparison translates signed amounts and clearly separates approval, buying power and account limits', async () => {
  Object.assign(
    components,
    await vite.ssrLoadModule('/src/features/positions/AllocationFunding.tsx'),
  );
  for (const language of languages) {
    const t = translator(language);
    const value = {
      accountId: 'DU1',
      symbol: 'TEST',
      planAsOf: '2026-12-13T00:00:00Z',
      snapshotId: 'acct-read',
      orderCoverage: 'LIMITED',
      status: 'BLOCKED',
      draftStatus: 'READY',
      evidence: 'SYNTHETIC_FIXTURE',
      environment: 'UNKNOWN',
      positions: [],
      orders: [],
      issues: ['PREVIEW_FEES', 'RESERVES', 'LOCAL_ORDERS'],
      otherSubmitted: 2,
      unresolved: 1,
    };
    for (const k of [
      'cash',
      'planCash',
      'settled',
      'planNav',
      'nav',
      'cashChange',
      'navChange',
      'availableFunds',
      'buyingPower',
      'pauseBelowNav',
      'existingReserve',
      'required',
      'spendable',
      'residual',
      'linePrincipal',
      'lineFee',
      'draftPrincipal',
      'previewFee',
    ])
      value[k + 'Minor'] = null;
    value.residualMinor = '-1';
    value.availableFundsMinor = '30000';
    value.buyingPowerMinor = '9007199254740993';
    const html = render(language, 'FundingComparison', { value });
    for (const s of [
      'USD -0.01',
      'USD 300.00',
      'USD 90071992547409.93',
      'DU1',
      'PREVIEW_FEES',
      'LOCAL_ORDERS',
      t('仅限可见范围'),
      t('合成材料，仅供测试'),
    ])
      assert(html.includes(s), s);
    assert.doesNotMatch(html, /<button|<input/);
    const form = render(language, 'AllocationFunding', {
      client,
      plan: { state: 'ACTIVE', accountId: 'DU1' },
      report: {
        status: 'REVIEW_REQUIRED',
        calculation: { adjustments: [{ symbol: 'TEST', quantity: 1, side: 'BUY' }] },
      },
      selection: { accountId: 'DU2', permission: true, selectionRevision: 1, snapshotId: '' },
      canRead: true,
      busy: false,
    });
    assert.doesNotMatch(form, /<button|<select/);
  }
});
