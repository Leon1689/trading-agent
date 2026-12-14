import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Summary;
let Panel;
let inputModule;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const module = await vite.ssrLoadModule('/src/features/inbox/ExecutionBudgets.tsx');
  Summary = module.ExecutionBudgetSummary;
  Panel = module.ExecutionBudgets;
  inputModule = await vite.ssrLoadModule('/src/features/inbox/execution-budget-input.ts');
});
after(async () => {
  await vite?.close();
});
test('budget form parser uses exact cents and rejects missing or ambiguous allocations', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    cash: '20000.01',
    fee: '1.50',
    shares: 'TEST 100',
    frequency: '3',
    minutes: '60',
    status: 'ACTIVE',
    ack: 'on',
  }))
    form.set(key, value);
  const input = inputModule.executionBudgetInput(form, 'DU1', 0);
  assert.equal(input.cashLimitMinor, '2000001');
  assert.equal(input.feeReserveMinor, '150');
  assert.deepEqual(input.shareLimits, [{ symbol: 'TEST', shares: '100' }]);
  assert.equal(inputModule.budgetDollars(input.cashLimitMinor), '20000.01');
  for (const bad of ['', '1e5', '1.001', '-1', 'Infinity'])
    assert.throws(() => inputModule.budgetMinor(bad));
  form.delete('ack');
  assert.throws(() => inputModule.executionBudgetInput(form, 'DU1', 0));
  form.set('ack', 'on');
  form.set('shares', 'TEST 100\nTEST 100');
  assert.throws(() => inputModule.executionBudgetInput(form, 'DU1', 0));
});
test('budget card preserves amount units, immutable policy version and the separation from broker buying power', () => {
  const row = {
    policyRevision: 2,
    accountId: 'DU1',
    decision: 'ALLOW',
    reasons: [],
    usedCashMinor: '100',
    nextCashMinor: '1250',
    cashLimitMinor: '2000',
    usedShares: [],
    nextShares: [{ symbol: 'TEST', quantity: '100', limit: '200' }],
    ordersInWindow: 2,
    maxOrdersPerWindow: 3,
    windowMs: 60000,
    commitment: { currency: 'USD', cashMinor: '1150', feeReserveMinor: '100', shares: [] },
  };
  const html = renderToStaticMarkup(createElement(Summary, { value: row }));
  assert.match(html, /12.50/);
  assert.match(html, /20.00/);
  assert.match(html, /版本 2/);
  assert.match(html, /不是券商可用余额/);
  assert.doesNotMatch(html, /<button/);
  const panel = renderToStaticMarkup(createElement(Panel, { client: {}, onChanged() {} }));
  assert.match(panel, /实时亏损限制/);
  assert.match(panel, /未知和部分成交继续占用/);
  assert.doesNotMatch(panel, /Human in the loop/);
});

test('allocation release and legacy evidence limitations remain explicit in all three UI languages without reading or submitting', async () => {
  const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const noAction = () =>
    assert.fail('Static disclosure must not access accounts or execute orders');
  const key =
    '释放额度必须有完整终态快照、零成交及零剩余；Inactive 不等于确认取消。已有券商编号、回执或提交记录的订单不会被略过，缺失提交时点或数量矛盾会阻断新增提交。';
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = renderToStaticMarkup(
      createElement(
        LanguageProvider,
        { language },
        createElement(Panel, { client: { get: noAction, write: noAction }, onChanged: noAction }),
      ),
    );
    assert(html.includes(translator(language)(key)));
    assert(!html.includes('Human in the loop'));
    assert(!html.includes('<form'));
  }
});
