import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let OrderCard;
let ApprovalScope;
let translator;
let OrderObservationErrorNotice;
let RequestFailure;
let OrderFieldDiff;
let OrderResourceSummary;
let ExecutionBudgetSummary;
let ErrorNotice;
let Metric;
let UiInputError;
let parseOrderEdit;
let buildOrderResourceLinks;
let wheelTimingInput;
let executionBudgetInput;
let buildWheelEvidence;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ RequestFailure } = await vite.ssrLoadModule('/src/shared/api.ts'));
  ({ OrderObservationErrorNotice } = await vite.ssrLoadModule(
    '/src/features/inbox/OrderObservationErrorNotice.tsx',
  ));
  ({ OrderCard, ApprovalScope } = await vite.ssrLoadModule('/src/features/inbox/OrderCard.tsx'));
  ({ OrderFieldDiff } = await vite.ssrLoadModule('/src/features/inbox/OrderFieldDiff.tsx'));
  ({ OrderResourceSummary } = await vite.ssrLoadModule(
    '/src/features/inbox/OrderResourceSummary.tsx',
  ));
  ({ ExecutionBudgetSummary } = await vite.ssrLoadModule(
    '/src/features/inbox/ExecutionBudgets.tsx',
  ));
  ({ ErrorNotice, Metric } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  ({ parseOrderEdit } = await vite.ssrLoadModule('/src/features/inbox/order-edit.ts'));
  ({ buildOrderResourceLinks, buildWheelEvidence } = await vite.ssrLoadModule(
    '/src/features/inbox/wheel-evidence.ts',
  ));
  ({ wheelTimingInput } = await vite.ssrLoadModule('/src/shared/wheel-timing-input.ts'));
  ({ executionBudgetInput } = await vite.ssrLoadModule(
    '/src/features/inbox/execution-budget-input.ts',
  ));
});
after(async () => {
  await vite?.close();
});
const render = (language, children) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, children));
const client = {
  get: () => assert.fail('automatic read'),
  write: () => assert.fail('automatic write'),
};
const fields = {
  accountId: 'DU1',
  symbol: 'TEST',
  assetClass: 'OPTION',
  side: 'SELL',
  positionEffect: 'OPEN',
  quantity: 1,
  type: 'LIMIT',
  limitPrice: '1.2300',
  currency: 'USD',
  timeInForce: 'DAY',
  session: 'REGULAR',
  conid: 1001,
  expiration: '2027-01-15',
  right: 'CALL',
  strike: '110.0000',
  multiplier: 100,
};
const order = {
  id: 'synthetic-order',
  revision: 4,
  status: 'PREVIEWED',
  state: { kind: 'PREVIEWED' },
  fields,
  missing: [],
  preview: { receivedAt: '2026-12-10T03:04:05.000Z' },
};
function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

test('the final approval scope specifies the exact price boundary, validity and single action in all locales', () => {
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    for (const action of ['SUBMIT', 'REPLY', 'DECLINE', 'CANCEL']) {
      const positive = action === 'SUBMIT' || action === 'REPLY';
      const challenge = {
        action,
        order: {
          ...order,
          fields: { ...fields, side: action === 'REPLY' ? 'BUY' : 'SELL' },
          brokerOrderId: '70901',
        },
        triggerScope: { canRestUntilExpiry: positive },
      };
      const html = render(language, h(ApprovalScope, { challenge }));
      for (const value of [t('本次授权范围'), 'IBKR PAPER', 'DU1', 'TEST', '1001'])
        assert.ok(html.includes(value), value);
      if (positive) {
        for (const value of [
          'DAY',
          'REGULAR',
          action === 'REPLY' ? '≤ 1.2300 USD' : '≥ 1.2300 USD',
          t('仅限当前单腿限价单和本次操作。未授权后续条件触发、OCO、多腿或自动追加订单。'),
          t('倒计时仅限本次确认。每条新警告都要另行核对。'),
        ])
          assert.ok(html.includes(value), value);
      } else {
        assert.ok(html.includes(t('本次操作不新增订单。已有订单在券商确认终止前仍可能成交。')));
        assert.doesNotMatch(html, /[≤≥] 1\.2300 USD/);
        if (action === 'CANCEL') assert.ok(html.includes('70901'));
      }
      if (action === 'REPLY' || action === 'DECLINE')
        assert.ok(html.includes(t('仅答复当前这条券商警告。')));
      assert.doesNotMatch(html, /<button|<input/);
    }
  }
});

