import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { analyzePortfolioExposure } from '../../../packages/application/src/portfolio-exposure.ts';
import { exposureFixture } from '../../../packages/trading/test/portfolio-exposure-fixture.js';
import { buildWheelBrief } from '../../../packages/domain/src/wheel-brief.ts';
import { createTradingTasks } from '../../../packages/application/src/trading-tasks.ts';
import { wheelFixture } from '../../../packages/trading/test/wheel-brief-fixture.js';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let portfolioExposureInput;
const components = {};
const languages = ['zh', 'en', 'zh-TW'];
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  ({ portfolioExposureInput } = await vite.ssrLoadModule(
    '/src/features/positions/portfolio-exposure-input.ts',
  ));
  for (const name of [
    'PortfolioExposureReport',
    'PortfolioExposureWorkbench',
    'WheelHoldingsBrief',
    'WheelResearch',
    'PositionsFeature',
  ])
    Object.assign(components, await vite.ssrLoadModule('/src/features/positions/' + name + '.tsx'));
  components.ErrorNotice = (await vite.ssrLoadModule('/src/shared/ui.tsx')).ErrorNotice;
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const escaped = (text) => renderToStaticMarkup(h('span', {}, text)).slice(6, -7);
const noAction = () => assert.fail('Rendering must not read or execute');
const client = { get: noAction, write: noAction };
test('exposure material parser preserves signed decimals, explicit nulls and source strings and rejects invalid boundaries in every language', () => {
  const input = exposureFixture();
  input.inputSource = '本人来源 {field} <script>';
  input.positions[0].signedMarketValue = '-9007199254740993.01000001';
  input.positions[1].signedMarketValue = null;
  assert.deepEqual(portfolioExposureInput(JSON.stringify(input)), input);
  const invalid = ['{', 'null', '[]', '{}'];
  for (const change of [
    (x) => {
      x.positions[0].signedMarketValue = 1;
    },
    (x) => {
      delete x.positions[0].valuedAt;
    },
    (x) => {
      x.valuationAt = '2026-12-11T10:00:00';
    },
    (x) => {
      x.maxAgeSeconds = 0;
    },
    (x) => {
      x.fx[0].rate = '1e2';
    },
    (x) => {
      x.maxGrossWeight = '1.01';
    },
    (x) => {
      x.execute = true;
    },
  ]) {
    const value = structuredClone(input);
    change(value);
    invalid.push(JSON.stringify(value));
  }
  for (const source of invalid)
    assert.throws(
      () => portfolioExposureInput(source),
      (error) => {
        assert(error instanceof UiInputError);
        for (const lang of languages)
          assert(
            render(lang, 'ErrorNotice', { error }).includes(
              escaped(translator(lang)(error.key, error.values)),
            ),
          );
        return true;
      },
    );
});
test('complete exposure report keeps exact FX, duplicate identities and threshold outcomes across languages', () => {
  const input = exposureFixture();
  input.inputSource = '材料原文 {field} <script>';
  input.positions[0].mapping.source = '原始映射 {field}';
  input.fx[0].source = '原始汇率 <b>';
  const report = analyzePortfolioExposure(input, Date.parse('2026-12-11T11:00:00Z'));
  const before = structuredClone(report);
  assert.equal(report.grossConvertedValue, '210');
  assert.equal(report.complete, true);
  const duplicate = report.groups.find((x) => x.duplicateExposure);
  assert.equal(duplicate.grossBaseValue, '155');
  assert.equal(duplicate.aboveLimit, true);
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, 'PortfolioExposureReport', { value: report });
    for (const text of [
      '1 EUR = 1.1 USD',
      '155',
      '55',
      '73.8095%',
      '26.1905%',
      '材料原文 {field} &lt;script&gt;',
      '原始汇率 &lt;b&gt;',
      '原始映射 {field}',
      'EQ-TEST',
      '2026-12-11T10:00:00Z',
      t('存在重复敞口'),
      t('超过所选门槛'),
      t('未超过所选门槛'),
      t('查看 {count} 项依据', { count: 2 }),
    ])
      assert(html.includes(text), text);
    assert.doesNotMatch(html, /<script>/);
  }
  assert.deepEqual(report, before);
});
test('incomplete exposure reports preserve unknown weights and localized reasons without hiding raw evidence', () => {
  const input = exposureFixture();
  input.positions[1].composition.components.pop();
  input.positions.push({
    ...structuredClone(input.positions[0]),
    positionRef: 'unknown',
    instrumentId: 'OTHER',
    assetClass: 'OPTION',
    signedMarketValue: null,
    valuedAt: null,
    mapping: null,
  });
  const report = analyzePortfolioExposure(input, Date.parse('2026-12-11T11:00:00Z'));
  assert.equal(report.complete, false);
  assert(report.groups.every((x) => x.grossWeight === null && x.aboveLimit === null));
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, 'PortfolioExposureReport', { value: report });
    for (const key of [
      '输入覆盖不完整：只展示已知部分，全组合占比和门槛判断保持未知。',
      'ETF成分权重未覆盖全部净值',
      '市值未知',
      '未知',
    ])
      assert(html.includes(escaped(t(key))), key);
    assert.doesNotMatch(html, /73\.8095%|26\.1905%/);
    assert(
      render(lang, 'PortfolioExposureReport', {
        value: { ...report, grossConvertedValue: '0' },
      }).includes(escaped(t('敞口报告格式无法核对，不展示推算金额。'))),
    );
  }
});
test('Wheel cost, nonstandard contract units, original missing notes and privacy remain distinct in every language', () => {
  const f = wheelFixture();
  f.snapshot.source = '来源原文 {field} <script> DU-WHEEL-SYNTHETIC';
  for (const row of f.snapshot.data.positions.filter((x) => x.assetClass === 'OPT')) {
    row.multiplier = '10';
    row.deliverableShares = '10';
  }
  const value = buildWheelBrief(f.snapshot, f.ledger);
  const before = structuredClone(value);
  assert.equal(value.holdings[0].availableShares, '165');
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, 'WheelHoldingsBrief', { value, hidden: false, onResearch: noAction });
    for (const text of [
      '52.5',
      '450',
      '10',
      '165',
      'broker_avgCost_native',
      '2026-12-18',
      '来源原文 {field} &lt;script&gt;',
      t('N · 剩余名义成本'),
      t('C · 个人成本/股'),
      t('研究 {symbol} CC滚动', { symbol: 'TEST' }),
      t('研究 {symbol} CSP', { symbol: 'TEST' }),
      'C=(N−P)/Q',
    ])
      assert(
        html.includes(escaped(text).replaceAll('&amp;lt;', '&lt;').replaceAll('&amp;gt;', '&gt;')),
        text,
      );
    const hidden = render(lang, 'WheelHoldingsBrief', {
      value,
      hidden: true,
      onResearch: noAction,
    });
    assert.doesNotMatch(
      hidden,
      /DU-WHEEL-SYNTHETIC|broker_avgCost_native|52\.5|450|TEST-CALL|TEST-PUT|<button/,
    );
    assert(hidden.includes(escaped(t('短期权明细已隐藏。'))));
    assert(
      render(lang, 'WheelHoldingsBrief', { value: {}, hidden: false }).includes(
        escaped(t('Wheel简报数据无法核验。')),
      ),
    );
  }
  assert.deepEqual(value, before);
});
test('research entry controls start ungranted and format examples retain machine keys while instructions translate', () => {
  const context = {
    accountId: 'DU-EXPLICIT',
    snapshotId: 'fixed-source',
    symbol: 'TEST',
    kind: 'cc',
  };
  for (const lang of languages) {
    const t = translator(lang);
    const exposure = render(lang, 'PortfolioExposureWorkbench', { client });
    assert.doesNotMatch(exposure, /checked=""/);
    assert.match(exposure, /<textarea[^>]*><\/textarea>/);
    assert(exposure.includes(escaped(t('三位币种代码'))));
    for (const text of [
      'baseCurrency',
      'signedMarketValue',
      'accountRef',
      'positionRef',
      'LONG_ONLY_EQUITY_NAV_WEIGHTS',
      'null',
    ])
      assert(exposure.includes(text));
    const wheel = render(lang, 'WheelResearch', { client, context, onClose: noAction });
    for (const text of ['DU-EXPLICIT', 'fixed-source', 'TEST', t('允许本次确定性计算')])
      assert(wheel.includes(escaped(text)));
    assert.doesNotMatch(wheel, /checked=""|<form|name="strike"/);
    assert(
      render(lang, 'PositionsFeature', { client, accountId: '', onAccount: noAction }).includes(
        escaped(t('核对重复底层敞口与汇率')),
      ),
    );
  }
});

