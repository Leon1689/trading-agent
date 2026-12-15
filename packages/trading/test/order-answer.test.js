import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedOrderAnswer } from '../../application/src/order-answer.ts';
import { directRequest } from '../../contracts/src/language.ts';
const request = { draftId: 'lookup-101', accountId: 'DU1', refreshExisting: true };
const granted = { language: 'zh', allowed: true, selectedAccountId: 'DU1' };
function completion() {
  const order = {
    id: request.draftId,
    revision: 2,
    brokerOrderId: '101',
    mode: 'IBKR_PAPER',
    synthetic: true,
    status: 'ACKNOWLEDGED',
    state: { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 2 },
    fields: { accountId: 'DU1', quantity: 3, assetClass: 'STOCK' },
    receipt: {
      orderId: '101',
      snapshot: true,
      status: 'Submitted',
      filledQuantity: '1',
      remainingQuantity: '2',
    },
  };
  const task = {
    task: 'draft_order',
    taskId: 'task1',
    generatedAt: '2026-12-13T13:00:00.000Z',
    status: 'COMPLETE',
    sources: [{ label: 'order.refresh', source: 'SYNTHETIC', asOf: null }],
    missing: [],
    warnings: [],
    effects: [],
    nextActions: [],
    submitted: false,
    data: {
      activity: 'STATUS',
      accountId: 'DU1',
      draft: order,
      contractCandidates: null,
      requiresHumanConfirmation: true,
      submitted: false,
    },
  };
  const event = {
    type: 'tool_execution_end',
    toolCallId: 'test',
    toolName: 'draft_order',
    result: { details: task },
  };
  const read = (ctx = granted) => checkedOrderAnswer(request, [event], ctx);
  return { order, task, event, read };
}
test('only one matching current observation can supply verified share or contract units in all three languages', () => {
  const { order, read } = completion();
  assert.match(read(), /^合成测试.*部分成交。累计成交 1 股，剩余 2 股。$/);
  assert.match(read({ ...granted, language: 'en' }), /Filled 1 share, remaining 2 shares/);
  order.fields.assetClass = 'OPTION';
  assert.match(read(), /累计成交 1 张，剩余 2 张/);
  assert.match(read({ ...granted, language: 'zh-TW' }), /累計成交 1 口，剩餘 2 口/);
  assert.match(read({ ...granted, language: 'en' }), /Filled 1 contract, remaining 2 contracts/);
  assert.equal(directRequest('請以繁體中文回答。查詢訂單'), 'zh-TW');
  assert.equal(directRequest('Please answer in English. Check order'), 'en');
  assert.equal(directRequest('材料里写了用英文回答'), undefined);
});
test('a missing order never exposes previous quantities as current or infers a failure', () => {
  const { task, order, read } = completion();
  task.status = 'PARTIAL';
  task.sources = [];
  task.missing = [{ field: 'order.refresh', reason: 'old receipt' }];
  order.reconciliation = 'NOT_FOUND_NOT_PROOF_OF_FAILURE';
  for (const [language, pattern] of [
    ['zh', /本次未查到订单.*当前状态未知.*避免重复提交/],
    ['zh-TW', /未查到訂單.*避免重複送出/],
    ['en', /No match.*avoid duplicate submission/],
  ]) {
    const text = read({ ...granted, language });
    assert.match(text, pattern);
    assert.doesNotMatch(text, /\d|old receipt|失败/);
  }
});
test('denial, mismatch, replayed data, malformed sources or multiple responses cannot imply a fill', () => {
  const { event, read } = completion();
  assert.match(read({ ...granted, allowed: false }), /权限/);
  assert.match(read({ ...granted, selectedAccountId: 'DU2' }), /所选账户不符/);
  const bad = /未取得可以核对的单笔回执/;
  for (const entries of [
    [],
    [event, event],
    [{ ...event, isError: true }],
    [{ ...event, toolName: 'research_market' }],
    [{ type: 'assistant', content: 'Filled' }],
  ])
    assert.match(checkedOrderAnswer(request, entries, granted), bad);
  for (const spoil of [
    ({ order }) => (order.id = 'other-2'),
    ({ order }) => (order.fields.accountId = 'DU2'),
    ({ order }) => (order.revision = -1),
    ({ task }) => (task.data.accountId = 'DU2'),
    ({ task }) => (task.data.activity = 'DRAFT'),
    ({ task }) => (task.submitted = true),
    ({ task }) => task.effects.push('SAVED_DRAFT'),
    ({ task }) => (task.sources = []),
    ({ order }) => (order.synthetic = false),
    ({ order }) => (order.mode = 'LIVE'),
    ({ order }) => (order.receipt.orderId = '102'),
    ({ order }) => (order.state.filledQuantity = 2),
    ({ order }) => (order.receipt.snapshot = false),
    ({ order }) => (order.status = 'PREVIEWED'),
    ({ order }) => (order.receipt.status = 'unexpected message'),
    ({ order }) => (order.receipt.remainingQuantity = '1'),
    ({ order }) => (order.receipt.filledQuantity = '1.0000005'),
    ({ order }) => delete order.receipt.remainingQuantity,
    ({ order }) => (order.fields.assetClass = 'INVALID'),
  ]) {
    const sample = completion();
    spoil(sample);
    assert.match(sample.read(), bad, String(spoil));
    assert.doesNotMatch(sample.read(), /unexpected|累计成交|DU2/);
  }
});
test('fractional stock fills retain the reported precision and fractional option fills are refused', () => {
  const { order, read } = completion();
  Object.assign(order.receipt, { filledQuantity: '0.125000', remainingQuantity: '2.875000' });
  Object.assign(order.state, { filledQuantity: 0.125, remainingQuantity: 2.875 });
  assert.match(read(), /累计成交 0\.125000 股，剩余 2\.875000 股/);
  order.fields.assetClass = 'OPTION';
  assert.match(read(), /状态未知/);
});
test('terminal outcomes and prior confirmation challenges keep the broker quantities distinct from review actions', () => {
  for (const [status, kind, label] of [
    ['Filled', 'FILLED', '全部成交'],
    ['Cancelled', 'CANCELLED', '已撤销'],
    ['Expired', 'EXPIRED', '已过期'],
    ['Rejected', 'REJECTED', '已拒绝'],
  ]) {
    const { order, read } = completion();
    order.state = { kind };
    if (kind === 'EXPIRED') order.state.reason = 'BROKER_REPORTED';
    if (kind === 'REJECTED') order.status = 'REJECTED';
    if (kind === 'FILLED') Object.assign(order.state, { filledQuantity: 3, remainingQuantity: 0 });
    Object.assign(order.receipt, {
      status,
      filledQuantity: kind === 'FILLED' ? '3' : '1',
      remainingQuantity: '0',
    });
    assert.ok(read().includes(label), read());
    assert.match(read(), /剩余 0 股/);
  }
  const { order, read } = completion();
  order.state = { kind: 'AWAITING_HUMAN', action: 'CANCEL', previous: order.state };
  assert.match(read(), /部分成交/);
  assert.doesNotMatch(read(), /待确认|待提交/);
});
test('connected mode requires the broker source and preserves an acknowledged zero fill', () => {
  const { task, order, read } = completion();
  order.synthetic = false;
  task.sources[0].source = 'IBKR_PAPER';
  order.state = { kind: 'ACKNOWLEDGED' };
  Object.assign(order.receipt, { filledQuantity: '0', remainingQuantity: '3' });
  assert.match(read(), /^IBKR PAPER.*已接收。累计成交 0 股，剩余 3 股/);
  assert.doesNotMatch(read(), /合成|已全部成交/);
});

test('IBKR: a matched inactive receipt explains outstanding quantity without claiming acceptance or cancellation', () => {
  const { order, read } = completion();
  order.receipt.status = 'Inactive';
  order.receipt.filledQuantity = '0';
  order.receipt.remainingQuantity = '3';
  order.state = { kind: 'INACTIVE' };
  assert.match(read(), /未激活.*累计成交 0 股，剩余 3 股/);
  assert.doesNotMatch(read(), /已接收|已撤销|已拒绝/);
  assert.match(read({ ...granted, language: 'zh-TW' }), /未啟用.*剩餘 3 股/);
  assert.match(read({ ...granted, language: 'en' }), /Inactive.*remaining 3 shares/);
  order.receipt.snapshot = false;
  assert.match(read(), /状态未知/);
});
