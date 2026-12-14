import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scheduleFixture } from '../../../packages/trading/test/strategy-schedule-fixture.js';
import { revisionValues } from '../src/features/chat/strategy-revision.ts';
import { buildRuleStrategyInput } from '../src/features/chat/rule-strategy-input.ts';
let vite;
let form;
let monitor;
let summary;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  summary = (await vite.ssrLoadModule('/src/shared/StrategyRuleSummary.tsx')).StrategyRuleSummary;
  form = (await vite.ssrLoadModule('/src/features/chat/StrategyTemplates.tsx')).RuleForm;
  monitor = (await vite.ssrLoadModule('/src/features/chat/StrategyMonitoring.tsx'))
    .StrategyMonitoring;
});
after(async () => {
  await vite?.close();
});
const client = {
  write: () => assert.fail('unexpected write'),
  get: () => assert.fail('unexpected read'),
};
const baseProps = {
  client,
  scopes: ['portfolio'],
  template: { id: 'ANALYST_UPGRADE', title: 'Synthetic', proposed: {} },
  onResult: () => {},
};
function values(schedule) {
  const f = scheduleFixture(schedule);
  return revisionValues({
    id: 'v1',
    strategyId: 's1',
    version: 1,
    fields: f.answers,
    parameterSources: f.parameterSources,
    requiredScopes: ['portfolio'],
    status: 'READY',
    running: false,
    isLatest: true,
    archivedAt: null,
  });
}
test('schedule form has explicit choices and a weekly weekday field without auto-acceptance', () => {
  const html = renderToStaticMarkup(
    createElement(form, {
      ...baseProps,
      initialValues: values({
        frequency: 'WEEKLY',
        weekday: 5,
        executeAt: 'NEXT_SESSION_CLOSE',
        timezone: 'UTC',
      }),
    }),
  );
  for (const text of [
    'name="weekday"',
    'value="5" selected=""',
    'value="UTC" selected=""',
    'value="NEXT_SESSION_CLOSE" selected=""',
    '休市的指定星期跳过',
    '风险每天检查',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /checked=""/);
  const daily = renderToStaticMarkup(createElement(form, baseProps));
  assert.doesNotMatch(daily, /name="weekday"/);
  assert.match(daily, /name="executeAt" required/);
});
test('form preserves explicit legacy values and requires new choices instead of filling missing schedule fields', () => {
  const f = new FormData();
  for (const [k, v] of Object.entries({
    ...values({}),
    intent: 'Synthetic explicit choice',
    accepted: 'on',
  }))
    f.set(k, v);
  assert.equal(
    buildRuleStrategyInput(f, 'ANALYST_UPGRADE', true).answers.rulePlan.schedule.executeAt,
    'NEXT_SESSION_OPEN',
  );
  for (const name of ['timezone', 'frequency', 'executeAt']) {
    const before = f.get(name);
    f.delete(name);
    assert.throws(() => buildRuleStrategyInput(f, 'ANALYST_UPGRADE', true));
    f.set(name, before);
  }
  f.set('frequency', 'WEEKLY');
  assert.throws(() => buildRuleStrategyInput(f, 'ANALYST_UPGRADE', true));
  f.set('weekday', '5');
  f.set('executeAt', 'NEXT_SESSION_CLOSE');
  assert.equal(
    buildRuleStrategyInput(f, 'ANALYST_UPGRADE', true).answers.rulePlan.schedule.weekday,
    5,
  );
});
test('monitor asks for an explicit bounded post-close delay and describes the UI-only submission boundary', () => {
  const html = renderToStaticMarkup(
    createElement(monitor, {
      client,
      scopes: ['portfolio'],
      strategyId: 's1',
      versionId: 'v1',
      version: 1,
      archived: false,
      onArchived: () => {},
    }),
  );
  assert.match(html, /type="number" min="0" max="86400" required="" name="checkDelaySeconds"/);
  assert.match(html, /Human in the loop/);
  assert.match(html, /不改变计划的开盘09:30/);
});

test('saved rule summary uses the actual new timing and does not relabel weekly close entries as daily open', () => {
  const value = scheduleFixture({
    frequency: 'WEEKLY',
    weekday: 5,
    executeAt: 'NEXT_SESSION_CLOSE',
    timezone: 'UTC',
  }).answers.rulePlan;
  const html = renderToStaticMarkup(createElement(summary, { value }));
  assert.match(html, /每周纽约星期5收盘/);
  assert.match(html, /下一交易日收盘入场/);
  assert.match(html, /UTC/);
  assert.doesNotMatch(html, /每日收盘信号|下一交易日开盘09:30入场/);
});
