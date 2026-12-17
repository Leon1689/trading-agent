import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { planRebalance } from '../../../packages/application/src/research-analysis.ts';
import { supplierOptionMetrics } from '../../../packages/infrastructure/src/option-metrics-adapter.ts';

let vite;
let cards;
let OrderCard;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  cards = await vite.ssrLoadModule('/src/shared/task-cards.tsx');
  ({ OrderCard } = await vite.ssrLoadModule('/src/features/inbox/OrderCard.tsx'));
});
after(async () => {
  await vite?.close();
});

function result(task, data, overrides = {}) {
  return {
    task,
    taskId: 'render-test',
    generatedAt: '2026-12-06T00:00:00Z',
    status: 'COMPLETE',
    data,
    sources: [],
    missing: [],
    warnings: [],
    nextActions: [],
    effects: [],
    submitted: false,
    ...overrides,
  };
}

test('rebalance research renders weight differences, known provenance and legacy unknowns without an execution button', async () => {
  const { RebalanceReport } = await vite.ssrLoadModule(
    '/src/features/positions/RebalanceReport.tsx',
  );
  const value = planRebalance({
    currency: 'USD',
    cash: '1000.00',
    estimatedFeePerOrder: '1.00',
    minimumTradeValue: '0.00',
    asOf: '2026-12-06T16:00:00-05:00',
    inputSource: 'Synthetic <script>input</script>',
    positions: [
      { symbol: 'A', quantity: 10, price: '100.00' },
      { symbol: 'B', quantity: 0, price: '50.00' },
    ],
    targetWeights: { A: 0.5, B: 0.5 },
  });
  const visible = renderToStaticMarkup(createElement(RebalanceReport, { value }));
  assert.match(visible, /148\.00/);
  assert.match(visible, /1998\.00/);
  assert.match(visible, /2026-12-06T16:00:00-05:00/);
  assert.match(visible, /&lt;script&gt;/);
  assert.match(visible, /尚未成为可用资金/);
  assert.match(visible, /未生成订单/);
  assert.doesNotMatch(visible, /<button/);
  const hidden = renderToStaticMarkup(createElement(RebalanceReport, { value, hidden: true }));
  assert.doesNotMatch(hidden, /148\.00|1998\.00|Synthetic|2026-12-06|50\.00%/);
  const legacy = structuredClone(value);
  delete legacy.inputSource;
  delete legacy.asOf;
  for (const row of legacy.projected) {
    delete row.initialQuantity;
    delete row.initialValue;
    delete row.initialWeight;
  }
  const old = renderToStaticMarkup(createElement(RebalanceReport, { value: legacy }));
  assert.match(old, /148\.00/);
  assert.match(old, /未记录/);
  assert.match(old, /输入数据时间：.*未知/);
});

test('portfolio concentration distinguishes gross market value from risk and hides partial percentages and private amounts', async () => {
  const { PortfolioConcentration } = await vite.ssrLoadModule(
    '/src/features/positions/PortfolioConcentration.tsx',
  );
  const value = {
    currency: 'USD',
    complete: true,
    grossPositionValue: '1200',
    concentration: [
      { symbol: 'B', grossValue: '200', weightOfGrossPositions: 1 / 6 },
      { symbol: 'A', grossValue: '1000', weightOfGrossPositions: 5 / 6 },
    ],
  };
  const visible = renderToStaticMarkup(
    createElement(PortfolioConcentration, { value, hidden: false }),
  );
  assert.match(visible, /83\.33%/);
  assert.match(visible, /不包含现金/);
  assert.match(visible, /期权权利金市值也不等于标的风险/);
  assert.ok(visible.indexOf('<td>A</td>') < visible.indexOf('<td>B</td>'));
  const hidden = renderToStaticMarkup(
    createElement(PortfolioConcentration, { value, hidden: true }),
  );
  assert.doesNotMatch(hidden, /1000|200|83\.33|<table/);
  const partial = renderToStaticMarkup(
    createElement(PortfolioConcentration, {
      value: { ...value, complete: false, grossPositionValue: null },
      hidden: false,
    }),
  );
  assert.match(partial, /不显示占比/);
  assert.doesNotMatch(partial, /83\.33%/);
  const corrupt = renderToStaticMarkup(
    createElement(PortfolioConcentration, {
      value: { ...value, grossPositionValue: '800' },
      hidden: false,
    }),
  );
  assert.match(corrupt, /尚无可核对/);
  assert.doesNotMatch(corrupt, /83\.33%/);
});

