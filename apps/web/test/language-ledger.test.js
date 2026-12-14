import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { brokerConnections } from '../../../packages/application/src/broker-connections.ts';
let vite;
let LanguageProvider;
let LedgerCorrections;
let LedgerCorrectionReversal;
let BrokerConnections;
let ErrorNotice;
let correctionFromForm;
let correctionCents;
let OpeningCoverageEditor;
let OpeningCoverageNotice;
let LedgerDelivery;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ LedgerCorrections } = await vite.ssrLoadModule(
    '/src/features/positions/LedgerCorrections.tsx',
  ));
  ({ LedgerCorrectionReversal } = await vite.ssrLoadModule(
    '/src/features/positions/LedgerCorrectionReversal.tsx',
  ));
  ({ BrokerConnections } = await vite.ssrLoadModule('/src/app/BrokerConnections.tsx'));
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
  ({ OpeningCoverageEditor } = await vite.ssrLoadModule(
    '/src/features/positions/OpeningCoverageEditor.tsx',
  ));
  ({ OpeningCoverageNotice } = await vite.ssrLoadModule(
    '/src/features/positions/OpeningCoverageNotice.tsx',
  ));
  ({ LedgerDelivery } = await vite.ssrLoadModule('/src/features/positions/LedgerDelivery.tsx'));
  ({ correctionFromForm, correctionCents } = await vite.ssrLoadModule(
    '/src/features/positions/ledger-correction-input.ts',
  ));
});
after(async () => {
  await vite?.close();
});
const render = (language, element) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, element));
const client = {
  get: () => assert.fail('No automatic read'),
  write: () => assert.fail('No automatic write'),
};
test('translated ledger permission and reversal limit remain explicit without automatic data reads or consent', () => {
  for (const [language, header, limit, hidden] of [
    [
      'en',
      'Preview and correct recorded ledger entries for TEST',
      'After any later ledger change',
      'while amounts are hidden',
    ],
    ['zh-TW', '預覽並更正 TEST 已記錄帳本', '之後有任何帳本變更', '金額隱藏期間'],
  ]) {
    const props = { client, symbol: 'TEST', onSaved: async () => assert.fail('No save') };
    const html = render(language, h(LedgerCorrections, { ...props, hidden: false }));
    assert.ok(html.includes(header));
    assert.doesNotMatch(html, /checked=""|<form|nominalCost/);
    const reverse = render(language, h(LedgerCorrectionReversal, props));
    assert.ok(reverse.includes(limit));
    assert.doesNotMatch(reverse, /checked=""|<form|name="reason"/);
    const concealed = render(language, h(LedgerCorrections, { ...props, hidden: true }));
    assert.ok(concealed.includes(hidden));
    assert.doesNotMatch(concealed, /TEST|input|<button/);
  }
});
test('broker catalog localizes configuration limits while retaining original descriptions, identities and dates', () => {
  const items = brokerConnections({ mode: 'live', ibkr: false, moomoo: false, webull: true });
  items[0].region = '原始来源 USD 123.4500 Asia/Shanghai {date}';
  for (const [language, configured, blocked, raw] of [
    ['en', 'Configured · Connection unverified', 'BLOCKED · Not connected', 'original source text'],
    ['zh-TW', '已設定 · 連線未驗證', 'BLOCKED · 未連線', '保留來源原文'],
  ]) {
    const html = render(language, h(BrokerConnections, { items }));
    for (const x of [
      configured,
      blocked,
      raw,
      items[0].region,
      ...items.map((x) => x.reviewedOn),
      ...items.map((x) => x.id),
    ])
      assert.ok(html.includes(x), x);
    assert.doesNotMatch(html, /<form|<input|<button/);
  }
});
test('ledger input errors change language at rendering without translating external errors or changing exact values', () => {
  let error;
  try {
    correctionCents('1e3');
  } catch (e) {
    error = e;
  }
  assert.match(render('en', h(ErrorNotice, { error })), /scientific notation/);
  assert.match(render('zh-TW', h(ErrorNotice, { error })), /科學記號/);
  assert.match(
    render('en', h(ErrorNotice, { error: new Error(error.message) })),
    /请填写整笔USD金额/,
  );
  for (const value of ['', '1,000', '0.001', '-1', '90071992547409.92'])
    assert.throws(() => correctionCents(value));
  assert.equal(correctionCents('-123.45', true), -12345);
  const context = { revision: 2, symbol: 'TEST', trades: [] };
  const form = new FormData();
  for (const [k, v] of Object.entries({
    reason: '原文 {reason}',
    sourceRef: '来源 USD 123.4500',
    shares: '100',
    nominalCost: '5000.01',
    openingNet: '-100.25',
    asOf: '2026-12-11',
    note: '备注保持原文',
  }))
    form.set(k, v);
  const parsed = correctionFromForm(form, context, 'POSITION');
  assert.equal(parsed.reason, '原文 {reason}');
  assert.equal(parsed.sourceRef, '来源 USD 123.4500');
  assert.equal(parsed.correction.nominalCostCents, 500001);
  assert.equal(parsed.correction.openingNetCents, -10025);
  form.set('reason', '');
  try {
    correctionFromForm(form, context, 'POSITION');
    assert.fail('Missing reason');
  } catch (e) {
    assert.match(
      render('en', h(ErrorNotice, { error: e })),
      /missing values cannot be filled automatically/,
    );
  }
});

