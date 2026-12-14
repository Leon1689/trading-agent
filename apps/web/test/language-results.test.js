import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { revisionAnswers } from '../../../packages/trading/test/strategy-revision-fixture.js';
let vite;
let LanguageProvider;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  for (const [name, file] of Object.entries({
    TaskCard: 'shared/task-cards',
    EquityCurve: 'shared/task-cards',
    SeriesChart: 'shared/SeriesChart',
    WheelDecisionEvidence: 'shared/WheelDecisionEvidence',
    StrategyRuleSummary: 'shared/StrategyRuleSummary',
    RunDiagnosticsView: 'shared/RunDiagnosticsView',
    TurnResults: 'features/chat/TurnResults',
    ChatTurnHistory: 'features/chat/ChatTurnHistory',
  }))
    components[name] = (await vite.ssrLoadModule(`/src/${file}.tsx`))[name];
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const noAction = () => assert.fail('Presentation cannot run, authorize, export or submit a task');
const client = { get: noAction, write: noAction, events: noAction };
const base = {
  task: 'assess_position',
  taskId: 'raw-task-id',
  generatedAt: '2026-12-09T00:00:00Z',
  status: 'PARTIAL',
  data: {
    symbol: 'SYN',
    accountId: 'DU_RAW',
    valuation: {
      model: 'BLACK_SCHOLES',
      price: '1.23000001',
      volatility: '0.21000000',
      greeks: { delta: '0.10000001' },
    },
  },
  sources: [
    { label: 'RAW_来源 {count}', source: 'raw-provider', asOf: '2026-12-09T08:00:00+08:00' },
  ],
  missing: [{ field: 'raw-field', reason: 'RAW_缺项 {format}' }],
  warnings: ['RAW_风险 <b>原文</b>'],
  nextActions: [],
  effects: [],
  submitted: false,
  diagnostics: {
    traceId: 'raw-trace-id',
    accounts: [{ accountId: 'DU_RAW', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
  },
};
test('shared result locales preserve exact source values and unknown environment, while privacy removes evidence and all export inputs', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'TaskCard', { result: base, client, scopes: [] });
    for (const text of [
      '1.23000001',
      '0.21000000',
      '0.10000001',
      'RAW_来源 {count}',
      'RAW_缺项 {format}',
      'raw-trace-id',
      'UNKNOWN',
      '2026-12-09T08:00:00+08:00',
    ])
      assert(html.includes(text), text);
    assert(!html.includes('<b>原文</b>'));
    assert(!html.includes('confirmationToken'));
    if (language === 'en') {
      assert(html.includes('Deterministic option valuation'));
      assert(html.includes('not an executable quote'));
      assert(html.includes('Not provided'));
    }
    const hidden = render(language, 'TaskCard', { result: base, hidden: true, client, scopes: [] });
    for (const text of [
      'DU_RAW',
      'raw-task-id',
      'raw-trace-id',
      '1.23000001',
      'RAW_',
      'type="file"',
    ])
      assert(!hidden.includes(text), text);
    assert.equal((hidden.match(/disabled=""/g) ?? []).length, 3);
  }
  assert.equal(base.data.valuation.price, '1.23000001');
});
test('chart locales keep missing-value gaps, null table cells and thirty-row pagination without changing observations or issuing actions', () => {
  const rows = Array.from({ length: 31 }, (_, i) => ({
    x: `2026-01-${String(i + 1).padStart(2, '0')}`,
    values: { v: i === 1 ? null : i / 100 },
    annotations: { source: 'RAW_来源 {title}' },
  }));
  const original = structuredClone(rows);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'SeriesChart', {
      title: 'RAW_图表 {title}',
      rows,
      columns: [{ key: 'v', label: 'RAW_metric', unit: 'USD' }],
      note: 'RAW_口径 {note}',
      annotations: [{ key: 'source', label: 'Source' }],
    });
    assert.equal((html.match(/<circle/g) ?? []).length, 30);
    assert.equal((html.match(/<path /g) ?? []).length, 2);
    assert.equal((html.match(/<tr>/g) ?? []).length, 31);
    assert(html.includes('RAW_图表 {title}'));
    assert(html.includes('RAW_来源 {title}'));
    assert(html.includes('1 / 2'));
    if (language === 'en') {
      assert(html.includes('31 observations'));
      assert(html.includes('Not provided'));
      assert(html.includes('missing observations are not replaced with zero') === false);
    }
    const empty = render(language, 'EquityCurve', {
      value: [{ date: '2026-01-01', equity: null }],
    });
    assert(!empty.includes('<svg'));
    if (language === 'en') {
      assert(empty.includes('No known values'));
      assert(!/[\u3400-\u9fff]/.test(empty));
    }
  }
  assert.deepEqual(rows, original);
});
test('fixed strategy and Wheel evidence localize known labels but retain raw parameters, time zones, conflicts and unknown codes', () => {
  const rule = structuredClone(revisionAnswers.rulePlan);
  rule.lookbackSessions = 12;
  const evidence = {
    decision: 'BLOCK',
    currency: 'USD',
    freshness: { asOf: '2026-12-09T08:00:00+08:00', ageMs: 60000, maxAgeMs: 1000 },
    checks: { check_a: 'FAIL', check_b: 'RAW_STATUS' },
    blockingReasons: ['RAW_失败 {shares}'],
    reviewReasons: ['RAW_待核'],
    scenario: {
      candidates: [
        {
          id: 'raw-option',
          symbol: 'SYN',
          strategy: 'CC',
          contracts: 1,
          multiplier: 10,
          strike: '1.23000001',
          currency: 'USD',
        },
      ],
      existingObligations: [],
      stockReservations: [],
    },
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const rules = render(language, 'StrategyRuleSummary', { value: rule });
    assert(rules.includes('12'));
    assert(rules.includes('America/New_York'));
    assert(!rules.includes('checked=""'));
    if (language === 'en') {
      assert(rules.includes('Explicitly not set'));
      assert(rules.includes('previous 12 sessions'));
      assert(!/[\u3400-\u9fff]/.test(rules));
    }
    const html = render(language, 'WheelDecisionEvidence', { value: evidence });
    for (const text of [
      'RAW_失败 {shares}',
      'RAW_STATUS',
      '1.23000001',
      '60,000',
      '2026-12-09T08:00:00+08:00',
    ])
      assert(html.includes(text), text);
    assert(!html.includes('<button'));
    if (language === 'en') {
      assert(html.includes('Rules blocked'));
      assert(html.includes('No-action option'));
    }
  }
});
test('history starts closed; result paging and diagnostic rendering never read, rerun or authorize and malformed metadata is withheld', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const closed = render(language, 'ChatTurnHistory', { client, chatId: 'raw-chat', scopes: [] });
    assert(!closed.includes('raw-chat'));
    assert(!closed.includes('history-panel'));
    assert(closed.includes('aria-expanded="false"'));
    const results = Array.from({ length: 6 }, (_, i) => ({
      callId: `call-${i}`,
      result: { ...base, taskId: `task-${i}`, data: null },
    }));
    const html = render(language, 'TurnResults', {
      results,
      unavailable: [
        { callId: 'unknown-call', name: 'RAW_TOOL', message: 'RAW_不可用', code: 'RAW_CODE' },
      ],
      client,
      scopes: [],
    });
    assert.equal((html.match(/<article /g) ?? []).length, 5);
    assert(!html.includes('task-5'));
    assert(html.includes('RAW_不可用'));
    if (language === 'en') {
      assert(html.includes('Page 1 / 2'));
      assert(html.includes('only read saved results'));
    }
    const diag = render(language, 'RunDiagnosticsView', {
      value: {
        traceId: 'raw-trace',
        taskId: 'raw-run',
        startedAt: '2026-12-11T00:00:00.000Z',
        trigger: 'SCHEDULED',
        accounts: [{ accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
      },
    });
    for (const text of ['raw-trace', 'raw-run', 'UNKNOWN', '2026-12-11T00:00:00.000Z'])
      assert(diag.includes(text));
    if (language === 'en') assert(!/[\u3400-\u9fff]/.test(diag));
    const malformed = render(language, 'RunDiagnosticsView', {
      value: { traceId: 'private-malformed' },
    });
    assert(!malformed.includes('private-malformed'));
  }
});