test('an expired paper preview disables only new exposure and leaves human rejection and cancellation available', () => {
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    for (const status of ['PREVIEWED', 'AWAITING_BROKER_REPLY', 'ACKNOWLEDGED']) {
      const html = render(
        language,
        h(OrderCard, {
          order: {
            ...order,
            status,
            state: { kind: status },
            ...(status === 'ACKNOWLEDGED'
              ? { receipt: { status: 'Submitted', remainingQuantity: 1 } }
              : {}),
            expiresAt: '2000-01-01T00:00:00Z',
          },
          client,
          onChange: () => undefined,
        }),
      );
      const buttons = [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)];
      function disabled(label) {
        const button = buttons.find(([, , text]) => text === t(label));
        assert.ok(button, label);
        return button[1].includes('disabled');
      }
      if (status === 'PREVIEWED') {
        assert.equal(disabled('核对并生成冻结确认卡'), true);
        assert.equal(disabled('刷新券商预览'), false);
      } else if (status === 'AWAITING_BROKER_REPLY') {
        assert.equal(disabled('核对本次券商警告'), true);
        assert.equal(disabled('准备拒绝警告'), false);
      } else assert.equal(disabled('准备撤单确认'), false);
    }
  }
});

test('order review locales preserve raw financial fields, explicit unknowns and unselected evidence consent', () => {
  for (const [language, header, freshness] of [
    ['en', 'Separate human confirmation', 'Blank means unknown'],
    ['zh-TW', '獨立人工確認', '留空表示未知'],
  ]) {
    const html = render(
      language,
      h(OrderCard, { order, client, onChange: async () => assert.fail('automatic change') }),
    );
    for (const text of [
      header,
      freshness,
      fields.limitPrice,
      fields.strike,
      'DU1',
      '2027-01-15',
      'CALL',
      'USD',
      '2026-12-10T03:04:05.000Z',
    ])
      assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /checked=""|undefined|NaN/);
    assert.match(html, /<input(?=[^>]*name="nominalCost")(?=[^>]*required="")[^>]*>/);
    assert.ok(html.includes('name="wheelAsOf"'));
    assert.ok(!html.includes('Human in the loop · Submit paper order'));
    const put = render(
      language,
      h(OrderCard, {
        order: { ...order, fields: { ...fields, right: 'PUT' } },
        client,
        onChange: async () => {},
      }),
    );
    for (const basis of ['UNKNOWN', 'GROSS_SETTLED', 'AVAILABLE'])
      assert.ok(put.includes(`value="${basis}"`));
    assert.doesNotMatch(put, /checked=""/);
    if (language === 'en') {
      assert.match(put, /unsettled funds and expected premiums/);
      assert.match(put, /uncovered portion.*still requires coverage/);
    }
  }
});
test('field differences localize clear and invalidation semantics without translating original values', () => {
  const before = { ...fields, limitPrice: '123.4500' };
  const after = {
    ...before,
    limitPrice: '124.0000',
    conid: undefined,
    multiplier: undefined,
    side: 'BUY',
  };
  for (const [language, clear] of [
    ['en', 'Cleared; review again'],
    ['zh-TW', '已清除，需重新核對'],
  ]) {
    const html = render(language, h(OrderFieldDiff, { before, after }));
    for (const text of [clear, '123.4500', '124.0000', 'SELL', 'BUY', '1001'])
      assert.ok(html.includes(text));
  }
  assert.match(
    render('en', h(OrderFieldDiff, { before, after: before })),
    /invalidates the previous preview and approval/,
  );
});
test('localized resource and cash budget reviews preserve account identity, units and broker-verification limits', () => {
  const resources = {
    accountId: 'DU1',
    checkedAt: '2026-12-10T03:04:05.000Z',
    otherSubmittedOrders: 3,
    version: 'a'.repeat(64),
    scope: 'LOCAL_ORDER_RECORDS',
  };
  const budget = {
    policyRevision: 7,
    accountId: 'DU1',
    decision: 'ALLOW',
    reasons: ['RAW_原因 {count}'],
    usedCashMinor: '1',
    nextCashMinor: '1234500',
    cashLimitMinor: '2500000',
    usedShares: [],
    nextShares: [{ symbol: 'TEST', quantity: '100', limit: null }],
    ordersInWindow: 2,
    maxOrdersPerWindow: 3,
    windowMs: 60000,
    commitment: { currency: 'USD', cashMinor: '1234499', feeReserveMinor: '100', shares: [] },
  };
  const resourceHtml = render('en', h(OrderResourceSummary, { value: resources }));
  for (const text of [
    'DU1',
    resources.checkedAt,
    '3 other submitted order records',
    'does not verify broker balances',
  ])
    assert.ok(resourceHtml.includes(text), text);
  const html = render('en', h(ExecutionBudgetSummary, { value: budget }));
  for (const text of [
    'Version 7',
    '12345.00 / 25000.00 USD',
    '2 / 3 orders',
    'RAW_原因 {count}',
    'not the broker',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html + resourceHtml, /<button|NaN|undefined/);
});
test('only typed local input failures translate at render time; original server or source errors stay exact', () => {
  const errors = [];
  for (const run of [
    () => parseOrderEdit(form({ quantity: '-1' })),
    () => buildOrderResourceLinks(form({ wheelLocalOrder: '{bad' })),
    () =>
      buildOrderResourceLinks(
        form({ wheelLocalOrder: JSON.stringify({ orderId: 'a', orderRevision: 1 }) }),
      ),
    () => wheelTimingInput(form({ wheelAsOf: '2026-12-10T03:04:05' })),
    () =>
      executionBudgetInput(
        form({ cash: '1', fee: '0', minutes: '1', frequency: '1', status: 'ACTIVE' }),
        'DU1',
        0,
      ),
    () => buildWheelEvidence(order, form({})),
  ]) {
    assert.throws(run, (error) => {
      assert.ok(error instanceof UiInputError);
      errors.push(error);
      return true;
    });
  }
  for (const error of errors) {
    assert.match(render('en', h(ErrorNotice, { error })), /role="alert"/);
    assert.ok(!render('en', h(ErrorNotice, { error })).includes(error.message));
    assert.ok(!render('zh-TW', h(ErrorNotice, { error })).includes(error.message));
  }
  const key = '请填写有效的 {field}，未知值不能填为0。';
  const values = { field: 'RAW_原文 {field} USD 123.4500' };
  const local = new UiInputError(key, values);
  values.field = 'mutated';
  assert.ok(
    render('en', h(ErrorNotice, { error: local })).includes('RAW_原文 {field} USD 123.4500'),
  );
  const original = new Error(key);
  assert.ok(render('en', h(ErrorNotice, { error: original })).includes(key));
});
test('metric missing and boolean labels translate while identical raw strings and precision stay unchanged', () => {
  const html = render('en', [
    h(Metric, { key: 1, label: 'missing', value: undefined }),
    h(Metric, { key: 2, label: 'raw', value: '未提供' }),
    h(Metric, { key: 3, label: 'true', value: true }),
    h(Metric, { key: 4, label: 'false', value: false }),
    h(Metric, { key: 5, label: 'money', value: '123.4500' }),
  ]);
  for (const text of ['Not provided', '未提供', '>Confirmed<', 'Not confirmed', '123.4500'])
    assert.ok(html.includes(text));
});

test('unknown receipt state explains quantity reconciliation in all languages and never enables submission or cancellation', () => {
  const input = {
    ...order,
    status: 'ACKNOWLEDGED',
    state: { kind: 'UNKNOWN', action: null },
    receipt: { status: 'Cancelled', snapshot: true, filledQuantity: '0', remainingQuantity: '2' },
  };
  const before = structuredClone(input);
  for (const [language, text] of [
    ['zh', '最新回执尚不能确认订单状态'],
    ['en', 'The latest receipt cannot establish the order state'],
    ['zh-TW', '最新回執尚不能確認訂單狀態'],
  ]) {
    const html = render(
      language,
      h(OrderCard, { order: input, client, onChange: async () => assert.fail('automatic change') }),
    );
    assert(html.includes(text));
    assert(html.includes('Cancelled'));
    assert(html.includes('1.2300'));
    assert(!html.includes('Human in the loop'));
    assert(!/<button[^>]*>[^<]*(?:Request cancellation|请求撤单|請求撤單)/.test(html));
  }
  assert.deepEqual(input, before);
});

test('known receipt failures explain retained facts in three languages while preserving raw error and trace', () => {
  for (const code of [
    'ORDER_RECEIPT_IDENTITY',
    'ORDER_FILL_REGRESSION',
    'ORDER_OBSERVATION_INVALID',
  ]) {
    const error = new RequestFailure(code, 'raw 服务端说明 100.0000', 'synthetic-trace-217');
    for (const [language, text] of [
      ['zh', '原'],
      ['en', 'The original'],
      ['zh-TW', '原'],
    ]) {
      const html = render(language, h(OrderObservationErrorNotice, { error }));
      assert(html.includes(text));
      assert(html.includes(code));
      assert(html.includes('raw 服务端说明 100.0000'));
      assert(html.includes('synthetic-trace-217'));
      assert(html.includes('<details>'));
      assert(!html.includes('<button'));
    }
  }
  const unrelated = new RequestFailure('EXTERNAL_UNKNOWN', 'unknown 原始 1.2300');
  const html = render('en', h(OrderObservationErrorNotice, { error: unrelated }));
  assert(html.includes(unrelated.message));
  assert(!html.includes('The original order was retained'));
  const forged = Object.assign(new Error('ORDER_FILL_REGRESSION'), {
    code: 'ORDER_FILL_REGRESSION',
  });
  assert(
    !render('en', h(OrderObservationErrorNotice, { error: forged })).includes('The original fills'),
  );
});

test('an unmatched inbox lookup separates previous receipt from the latest missing record across languages', () => {
  const original = {
    ...order,
    brokerOrderId: 'synthetic-901',
    status: 'ACKNOWLEDGED',
    state: { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 2 },
    receipt: { status: 'Submitted', filledQuantity: '1', remainingQuantity: '2', snapshot: true },
  };
  for (const [lang, label] of [
    ['zh', '本次未查到订单'],
    ['en', 'No order was found in this lookup'],
    ['zh-TW', '本次未查到訂單'],
  ]) {
    const show = (row) =>
      render(
        lang,
        h(OrderCard, {
          order: row,
          client,
          onChange: async () => assert.fail('no automatic writes'),
        }),
      );
    const current = show(original);
    assert.ok(!current.includes(label));
    const html = show({ ...original, reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE' });
    assert.ok(html.includes(label));
    assert.ok(html.includes('synthetic-901'));
    assert.match(html, />1001</);
    assert.doesNotMatch(html, />1,001</);
    assert.ok(html.indexOf(label) < html.indexOf('Submitted'));
    assert.ok(html.includes('Submitted'));
  }
});

test('PAPER preview displays escaped broker warnings and distinguishes the quote time from receipt time', () => {
  for (const [language, header, received] of [
    ['zh', 'IBKR 预览提示', '预览接收时间'],
    ['en', 'IBKR preview notice', 'Preview received'],
    ['zh-TW', 'IBKR 預覽提示', '預覽接收時間'],
  ]) {
    const renderPreview = (quote, warn) =>
      render(
        language,
        h(OrderCard, {
          client,
          onChange: async () => assert.fail('automatic change'),
          order: {
            ...order,
            fields: { ...fields, accountId: 'DUT000001' },
            preview: {
              receivedAt: order.preview.receivedAt,
              quote: [quote],
              whatIf: { amount: { commission: '1.00 USD' }, warn },
            },
          },
        }),
      );
    const html = renderPreview({ conid: 1001 }, 'Review <script>test</script>');
    for (const word of [
      header,
      received,
      '1.00 USD',
      'Review &lt;script&gt;test&lt;/script&gt;',
      'DUT000001',
    ])
      assert.ok(html.includes(word), word);
    assert.equal(html.split(order.preview.receivedAt).length, 2);
    assert.doesNotMatch(html, /<script>|undefined|NaN/);
    const millis = Date.parse('2026-12-10T01:02:03.004Z');
    for (const stamp of [millis, String(millis)]) {
      const priced = renderPreview(
        { updated: stamp, last: '1.10', bid: '1.09', ask: '1.11', marketDataAvailability: 'DpB' },
        '',
      );
      assert.ok(priced.includes('2026-12-10T01:02:03.004Z'));
      assert.ok(priced.includes('DpB') && priced.includes(translator(language)('延迟')));
      assert.ok(!priced.includes(millis.toLocaleString('en-US')));
    }
    for (const invalid of [
      Math.floor(millis / 1000),
      'not-a-date',
      '2026-02-31T00:00:00Z',
      String(millis + 86400000),
    ]) {
      const unknown = renderPreview(
        {
          updated: invalid,
          last: '1.10',
          bid: '1.09',
          ask: '1.11',
          marketDataAvailability: 'bogus',
        },
        '',
      );
      assert.ok(
        unknown.includes(
          translator(language)('报价信息不完整。限价是订单条件，不能据此判断当前市价。'),
        ),
      );
      assert.ok(unknown.includes(translator(language)('状态未知')));
      assert.ok(!unknown.includes(String(invalid)));
    }
    const complete = renderPreview(
      {
        updated: '2026-12-10T01:00:00Z',
        last: '1.10',
        ask: '1.11',
        bid: '1.09',
        marketDataAvailability: 'R',
      },
      '',
    );
    assert.ok(!complete.includes(header));
    for (const value of ['2026-12-10T01:00:00Z', '1.10', '1.11', '1.09', order.preview.receivedAt])
      assert.ok(complete.includes(value), value);
  }
});

test('IBKR: the inbox distinguishes receipt, pending cancellation and unknown cancellation in every locale', () => {
  for (const [language, ack, pending, unknown] of [
    ['zh', '已收到订单编号', '撤单请求已受理', '撤单结果未核实'],
    ['zh-TW', '已收到訂單編號', '撤單請求已受理', '撤單結果未核實'],
    ['en', 'Order ID received', 'Cancellation requested.', 'Cancellation is unverified.'],
  ]) {
    const card = (state, receipt = { status: 'Submitted' }) =>
      render(
        language,
        h(OrderCard, {
          order: { ...order, state, status: state.kind, receipt },
          client,
          onChange: async () => assert.fail('no background writes'),
        }),
      );
    const seen = card({ kind: 'ACKNOWLEDGED' });
    assert.ok(seen.includes(ack));
    const waiting = card({ kind: 'CANCEL_PENDING' });
    assert.ok(waiting.includes(pending));
    assert.ok(!waiting.includes(unknown));
    const unclear = card({ kind: 'UNKNOWN', action: 'CANCEL' });
    assert.ok(unclear.includes(unknown));
    assert.ok(!unclear.includes(pending));
    assert.ok(!card({ kind: 'UNKNOWN', action: 'SUBMIT' }).includes(unknown));
    assert.ok(
      !card(
        { kind: 'CANCELLED' },
        { status: 'Cancelled', snapshot: true, filledQuantity: 0, remainingQuantity: 0 },
      ).includes(pending),
    );
  }
});

test('IBKR: inactive order cards disclose the matched cancellation restriction and conflicting validity without offering changes', () => {
  for (const [lang, badge, locked, discrepancy] of [
    ['zh', '未激活', '当前不可撤单', '有效期不一致'],
    ['zh-TW', '未啟用', '目前不可撤單', '有效期不一致'],
    ['en', 'Inactive', 'cannot be cancelled', 'Time in force differs'],
  ]) {
    const show = (detail) =>
      render(
        lang,
        h(OrderCard, {
          order: {
            ...order,
            fields: {
              accountId: 'DU1',
              assetClass: 'STOCK',
              type: 'LIMIT',
              symbol: 'TEST',
              quantity: 1,
              conid: 1001,
              side: 'BUY',
              positionEffect: 'OPEN',
              limitPrice: '10.25',
              timeInForce: 'DAY',
              currency: 'USD',
              session: 'REGULAR',
            },
            status: 'ACKNOWLEDGED',
            state: { kind: 'INACTIVE' },
            brokerOrderId: '101',
            receipt: {
              orderId: '101',
              status: 'Inactive',
              snapshot: true,
              filledQuantity: 0,
              remainingQuantity: 1,
              inactiveDetail: detail,
            },
          },
          client,
          onChange: async () => assert.fail('no writes'),
        }),
      );
    const markup = show({
      kind: 'MATCHED',
      notSubmitted: true,
      cannotCancel: true,
      listTif: 'CLOSE',
      detailTif: 'DAY',
    });
    for (const v of [badge, locked, discrepancy, 'CLOSE', 'DAY', 'Order Not Submitted'])
      assert.ok(markup.includes(v), v);
    assert.doesNotMatch(
      markup,
      /准备撤单确认|准备撤單確認|保存替代计划|检查改价条件|券商已接收|data-price-change/,
    );
    assert.ok(!show({ kind: 'MISMATCH' }).includes(locked));
    assert.ok(!show({ kind: 'UNAVAILABLE' }).includes('Order Not Submitted'));
    assert.ok(
      !show({
        kind: 'MATCHED',
        notSubmitted: false,
        cannotCancel: null,
        listTif: 'DAY',
        detailTif: 'DAY',
      }).includes(discrepancy),
    );
  }
});

test('IBKR reconnect: the inbox separates historical fills from a missing order across all three languages', () => {
  for (const [lang, label, missing] of [
    ['zh', '最新状态待核实', '单笔详情暂不可用'],
    ['zh-TW', '最新狀態待核實', '單筆詳情暫不可用'],
    ['en', 'Awaiting verification', 'Order details are unavailable'],
  ]) {
    const row = {
      ...order,
      brokerOrderId: '101',
      status: 'ACKNOWLEDGED',
      state: { kind: 'UNMATCHED' },
      reconciliation: 'NOT_FOUND_NOT_PROOF_OF_FAILURE',
      receipt: {
        orderId: '101',
        status: 'Submitted',
        filledQuantity: '1',
        remainingQuantity: '2',
        snapshot: true,
      },
    };
    const view = (detail) =>
      render(
        lang,
        h(OrderCard, {
          order: { ...row, lookupGap: { since: '2026-12-15T08:00:00.000Z', detail } },
          client,
          onChange: async () => assert.fail('no automatic writes'),
        }),
      );
    const html = view({ kind: 'UNAVAILABLE' });
    for (const text of [label, missing, '2026-12-15T08:00:00.000Z', 'Submitted'])
      assert.ok(html.includes(text), text);
    assert.doesNotMatch(
      html,
      /data-price-change|order-replacement|human-review|准备撤单确认|準備撤單確認|Prepare cancellation confirmation/,
    );
    const detail = view({ kind: 'DETAIL_ONLY', status: 'Cancelled' });
    assert.ok(detail.includes('Cancelled') && detail.includes(label) && !detail.includes(missing));
  }
});
