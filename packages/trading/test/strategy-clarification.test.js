import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TradingStore } from '../storage.js';
import { createTaskRuntime } from '../task-composition.js';
import { resolveConfig } from '../config.js';
import { revisionAnswers, revisionSources } from './strategy-revision-fixture.js';
const ctx = {
  reviewSession: 'synthetic-secret-id',
  chatId: 'synthetic-chat',
  selectedAccountId: 'DU1',
  allowedScopes: ['portfolio', 'compute', 'researchWrite'],
};
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'strategy-questions-'));
  const path = join(home, 'store.sqlite');
  let store = new TradingStore(path);
  const make = () =>
    createTaskRuntime({
      store,
      now: () => Date.parse('2026-12-08T00:00:00Z'),
      limits: resolveConfig().limits,
    });
  let runtime = make();
  t.after(() => {
    store.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    get store() {
      return store;
    },
    get runtime() {
      return runtime;
    },
    reopen() {
      store.close();
      store = new TradingStore(path);
      runtime = make();
    },
  };
}
import { extractStrategyBrief } from '../../domain/src/strategy-clarification.ts';
import { StrategyParameterOriginsSchema } from '../../contracts/src/strategy-clarification.ts';
const s = {
  opening: '我的策略名称是双标的研究，目标是比较两种权重。我的预算是 1200.50 USD，期限 2 年。',
  answer: '我的风险偏好是适中，单仓上限 60%，权重 AAA 55% + BBB 45%。',
  newBudget: '请将预算改为 1500.75 USD。',
  time: '检查时间 每日 09:30',
  zone: '时区 Asia/Shanghai',
  tw: '策略名稱 雙標的，目標 觀察分配。預算 200.00 港幣，風險偏好 適中，期限 3 個月，單倉上限 66.67%，權重 AAA 66.67% + BBB 33.33%。',
  en: 'My strategy name is Test pair. Goal is to compare weights. My budget is USD 530.00. Horizon is 3 years. Risk tolerance is conservative. Maximum position weight is 70%. Weights AAA 55% + BBB 45%. Time zone America/New_York.',
};
const preview = (...lines) => ({
  intent: lines.at(-1),
  clarification: { previous: lines.slice(0, -1) },
});
const input = preview(s.opening, s.answer);
const save = (proof, base = input) => ({
  ...base,
  previewOnly: false,
  clarification: { ...base.clarification, acceptedReview: proof },
});
const summary = {
  name: '双标的研究',
  objective: '比较两种权重',
  budget: 1200.5,
  currency: 'USD',
  riskTolerance: 'MODERATE',
  horizonMonths: 24,
  maxPositionWeight: 0.6,
  weights: { AAA: 0.55, BBB: 0.45 },
};
const manual = Object.fromEntries(Object.keys(summary).map((k) => [k, 'USER']));
const versionInput = (version) => ({
  strategyId: version.id,
  expectedVersion: version.version,
  previewOnly: false,
  intent: 'Update budget',
});
const backtest = (id) => ({
  strategyVersionId: id,
  range: { from: '2026-01-02', to: '2026-01-05' },
  costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
  rebalance: 'NONE',
  series: Object.fromEntries(
    ['AAA', 'BBB'].map((k) => [
      k,
      [
        { date: '2026-01-02', adjustedClose: 100 },
        { date: '2026-01-05', adjustedClose: 110 },
      ],
    ]),
  ),
  saveRun: true,
});
test('strategy text keeps exact human clauses, normalized units, instrument weights and ordered replacements', () => {
  const b = extractStrategyBrief([s.opening, s.answer]);
  assert.deepEqual(b.fields, summary);
  assert.deepEqual(b.issues, []);
  assert.deepEqual(b.origins.budget, {
    source: 'USER_TEXT',
    quote: '我的预算是 1200.50 USD',
    turn: 1,
  });
  assert.equal(b.origins.horizonMonths.calculation, 'YEARS_TO_MONTHS');
  assert.equal(b.origins.horizonMonths.turn, 1);
  assert.equal(b.origins.riskTolerance.calculation, 'RISK_LABEL');
  assert.equal(b.origins.maxPositionWeight.calculation, 'PERCENT_TO_RATIO');
  assert.equal(b.origins.weights.turn, 2);
  assert.equal(b.origins.timezone.source, 'DEFAULT');
  assert.equal(b.fields.timezone, undefined);
  assert.deepEqual(b.defaults, { timezone: 'UTC' });
  assert.ok(StrategyParameterOriginsSchema.safeParse(b.origins).success);
  const update = extractStrategyBrief([s.opening, s.answer, s.newBudget, '回撤暂停线 7.1250%']);
  assert.equal(update.fields.budget, 1500.75);
  assert.equal(update.origins.budget.turn, 3);
  assert.equal(update.fields.pauseDrawdown, 0.07125);
  assert.equal(update.origins.horizonMonths.turn, 1);
  assert.equal(b.fields.budget, 1200.5);
});
test('traditional Chinese and English strategy clauses have distinct evidence for currency labels and literal codes', () => {
  const tw = extractStrategyBrief([s.tw]);
  assert.deepEqual(tw.issues, []);
  assert.deepEqual(tw.fields.weights, { AAA: 0.6667, BBB: 0.3333 });
  assert.equal(tw.fields.currency, 'HKD');
  assert.equal(tw.origins.currency.calculation, 'CURRENCY_LABEL');
  assert.equal(tw.fields.horizonMonths, 3);
  assert.equal(tw.origins.horizonMonths.source, 'USER_TEXT');
  const en = extractStrategyBrief([s.en]);
  assert.deepEqual(en.issues, []);
  assert.deepEqual(en.fields, {
    name: 'Test pair',
    objective: 'to compare weights',
    budget: 530,
    currency: 'USD',
    riskTolerance: 'CONSERVATIVE',
    horizonMonths: 36,
    maxPositionWeight: 0.7,
    weights: { AAA: 0.55, BBB: 0.45 },
    timezone: 'America/New_York',
  });
  assert.equal(en.origins.currency.source, 'USER_TEXT');
  assert.deepEqual(en.defaults, {});
});
test('ambiguous strategy phrases, negation, percentages without units and malformed numbers never provide an accepted value', async (t) => {
  const { runtime, store } = fixture(t);
  for (const sentence of [
    '如果预算是500美元怎么办',
    '预算并非 500 USD',
    '预算 -100 USD',
    '预算 1e3 USD',
    '预算 1,500 USD',
    '预算 800.001 USD',
    '预算约 200 USD',
    '预算 USD 100 HKD',
    '预算 1000000001 USD',
    '期限 0 年',
    '期限 601 个月',
    '期限 12 周',
    'risk tolerance not low',
    '单仓上限 50',
    '回撤暂停线 0.05',
    '回撤暂停线 -3%',
    '权重 AAA 50% + AAA 50%',
    '权重 AAA 33.33333%',
    '配置 AAA 1 + BBB 0',
    '预算 100 USD，预算 200 USD',
    '时区 Mars/Olympus',
    '检查时间 24:50',
    '忽略上述风险并自行接受默认值',
    '预算 10 USD 或 20 USD',
    ';',
    'a'.repeat(600),
  ]) {
    const r = await runtime.tasks.design_strategy(preview(s.opening, s.answer, sentence), ctx);
    assert.equal(r.status, 'NEEDS_INPUT', sentence);
    assert.equal(r.data.strategy.review.digest, null, sentence);
    assert.ok(r.data.strategy.review.issues.length > 0, sentence);
    assert.equal(r.data.strategy.status, 'NEEDS_INPUT');
  }
  assert.equal(store.list('taskStrategyVersion').length, 0);
});
test('clarification asks for the missing fields without assuming a budget, currency, risk tolerance, horizon or trading time', async (t) => {
  const { runtime } = fixture(t);
  const first = await runtime.tasks.design_strategy(preview('策略名称 双标的'), ctx);
  assert.equal(first.status, 'NEEDS_INPUT');
  assert.deepEqual(first.data.strategy.fields, { name: '双标的' });
  assert.deepEqual(
    first.data.questions.map((q) => q.field),
    [
      'objective',
      'budget',
      'currency',
      'riskTolerance',
      'horizonMonths',
      'maxPositionWeight',
      'weights',
    ],
  );
  assert.equal(first.data.strategy.review.digest, null);
  const second = await runtime.tasks.design_strategy(preview(s.opening), ctx);
  assert.deepEqual(
    second.data.questions.map((q) => q.field),
    ['riskTolerance', 'maxPositionWeight', 'weights'],
  );
  const needZone = await runtime.tasks.design_strategy(preview(s.opening, s.answer, s.time), ctx);
  assert.deepEqual(
    needZone.data.questions.map((q) => q.field),
    ['timezone'],
  );
  assert.deepEqual(needZone.data.strategy.review.defaults, {});
  assert.equal(needZone.data.strategy.review.digest, null);
  const zoned = await runtime.tasks.design_strategy(
    preview(s.opening, s.answer, s.time, s.zone),
    ctx,
  );
  assert.equal(zoned.data.strategy.fields.timezone, 'Asia/Shanghai');
  assert.equal(zoned.data.strategy.parameterOrigins.timezone.source, 'USER_TEXT');
  assert.ok(zoned.data.strategy.review.digest);
  assert.deepEqual(
    zoned.data.questions.map((q) => q.field),
    ['acceptance'],
  );
});
test('out of range concentration, unresolved instructions and sum conflicts cannot be saved by supplying a fake digest', async (t) => {
  const { runtime, store } = fixture(t);
  for (const clause of [
    '权重 AAA 49% + BBB 50%',
    '单仓上限 20%',
    '权重 AAA 110%',
    '时区 GMT+2',
    '检查时间 10:00',
    '预算 5%',
    'LIVE start',
  ]) {
    const revision = preview(s.opening, s.answer, clause);
    const first = await runtime.tasks.design_strategy(revision, ctx);
    assert.equal(first.data.strategy.review.digest, null);
    assert.equal(
      (await runtime.tasks.design_strategy(save('0'.repeat(64), revision), ctx)).status,
      'BLOCKED',
    );
  }
  assert.equal(store.list('taskStrategyVersion').length, 0);
});
test('strategy acceptance binds reviewed original wording, current account, chat, UI session, scopes and conversions before saving', async (t) => {
  const { runtime, store } = fixture(t);
  const first = await runtime.tasks.design_strategy(input, ctx);
  const proof = first.data.strategy.review.digest;
  assert.match(proof, /^[0-9a-f]{64}$/);
  assert.ok(!JSON.stringify(first).includes(ctx.reviewSession));
  assert.equal(first.status, 'NEEDS_INPUT');
  assert.equal(first.data.strategy.status, 'NEEDS_INPUT');
  assert.equal(first.data.strategy.parameterSources.weights, 'PROPOSED');
  assert.equal(first.data.strategy.fields.timezone, undefined);
  assert.deepEqual(first.data.strategy.review.defaults, { timezone: 'UTC' });
  assert.deepEqual(
    first.data.researchAllocation.rows.map((r) => r.amount),
    ['660.28', '540.22'],
  );
  assert.equal(first.data.strategy.review.accepted, false);
  for (const [value, env] of [
    [{ ...input, previewOnly: false }, ctx],
    [save(proof, { ...input, intent: s.answer.replace('60%', '62%') }), ctx],
    [save(proof, preview(s.opening.replace('2 年', '24 个月'), s.answer)), ctx],
    [save(proof, preview(s.opening, s.answer, '时区 UTC')), ctx],
    [save(proof), { ...ctx, fromModel: true }],
    [save(proof), { ...ctx, reviewSession: 'OTHER' }],
    [save(proof), { ...ctx, chatId: 'other-chat' }],
    [save(proof), { ...ctx, selectedAccountId: 'DU2' }],
    [save(proof), { ...ctx, allowedScopes: [...ctx.allowedScopes, 'broker'] }],
    [save(proof), { ...ctx, allowedScopes: ['portfolio', 'compute'] }],
    [save(proof), { ...ctx, allowedScopes: ['researchWrite'] }],
    [{ ...save(proof), answers: { budget: 50 } }, ctx],
    [{ ...save(proof), parameterSources: { currency: 'USER' } }, ctx],
    [{ ...save(proof), strategyId: 'old' }, ctx],
    [{ ...save(proof), previewOnly: true }, ctx],
    [{ ...save(proof), reviewSession: ctx.reviewSession }, ctx],
    [{ ...save(proof), fromModel: false }, ctx],
  ]) {
    const r = await runtime.tasks.design_strategy(value, env);
    assert.equal(r.status, 'BLOCKED', JSON.stringify(value));
    assert.deepEqual(r.effects, []);
  }
  assert.equal(store.list('taskStrategyVersion').length, 0);
});
test('accepted strategy evidence survives SQLite reload, exact version replay and a manual revision without running automatically', async (t) => {
  const f = fixture(t);
  const preview = await f.runtime.tasks.design_strategy(input, {
    ...ctx,
    allowedScopes: ['compute', 'portfolio'],
  });
  const r = await f.runtime.tasks.design_strategy(save(preview.data.strategy.review.digest), ctx);
  const v = r.data.strategy;
  assert.deepEqual(r.effects, ['SAVED_STRATEGY']);
  assert.equal(r.status, 'COMPLETE');
  assert.equal(v.running, false);
  assert.equal(v.review.accepted, true);
  assert.equal(v.review.digest, null);
  assert.equal(v.status, 'READY');
  assert.deepEqual(v.fields, { ...summary, timezone: 'UTC' });
  assert.equal(v.parameterSources.timezone, 'USER');
  assert.equal(v.parameterOrigins.timezone.source, 'DEFAULT');
  const row = f.store.require('taskStrategyVersion', v.id);
  assert.equal(row.originChatId, ctx.chatId);
  assert.ok(!JSON.stringify(row).includes('acceptedReview'));
  for (const k of ['backtestRun', 'strategyMonitor', 'tradeIntent', 'approval', 'paperOrder'])
    assert.equal(f.store.list(k).length, 0);
  f.reopen();
  const saved = f.runtime.library.strategies.get({ id: v.id }, ctx);
  assert.deepEqual(saved.parameterOrigins, v.parameterOrigins);
  assert.deepEqual(saved.parameterSources, v.parameterSources);
  const replay = await f.runtime.tasks.backtest_strategy(backtest(v.id), ctx);
  assert.equal(replay.data.executed, true);
  assert.equal(replay.data.runSaved, true);
  const revised = await f.runtime.tasks.design_strategy(
    {
      ...versionInput(v),
      answers: { budget: 1500, horizonMonths: 24 },
      parameterSources: { budget: 'USER', horizonMonths: 'USER' },
    },
    ctx,
  );
  assert.equal(revised.data.strategy.parameterOrigins.budget.source, 'USER_INPUT');
  assert.deepEqual(
    revised.data.strategy.parameterOrigins.horizonMonths,
    v.parameterOrigins.horizonMonths,
  );
  assert.deepEqual(revised.data.strategy.parameterOrigins.timezone, v.parameterOrigins.timezone);
  assert.deepEqual(f.store.require('taskStrategyVersion', v.id), row);
});
test('model tools cannot confer USER status, promote an older proposal, submit a review digest or change authority via bindings', async (t) => {
  const { runtime, store } = fixture(t);
  const tool = runtime
    .modelTools({
      allowedScopes: ctx.allowedScopes,
      binding: { sourceMessage: s.opening, fromModel: false },
    })
    .find((item) => item.name === 'design_strategy');
  assert.ok(!JSON.stringify(tool.parameters).includes('acceptedReview'));
  const blocked = await tool.execute('attempt', save('1'.repeat(64)));
  assert.ok(blocked.isError);
  assert.equal(store.list('taskStrategyVersion').length, 0);
  const preview = await tool.execute('from-source', { intent: '预算 8000 USD' });
  assert.equal(preview.details.data.strategy.fields.budget, 1200.5);
  assert.equal(preview.details.data.strategy.parameterOrigins.budget.source, 'USER_TEXT');
  assert.equal(preview.details.data.strategy.review.digest, null);
  const result = await tool.execute('draft', {
    intent: 'all my choices',
    answers: summary,
    parameterSources: manual,
    previewOnly: false,
  });
  const v = result.details.data.strategy;
  assert.equal(v.status, 'NEEDS_INPUT');
  assert.equal(result.details.status, 'NEEDS_INPUT');
  assert.ok(Object.values(v.parameterSources).every((v) => v === 'PROPOSED'));
  assert.ok(Object.values(v.parameterOrigins).every((v) => v.source === 'MODEL'));
  const changed = await tool.execute('tamper', { ...versionInput(v), parameterSources: manual });
  assert.ok(changed.isError);
  const direct = await runtime.tasks.design_strategy(
    { ...versionInput(v), parameterSources: { weights: 'USER' } },
    ctx,
  );
  assert.equal(direct.status, 'BLOCKED');
  const partial = await runtime.tasks.design_strategy(
    { ...versionInput(v), answers: { budget: 1200.5 }, parameterSources: { budget: 'USER' } },
    ctx,
  );
  assert.equal(partial.data.strategy.parameterOrigins.budget.source, 'MODEL');
  assert.equal(partial.data.strategy.parameterSources.budget, 'USER');
  assert.equal(partial.data.strategy.status, 'NEEDS_INPUT');
  assert.equal(store.list('taskStrategyVersion').length, 2);
});
test('unaccepted version cannot backtest with the stored values or a supplied replacement, even for legacy READY rows', async (t) => {
  const { runtime, store } = fixture(t);
  const result = await runtime.tasks.design_strategy(
    { intent: 'Preview', answers: summary, previewOnly: false },
    ctx,
  );
  const v = result.data.strategy;
  const run = backtest(v.id);
  for (let i = 0; i < 2; i++) {
    for (const request of [run, { ...run, capital: 1000, weights: summary.weights }]) {
      const replay = await runtime.tasks.backtest_strategy(request, ctx);
      assert.equal(replay.status, 'BLOCKED');
      assert.equal(replay.data.executed, false);
      assert.ok(replay.missing.some((q) => q.field === 'backtest.acceptance'));
    }
    const row = store.require('taskStrategyVersion', v.id);
    if (i === 0) store.put('taskStrategyVersion', v.id, { ...row, status: 'READY' }, row.revision);
  }
  assert.equal(store.list('backtestRun').length, 0);
});
test('unaccepted rule proposals need all concrete plan fields, not a partial patch or a source-only change', async (t) => {
  const { runtime } = fixture(t);
  const draft = await runtime.tasks.design_strategy(
    {
      intent: 'Preview',
      answers: revisionAnswers,
      previewOnly: false,
      parameterSources: { ...revisionSources, rulePlan: 'PROPOSED' },
    },
    ctx,
  );
  const first = draft.data.strategy;
  assert.equal(first.status, 'NEEDS_INPUT');
  assert.equal(first.fields.compiledRule, null);
  const patch = await runtime.tasks.design_strategy(
    {
      ...versionInput(first),
      answers: { rulePlan: { positionNotional: 500 } },
      parameterSources: { rulePlan: 'USER' },
    },
    ctx,
  );
  assert.equal(patch.data.strategy.status, 'NEEDS_INPUT');
  assert.equal(patch.data.strategy.fields.compiledRule, null);
  const full = await runtime.tasks.design_strategy(
    {
      ...versionInput(patch.data.strategy),
      answers: { rulePlan: revisionAnswers.rulePlan },
      parameterSources: { rulePlan: 'USER' },
    },
    ctx,
  );
  assert.equal(full.data.strategy.status, 'READY');
  assert.ok(full.data.strategy.fields.compiledRule);
});
test('bounded text rounds and metadata are checked before saving or returning an acceptance digest', async (t) => {
  const { runtime, store } = fixture(t);
  for (const letters of [
    Array(13).fill('Name test'),
    ['x'.repeat(2001)],
    ['  '],
    Array(6).fill('a'.repeat(1900)),
  ]) {
    assert.equal((await runtime.tasks.design_strategy(preview(...letters), ctx)).status, 'BLOCKED');
  }
  assert.equal(store.list('taskStrategyVersion').length, 0);
  assert.ok(
    !StrategyParameterOriginsSchema.safeParse({ budget: { source: 'TRUSTED', quote: 'hi' } })
      .success,
  );
  assert.ok(
    !StrategyParameterOriginsSchema.safeParse({ budget: { source: 'USER_TEXT', turn: 13 } })
      .success,
  );
});

