import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import {
  comparisonInput,
  statementInput,
} from '../src/features/positions/account-comparison-input.ts';
import {
  statementFixture,
  comparisonFixture,
} from '../../../packages/trading/test/account-comparison-fixture.js';
import { compareStatements } from '../../../packages/application/src/statement-comparison.ts';
import {
  riskFixture,
  riskStatements,
} from '../../../packages/trading/test/account-risk-fixture.js';
let vite;
let LanguageProvider;
let AccountComparisonView;
let ComparisonFields;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ AccountComparisonView } = await vite.ssrLoadModule(
    '/src/features/positions/AccountComparisonView.tsx',
  ));
  ({ ComparisonFields } = await vite.ssrLoadModule('/src/features/positions/ComparisonFields.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(component, props)));
function formFor() {
  const { values, settings, input } = comparisonFixture();
  const form = new FormData();
  form.set('baseCurrency', 'USD');
  form.set('timeZone', settings.timeZone);
  form.set('comparePrevious', 'on');
  for (const [i, id] of input.accountIds.entries())
    form.set('previous-' + i, settings.previousSnapshots[id]);
  form.set('identities', 'DU2 | remote-9 | GLOBAL-A | Synthetic alias');
  form.set(
    'fx',
    settings.fx
      .map(({ from, rate, asOf, source }) => [from, rate, asOf, source].join(' | '))
      .join('\r\n'),
  );
  return { form, available: Object.values(values), current: input.snapshots, settings };
}
test('two-period form round-trips exact rate strings and checks every earlier snapshot against selected accounts', () => {
  const { form, available, current, settings } = formFor();
  assert.deepEqual(comparisonInput(form, current, available), settings);
  for (const [key, value] of [
    ['previous-1', 'DU2-current'],
    ['previous-1', 'DU1-previous'],
    ['previous-0', ''],
    ['identities', 'DU2|remote-9|GLOBAL-A'],
    ['identities', 'DU3|remote-9|GLOBAL-A|unknown'],
    ['fx', 'EUR|0|2026-03-08T20:00:00Z|invalid'],
    ['timeZone', 'unknown'],
  ]) {
    const next = formFor().form;
    next.set(key, value);
    assert.throws(() => comparisonInput(next, current, available));
  }
  form.delete('comparePrevious');
  assert.equal(comparisonInput(form, current, available).previousSnapshots, undefined);
});
test('statement text requires exact JSON, unique keys and same account sets without substituting sample holdings', () => {
  const { material } = statementFixture();
  const raw = JSON.stringify(material);
  assert.deepEqual(statementInput(raw), material);
  for (const input of [
    '',
    raw.replace('"cash":"10"', '"cash":"1","cash":"10"'),
    raw.replace('"cash":"10"', '"cash":10'),
    raw.replace('"DU1-previous"', '"DU1-current"'),
    raw.replace('DU1', 'OTHER'),
  ])
    assert.throws(() => statementInput(input));
});
test('amounts, signed cash, FX and provenance render in three languages while private and corrupt reports reveal no rows', () => {
  const fixture = statementFixture();
  const value = compareStatements(fixture, Date.parse('2026-03-10T00:00:00Z'));
  const { available, current } = formFor();
  for (const [language, heading, change, label] of [
    ['zh', '跨账户资产对照', '日变化', '统一资产与基准币种'],
    ['zh-TW', '跨帳戶資產對照', '日變化', '統一資產與基準幣別'],
    ['en', 'Cross-account comparison', 'Daily change', 'Asset identities and base currency'],
  ]) {
    const html = render(language, AccountComparisonView, { value, hidden: false });
    for (const item of [
      heading,
      change,
      '381.6',
      '-2.9',
      '31.1',
      '1 EUR = 1.2 USD',
      'DU2',
      'remote-9',
      'GLOBAL-A',
      '2026-03-07T21:00:00Z',
    ])
      assert.ok(html.includes(item), item);
    assert.doesNotMatch(html, /Human in the loop|<button/);
    const form = render(language, ComparisonFields, { selections: current, snapshots: available });
    assert.ok(form.includes(label));
    assert.doesNotMatch(form, /checked=""|value="USD"/);
    assert.doesNotMatch(
      render(language, AccountComparisonView, { value, hidden: true }),
      /DU2|381\.6|31\.1|GLOBAL-A|Synthetic|Test rates/,
    );
  }
  value.change.amounts.assets = '99999';
  assert.doesNotMatch(
    render('en', AccountComparisonView, { value, hidden: false }),
    /DU2|381\.6|99999|GLOBAL-A/,
  );
});
test('statement gaps explain unknown totals and never infer a daily return from a partial account set', () => {
  const fixture = statementFixture();
  fixture.material.settings.fx.shift();
  const value = compareStatements(fixture, Date.parse('2026-03-10T00:00:00Z'));
  const html = render('en', AccountComparisonView, { value, hidden: false });
  assert.match(html, /Missing direct FX rate/);
  assert.match(html, /Total unavailable/);
  assert.match(html, /remote-9/);
  assert.doesNotMatch(html, /381\.6|31\.1|Daily change/);
});

function riskForm() {
  const { form, available, current } = formFor();
  const { settings } = riskFixture();
  form.set('includeRisk', 'on');
  form.set('maxGrossWeight', '0.7');
  form.set('shockFraction', '-0.1');
  form.set(
    'identities',
    settings.identities
      .map((item) => [item.accountId, item.instrumentId, item.assetId, item.source].join(' | '))
      .join('\n'),
  );
  form.set(
    'fundComponents',
    'ETF-X | GLOBAL-A | ALPHA | 0.6 | 2026-03-08T20:00:00Z | Synthetic fund disclosure\nETF-X | GLOBAL-B | BRAVO | 0.4 | 2026-03-08T20:00:00Z | Synthetic fund disclosure',
  );
  form.set(
    'optionObservations',
    'CALL-A | GLOBAL-A | BETA | EUR | 110 | SNAPSHOT | 2026-03-08T20:00:00Z | Synthetic underlying price',
  );
  form.set('targetWeights', 'GLOBAL-A | 0.6\nGLOBAL-B | 0.4');
  return { form, available, current, settings };
}
test('fixed risk form preserves signed decimal inputs, optional targets and one-account selection without harvesting unselected records', () => {
  const { form, current, available, settings } = riskForm();
  assert.deepEqual(comparisonInput(form, current, available).risk, settings.risk);
  form.delete('targetWeights');
  assert.equal(comparisonInput(form, current, available).risk.targets, undefined);
  form.delete('includeRisk');
  assert.equal(comparisonInput(form, current, available).risk, undefined);
  form.delete('comparePrevious');
  form.delete('identities');
  form.delete('fx');
  assert.deepEqual(comparisonInput(form, { DU1: current.DU1 }, available).identities, []);
  for (const [key, value] of [
    ['targetWeights', 'A|0.51\nB|0.5'],
    ['targetWeights', 'A|0.5\nA|0.5'],
    ['fundComponents', 'F|A|X|1'],
    ['fundComponents', 'F|A|X|0.5|2026-03-08T20:00:00Z|s\nF|B|Y|0.5|2026-03-08T20:00:00Z|other'],
    ['optionObservations', 'A|B|TEST|USD|5|not-a-value|2026-03-08T20:00:00Z|s'],
    ['shockFraction', 'Infinity'],
    ['maxGrossWeight', '0'],
  ]) {
    const bad = riskForm();
    bad.form.set(key, value);
    assert.throws(() => comparisonInput(bad.form, bad.current, bad.available));
  }
});
test('risk research in three languages identifies overlap and offset, exposes the delta equation and withholds actions for stale material', () => {
  const request = riskStatements();
  const at = Date.parse('2026-03-09T00:00:00Z');
  const value = compareStatements(request, at);
  for (const [language, heading, warning] of [
    ['zh', '本期底层风险研究', '手填 Delta 情景'],
    ['en', 'Current underlying risk', 'Manual Delta scenario'],
    ['zh-TW', '本期底層風險研究', '手填 Delta 情境'],
  ]) {
    const html = render(language, AccountComparisonView, { value, hidden: false });
    for (const marker of [
      heading,
      warning,
      '-211.2',
      '-36.4',
      '628',
      '364',
      '-1 × 50 × 0.02 × 110 EUR × 1.2 = -132 USD',
      '376.8',
    ])
      assert.ok(html.includes(marker), marker);
    assert.doesNotMatch(html, /Human in the loop|type="submit"/);
    const hidden = render(language, AccountComparisonView, { value, hidden: true });
    assert.doesNotMatch(hidden, /628|211\.2|DU1|FUND|BETA|Synthetic/);
  }
  request.material.settings.risk.funds[0].asOf = '2026-03-01T20:00:00Z';
  const stale = render('en', AccountComparisonView, {
    value: compareStatements(request, at),
    hidden: false,
  });
  assert.match(stale, /ETF and position timestamps differ/);
  assert.doesNotMatch(stale, /211\.2|Target gross exposure|628/);
});
