import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LedgerDelivery;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ LedgerDelivery } = await vite.ssrLoadModule('/src/features/positions/LedgerDelivery.tsx'));
});
after(async () => {
  await vite?.close();
});
test('delivery UI protects hidden/unbound records and never fetches without the explicit grant', () => {
  const client = {
    get: () => assert.fail('Unexpected read'),
    write: () => assert.fail('Unexpected write'),
  };
  const props = {
    client,
    symbol: 'TEST',
    hidden: false,
    ready: true,
    accountId: 'DU1',
    bindingRevision: 1,
    onSaved: async () => {},
  };
  const html = renderToStaticMarkup(createElement(LedgerDelivery, props));
  assert.match(html, /仅记录已实际完成/);
  assert.match(html, /不自动按均价分摊/);
  assert.doesNotMatch(html, /checked=""|实际交割核对输入|人工确认记录实际交割/);
  const hidden = renderToStaticMarkup(createElement(LedgerDelivery, { ...props, hidden: true }));
  assert.doesNotMatch(hidden, /DU1|checkbox|事件/);
  const unbound = renderToStaticMarkup(createElement(LedgerDelivery, { ...props, ready: false }));
  assert.match(unbound, /先核对当前版本账本/);
  assert.doesNotMatch(unbound, /checkbox/);
});

test('delivery source uniqueness and undo retention are explicit in all interface languages', () => {
  const props = {
    client: {
      get: () => assert.fail('Unexpected read'),
      write: () => assert.fail('Unexpected write'),
    },
    symbol: 'TEST',
    hidden: false,
    ready: true,
    accountId: 'DU1',
    bindingRevision: 1,
    onSaved: async () => {},
  };
  for (const [language, text] of [
    ['zh', '本工作台已追加的交割来源在撤销后仍保留'],
    ['en', 'Delivery sources appended by this workspace remain after undo'],
    ['zh-TW', '本工作台已追加的交割來源在撤銷後仍保留'],
  ]) {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, { language }, createElement(LedgerDelivery, props)),
    );
    assert(html.includes(text));
    assert(html.includes('DU1'));
    assert(!html.includes('checked=""'));
  }
});
