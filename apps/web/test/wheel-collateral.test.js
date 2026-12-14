import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { buildWheelEvidence } from '../src/features/inbox/wheel-evidence.ts';
import {
  optionFields,
  setupCollateral,
  instant,
} from '../../../packages/trading/test/wheel-collateral-fixture.js';
import { wheelFixture } from '../../../packages/trading/test/wheel-brief-fixture.js';
import { buildWheelBrief } from '../../../packages/domain/src/wheel-brief.ts';

let vite;
let Panel;
let Summary;
let Provider;
let Holdings;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ WheelCollateralPanel: Panel } = await vite.ssrLoadModule('/src/shared/WheelCollateral.tsx'));
  ({ OrderResourceSummary: Summary } = await vite.ssrLoadModule(
    '/src/features/inbox/OrderResourceSummary.tsx',
  ));
  ({ LanguageProvider: Provider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ WheelHoldingsBrief: Holdings } = await vite.ssrLoadModule(
    '/src/features/positions/WheelHoldingsBrief.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
const show = (language, component, props) =>
  renderToStaticMarkup(h(Provider, { language }, h(component, props)));
test('only an explicitly reviewed exact, single binding is forwarded by the Wheel form', () => {
  const order = { id: 'new', fields: optionFields() };
  const form = new FormData();
  const binding = {
    id: 'synthetic',
    revision: 1,
    mode: 'synthetic',
    asOf: instant,
    digest: '6'.repeat(64),
  };
  for (const [key, value] of Object.entries({
    shares: '240',
    nominalCost: '12000',
    netPremium: '100',
    wheelSnapshotBinding: JSON.stringify(binding),
  }))
    form.set(key, value);
  const build = () => buildWheelEvidence(order, form);
  assert.throws(build);
  form.set('wheelSnapshotReviewed', 'on');
  assert.deepEqual(build().snapshotBinding, binding);
  form.append('wheelSnapshotBinding', JSON.stringify(binding));
  assert.throws(build);
  for (const value of [
    '{}',
    '{',
    'null',
    JSON.stringify({ ...binding, revision: 0 }),
    JSON.stringify({ ...binding, approval: true }),
  ]) {
    form.set('wheelSnapshotBinding', value);
    assert.throws(build);
  }
});
for (const language of ['zh', 'zh-TW', 'en'])
  test('fixed version, privacy, explicit review and frozen coverage in ' + language, async (t) => {
    const fixture = setupCollateral(t);
    for (const right of ['CALL', 'PUT']) {
      const row = await fixture.draft(right);
      const view = fixture.resources(row).collateral;
      const panel = show(language, Panel, { view });
      assert.match(panel, /<input(?=[^>]*required)(?=[^>]*name="wheelSnapshotReviewed")[^>]*>/);
      assert.doesNotMatch(panel, /checked=""|999999|call-client/);
      assert.match(panel, /2027-01-15/);
      const card = fixture.review(row);
      const summary = show(language, Summary, {
        value: card.accountResourceReview,
        coverage: card.wheelCoverage,
      });
      for (const number of right === 'CALL'
        ? ['140', '100']
        : ['4000', '5500', '3000', '100', '0 USD'])
        assert.ok(summary.includes(number), summary);
      assert.ok(summary.includes(instant));
      assert.doesNotMatch(summary, /confirmationToken|challengeId|digest|999999/);
    }
    const view = { status: 'REVIEW_REQUIRED', reason: 'DELIVERABLE' };
    const alert = show(language, Panel, { view });
    assert.match(alert, /role="alert"/);
    assert.doesNotMatch(alert, /<input|<button/);
    const { snapshot, ledger } = wheelFixture();
    const brief = buildWheelBrief(snapshot, ledger);
    brief.holdings[0].collateral = {
      sharesIssue: null,
      cashIssue: null,
      putDemand: '4000',
      grossForPuts: '9601',
      settledAvailable: '6601',
    };
    assert.match(show(language, Holdings, { value: brief, hidden: false }), /9601/);
    assert.doesNotMatch(
      show(language, Holdings, { value: brief, hidden: true }),
      /DU-WHEEL-SYNTHETIC|9601|6601/,
    );
  });
