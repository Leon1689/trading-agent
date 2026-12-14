import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let LanguageProvider;
let Summary;
let CashResult;
let CashForm;
let RollError;
let RequestFailure;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ WheelRollSummary: Summary } = await vite.ssrLoadModule('/src/features/inbox/WheelRolls.tsx'));
  ({ WheelRollCashResult: CashResult, WheelRollCash: CashForm } = await vite.ssrLoadModule(
    '/src/features/inbox/WheelRollCash.tsx',
  ));
  ({ WheelRollErrorNotice: RollError } = await vite.ssrLoadModule(
    '/src/features/inbox/WheelRollErrorNotice.tsx',
  ));
  ({ RequestFailure } = await vite.ssrLoadModule('/src/shared/api.ts'));
});
after(async () => {
  await vite?.close();
});
const render = (language, component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(component, props)));
const leg = {
  id: 'order {at}',
  revision: 2,
  fields: { expiration: '2027-01-15', strike: '100.0000', quantity: 2, multiplier: 100 },
  state: 'CANCEL_PENDING',
  brokerStatus: 'Submitted',
  filledQuantity: 1,
  remainingQuantity: 1,
  completeSnapshot: true,
  terminal: false,
};
const view = {
  record: { id: 'roll', revision: 1, symbol: 'SYN', reviewedAt: '2026-12-11T00:00:00+08:00' },
  current: {
    close: leg,
    open: { ...leg, filledQuantity: null, completeSnapshot: false },
    ledgerRevision: 1,
  },
  observationHash: 'a'.repeat(64),
  needsRecheck: true,
  identityValid: true,
  changes: ['LEDGER'],
  progress: 'UNRESOLVED',
  estimate: {
    closeDebitCents: '900719925474099301',
    openCreditCents: '50000',
    feesCents: '250',
    netCreditCents: '-900719925474049551',
  },
};
test('roll locales preserve exact amounts, contract units, independent execution and unselected consent', () => {
  for (const language of ['en', 'zh-TW']) {
    const summary = render(language, Summary, { view, onRecheck: () => {} });
    for (const raw of [
      '9007199254740993.01 USD',
      '-9007199254740495.51 USD',
      '2027-01-15',
      '100.0000',
      'order {at}',
      '2026-12-11T00:00:00+08:00',
    ])
      assert(summary.includes(raw), raw);
    const form = render(language, CashForm, { client: {}, view });
    assert.match(form, /disabled=""/);
    assert.doesNotMatch(form, /checked=""/);
    assert.match(form, /USD/);
  }
  assert.match(render('en', Summary, { view }), /simultaneous fills are not guaranteed/);
  assert.match(render('zh-TW', Summary, { view }), /亞分金額維持未知/);
  assert.match(render('en', CashForm, { client: {}, view }), /not a per-share or cumulative fee/);
});
test('cash locale rendering preserves raw source, timezone and unknown costs without translating payload values', () => {
  const cashLeg = {
    status: 'UNRESOLVED',
    matchedQuantity: 1,
    observedQuantity: 2,
    grossCents: null,
    feesCents: null,
    netCashCents: null,
    issues: ['FILLED_QUANTITY_MISMATCH', 'NO_CONFIRMED_EXECUTION_COSTS'],
    rows: [
      {
        executionId: '原始 E1 {net}',
        rowIndexes: [0, 2],
        quantity: '1',
        price: '123.4500',
        asOf: '2026-12-11T01:00:00+08:00',
        feesCents: '65',
        netCashCents: '12344935',
        sourceNetAmount: '999.0000',
      },
    ],
  };
  const report = {
    observedFeesCents: null,
    observedNetCashCents: null,
    snapshot: {
      id: 'raw-snapshot',
      revision: 1,
      hash: 'b'.repeat(64),
      source: '原始source {net}',
      mode: 'synthetic',
      inputAuthority: 'SYNTHETIC_FIXTURE',
      asOf: null,
      receivedAt: '2026-12-11T02:00:00+08:00',
    },
    close: cashLeg,
    open: cashLeg,
  };
  const before = structuredClone(report);
  for (const language of ['en', 'zh-TW']) {
    const html = render(language, CashResult, { report });
    for (const raw of [
      '原始 E1 {net}',
      '原始source {net}',
      '123.4500',
      '999.0000',
      'SYNTHETIC_FIXTURE',
      '2026-12-11T01:00:00+08:00',
    ])
      assert(html.includes(raw));
    assert.match(html, /tabindex="0"/);
  }
  assert.match(render('en', CashResult, { report }), /fees were not assumed to be zero/);
  assert.match(render('zh-TW', CashResult, { report }), /未證明最終費用/);
  assert.deepEqual(report, before);
});
test('only typed known route errors gain localized explanations while original text and trace remain intact', () => {
  const error = new RequestFailure(
    'ROLL_SNAPSHOT_MISMATCH',
    'ORIGINAL {net} <source>',
    'trace-001',
  );
  for (const language of ['en', 'zh-TW']) {
    const html = render(language, RollError, { error });
    assert.match(html, /ROLL_SNAPSHOT_MISMATCH/);
    assert.match(html, /trace-001/);
    assert.match(html, /ORIGINAL \{net\} &lt;source&gt;/);
    assert.match(html, /<details>/);
  }
  assert.match(render('en', RollError, { error }), /identity, account or version does not match/);
  assert.match(render('zh-TW', RollError, { error }), /身分、帳戶或版本不符/);
  const ordinary = new Error('ROLL_SNAPSHOT_MISMATCH original');
  assert.doesNotMatch(render('en', RollError, { error: ordinary }), /identity, account/);
  const unknown = new RequestFailure('CUSTOM_SOURCE', 'original source', 'trace-2');
  assert.match(render('en', RollError, { error: unknown }), /original source/);
  assert.doesNotMatch(render('en', RollError, { error: unknown }), /<details>/);
});