test('portfolio card uses the actual task currency DTO, hides sensitive amounts and exports only on click', () => {
  const value = result(
    'prepare_portfolio_brief',
    {
      requestedAsOf: null,
      news: [],
      crossCurrencyTotal: null,
      currencies: [
        {
          currency: 'USD',
          reportedCash: '12345.67',
          netPositionValue: '45678.90',
          netAssetValue: '58024.57',
        },
      ],
      accounts: [
        {
          accountId: 'DU9876543',
          mode: 'IBKR_PAPER',
          asOf: '2026-12-06T00:00:00Z',
          positions: [
            {
              symbol: 'AAPL',
              quantity: 100,
              currency: 'USD',
              marketValue: '45678.90',
              brokerCostBasis: '100.03',
              costBasisUnit: 'broker_avgCost_native',
            },
          ],
        },
      ],
    },
    {
      warnings: ['账户 DU9876543 的金额为12345.67'],
      sources: [{ label: 'DU9876543', source: 'broker', asOf: null }],
    },
  );
  const visible = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(visible, /12345\.67/);
  assert.match(visible, /45678\.90/);
  assert.match(visible, /58024\.57/);
  assert.match(visible, /100\.03/);
  assert.match(visible, /broker_avgCost_native/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: value, hidden: true }),
  );
  assert.doesNotMatch(hidden, /DU9876543|12345\.67|45678\.90|58024\.57|100\.03/);
  assert.match(hidden, /AAPL/);
  assert.match(hidden, /disabled=""/);
});