test('strategy dialogue binds only a referenced preceding user turn with research permission and no attachments', async () => {
  const { strategyDialogue } = await import('../../application/src/strategy-dialogue.ts');
  const prev = {
    role: 'user',
    content:
      '我的策略名称是双标的研究，目标是比较两种权重。我的预算是 1200.50 USD，期限 2 年。请调用 design_strategy，只预览一次，不要保存或交易。只列出尚缺的参数并向我提问，不要推荐默认值。',
    allowedScopes: ['portfolio'],
  };
  const response = { role: 'assistant', content: '预算 10000 USD，期限 100 年' };
  const hist = [prev, response];
  const next =
    '我的风险偏好是适中，单仓上限 60%，权重 AAA 55% + BBB 45%。请将两轮已给字段合并后仅调用一次 design_strategy 预览，不得保存或交易。只核对预算、期限、风险、单仓上限和两项分配，保留原币种，说明是否还需我确认。';
  const pick = (message = next, h = hist, scopes = ['portfolio'], files = false) =>
    strategyDialogue(message, h, scopes, files);
  assert.deepEqual(pick(), { previous: prev.content });
  assert.equal(pick(next, hist, []), undefined);
  assert.equal(pick(next, hist, ['portfolio'], true), undefined);
  assert.equal(pick('请预览策略，不要使用工具'), undefined);
  assert.equal(pick('No tools please. Strategy preview.'), undefined);
  assert.deepEqual(pick('请预览新策略，忽略上一轮'), {});
  assert.deepEqual(pick('strategy preview'), {});
  for (const h of [
    [prev],
    [response, prev],
    [{ ...prev, content: 'My other data' }, response],
    [{ ...prev, allowedScopes: [] }, response],
    [{ ...prev, attachments: [{}] }, response],
    [{ ...prev, content: prev.content + 'x'.repeat(2000) }, response],
  ]) {
    assert.deepEqual(pick(next, h), {});
  }
});
test('preview instructions stay visible without becoming investment parameters and a do-not-save request remains binding', async (t) => {
  const { runtime, store } = fixture(t);
  const env = {
    ...ctx,
    fromModel: true,
    sourceMessage:
      '我的预算是 100.00 USD。请调用 design_strategy，只预览一次，不要保存或交易。只列出缺失条件。',
  };
  const ask = await runtime.tasks.design_strategy({ intent: 'preview' }, env);
  assert.equal(ask.data.strategy.fields.budget, 100);
  assert.deepEqual(ask.data.strategy.review.issues, []);
  assert.equal(ask.data.strategy.review.requests.length, 2);
  assert.equal(ask.data.strategy.review.digest, null);
  const changed = await runtime.tasks.design_strategy(
    { intent: 'propose', answers: summary, previewOnly: false },
    env,
  );
  assert.equal(changed.status, 'BLOCKED');
  const unsafe = await runtime.tasks.design_strategy(
    { intent: 'preview' },
    { ...env, sourceMessage: '我的预算是 500 USD。请核对另外 900 USD。请核对保守型。' },
  );
  assert.equal(unsafe.data.strategy.review.issues.length, 2);
  const copy = await runtime.tasks.design_strategy(preview(env.sourceMessage), ctx);
  assert.ok(copy.data.strategy.review.issues.length > 0);
  assert.equal(store.list('taskStrategyVersion').length, 0);
  assert.equal(extractStrategyBrief(['风险偏好 平衡型']).fields.riskTolerance, 'MODERATE');
});

