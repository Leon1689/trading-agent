import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { financialChartRows } from '../src/features/chat/research/security-chart-data.ts';
import { chartCsv, chartSegments, selectChartRows } from '../src/shared/chart-data.ts';
let vite;
let SecurityCard;
let EquityCurve;
let TaskCard;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ SecurityCard } = await vite.ssrLoadModule('/src/features/chat/research/SecurityCard.tsx'));
  ({ EquityCurve, TaskCard } = await vite.ssrLoadModule('/src/shared/task-cards.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test('ambiguous financial periods preserve disclosure provenance and blank every measure, regardless of arrival order', () => {
  const records = [
    { date: '2025-12-31', revenue: 101, eps: 3, acceptedDate: '2026-02-01' },
    { date: '2024-12-31', revenue: 80, eps: 2, acceptedDate: '2025-02-01' },
    { date: '2025-12-31', revenue: 110, eps: 4, acceptedDate: '2026-03-01' },
    { date: '2026-02-30', revenue: 999 },
    { date: '2026-99-99', revenue: 999 },
  ];
  const rows = financialChartRows(records, ['revenue', 'eps']);
  assert.deepEqual(
    rows.map((r) => r.x),
    ['2024-12-31', '2025-12-31'],
  );
  assert.deepEqual(rows[1].values, { revenue: null, eps: null });
  assert.match(rows[1].annotations.disclosure, /2026-02-01.*2026-03-01/);
  assert.match(rows[1].annotations.status, /2条/);
  assert.equal(chartSegments(rows, 'revenue').observations, 1);
  const chosen = selectChartRows(rows, '2025-01-01', '2025-12-31');
  const csv = chartCsv(
    chosen,
    [{ key: 'revenue', label: '收入', unit: 'USD' }],
    [
      { key: 'disclosure', label: '披露' },
      { key: 'status', label: '状态' },
    ],
  );
  assert.match(csv, /2025-12-31",,"2026-02-01/);
  assert.doesNotMatch(csv, /2024-12-31|101|110/);
  assert.deepEqual(
    financialChartRows(records.toReversed(), ['revenue', 'eps']).map((r) => r.values),
    rows.map((r) => r.values),
  );
});

test('financial chart CSV neutralizes source text and preserves numeric sign, missing and zero', () => {
  const rows = financialChartRows(
    [{ date: '2025-12-31', revenue: -10, eps: 0, acceptedDate: '=CMD()' }],
    ['revenue', 'eps', 'absent'],
  );
  const csv = chartCsv(
    rows,
    [
      { key: 'revenue', label: '收入', unit: 'USD' },
      { key: 'eps', label: 'EPS', unit: 'USD/股' },
      { key: 'absent', label: '缺失', unit: 'USD' },
    ],
    [{ key: 'disclosure', label: '披露' }],
  );
  assert.match(csv, /-10,0,,"'=CMD\(\)"/);
  assert.match(csv, /USD\/股/);
});

test('security card has explicit views, distinct snapshot times and currency/period charts without mutating the report', () => {
  const env = (data) => ({ data, source: 'Synthetic <script>', asOf: '2026-12-09T00:00:00Z' });
  const item = {
    symbol: 'AAA',
    news: env([]),
    quote: env({ price: 90, currency: 'USD' }),
    history: env([{ date: '2025-01-01', adjustedClose: 12, volume: 0 }]),
    statements: {
      income: env([
        { date: '2024-12-31', period: 'FY', reportedCurrency: 'USD', revenue: 100, eps: 1 },
        { date: '2024-12-31', period: 'FY', reportedCurrency: 'EUR', revenue: 200, eps: 2 },
        { date: '2024-12-31', period: 'Q4', reportedCurrency: 'USD', revenue: 30, eps: 0.3 },
      ]),
    },
  };
  const original = structuredClone(item);
  const html = render(SecurityCard, { item });
  assert.deepEqual(item, original);
  for (const label of [
    '价格图表',
    '财务图表',
    '新闻与分析师',
    '放大图表',
    '重置区间',
    '数据表',
    '来源披露时间',
    'USD/股',
    'EUR/股',
  ])
    assert.ok(html.includes(label), label);
  assert.match(html, /报价保留其独立时点/);
  assert.match(html, /hidden="" aria-label="财务图表资料"/);
  assert.match(html, /Synthetic &lt;script&gt;/);
  assert.doesNotMatch(html, /<script|确认提交/);
});

test('backtest indicators use original cash, never infer it from equity; isolated points are visible and unknowns remain gaps', () => {
  const html = render(EquityCurve, {
    value: [
      { date: '2025-01-01', equity: 100, cash: 0 },
      { date: '2025-01-02', equity: null },
      { date: '2025-01-03', equity: 90, cash: 20 },
    ],
  });
  assert.match(html, /value="cash"/);
  assert.match(html, /输入资金单位/);
  assert.equal((html.match(/<circle/g) || []).length, 2);
  assert.match(html, /2025-01-01 · 权益: 100/);
  assert.doesNotMatch(html, /NaN|Infinity/);
});

function result(task, data) {
  return {
    task,
    taskId: 'explicit',
    generatedAt: '2026-12-09T00:00:00Z',
    status: 'NEEDS_INPUT',
    data,
    sources: [{ label: 'Synthetic reference', source: 'fixture', asOf: '2026-12-08' }],
    missing: [],
    warnings: [],
    effects: [],
    submitted: false,
    nextActions: [],
  };
}
test('explicit task cards preserve six task journeys and never expose an order-confirmation tool', () => {
  const scenarios = [
    ['research_market', { question: 'research', securities: [{ symbol: 'AAA' }] }, 'AAA证券卡'],
    [
      'design_strategy',
      { intent: 'Wheel', questions: [{ field: 'budget', question: '请明确预算' }] },
      '请明确预算',
    ],
    [
      'assess_position',
      { symbol: 'AAA', valuation: { model: 'BLACK_SCHOLES', price: 3, greeks: { delta: 0.5 } } },
      'AAA',
    ],
    [
      'suggest_cc_roll',
      {
        symbol: 'AAA',
        analysis: {
          decision: 'BLOCK',
          position: { nominalCost: 1000, netPremium: 10, shares: 100 },
        },
      },
      'Wheel 约束',
    ],
    [
      'backtest_strategy',
      { executed: true, result: { equityCurve: [{ date: '2025-01-01', equity: 1000 }] } },
      '历史回测权益曲线',
    ],
    [
      'draft_order',
      {
        draft: {
          id: 'draft-test',
          status: 'DRAFT',
          fields: { symbol: 'AAA', side: 'BUY', quantity: 1, limitPrice: 100 },
        },
      },
      '草案未提交',
    ],
  ];
  for (const [task, data, label] of scenarios) {
    const html = render(TaskCard, { result: result(task, data) });
    assert.ok(html.includes(label), task);
    assert.match(html, /Synthetic reference/);
    assert.doesNotMatch(html, /<button[^>]*>[^<]*(确认|提交)/);
    const hidden = render(TaskCard, { result: result(task, data), hidden: true });
    assert.doesNotMatch(hidden, /Synthetic reference|AAA|draft-test/);
  }
});
