import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LedgerOptionOpen;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ LedgerOptionOpen } = await vite.ssrLoadModule('/src/features/positions/LedgerOptionOpen.tsx'));
});
after(async () => {
  await vite?.close();
});
test('opening UI protects hidden/unbound records and never fetches without the explicit grant', () => {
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
  const html = renderToStaticMarkup(createElement(LedgerOptionOpen, props));
  assert.match(html, /仅记录已实际卖出/);
  assert.match(html, /不假定两腿同时成交/);
  assert.doesNotMatch(html, /checked=""|实际开仓核对输入|确认记录实际开仓/);
  const hidden = renderToStaticMarkup(createElement(LedgerOptionOpen, { ...props, hidden: true }));
  assert.doesNotMatch(hidden, /DU1|checkbox|事件/);
  const unbound = renderToStaticMarkup(createElement(LedgerOptionOpen, { ...props, ready: false }));
  assert.match(unbound, /先核对当前版本账本/);
  assert.doesNotMatch(unbound, /checkbox/);
  for (const [language, text] of [
    ['en', 'without assuming simultaneous fills'],
    ['zh-TW', '不假定兩腿同時成交'],
  ]) {
    const translated = renderToStaticMarkup(
      createElement(LanguageProvider, { language }, createElement(LedgerOptionOpen, props)),
    );
    assert(translated.includes(text));
    assert(translated.includes('DU1'));
    assert(!translated.includes('checked=""'));
  }
});