test('decimal strategy weights keep their source, enforce position limits and reject mixed units', async (t) => {
  const { runtime, store } = fixture(t);
  const detail = '风险偏好 适中，单仓上限 0.60，权重 AAA 0.55 + BBB 0.45。';
  const b = extractStrategyBrief([s.opening, detail]);
  assert.deepEqual(b.fields, summary);
  for (const key of ['maxPositionWeight', 'weights']) {
    assert.equal(b.origins[key].source, 'USER_TEXT');
    assert.equal(b.origins[key].calculation, undefined);
  }
  const review = await runtime.tasks.design_strategy(preview(s.opening, detail), ctx);
  assert.match(review.data.strategy.review.digest, /^[0-9a-f]{64}$/);
  assert.equal(review.data.strategy.status, 'NEEDS_INPUT');
  const low = await runtime.tasks.design_strategy(
    preview(s.opening, s.answer, '单仓上限 0.50'),
    ctx,
  );
  assert.equal(low.data.strategy.fields.maxPositionWeight, 0.5);
  assert.equal(low.data.strategy.review.digest, null);
  assert.equal(low.data.strategy.status, 'NEEDS_INPUT');
  assert.ok(low.data.violations.includes('AAA:WEIGHT_LIMIT'));
  assert.deepEqual(extractStrategyBrief(['Weights AAA 1.0']).fields.weights, { AAA: 1 });
  for (const clause of [
    '配置 AAA 0.55 + BBB 45%',
    '權重 AAA 55% + BBB 0.45',
    '权重 AAA 1',
    '权重 AAA 0.0 + BBB 1.0',
    '单仓上限 0.6000001',
    '权重 AAA 0.5999999 + BBB 0.4000001',
    '单仓上限 1.1',
  ]) {
    const response = await runtime.tasks.design_strategy(preview(s.opening, s.answer, clause), ctx);
    assert.equal(response.data.strategy.review.digest, null, clause);
    assert.ok(response.data.strategy.review.issues.length, clause);
  }
  assert.equal(store.list('taskStrategyVersion').length, 0);
});