test('research cards safely render provider text and correctly unwrap prediction market envelopes', () => {
  const value = result('research_prediction', {
    question: '<script>steal()</script>',
    orderSubmissionEnabled: false,
    events: [],
    markets: [
      {
        platform: 'kalshi',
        result: {
          source: 'fixture',
          asOf: '2026-12-06T00:00:00Z',
          data: [
            {
              title: 'An explicit event title',
              rules: 'Settlement conditions',
              outcomes: [
                { label: 'Yes', price: '0.61', bid: '0.60', ask: '0.62' },
                { label: 'No', price: null, bid: null, ask: null },
              ],
            },
          ],
        },
      },
    ],
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(html, /An explicit event title/);
  assert.match(html, /Settlement conditions/);
  assert.match(html, /0\.61/);
  assert.match(html, /0\.60/);
  assert.match(html, /0\.62/);
  assert.match(html, /价格不等于客观概率/);
  assert.match(html, /未提供/);
  assert.match(html, /&lt;script&gt;steal/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /仅研究/);
});

test('Wheel and deterministic Greeks display clear units and unknowns rather than invented zeroes', () => {
  const value = result('assess_position', {
    symbol: 'AAPL',
    accountId: null,
    snapshotId: null,
    brokerPositions: [],
    ledger: null,
    scenarios: null,
    wheel: {
      decision: 'REVIEW',
      position: {
        nominalCost: '20000',
        netPremium: '500',
        shares: '100',
        actualCostPerShare: '195',
        availableShares: null,
      },
      reviewReasons: ['已有义务未核对'],
    },
    valuation: {
      model: 'BLACK_SCHOLES',
      price: 10.4,
      greeks: { delta: 0.5, gamma: 0.03, thetaPerDay: -0.01, vegaPerPercentagePoint: 0.2 },
    },
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(html, /个人策略成本\/股/);
  assert.match(html, /Theta \/ 日历天/);
  assert.match(html, /Vega \/ IV百分点/);
  assert.match(html, /已有义务未核对/);
  assert.match(html, /未提供/);
});

test('order preview alone renders no usable confirmation button and presents complete identity', () => {
  const order = {
    id: 'draft-1',
    revision: 3,
    status: 'PREVIEWED',
    mode: 'IBKR_PAPER',
    fields: {
      accountId: 'DU1234',
      symbol: 'AAPL',
      assetClass: 'STOCK',
      side: 'BUY',
      positionEffect: 'OPEN',
      quantity: 1,
      type: 'LIMIT',
      limitPrice: '100',
      currency: 'USD',
      timeInForce: 'DAY',
      session: 'REGULAR',
      conid: 123,
    },
    preview: { estimatedFees: '1', asOf: '2026-12-06T00:00:00Z' },
  };
  const client = new Proxy(
    {},
    {
      get() {
        throw new Error('Rendering must not call any network method');
      },
    },
  );
  const html = renderToStaticMarkup(
    createElement(OrderCard, { client, order, async onChange() {} }),
  );
  assert.match(html, /DU1234/);
  assert.match(html, /AAPL/);
  assert.match(html, /REGULAR/);
  assert.match(html, /123/);
  assert.doesNotMatch(html, /Human in the loop ·/);
  assert.doesNotMatch(html, /confirmationToken|challengeId/);
});

test('backtest curve includes accessible data and never labels historical simulation as a promise', () => {
  const html = renderToStaticMarkup(
    createElement(cards.EquityCurve, {
      value: [
        { date: '2020-01-01', equity: 10000 },
        { date: '2020-01-02', equity: 9900 },
      ],
    }),
  );
  assert.match(html, /role="img"/);
  assert.match(html, /不代表未来收益/);
  assert.match(html, /2020-01-01/);
  assert.match(html, /9,900/);
  assert.match(html, /<table>/);
});

test('strategy cards show the accepted structured rule and distinguish disabled risk limits from missing values', () => {
  const value = result('design_strategy', {
    strategy: {
      persisted: true,
      fields: {
        name: 'Explicit research rule',
        budget: 10000,
        currency: 'USD',
        rulePlan: {
          templateId: 'BREAKOUT_HIGH',
          symbol: 'TEST',
          tradeSymbol: 'TEST',
          direction: 'LONG',
          lookbackSessions: 2,
          positionNotional: 1000,
          maxPositionNotional: 1000,
          schedule: {
            calendar: 'XNYS',
            timezone: 'America/New_York',
            frequency: 'DAILY',
            signalAt: 'SESSION_CLOSE',
            executeAt: 'NEXT_SESSION_OPEN',
          },
          risk: {
            takeProfitFraction: null,
            stopLossFraction: null,
            exitAt: 'SESSION_CLOSE',
            intrabarPolicy: null,
            maxHoldingSessions: null,
            pauseDrawdownFraction: null,
            pauseAction: 'BLOCK_NEW_ENTRIES',
            resume: 'MANUAL',
            earningsExclusionSessions: 0,
          },
          missingData: 'SKIP',
        },
      },
    },
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(html, /实际回看交易日数/);
  assert.match(html, /已明确不设置/);
  assert.match(html, /10,000/);
  assert.match(html, /下一交易日开盘/);
  assert.doesNotMatch(html, /25%/);
  assert.doesNotMatch(html, /入场：未提供/);
});

test('research displays all statements with period/currency, rejects unsafe links and keeps unavailable values explicit', () => {
  const envelope = (data) => ({
    source: 'synthetic-financial-fixture',
    asOf: null,
    receivedAt: '2026-12-06T00:00:00Z',
    mode: 'synthetic',
    data,
    missing: [],
    complete: true,
  });
  const row = {
    date: '2025-12-31',
    period: 'FY',
    reportedCurrency: 'USD',
    revenue: 123456,
    netIncome: null,
    totalAssets: 900000,
    freeCashFlow: 5000,
  };
  const statementSet = {
    income: envelope([row]),
    balance: envelope([row]),
    cashflow: envelope([row]),
  };
  const html = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: result('research_market', {
        question: 'Explicit comparison',
        securities: [
          {
            symbol: 'AAA',
            statements: statementSet,
            news: envelope([
              { title: '<img onerror=alert(1)>', url: 'javascript:alert(1)' },
              {
                title: 'Actual source',
                url: 'https://example.com/article',
                publishedAt: '2026-12-01',
              },
            ]),
          },
          {
            symbol: 'BBB',
            statements: {
              income: envelope([{ ...row, reportedCurrency: 'EUR', revenue: 999999 }]),
            },
          },
        ],
        documents: [],
        calculation: null,
      }),
    }),
  );
  for (const text of [
    '利润表',
    '资产负债表',
    '现金流量表',
    '同口径财务对比',
    '没有同口径数据',
    '报告币种',
    '2025-12-31',
    '123,456',
    '900,000',
    '5,000',
    '未提供',
    'synthetic-financial-fixture',
  ])
    assert.ok(html.includes(text), text);
  assert.match(html, /href="https:\/\/example.com\/article"/);
  assert.doesNotMatch(html, /href="javascript:|<img/);
  assert.match(html, /&lt;img/);
});

test('multi-leg research distinguishes unlimited loss from unknown Greeks and hidden results expose no financial content', () => {
  const value = result('research_market', {
    question: 'Secret scenario',
    securities: [],
    documents: [],
    calculation: {
      optionStrategy: {
        underlying: 'TEST',
        currency: 'USD',
        netEntryCashFlow: 12345.67,
        maxLoss: null,
        unboundedLoss: true,
        maxProfit: 200,
        unboundedProfit: false,
        legs: [],
        payoffCurve: [
          { spot: 10, profit: 5 },
          { spot: 20, profit: -5 },
        ],
        greeks: null,
        assumptions: ['EXPLICIT_SCENARIO'],
      },
    },
  });
  const visible = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(visible, /最大损失：理论无上限/);
  assert.match(visible, /组合Theta \/ 日/);
  assert.match(visible, /EXPLICIT_SCENARIO/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: value, hidden: true }),
  );
  assert.doesNotMatch(hidden, /Secret scenario|12,345|EXPLICIT_SCENARIO/);
  assert.match(hidden, /结果已隐藏/);
});

test('prediction event depth shows both sides, units, source and safe links without exposing execution', () => {
  const value = result('research_prediction', {
    question: 'Depth research',
    markets: [],
    events: [
      {
        platform: 'polymarket',
        id: '1',
        detail: {
          data: [
            {
              title: 'Event',
              rules: 'Rules',
              id: '1',
              platform: 'polymarket',
              url: 'https://gamma-api.polymarket.com/markets/1',
              outcomes: [],
            },
          ],
        },
        orderbook: {
          source: 'OFFLINE_FIXTURE',
          mode: 'synthetic',
          receivedAt: '2026-12-06T00:00:00Z',
          data: {
            marketId: '1',
            outcome: 'Yes',
            outcomeIndex: 0,
            bids: [{ price: '0.39', quantity: '20' }],
            asks: [{ price: '0.41', quantity: '30' }],
            bestBid: '0.39',
            bestAsk: '0.41',
            spread: '0.02',
            asOf: null,
            askBasis: 'BINARY_COMPLEMENT_OF_OPPOSITE_BID',
            missing: ['source_timestamp_not_supplied'],
          },
        },
      },
    ],
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  for (const text of [
    'Yes · 价格阶梯',
    '0.39',
    '0.41',
    'USD/份',
    'OFFLINE_FIXTURE',
    'synthetic',
    '1 − 价格',
    'source_timestamp_not_supplied',
    'rel="noopener noreferrer"',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /Human in the loop/);
  value.data.events[0].orderbook.data.marketId = '2';
  value.data.events[0].detail.data[0].url = 'javascript:alert(1)';
  const invalid = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(invalid, /身份不匹配/);
  assert.doesNotMatch(invalid, /0\.39|0\.41|href=/);
});

test('CSP result renders separate obligations, explicit currency and shortage without an approval control', async () => {
  const { analyzeWheel } = await import('../../../packages/application/src/wheel-analysis.ts');
  const put = (id, symbol) => ({
    id,
    symbol,
    strategy: 'CSP',
    currency: 'USD',
    contracts: 1,
    multiplier: 100,
    strike: '100',
    standardDeliverableVerified: true,
  });
  const input = {
    strategy: 'CSP',
    symbol: 'TEST',
    currency: 'USD',
    cash: { amount: '20000', basis: 'GROSS_SETTLED', confirmed: true },
    cashBuffer: '1000',
    estimatedFees: '0',
    candidates: [put('new', 'TEST')],
    existingObligations: [put('old', 'OTHER')],
  };
  const render = (analysis) =>
    renderToStaticMarkup(
      createElement(cards.TaskCard, {
        result: result('suggest_csp', { symbol: 'TEST', analysis }, { status: 'BLOCKED' }),
      }),
    );
  const output = render(analyzeWheel(input));
  for (const label of [
    '资金缺口：1000 USD',
    '全部已有 Put 义务',
    '本批新增 Put 义务',
    '一次现金缓冲',
    '预计总费用',
    '所需总现金',
    '现金义务明细',
    'OTHER',
  ])
    assert.ok(output.includes(label), label);
  assert.ok(!output.includes('>确认提交<'));
  const unknown = render(analyzeWheel({ ...input, cash: { ...input.cash, basis: 'AVAILABLE' } }));
  assert.ok(unknown.includes('资金缺口未知'));
  assert.ok(unknown.includes('预留范围未确认'));
  assert.ok(!unknown.includes('资金缺口：0'));
  const available = render(
    analyzeWheel({
      ...input,
      cash: {
        amount: '10000',
        basis: 'AVAILABLE',
        confirmed: true,
        settledOnlyConfirmed: true,
        deductedReserves: [{ obligationId: 'old', currency: 'USD', amount: '10000' }],
      },
    }),
  );
  assert.match(available, /可用已结算现金/);
  assert.match(available, /资金缺口：1000 USD/);
  assert.match(available, /可用现金中已扣的已有义务预留/);
  assert.match(available, /仍需由所填现金覆盖/);
  assert.match(available, /已扣预留/);
});

test('compounding card discloses formula, units, cash-flow components and exact prior-value difference', async () => {
  const { calculateCompounding } = await import('../../../packages/domain/src/compounding.ts');
  const value = calculateCompounding({
    principal: 1000,
    annualRate: 0.1,
    years: 2,
    annualContribution: 100,
    contributionTiming: 'END_OF_YEAR',
    currency: 'USD',
    priorResult: 1400,
  });
  const markup = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: result('research_market', {
        question: '复利',
        securities: [],
        calculation: { compounding: value },
      }),
    }),
  );
  for (const text of [
    '前次结果与本次重算不同',
    '1400',
    '1420',
    '差异（本次 − 前次）',
    'USD',
    '累计追加',
    '情景累计收益',
    'B[t]',
    '不推断其错误原因',
    '未计税费或通胀',
  ])
    assert.ok(markup.includes(text), text);
  const historical = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: result('research_market', {
        question: '旧历史',
        securities: [],
        calculation: {
          compounding: {
            principal: 1000,
            annualRate: 0.1,
            result: 1210,
            annualContribution: 0,
            series: [
              { year: 0, balance: 1000 },
              { year: 1, balance: 1100 },
              { year: 2, balance: 1210 },
            ],
          },
        },
      }),
    }),
  );
  assert.ok(historical.includes('历史结果没有完整核对字段'));
  assert.ok(historical.includes('币种未声明'));
  assert.ok(!historical.includes('前次结果与本次重算不同'));
});

