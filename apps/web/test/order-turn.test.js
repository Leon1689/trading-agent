import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
let server;
let TaskCard;
let LanguageProvider;
let translator;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ TaskCard } = await server.ssrLoadModule('/src/shared/task-cards.tsx'));
  ({ LanguageProvider, translator } = await server.ssrLoadModule('/src/shared/i18n.tsx'));
});
after(async () => {
  await server?.close();
});
const row = {
  id: 'sample-101',
  revision: 3,
  status: 'ACKNOWLEDGED',
  state: { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 2 },
  mode: 'IBKR_PAPER',
  brokerOrderId: '9001',
  fields: {
    accountId: 'DU1',
    symbol: 'TEST',
    quantity: 3,
    side: 'BUY',
    limitPrice: '12.34',
    conid: 1001,
    currency: 'USD',
  },
  receipt: {
    orderId: '9001',
    status: 'Submitted',
    filledQuantity: '1.00000001',
    remainingQuantity: '1.99999999',
    snapshot: true,
  },
};
const render = (draft, activity = 'STATUS', lang = 'zh', hidden = false) => {
  const result = {
    task: 'draft_order',
    status: 'COMPLETE',
    submitted: false,
    taskId: 'lookup',
    generatedAt: '2026-12-12T01:00:00Z',
    missing: [],
    warnings: [],
    nextActions: [],
    effects: [],
    sources: [],
    data: {
      draft,
      accountId: 'DU1',
      submitted: false,
      requiresHumanConfirmation: true,
      contractCandidates: null,
      ...(activity !== null ? { activity } : {}),
    },
  };
  return renderToStaticMarkup(
    h(LanguageProvider, { language: lang }, h(TaskCard, { result, hidden })),
  );
};
test('a status lookup shows the observed state, account and exact raw quantities without draft or confirmation advice', () => {
  const html = render(row);
  assert.doesNotMatch(html, /草案未提交|待核对订单草案|Human in the loop|未发送订单/);
  for (const label of [
    '已有订单查询',
    '部分成交',
    '1.00000001',
    '1.99999999',
    '9001',
    'DU1',
    'TEST',
    'IBKR_PAPER',
    '本次查询未提交订单',
  ])
    assert.ok(html.includes(label), label);
});
test('no match is labelled separately from the previous receipt and its numbers in all languages', () => {
  for (const lang of ['zh', 'en', 'zh-TW']) {
    const t = translator(lang);
    const html = render(
      { ...row, reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE' },
      'STATUS',
      lang,
    );
    for (const label of [
      '本次未查到订单。无法据此判定失败，请在券商核对，避免重复提交。',
      '上次已知记录',
      '部分成交',
      '本次查询未提交订单',
    ])
      assert.ok(html.includes(t(label)), label);
    assert.ok(html.includes('1.00000001'));
    assert.doesNotMatch(html, /Human in the loop|草案未提交/);
  }
});
test('legacy saved lookups never suggest confirming or repeating an acknowledged order', () => {
  for (const state of [
    'FILLED',
    'ACKNOWLEDGED',
    'UNKNOWN',
    'CANCELLED',
    'REJECTED',
    'CANCEL_PENDING',
    'SUBMITTING',
    'EXPIRED',
  ]) {
    const html = render({ ...row, state: { kind: state } }, null);
    assert.doesNotMatch(html, /草案未提交|待核对订单草案|Human in the loop/);
    assert.ok(html.includes('sample-101'));
  }
  const a = render({ ...row, state: undefined }, null);
  assert.match(a, /券商已接收/);
  assert.doesNotMatch(a, /草案未提交/);
});
test('an empty or hidden task does not disclose previous IDs, fields, receipt, controls or status', () => {
  for (const html of [render(null), render(row, 'STATUS', 'zh', true)]) {
    assert.doesNotMatch(
      html,
      /sample-101|9001|DU1|1\.00000001|1\.99999999|草案未提交|部分成交|Human in the loop/,
    );
  }
});
test('new and legacy unsubmitted previews retain their action boundary and no live controls', () => {
  for (const activity of ['DRAFT', null]) {
    const html = render(
      {
        id: 'preview-1',
        revision: 2,
        fields: row.fields,
        status: 'PREVIEWED',
        state: { kind: 'PREVIEWED' },
      },
      activity,
    );
    assert.match(html, /草案未提交/);
    assert.match(html, /Human in the loop/);
    assert.doesNotMatch(html, /已有订单查询|<button[^>]*>Human in the loop/);
  }
});
test('unknown status and missing receipt fields stay unknown, with no guessed zeros or HTML', () => {
  const draft = {
    ...row,
    id: '<&>',
    status: 'UNRECOGNIZED',
    state: { kind: 'toString' },
    receipt: { status: '<b>test</b>', filledQuantity: null, remainingQuantity: '0' },
  };
  const html = render(draft);
  assert.doesNotMatch(html, /草案未提交|已全部成交|<b>test<\/b>|function toString/);
  assert.match(html, /&lt;&amp;&gt;/);
  assert.match(html, /结果未知/);
  assert.match(html, /<dd>0<\/dd>/);
  assert.match(html, /<dd>未提供<\/dd>/);
});
