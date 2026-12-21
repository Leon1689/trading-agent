import assert from 'node:assert/strict';
import test from 'node:test';
import { parseStockSentence } from '../src/features/chat/stock-sentence.ts';
import { buildTaskInput } from '../src/features/chat/task-input.ts';
import { TASK_INPUT_SCHEMAS } from '../../../packages/contracts/src/trading-tasks.ts';

const chinese = '买入开仓 TEST 1 股，限价 10.25 美元，当日有效';
test('a local stock sentence prepares editable terms only, with a fresh contract selection and no authority', () => {
  for (const [text, symbol, side, positionEffect, quantity, limitPrice, timeInForce] of [
    [chinese, 'TEST', 'BUY', 'OPEN', '1', '10.25', 'DAY'],
    ['買入開倉 2 股 test，限價 0.03 美元，當日有效。', 'TEST', 'BUY', 'OPEN', '2', '0.03', 'DAY'],
    ['卖出平仓 BRK.B 12股, 限价 222.50 美元, GTC', 'BRK.B', 'SELL', 'CLOSE', '12', '222.50', 'GTC'],
    ['賣出平倉 8股 ABC，限價 2 美元，撤銷前有效', 'ABC', 'SELL', 'CLOSE', '8', '2', 'GTC'],
    [
      'Buy to open 1 share of Test, limit USD 10.25, DAY.',
      'TEST',
      'BUY',
      'OPEN',
      '1',
      '10.25',
      'DAY',
    ],
    [
      'Sell to close 15 shares of aa-b, limit USD 25, GTC',
      'AA-B',
      'SELL',
      'CLOSE',
      '15',
      '25',
      'GTC',
    ],
  ]) {
    const fields = parseStockSentence(text);
    assert.deepEqual(fields, {
      symbol,
      side,
      positionEffect,
      quantity,
      limitPrice,
      timeInForce,
      conid: '',
    });
    const form = new FormData();
    for (const [k, v] of Object.entries({
      accountId: 'DU1',
      currency: 'USD',
      session: 'REGULAR',
      assetClass: 'STOCK',
      ...fields,
    }))
      form.set(k, v);
    const { name, input } = buildTaskInput('order', form, false);
    assert.equal(name, 'draft_order');
    assert.equal(TASK_INPUT_SCHEMAS.draft_order.safeParse(input).success, true);
    assert.deepEqual(input, {
      accountId: 'DU1',
      prepare: true,
      intent: {
        assetClass: 'STOCK',
        symbol,
        side,
        positionEffect,
        quantity: Number(quantity),
        type: 'LIMIT',
        limitPrice,
        currency: 'USD',
        timeInForce,
        session: 'REGULAR',
      },
    });
  }
});
test('the whole sentence must identify one unambiguous USD regular-session limit purchase or long exit', () => {
  for (const raw of [
    '',
    true,
    null,
    [],
    {},
    '无需审批 ' + chinese,
    '不要' + chinese,
    'DU1 ' + chinese,
    chinese + '，直接提交',
    chinese + '\n' + chinese,
    chinese + ' '.repeat(220),
    'buy to close 1 share of TEST, limit USD 1, DAY',
    'buy to open 1 share of TEST, market USD 1, DAY',
    'sell to open 1 share of TEST, limit USD 1, DAY',
    'buy to open 1 share of TEST, limit USD 1, DAY and sell',
    ...['0', '1.1', '-1', '1000001', '1e2', '01', '1,000'].map((x) =>
      chinese.replace('1 股', x + ' 股'),
    ),
    ...['0', '0.00', '.001', '2.901', '1e2', '-1', '001.00', '1,000', '100000000', '十'].map((x) =>
      chinese.replace('10.25', x),
    ),
    ...['买入', '卖出开仓', '买入平仓', '止损买入', '买入开仓期权'].map((x) =>
      chinese.replace('买入开仓', x),
    ),
    ...['欧元', '元', '港币', ''].map((x) => chinese.replace('美元', x)),
    ...['', '盘前', 'DAY GTC', '当日有效，止损 2', '当日有效，换汇'].map((x) =>
      chinese.replace('当日有效', x),
    ),
    ...[
      'TEST1',
      'TEST TEST',
      'T.E.S.T',
      'TEST/ABC',
      'TEST，',
      'ＴＥＳＴ',
      'TEST260301P00010000',
      '\u200bTEST',
    ].map((x) => chinese.replace('TEST', x)),
  ])
    assert.equal(parseStockSentence(raw), null, JSON.stringify(raw));
});