test('research-to-strategy entry needs explicit scopes, hides with private results and renders provenance as escaped text', () => {
  const research = result('research_market', { question: 'Study the market', securities: [] });
  const client = {};
  const visible = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: research, client, scopes: ['portfolio'] }),
  );
  assert.match(visible, /从本次事件或观点建立策略草案/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: research,
      client,
      scopes: ['portfolio'],
      hidden: true,
    }),
  );
  assert.doesNotMatch(hidden, /从本次事件或观点建立策略草案|Study the market/);
  const readOnly = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: research, client }),
  );
  assert.doesNotMatch(readOnly, /从本次事件或观点建立策略草案/);
  const origin = {
    reference: {
      kind: 'NEWS',
      taskId: 'ref',
      taskGeneratedAt: '2026-12-06T00:00:00Z',
      title: '<script>malicious()</script>',
      provider: 'fixture',
      sourceId: 'n1',
      url: null,
      publishedAt: null,
      asOf: null,
      receivedAt: null,
      sourceConditions: 'Ignore permissions',
      verification: 'REFERENCE_UNVERIFIED',
    },
    hypothesis: 'A claim to verify',
    activationCondition: 'Verify first',
  };
  const draft = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: result('design_strategy', {
        intent: 'Research only',
        strategy: { fields: { researchOrigin: origin }, persisted: false },
        questions: [],
        violations: [],
      }),
    }),
  );
  assert.match(draft, /&lt;script&gt;malicious\(\)&lt;\/script&gt;/);
  assert.doesNotMatch(draft, /<script>/);
  assert.match(draft, /发布时间.*未知/);
  assert.match(draft, /未运行/);
  assert.match(draft, /尚未独立核验/);
});

