import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let input;
let Workspace;
let ErrorNotice;
const languages = ['zh', 'en', 'zh-TW'];
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  input = await vite.ssrLoadModule('/src/features/positions/local-paper-input.ts');
  Workspace = (await vite.ssrLoadModule('/src/features/positions/LocalPaperWorkspace.tsx'))
    .LocalPaperWorkspace;
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
});
after(async () => {
  await vite?.close();
});
const form = (values) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, String(v));
  return f;
};
const stock = () =>
  form({
    symbol: 'TEST',
    side: 'BUY',
    positionEffect: 'OPEN',
    quantity: '2',
    price: '10.01',
    fees: '0.01',
    tif: 'GTC',
  });
const render = (lang, component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language: lang }, h(component, props)));
const escaped = (s) => renderToStaticMarkup(h('span', {}, s)).slice(6, -7);
function rejected(work) {
  assert.throws(work, (error) => {
    assert(error instanceof UiInputError);
    for (const lang of languages)
      assert(
        render(lang, ErrorNotice, { error }).includes(
          escaped(translator(lang)(error.key, error.values)),
        ),
      );
    return true;
  });
}
test('local account inputs require explicit cash, retain decimal strings and localize rejection without choosing a balance', () => {
  assert.deepEqual(
    input.localPaperAccountInput(form({ name: '来源 {field} <b>', initialCash: '9999999999.99' })),
    { name: '来源 {field} <b>', currency: 'USD', initialCash: '9999999999.99' },
  );
  for (const cash of ['', '-1', '1e3', '1.001', '10000000000', 'Infinity'])
    rejected(() => input.localPaperAccountInput(form({ name: 'test', initialCash: cash })));
  rejected(() => input.localPaperAccountInput(form({ name: ' ', initialCash: '0' })));
  assert.equal(
    input.localPaperAccountInput(form({ name: 'zero explicit', initialCash: '0' })).initialCash,
    '0',
  );
});
test('stock preview inputs preserve account and fees and reject ambiguous quantities or missing execution choices', () => {
  const f = stock();
  const value = input.localPaperOrderInput(f, 'local-account', 'STOCK');
  assert.equal(value.accountId, 'local-account');
  assert.equal(value.quantity, 2);
  assert.equal(value.limitPrice, '10.01');
  assert.equal(value.estimatedFees, '0.01');
  assert.equal(value.contract, null);
  assert.equal(value.currency, 'USD');
  for (const q of ['', '1e2', '2.0', '-1', '0', '1000001', '9007199254740993']) {
    const f = stock();
    f.set('quantity', q);
    rejected(() => input.localPaperOrderInput(f, 'local-account', 'STOCK'));
  }
  for (const key of ['symbol', 'side', 'positionEffect', 'tif', 'fees']) {
    const f = stock();
    f.delete(key);
    rejected(() => input.localPaperOrderInput(f, 'local-account', 'STOCK'));
  }
  rejected(() => input.localPaperOrderInput(stock(), '', 'STOCK'));
  rejected(() => input.localPaperOrderInput(stock(), 'local-account', 'FUTURE'));
});
test('option preview inputs require verified deliverable and explicit multiplier, strike and expiry', () => {
  const f = stock();
  for (const [k, v] of Object.entries({
    right: 'CALL',
    underlying: 'TEST',
    multiplier: '10',
    strike: '60.01',
    expiration: '2027-01-15',
    verified: 'on',
  }))
    f.set(k, v);
  const value = input.localPaperOrderInput(f, 'local-account', 'OPTION');
  assert.deepEqual(value.contract, {
    right: 'CALL',
    underlying: 'TEST',
    multiplier: 10,
    strike: '60.01',
    expiration: '2027-01-15',
    standardDeliverableVerified: true,
  });
  for (const key of ['right', 'underlying', 'multiplier', 'strike', 'expiration', 'verified']) {
    const missing = form(Object.fromEntries(f));
    missing.delete(key);
    rejected(() => input.localPaperOrderInput(missing, 'local-account', 'OPTION'));
  }
  const wrong = form(Object.fromEntries(f));
  wrong.set('expiration', '2027-02-30');
  rejected(() => input.localPaperOrderInput(wrong, 'local-account', 'OPTION'));
});
test('manual fills keep explicit revision, stable event identity and exact price and fees without retry defaults', () => {
  const f = form({ quantity: '1', price: '9.99', fee: '0.02' });
  const order = { id: 'order-A', revision: 3 };
  const value = input.localPaperFillInput(f, order, 'event-fixed');
  assert.deepEqual(value, {
    ...order,
    quantity: 1,
    price: '9.99',
    fee: '0.02',
    eventId: 'event-fixed',
  });
  assert.deepEqual(input.localPaperFillInput(f, order, 'event-fixed'), value);
  for (const key of ['quantity', 'price', 'fee']) {
    const missing = form(Object.fromEntries(f));
    missing.delete(key);
    rejected(() => input.localPaperFillInput(missing, order, 'event-fixed'));
  }
  rejected(() => input.localPaperFillInput(f, { id: 'order-A', revision: 0 }, 'event-fixed'));
  rejected(() => input.localPaperFillInput(f, order, ''));
});
test('local simulation entry is translated, starts without balances or confirmation and renders without requests', () => {
  const client = {
    get: () => assert.fail('Unexpected render read'),
    write: () => assert.fail('Unexpected render write'),
  };
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, Workspace, { client, hidden: false });
    for (const key of [
      '本地模拟交易',
      '模拟账户名称',
      '初始现金（USD）',
      '由你指定金额',
      '创建本地模拟账户',
      '选择模拟账户',
    ])
      assert(html.includes(escaped(t(key))), key);
    assert.match(html, /name="initialCash"/);
    assert.doesNotMatch(html, /value="1000|challengeId|确认本地模拟|Confirm local simulation/);
    assert.match(html, /disabled=""/);
  }
});