test('F16 per-leg input stays opt-in and requires a complete fixed account with exact signed unit values', async () => {
  const { buildTaskInput } = await vite.ssrLoadModule('/src/features/chat/task-input.ts');
  const form = new FormData();
  form.set('symbol', 'test');
  assert.deepEqual(buildTaskInput('wheel', form, false).input, { symbol: 'TEST' });
  form.append('deltaId', 'call-1');
  form.append('deltaValue', '0.25000001');
  form.set('deltaCurrency', 'usd');
  assert.throws(() => buildTaskInput('wheel', form, false), UiInputError);
  form.set('accountId', 'DU1');
  form.set('snapshotId', 'snapshot-wheel-test');
  form.append('deltaId', 'put-1');
  form.append('deltaValue', '-0.32');
  assert.deepEqual(buildTaskInput('wheel', form, false), {
    name: 'assess_position',
    input: {
      symbol: 'TEST',
      accountId: 'DU1',
      snapshotId: 'snapshot-wheel-test',
      deltaScenario: {
        currency: 'USD',
        legs: [
          { instrumentId: 'call-1', unitDelta: '0.25000001' },
          { instrumentId: 'put-1', unitDelta: '-0.32' },
        ],
      },
    },
  });
  for (const mutation of [
    (f) => f.delete('snapshotId'),
    (f) => f.delete('deltaValue'),
    (f) => f.set('deltaCurrency', 'JPY1'),
    (f) => {
      f.append('deltaId', 'call-1');
      f.append('deltaValue', '0');
    },
    (f) => {
      f.append('deltaId', 'new');
      f.append('deltaValue', '0.123456789');
    },
    (f) => {
      f.append('deltaId', 'new');
      f.append('deltaValue', '1.00000001');
    },
    (f) => {
      f.append('deltaId', 'new');
      f.append('deltaValue', '1e-7');
    },
  ]) {
    const bad = new FormData();
    for (const [k, v] of form) bad.append(k, v);
    mutation(bad);
    assert.throws(() => buildTaskInput('wheel', bad, false), UiInputError);
  }
});
test('F16 three languages show fixed and hypothetical exposures with independent provenance and remove the complete detail in privacy mode', async () => {
  const { snapshot, ledger } = wheelFixture();
  for (const [index, value] of [
    [1, '0.49234567'],
    [2, '-0.102'],
  ]) {
    const row = snapshot.data.positions[index];
    row.deltaObservation = {
      instrumentId: row.instrumentId,
      asOf: snapshot.asOf,
      source: 'Delta <private> source',
      value,
      unit: 'PER_UNDERLYING_UNIT',
    };
  }
  const tasks = createTradingTasks({
    now: () => Date.parse(snapshot.asOf),
    createId: () => 'fixed',
    accounts: { snapshot: async () => snapshot },
    ledger: { read: () => ledger },
  });
  const result = await tasks.assess_position(
    {
      symbol: 'TEST',
      accountId: snapshot.accountId,
      snapshotId: snapshot.id,
      deltaScenario: {
        currency: 'USD',
        legs: [
          { instrumentId: 'call-1', unitDelta: '0.75' },
          { instrumentId: 'put-1', unitDelta: '-0.55' },
        ],
      },
    },
    { allowedScopes: ['compute', 'broker', 'ledger'] },
  );
  const value = result.data.accountWheel;
  components.TaskCard = (await vite.ssrLoadModule('/src/shared/task-cards.tsx')).TaskCard;
  components.OrderWheelFacts = (
    await vite.ssrLoadModule('/src/features/inbox/OrderWheelFacts.tsx')
  ).OrderWheelFacts;
  components.WheelDeltaFields = (
    await vite.ssrLoadModule('/src/features/chat/WheelDeltaFields.tsx')
  ).WheelDeltaFields;
  for (const lang of languages) {
    const t = translator(lang);
    for (const [name, props] of [
      ['WheelHoldingsBrief', { value, onResearch: noAction }],
      ['TaskCard', { result }],
    ]) {
      const markup = render(lang, name, props);
      assert.ok(markup.includes(t('固定快照 · 净 Delta')));
      assert.match(markup, /160\.965433/);
      assert.match(markup, /Delta &lt;private&gt; source/);
      assert.match(markup, /52\.5/);
      if (name === 'TaskCard') {
        assert.ok(markup.includes(t('假设情景 · 净 Delta')));
        assert.match(markup, />180</);
      } else
        assert.ok(
          markup.includes(
            t('试算 {symbol} {currency} 净 Delta', { symbol: 'TEST', currency: 'USD' }),
          ),
        );
      const hidden = render(lang, name, { ...props, hidden: true });
      assert.doesNotMatch(
        hidden,
        /160\.965433|0\.49234567|call-1|put-1|52\.5|&lt;private&gt;|DU-WHEEL|snapshot-wheel-test|>180</,
      );
    }
    const fixed = render(lang, 'WheelDeltaFields', {
      context: { kind: 'wheel', currency: 'USD', legs: value.holdings[0].delta.legs },
    });
    assert.equal((fixed.match(/name="deltaId"/g) ?? []).length, 2);
    assert.match(fixed, /call-1/);
    assert.doesNotMatch(fixed, /0\.49234567|netDelta|nominalCost|name="shares"/);
    const order = render(lang, 'OrderWheelFacts', {
      client,
      accountId: snapshot.accountId,
      symbol: 'TEST',
      currency: 'USD',
      view: { status: 'READY', binding: { id: snapshot.id } },
    });
    assert.ok(order.includes(t('允许读取此固定快照和个人账本并计算敞口')));
    assert.doesNotMatch(order, /checked|data-approval|<button|name=|DU-WHEEL/);
  }
});