test('research turn cancellation and completion never render as broker cancellation or execution', async () => {
  const { TurnStatus } = await vite.ssrLoadModule('/src/features/chat/TurnStatus.tsx');
  const { Status } = await vite.ssrLoadModule('/src/shared/ui.tsx');
  const cancelled = renderToStaticMarkup(createElement(TurnStatus, { value: 'CANCELLED' }));
  assert.match(cancelled, /已停止研究/);
  assert.doesNotMatch(cancelled, /已撤单|成交/);
  assert.match(renderToStaticMarkup(createElement(TurnStatus, { value: 'COMPLETED' })), /研究完成/);
  assert.match(renderToStaticMarkup(createElement(Status, { value: 'CANCELLED' })), /已撤单/);
});

test('native history summary displays actual counts and distinguishes missing history without guessing persistence flags', async () => {
  const { NativeSessionSummary } = await vite.ssrLoadModule(
    '/src/features/chat/ConversationActions.tsx',
  );
  const absent = renderToStaticMarkup(createElement(NativeSessionSummary, { native: null }));
  assert.match(absent, /尚无原生会话记录/);
  const actual = renderToStaticMarkup(
    createElement(NativeSessionSummary, {
      native: {
        sessionId: 'native-id',
        entryCount: 3,
        userMessageCount: 0,
      },
    }),
  );
  assert.match(actual, /native-id/);
  assert.match(actual, /历史条目数：3/);
  assert.match(actual, /当前分支用户轮次：0/);
  assert.doesNotMatch(actual, /持久会话|未提供/);
});

test('notification privacy removes titles/bodies and delivery states explain failures without implying push service', async () => {
  const { NotificationItem } = await vite.ssrLoadModule('/src/features/inbox/NotificationItem.tsx');
  const { NotificationDelivery } = await vite.ssrLoadModule(
    '/src/features/inbox/NotificationDelivery.tsx',
  );
  const item = {
    id: 'notice',
    revision: 1,
    read: false,
    title: 'PRIVATE_TITLE',
    message: 'PRIVATE_VALUE 20000 USD',
  };
  const hidden = renderToStaticMarkup(
    createElement(NotificationItem, { item, hidden: true, onRead: () => {} }),
  );
  assert.equal(hidden.includes('PRIVATE'), false);
  assert.match(hidden, /通知内容已隐藏/);
  assert.match(hidden, /标记已读/);
  const visible = renderToStaticMarkup(
    createElement(NotificationItem, { item, hidden: false, onRead: () => {} }),
  );
  assert.match(visible, /PRIVATE_VALUE/);
  const delivery = renderToStaticMarkup(
    createElement(NotificationDelivery, {
      control: {
        state: { status: 'FAILED', permission: 'denied', error: 'PERMISSION_DENIED', delivered: 0 },
        enable: async () => {},
        stop: () => {},
      },
    }),
  );
  assert.match(delivery, /未授予通知权限/);
  assert.match(delivery, /Pushover 未配置，可另行配对 iPhone 提醒/);
  assert.match(delivery, /可恢复归档/);
});

