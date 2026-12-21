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
      [
        oco,
        [
          t('OCO 触发即互斥'),
          t('最新价'),
          '≤ 90',
          t('买价') + ' ≥ 89.00',
          '≥ 110',
          t('买价') + ' ≥ 111.00',
        ],
      ],
      [
        { ...oco, leg: { ...oco.leg, side: 'BUY' }, stop: oco.profit, profit: oco.stop },
        ['≥ 110', '≤ 90', t('卖价') + ' ≤ 111.00', t('卖价') + ' ≤ 89.00'],
      ],
      [{ kind: 'STOP_LIMIT', leg: oco.leg, stop: oco.stop }, [t('最新价'), t('买价') + ' ≥ 89.00']],
      [
        { kind: 'TAKE_PROFIT_LIMIT', leg: oco.leg, profit: oco.profit },
        [t('最新价'), t('买价') + ' ≥ 111.00'],
      ],
      [
        cross,
        [t('参考股票最新价'), 'INDEX', '12 ≥ 15.00', t('触发后限价'), t('买价') + ' ≥ 98.00'],
      ],
      [
        combo,
        [
          '2 × 3 = 6',
          '2 × 2 = 4',
          '99.95 × 100',
          t('最多净付'),
          '101.00 USD × 2',
          t('买价'),
          t('卖价'),
        ],
      ],
      [{ ...combo, netSide: 'MIN_CREDIT' }, [t('最少净收'), '101.00 USD × 2']],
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
        t('含起始时刻，不含截止时刻。总费用只扣一次。'),
        ...(rule.kind === 'OCO' ? [t('任一分支触发即停止另一分支，限价未满足也会停止。')] : []),
        ...(rule.kind === 'COMBO' ? [t('每组净额限制 / USD（不含费）')] : []),
        ...details,
      ])
        assert.ok(html.includes(text), text);
      assert.doesNotMatch(html, /Human in the loop|<button/);
    }
  }
});

test('desktop rule evidence shows separate timestamps, shared underlying, permission limits and localized rejection reasons', async () => {
  const { StudyRuleEvidence } = await server.ssrLoadModule('/src/features/chat/StudyRuleRead.tsx');
  const { ErrorNotice } = await server.ssrLoadModule('/src/shared/ui.tsx');
  const { UiInputError } = await server.ssrLoadModule('/src/shared/input-error.ts');
  const rows = combo.legs.map((leg, index) => ({
    symbol: leg.symbol,
    underlyingConid: '10',
    listing: 'NASDAQ',
    checkedAt: new Date(Date.UTC(2026, 11, 12, 0, 0, 0, index)).toISOString(),
    observation: {
      conid: String(leg.conid),
      side: leg.side,
      asset: leg.assetClass,
      types: ['limit'],
      timeInForce: ['GTC'],
    },
  }));
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    const renderEvidence = (rule, records) =>
      renderToStaticMarkup(
        h(
          LanguageProvider,
          { language },
          h(StudyRuleEvidence, { spec: study(rule).spec, rows: records }),
        ),
      );
    const html = renderEvidence(combo, rows);
    const separate = t('规则分次查询，不能当作同一时点的行情快照。');
    for (const text of [
      separate,
      t('底层股票') + ' · TEST · 10 · NASDAQ',
      rows[0].checkedAt,
      rows[1].checkedAt,
      t('未见计划有效期') + ' DAY',
      t('单腿记录不证明条件触发、OCO 或组合兼容。未拆单，未授权交易。'),
    ])
      assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /Human in the loop|<button|DU1/);
    assert.equal(renderEvidence(oco, [rows[0]]).includes(separate), false);
    const reference = { symbol: 'INDEX', conid: '12', checkedAt: rows[1].checkedAt };
    assert.ok(renderEvidence(cross, [{ ...rows[0], reference }]).includes(separate));
    for (const key of [
      '核对时间顺序未核实，请重新查询整组规则。',
      '底层股票的代码、合约编号或上市地不一致，身份未核实。',
      '返回清单未列出计划到期月，合约未核实。',
      '对应的看涨或看跌清单未列出计划行权价，合约未核实。',
    ]) {
      const issue = renderToStaticMarkup(
        h(LanguageProvider, { language }, h(ErrorNotice, { error: new UiInputError(key) })),
      );
      assert.ok(issue.includes(t(key)), t(key));
    }
  }
});
