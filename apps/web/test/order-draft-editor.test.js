import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let components;
let OrderFieldDiff;
let OrderResourceSummary;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  components = await vite.ssrLoadModule('/src/features/inbox/OrderDraftEditor.tsx');
  ({ OrderFieldDiff } = await vite.ssrLoadModule('/src/features/inbox/OrderFieldDiff.tsx'));
  ({ OrderResourceSummary } = await vite.ssrLoadModule(
    '/src/features/inbox/OrderResourceSummary.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
const fields = {
  accountId: 'DU1',
  symbol: 'AAA',
  assetClass: 'STOCK',
  quantity: 1,
  limitPrice: '100.0001',
  conid: 10,
};
test('account resource summary explains re-review and does not present local records as verified broker funds', () => {
  const value = {
    accountId: 'DU1',
    checkedAt: '2026-12-09T12:00:00.000Z',
    otherSubmittedOrders: 3,
    version: 'a'.repeat(64),
    scope: 'LOCAL_ORDER_RECORDS',
  };
  const html = renderToStaticMarkup(createElement(OrderResourceSummary, { value }));
  assert.match(html, /账户占用变化检查/);
  assert.match(html, /旧卡拒绝执行/);
  assert.match(html, /不代表券商余额已验证/);
  assert.doesNotMatch(html, /<button|confirmationToken|a{64}/);
  assert.equal(
    renderToStaticMarkup(
      createElement(OrderResourceSummary, { value: { ...value, scope: 'BROKER_VERIFIED' } }),
    ),
    '',
  );
});
test('draft edit request explicitly clears blank fields and waits for server normalization', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...fields, symbol: 'bbb', limitPrice: '' }))
    form.set(key, String(value));
  const proposed = components.proposeOrderEdit(form, fields);
  assert.equal(proposed.fields.symbol, 'BBB');
  assert.equal(Object.hasOwn(proposed, 'after'), false);
  assert.ok(proposed.clear.includes('limitPrice'));
  assert.equal(proposed.fields.conid, 10);
  form.set('quantity', '1.5');
  assert.throws(() => components.proposeOrderEdit(form, fields));
});
test('editor begins with a review action and cannot save or authorize a trade before the difference is reviewed', () => {
  const html = renderToStaticMarkup(
    createElement(components.OrderDraftEditor, {
      order: { id: 'd', revision: 2, fields, status: 'READY' },
      client: {},
      onSaved: async () => {},
    }),
  );
  assert.match(html, /预览修改差异/);
  assert.doesNotMatch(html, /保存修改并重新核对|accepted|challengeId|confirmationToken/);
  assert.match(html, /这里不会提交订单/);
});
test('difference table displays exact before/after values and deletions without rounding away a price change', () => {
  const html = renderToStaticMarkup(
    createElement(OrderFieldDiff, {
      before: fields,
      after: { ...fields, limitPrice: '100.0002', conid: undefined },
    }),
  );
  assert.match(html, /100\.0001/);
  assert.match(html, /100\.0002/);
  assert.match(html, /已清除，需重新核对/);
  assert.doesNotMatch(html, />AAA</);
});
test('a pending order-card action locks the editor so a late frozen review cannot replace unsaved input', () => {
  const html = renderToStaticMarkup(
    createElement(components.OrderDraftEditor, {
      order: { id: 'd', revision: 2, fields, status: 'READY' },
      client: {},
      onSaved: async () => {},
      onDirtyChange: () => {},
      disabled: true,
    }),
  );
  assert.match(html, /<fieldset disabled=""/);
});