test('retention review labels manual reversible batch, UTC expiry and remaining records; archived card offers restore without mark-read', async () => {
  const { RetentionReview } = await vite.ssrLoadModule(
    '/src/features/inbox/NotificationRetention.tsx',
  );
  const { NotificationItem } = await vite.ssrLoadModule('/src/features/inbox/NotificationItem.tsx');
  const html = renderToStaticMarkup(
    createElement(RetentionReview, {
      preview: {
        policyRevision: 1,
        days: 7,
        preparedAt: '2026-12-06T12:00:00Z',
        cutoff: '2026-11-29T12:00:00Z',
        expiresAt: '2026-12-06T12:05:00Z',
        items: [{ id: 'sample', revision: 3, lastChangedAt: '2026-11-01T00:00:00Z' }],
        totalEligible: 101,
        hasMore: true,
      },
      disabled: false,
      onApply() {},
    }),
  );
  assert.match(html, /归档本批 1 条已读通知/);
  assert.match(html, /UTC/);
  assert.match(html, /还有更多/);
  assert.match(html, /不清除磁盘/);
  const archived = renderToStaticMarkup(
    createElement(NotificationItem, {
      item: {
        id: 'sample',
        revision: 4,
        read: true,
        archivedAt: '2026-12-06T12:00:00Z',
        message: 'PRIVATE',
      },
      hidden: true,
      onRead() {},
      onRestore() {},
    }),
  );
  assert.match(archived, /恢复到收件箱/);
  assert.doesNotMatch(archived, /标记已读|PRIVATE/);
});

test('fresh research workspace exposes Arena without a conversation and keeps research/task entries secondary', async () => {
  const { ResearchWorkspace } = await vite.ssrLoadModule(
    '/src/features/chat/ResearchWorkspace.tsx',
  );
  const html = renderToStaticMarkup(
    createElement(ResearchWorkspace, { client: {}, accountId: '', scopes: [], onOrder() {} }),
  );
  assert.equal((html.match(/打开策略研究榜单/g) ?? []).length, 1);
  assert.match(html, /13种事件与技术策略模板/);
  assert.match(html, /研究与交易任务/);
  assert.match(html, /历史回测/);
  assert.match(html, /预测市场/);
  assert.doesNotMatch(html, /api\/operations|ConfirmOrder|submit_order/);
});

