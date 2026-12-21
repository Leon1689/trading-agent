import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let components;
let inputs;
let ErrorNotice;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  components = {
    ...(await vite.ssrLoadModule('/src/features/chat/TaskWorkbench.tsx')),
    ...(await vite.ssrLoadModule('/src/features/chat/StockSentence.tsx')),
    ...(await vite.ssrLoadModule('/src/features/chat/BacktestFields.tsx')),
    ...(await vite.ssrLoadModule('/src/features/chat/WheelScenarioFields.tsx')),
  };
  inputs = {
    ...(await vite.ssrLoadModule('/src/features/chat/task-input.ts')),
    ...(await vite.ssrLoadModule('/src/features/chat/backtest-series-input.ts')),
  };
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, Component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(Component, props)));
const noAction = () => assert.fail('Changing presentation must not request or save a task');
const props = {
  client: { get: noAction, write: noAction },
  scopes: ['compute'],
  accountId: 'DU1234',
  onResult: noAction,
};
const form = (values) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
test('task entry locales retain ten tasks, research cadence values and explicit backtest costs without hidden financial defaults', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.TaskWorkbench, props);
    assert.equal((html.match(/aria-pressed=/g) ?? []).length, 10);
    for (const value of [
      'income',
      'balance',
      'cashflow',
      'ratios',
      'quarter',
      'annual',
      'ratings',
      'targets',
      'estimates',
      'active',
      'gainers',
      'losers',
    ])
      assert(html.includes('value="' + value + '"'), value);
    for (const key of [
      'historyFrom',
      'historyTo',
      'calendarFrom',
      'calendarTo',
      'newsFrom',
      'newsTo',
    ])
      assert(html.includes('name="' + key + '"'));
    const backtest = render(language, components.BacktestFields);
    for (const key of ['capital', 'costBps', 'annualRiskFreeRate', 'periodsPerYear']) {
      const element = backtest.match(new RegExp('<input[^>]*name="' + key + '"[^>]*>'))?.[0];
      assert(element, key);
      assert(!element.includes('value='), 'Do not supply ' + key);
      assert(element.includes('required=""'));
    }
    for (const value of ['MONTHLY', 'ANNUAL', 'NONE', 'PROVIDER', 'PASTE'])
      assert(backtest.includes('value="' + value + '"'));
    assert(backtest.includes('10'));
    assert(backtest.includes('0.1%'));
  }
  assert.match(render('en', components.TaskWorkbench, props), /Securities research/);
  assert.match(render('zh-TW', components.TaskWorkbench, props), /證券研究/);
  assert.match(render('en', components.BacktestFields), /no forced final liquidation/);
});
test('fixed Wheel context keeps exact identity and distinct cash definitions across languages without assuming confirmation', () => {
  const context = { kind: 'csp', symbol: 'RAW-SYMBOL', snapshotId: '原始snapshot {field}' };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.TaskWorkbench, {
      ...props,
      fixedWheelContext: context,
    });
    for (const raw of [
      'RAW-SYMBOL',
      '原始snapshot {field}',
      'DU1234',
      'value="UNKNOWN"',
      'value="GROSS_SETTLED"',
      'value="AVAILABLE"',
      'name="deductedReserves"',
      'name="wheelAsOf"',
      'name="wheelMaxAgeMinutes"',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('checked=""'));
    assert(!html.includes('confirmationToken'));
    const cc = render(language, components.WheelScenarioFields, { strategy: 'CC' });
    for (const key of [
      'nominalCost',
      'netPremium',
      'shares',
      'candidates',
      'obligations',
      'reservations',
      'estimatedFees',
    ])
      assert(cc.includes('name="' + key + '"'));
  }
  assert.match(
    render('en', components.TaskWorkbench, { ...props, fixedWheelContext: context }),
    /Future premiums and borrowing cannot cover a shortfall/,
  );
  assert.match(
    render('zh-TW', components.TaskWorkbench, { ...props, fixedWheelContext: context }),
    /同幣種已結算資金/,
  );
});
test('task and series validation localizes typed errors with exact row, symbol and field references while server originals stay untouched', () => {
  const cases = [
    () => inputs.buildTaskInput('research', form({})),
    () => inputs.buildTaskInput('strategy', form({ intent: '原文 {field}', budget: 'Infinity' })),
    () =>
      inputs.buildTaskInput(
        'prediction',
        form({ question: '原文', platform: 'kalshi', limit: '101' }),
      ),
    () => inputs.buildTaskInput('wheel', form({ symbol: 'AAA', shares: '20' })),
    () =>
      inputs.parseBacktestSeries(
        'date,symbol,adjustedClose\n2026-12-11,AAA,100\n2026-12-11,AAA,101',
      ),
    () =>
      inputs.parseBacktestSeries(
        'date,symbol,adjustedClose\n2026-12-11,AAA,100\n2026-12-12,AAA,=1+1',
      ),
  ];
  const errors = cases.map((action) => {
    try {
      action();
    } catch (error) {
      return error;
    }
    assert.fail('Invalid input must fail');
  });
  for (const error of errors) {
    assert.equal(error.name, 'UiInputError');
    for (const language of ['zh', 'en', 'zh-TW']) {
      const local = render(language, ErrorNotice, { error });
      const raw = render(language, ErrorNotice, { error: new Error(error.message) });
      assert(raw.includes(error.message));
      if (language !== 'zh') assert.notEqual(local, raw);
    }
  }
  assert.match(render('en', ErrorNotice, { error: errors[0] }), /Please enter question/);
  assert.match(render('en', ErrorNotice, { error: errors[1] }), /budget must be a finite number/);
  assert.match(render('en', ErrorNotice, { error: errors[4] }), /Dates for AAA/);
  assert.match(render('en', ErrorNotice, { error: errors[5] }), /Row 3/);
});

test('the optional stock sentence starts empty in all three languages without collecting account or submission fields', () => {
  for (const [language, label, example] of [
    ['zh', '填入表单并核对', '买入开仓 TEST 1 股'],
    ['en', 'Fill and review', 'Buy to open 1 share of TEST'],
    ['zh-TW', '填入表單並核對', '買入開倉 TEST 1 股'],
  ]) {
    const html = render(language, components.StockSentence, { accountId: 'DU1234', busy: false });
    assert.ok(html.includes(label) && html.includes(example));
    assert.match(html, /<textarea[^>]+><\/textarea>/);
    assert.doesNotMatch(html, /DU1234|type="submit"|name="accountId"/);
  }
});
