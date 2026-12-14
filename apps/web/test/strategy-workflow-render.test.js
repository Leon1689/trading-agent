import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  revisionAnswers,
  revisionSources,
} from '../../../packages/trading/test/strategy-revision-fixture.js';
let vite;
let revision;
let backtest;
let summary;
let details;
let curve;
let card;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  revision = (await vite.ssrLoadModule('/src/features/chat/StrategyRevision.tsx')).StrategyRevision;
  backtest = (await vite.ssrLoadModule('/src/features/chat/RuleBacktest.tsx')).RuleBacktest;
  summary = (await vite.ssrLoadModule('/src/shared/StrategyRuleSummary.tsx')).StrategyRuleSummary;
  details = (await vite.ssrLoadModule('/src/features/chat/research/RuleBacktestDetails.tsx'))
    .RuleBacktestDetails;
  curve = (await vite.ssrLoadModule('/src/shared/task-cards.tsx')).EquityCurve;
  card = (await vite.ssrLoadModule('/src/shared/task-cards.tsx')).TaskCard;
});
test('strategy cards identify immutable versions and keep historical save state distinct from current monitoring', () => {
  const result = {
    task: 'design_strategy',
    status: 'COMPLETE',
    data: {
      intent: 'Synthetic research',
      strategy: { ...value(), id: 's1:v3', version: 3, persisted: true },
      questions: [],
      violations: [],
    },
    missing: [],
    warnings: [],
    sources: [],
    generatedAt: '2026-12-08T00:00:00Z',
    taskId: 'synthetic-strategy-card',
    nextActions: [],
    effects: [],
    submitted: false,
  };
  const saved = renderToStaticMarkup(createElement(card, { result }));
  for (const text of [
    '策略版本 3',
    's1:v3',
    '本次保存未运行',
    '最新运行状态',
    '入场模板',
    '退出判定',
    '每次入场金额',
    '风险偏好',
  ])
    assert.ok(saved.includes(text), text);
  assert.doesNotMatch(saved, /正在执行/);
  const preview = renderToStaticMarkup(
    createElement(card, {
      result: {
        ...result,
        data: { ...result.data, strategy: { ...result.data.strategy, persisted: false } },
      },
    }),
  );
  assert.match(preview, /仅预览/);
  assert.doesNotMatch(preview, /已保存版本/);
});
test('equity charts preserve rule value and portfolio equity conventions without turning missing observations into zero', () => {
  for (const field of ['value', 'equity']) {
    const html = renderToStaticMarkup(
      createElement(curve, {
        field,
        value: [
          { date: '2026-01-22', [field]: 12345 },
          { date: '2026-01-23', [field]: null },
          { date: '2026-01-26', [field]: 12400 },
        ],
      }),
    );
    assert.match(html, /<svg/);
    assert.match(html, /12,345/);
    assert.match(html, /12,400/);
    assert.doesNotMatch(html, /此范围没有已知值/);
    assert.match(html, /缺失/);
  }
  const wrong = renderToStaticMarkup(
    createElement(curve, { field: 'value', value: [{ date: '2026-01-22', equity: 12345 }] }),
  );
  assert.match(wrong, /此范围没有已知值/);
});
after(async () => {
  await vite?.close();
});
const value = () => ({
  id: 'v1',
  strategyId: 's1',
  version: 1,
  fields: structuredClone(revisionAnswers),
  parameterSources: revisionSources,
  requiredScopes: ['portfolio'],
  status: 'READY',
  running: false,
  isLatest: true,
  archivedAt: null,
});
const client = {
  write: () => assert.fail('No automatic task'),
  get: () => assert.fail('No automatic read'),
};
test('revision and fixed-version backtest are collapsed, scope gated and archived or historical versions cannot be edited', () => {
  const render = (component, v, scopes = ['portfolio', 'compute']) =>
    renderToStaticMarkup(
      createElement(component, {
        value: v,
        scopes,
        client,
        onSaved: () => assert.fail('No automatic save'),
      }),
    );
  assert.match(render(revision, value()), /编辑并创建新版本/);
  assert.doesNotMatch(render(revision, value()), /<form/);
  assert.match(render(revision, { ...value(), isLatest: false }), /历史版本/);
  assert.match(
    render(revision, { ...value(), archivedAt: '2026-12-08T00:00:00Z' }),
    /历史回测、订单和成交审计/,
  );
  assert.doesNotMatch(render(revision, value(), []), /编辑并创建/);
  assert.match(render(backtest, value()), /回测此固定规则版本/);
  assert.doesNotMatch(render(backtest, value()), /<form/);
  assert.match(render(backtest, { ...value(), status: 'NEEDS_INPUT' }), /先补齐并接受/);
  assert.doesNotMatch(render(backtest, value(), ['portfolio']), /回测此固定规则版本/);
});
test('rule summary uses revised lookback, retains explicit null and reports refuse malformed fill records', () => {
  const rule = structuredClone(revisionAnswers.rulePlan);
  rule.lookbackSessions = 12;
  const html = renderToStaticMarkup(createElement(summary, { value: rule }));
  assert.match(html, /前 12 个交易日高点/);
  assert.doesNotMatch(html, /前20日/);
  assert.match(html, /已明确不设置/);
  const bad = renderToStaticMarkup(
    createElement(details, {
      value: { mode: 'HISTORICAL_RULE_REPLAY', fills: [{ fee: NaN }] },
      requested: {},
    }),
  );
  assert.match(bad, /无法核验/);
  assert.doesNotMatch(bad, /<table/);
});

test('research saving has no implicit grants and only a write-only change preserves the active form key', async () => {
  const { researchReadKey, canSaveResearch } = await vite.ssrLoadModule(
    '/src/features/chat/research-permissions.ts',
  );
  const read = ['market', 'portfolio', 'compute'];
  assert.equal(canSaveResearch(read), false);
  assert.equal(canSaveResearch(['researchWrite', 'trade', 'broker', 'localWrite']), false);
  assert.equal(canSaveResearch([...read, 'researchWrite']), true);
  assert.equal(
    researchReadKey(read),
    researchReadKey(['compute', 'researchWrite', 'market', 'portfolio']),
  );
  for (const scope of ['trade', 'broker', 'files', 'localRead', 'shell', 'ledger', 'resources'])
    assert.notEqual(researchReadKey(read), researchReadKey([...read, scope]));
  const field = (await vite.ssrLoadModule('/src/features/chat/BacktestFields.tsx')).BacktestFields;
  for (const canSave of [true, false]) {
    const rendered = renderToStaticMarkup(createElement(field, { canSave }));
    const tag = rendered.match(/<input[^>]*name="saveRun"[^>]*>/)?.[0];
    assert.ok(tag);
    assert.equal(tag.includes('disabled'), !canSave);
  }
});