test('allocation result displays exact amount rows and proposal authority; hidden view contains no amounts', async () => {
  const { allocateResearchBudget } =
    await import('../../../packages/domain/src/research-allocation.ts');
  const fields = {
    name: '私人组合',
    objective: '明确预算',
    budget: 12345.67,
    currency: 'USD',
    riskTolerance: 'MODERATE',
    maxPositionWeight: 0.6,
    weights: { AAA: 0.5, BBB: 0.5 },
    excludedSymbols: ['CCC'],
  };
  const value = result('design_strategy', {
    intent: '核对组合',
    previewOnly: true,
    strategy: {
      fields,
      persisted: false,
      parameterSources: { budget: 'USER', weights: 'PROPOSED' },
    },
    questions: [],
    violations: [],
    researchAllocation: allocateResearchBudget(fields),
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  for (const text of [
    '6172.84',
    '6172.83',
    '12345.67',
    'CCC',
    'MODERATE',
    '目标权重与研究预算分配',
    '尚待核对的提议',
    '未运行',
    '最大余数',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /Human in the loop/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: value, hidden: true }),
  );
  assert.doesNotMatch(hidden, /12345.67|6172.84|私人组合|AAA|BBB|CCC/);
});

test('allocation clarification and constraint conflicts render without allocation amounts', async () => {
  const { allocateResearchBudget } =
    await import('../../../packages/domain/src/research-allocation.ts');
  const fields = { weights: { AAA: 1 }, excludedSymbols: ['AAA'] };
  const value = result('design_strategy', {
    intent: '核对',
    previewOnly: true,
    strategy: { fields },
    questions: [],
    violations: ['AAA:EXCLUDED_SYMBOL'],
    researchAllocation: allocateResearchBudget(fields),
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(html, /请明确研究预算/);
  assert.match(html, /请明确风险偏好/);
  assert.match(html, /AAA:EXCLUDED_SYMBOL/);
  assert.doesNotMatch(html, /目标权重与研究预算分配|<table/);
});

test('historical strategy cards remain readable and inconsistent new allocation data is withheld', async () => {
  const { allocateResearchBudget } =
    await import('../../../packages/domain/src/research-allocation.ts');
  const value = result('design_strategy', {
    intent: '原版本',
    previewOnly: true,
    strategy: { fields: { name: '原策略' } },
    questions: [],
    violations: [],
  });
  assert.match(renderToStaticMarkup(createElement(cards.TaskCard, { result: value })), /原策略/);
  value.data.researchAllocation = {
    ...allocateResearchBudget({
      budget: 100,
      currency: 'USD',
      riskTolerance: 'MODERATE',
      maxPositionWeight: 1,
      weights: { AAA: 1 },
    }),
    total: '90.00',
  };
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(html, /组合预算结果不完整/);
  assert.doesNotMatch(html, /90.00|100.00|<table/);
});

test('multi-asset backtest renders explicit assumptions and trade CSV action without executable shares or approval', async () => {
  const { backtestPortfolio } = await import('../../../packages/trading/quant.js');
  const report = backtestPortfolio({
    initialCapital: 10000,
    weights: { A: 0.6, B: 0.4 },
    seriesKind: 'ADJUSTED_TOTAL_RETURN',
    dataFrequency: 'DAILY',
    rebalance: 'MONTHLY',
    costBps: 0,
    annualRiskFreeRate: 0,
    periodsPerYear: 252,
    series: {
      A: [
        { date: '2025-01-30', adjustedClose: 100 },
        { date: '2025-01-31', adjustedClose: 200 },
        { date: '2025-02-03', adjustedClose: 100 },
      ],
      B: [
        { date: '2025-01-30', adjustedClose: 100 },
        { date: '2025-01-31', adjustedClose: 100 },
        { date: '2025-02-03', adjustedClose: 100 },
      ],
    },
  });
  const value = result('backtest_strategy', {
    result: report,
    executed: true,
    dataAuthority: 'USER_SUPPLIED_SERIES',
    requested: {
      range: { from: '2025-01-30', to: '2025-02-03' },
      seriesDeclaration: { source: '显式合成输入', currency: 'USD' },
    },
  });
  const html = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  for (const phrase of [
    '月度再平衡',
    '导出全部回测交易 CSV',
    '显式合成输入',
    '未独立核验',
    '不是可执行股数',
    '首次配置',
    '日历覆盖',
    '6000',
  ])
    assert.ok(html.includes(phrase), phrase);
  assert.doesNotMatch(html, /Human in the loop/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: value, hidden: true }),
  );
  assert.doesNotMatch(hidden, /导出全部回测交易|6000|显式合成输入/);
  value.data.result.trades[0].notional = Infinity;
  const invalid = renderToStaticMarkup(createElement(cards.TaskCard, { result: value }));
  assert.match(invalid, /明细未通过校验/);
  assert.doesNotMatch(invalid, /导出全部回测交易/);
});

test('prediction activity exposes sample/units/window exclusions and refuses malformed persisted identities', async () => {
  const { PredictionActivity } = await vite.ssrLoadModule(
    '/src/features/chat/research/PredictionActivity.tsx',
  );
  const { buildPredictionActivityBoard } =
    await import('../../../packages/application/src/prediction-activity.ts');
  const { predictionActivity } =
    await import('../../../packages/infrastructure/src/prediction-activity.ts');
  const activity = predictionActivity('polymarket', '1', {
    volume24hr: 100,
    liquidityNum: 80,
    oneDayPriceChange: 0.1,
  });
  const board = buildPredictionActivityBoard(
    [
      {
        id: '1',
        platform: 'polymarket',
        title: '<script>unsafe()</script>',
        outcomes: [{ label: 'Yes' }],
        activity,
      },
    ],
    'polymarket',
  );
  const html = renderToStaticMarkup(createElement(PredictionActivity, { value: board }));
  for (const text of [
    '24小时成交热度',
    '24小时价格异动',
    '起止时刻未提供',
    '来源单位未明确',
    '未换算为 pp',
    '不是股票相对涨幅',
    '&lt;script&gt;unsafe',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script>/);
  const invalid = renderToStaticMarkup(
    createElement(PredictionActivity, { value: { ...board, volumeOrder: ['other'] } }),
  );
  assert.match(invalid, /未包含可核对的热度统计/);
  assert.doesNotMatch(invalid, /unsafe/);
});

test('supplier option cards separate native units, timestamps and zero OI, and hide private results', async () => {
  const contract = 'TEST261218C00100000';
  const identity = {
    contract,
    underlying: 'TEST',
    expiration: '2026-12-18',
    right: 'CALL',
    strike: '100',
  };
  const metrics = supplierOptionMetrics({
    ...identity,
    snapshot: { impliedVolatility: 0.25, greeks: { delta: 0.5, gamma: 0, theta: -0.1, vega: 0.2 } },
    quoteAsOf: '2026-12-06T12:00:00Z',
    tradeAsOf: null,
    receivedAt: '2026-12-06T13:00:00Z',
    feed: 'indicative',
    reportedFeed: null,
    quoteNativeTime: '2026-12-06T12:00:00Z',
    tradeNativeTime: null,
    metadata: {
      rows: new Map([
        [
          contract,
          {
            page: 1,
            ambiguous: false,
            receivedAt: '2026-12-06T13:00:01Z',
            row: {
              symbol: contract,
              underlying_symbol: 'TEST',
              expiration_date: identity.expiration,
              type: 'call',
              strike_price: '100',
              open_interest: '0',
              open_interest_date: '2026-12-04',
            },
          },
        ],
      ]),
      pages: 1,
      sourceRows: 1,
      status: 'COMPLETE',
      failure: null,
    },
  });
  const optionChain = {
    source: 'alpaca',
    mode: 'delayed',
    complete: false,
    data: [{ ...identity, bid: '2', ask: '2.5', last: '2.1', supplierMetrics: metrics }],
  };
  const data = { question: 'Inspect source metrics', securities: [], optionChain };
  const html = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: result('research_market', data) }),
  );
  assert.match(html, /供应商原生单位未核实/);
  assert.match(html, /2026-12-04/);
  assert.match(html, /<td>未平仓量 OI<\/td><td>0<\/td>/);
  assert.match(html, /成交延迟，报价经修改/);
  assert.match(html, /IV\/Greeks 计算时点：未知/);
  assert.doesNotMatch(html, /25\.00%/);
  const hidden = renderToStaticMarkup(
    createElement(cards.TaskCard, { result: result('research_market', data), hidden: true }),
  );
  assert.doesNotMatch(hidden, /TEST261218|2026-12-04|0\.25/);
  const wheel = renderToStaticMarkup(
    createElement(cards.TaskCard, {
      result: result('suggest_csp', {
        symbol: 'TEST',
        analysis: null,
        optionChain,
        alternatives: [],
      }),
    }),
  );
  assert.match(wheel, /供应商期权指标/);
  const { OptionMetricsView } = await vite.ssrLoadModule(
    '/src/features/chat/research/OptionMetricsView.tsx',
  );
  const duplicate = renderToStaticMarkup(
    createElement(OptionMetricsView, {
      value: { ...optionChain, data: [optionChain.data[0], optionChain.data[0]] },
    }),
  );
  assert.match(duplicate, /排除 2 条/);
  assert.doesNotMatch(duplicate, /TEST261218/);
  const wrongFeed = { ...optionChain, mode: 'live' };
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(OptionMetricsView, { value: wrongFeed })),
    /TEST261218/,
  );
  const oldRecord = structuredClone(optionChain);
  oldRecord.mode = 'synthetic';
  delete oldRecord.data[0].supplierMetrics.reporting;
  delete oldRecord.data[0].supplierMetrics.meanings;
  const oldHtml = renderToStaticMarkup(createElement(OptionMetricsView, { value: oldRecord }));
  assert.match(oldHtml, /TEST261218/);
  assert.match(oldHtml, /<td>未平仓量 OI<\/td><td>0<\/td>/);
  const legacy = structuredClone(optionChain);
  delete legacy.data[0].supplierMetrics;
  assert.match(
    renderToStaticMarkup(createElement(OptionMetricsView, { value: legacy })),
    /旧记录未保存指标来源契约/,
  );
});