test('opening coverage locales preserve inclusive dates, raw sources and overlap privacy', () => {
  const coverage = {
    throughDate: '2026-12-06',
    scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
    sourceRef: '原来源 USD 123.4500 {date}',
  };
  const audit = { status: 'RECORDED_OVERLAP', overlappingTradeIds: ['原交易 {trades}'] };
  for (const [language, inclusive, overlap] of [
    ['en', 'inclusive', 'Trades overlap opening coverage'],
    ['zh-TW', '含當日', '發現與期初範圍重疊'],
  ]) {
    const html = render(language, h(OpeningCoverageNotice, { coverage, audit, hidden: false }));
    for (const text of [
      inclusive,
      overlap,
      coverage.throughDate,
      coverage.sourceRef,
      audit.overlappingTradeIds[0],
    ])
      assert.ok(html.includes(text), text);
    const hidden = render(language, h(OpeningCoverageNotice, { coverage, audit, hidden: true }));
    assert.doesNotMatch(hidden, /原来源|原交易/);
    assert.match(hidden, /role="alert"/);
    const editor = render(
      language,
      h(OpeningCoverageEditor, {
        client,
        symbol: 'TEST',
        revision: 2,
        coverage,
        hidden: false,
        onSaved: async () => assert.fail('No save'),
      }),
    );
    assert.ok(editor.includes(coverage.sourceRef));
    assert.ok(editor.includes(inclusive));
    assert.doesNotMatch(editor, /checked=""|name="reviewed"/);
    const concealed = render(
      language,
      h(OpeningCoverageEditor, {
        client,
        symbol: 'TEST',
        revision: 2,
        coverage,
        hidden: true,
        onSaved: async () => {},
      }),
    );
    assert.doesNotMatch(concealed, /TEST|原来源|<input|<form/);
  }
});
test('delivery locales retain whole-contract and lot review boundaries without automatic read or consent', () => {
  const props = {
    client,
    symbol: 'TEST',
    hidden: false,
    ready: true,
    accountId: 'DU1',
    bindingRevision: 1,
    onSaved: async () => assert.fail('No save'),
  };
  for (const [language, all, split] of [
    ['en', 'all contracts', 'Review and split a trade first'],
    ['zh-TW', '全部合約', '須先核對並拆分交易'],
  ]) {
    const html = render(language, h(LedgerDelivery, props));
    for (const text of ['TEST', 'DU1', all, split]) assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /checked=""|<form|name="actualDelivery"/);
    const hidden = render(language, h(LedgerDelivery, { ...props, hidden: true }));
    assert.doesNotMatch(hidden, /DU1|TEST|checkbox/);
    const unbound = render(language, h(LedgerDelivery, { ...props, ready: false }));
    assert.match(unbound, /USD/);
    assert.doesNotMatch(unbound, /checkbox|<form/);
  }
});
