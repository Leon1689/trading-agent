import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { taskNotice } from '../src/shared/task-notices.ts';
import { combo, cross, oco, study } from '../../../packages/trading/test/order-study-fixture.js';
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
test('only known draft validation notices are localized in the task result', () => {
  const reasons = [
    '查单或指定版本时必须提供原草案ID。',
    '草案或预览与本次订单条件不一致，请在收件箱核对原记录。',
    '请核对模拟账户、合约和订单价格。',
    '股票草案不能同时包含期权参数。',
  ];
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    for (const reason of reasons) {
      assert.equal(taskNotice(reason, t), t(reason));
      if (language !== 'zh') assert.notEqual(taskNotice(reason, t), reason);
    }
    assert.equal(taskNotice('RAW_RECORD_01', t), 'RAW_RECORD_01');
  }
});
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
test('an option draft discloses all frozen contract terms and expiry, without adding approval controls', () => {
  const preview = {
    id: 'preview-2',
    revision: 2,
    fields: {
      ...row.fields,
      assetClass: 'OPTION',
      expiration: '2027-01-15',
      right: 'PUT',
      strike: '123.4500',
      multiplier: 50,
      positionEffect: 'CLOSE',
      type: 'LIMIT',
      session: 'REGULAR',
      timeInForce: 'GTC',
    },
    status: 'PREVIEWED',
    expiresAt: '2026-12-14T14:34:12.000Z',
  };
  for (const language of ['zh', 'zh-TW', 'en']) {
    const html = render(preview, 'DRAFT', language);
    for (const key of ['开平仓', '时段', '有效期', '行权价', '每张乘数', '预览到期'])
      assert.ok(html.includes(translator(language)(key)), key);
    for (const text of [
      '2027-01-15',
      'PUT',
      '123.4500',
      '>50<',
      'CLOSE',
      'GTC',
      'REGULAR',
      preview.expiresAt,
    ])
      assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /<button[^>]*>Human in the loop/);
    assert.doesNotMatch(render(preview, 'DRAFT', language, true), /2027-01-15|123\.4500|14:34:12/);
  }
});
test('local conditional previews and saved terms share the full trigger, timing and leg disclosures', async () => {
  const { StudyTerms } = await server.ssrLoadModule('/src/features/chat/OrderStudySummary.tsx');
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    for (const [rule, details] of [
      [oco, [t('OCO 触发即互斥'), '≤ 90', '89.00', '≥ 110', '111.00']],
      [
        { ...oco, leg: { ...oco.leg, side: 'BUY' }, stop: oco.profit, profit: oco.stop },
        ['≥ 110', '≤ 90'],
      ],
      [cross, ['INDEX', '12 ≥ 15.00', t('触发后限价'), '98.00']],
      [combo, ['2 × 3 = 6', '2 × 2 = 4', '99.95 × 100', t('最多净付'), '101.00 USD × 2']],
    ]) {
      const spec = study(rule).spec;
      const html = renderToStaticMarkup(h(LanguageProvider, { language }, h(StudyTerms, { spec })));
      for (const text of [
        spec.accountId,
        spec.startsAt,
        spec.expiresAt,
        '300',
        'REGULAR',
        'DAY',
        '1.25 USD',
        ...details,
      ])
        assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /Human in the loop|<button/);
    }
  }
});