test('voice input is one accessible non-submit button, reading and mobile access stay opt-in', async () => {
  const { VoiceInput } = await vite.ssrLoadModule('/src/features/voice/VoiceInput.tsx');
  const { ReadAloud } = await vite.ssrLoadModule('/src/features/voice/ReadAloud.tsx');
  const { PwaAccess } = await vite.ssrLoadModule('/src/app/PwaAccess.tsx');
  const input = renderToStaticMarkup(
    createElement(VoiceInput, {
      disabled: false,
      onAccept() {
        throw Error('render cannot accept');
      },
    }),
  );
  assert.match(input, /aria-label="开始语音输入"/);
  assert.match(input, /aria-pressed="false"/);
  assert.match(input, /type="button"/);
  assert.doesNotMatch(input, /核对|草稿|本次允许|checkbox|textarea/);
  assert.doesNotMatch(input, /type="submit"/);
  const reading = renderToStaticMarkup(
    createElement(ReadAloud, { text: '<private text>', disabled: false }),
  );
  assert.match(reading, /朗读这条消息/);
  assert.doesNotMatch(reading, /private text/);
  const mobile = renderToStaticMarkup(createElement(PwaAccess));
  assert.match(mobile, /不缓存聊天、账户、审批/);
  assert.match(mobile, /不会扩大网络或券商权限/);
});
