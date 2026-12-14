import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LedgerOptionClose;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ LedgerOptionClose } = await vite.ssrLoadModule(
    '/src/features/positions/LedgerOptionClose.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
test('buyback UI protects hidden/unbound records and never fetches without the explicit grant', () => {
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
  const html = renderToStaticMarkup(createElement(LedgerOptionClose, props));
  assert.match(html, /记录已实际完成/);
  assert.match(html, /不自动按张数分摊/);
  assert.doesNotMatch(html, /checked=""|实际买回核对输入|确认记录实际买回/);
  const hidden = renderToStaticMarkup(createElement(LedgerOptionClose, { ...props, hidden: true }));
  assert.doesNotMatch(hidden, /DU1|checkbox|事件/);
  const unbound = renderToStaticMarkup(
    createElement(LedgerOptionClose, { ...props, ready: false }),
  );
  assert.match(unbound, /先核对当前版本账本/);
  assert.doesNotMatch(unbound, /checkbox/);
  for (const [language, text] of [
    ['en', 'no automatic allocation by contract count'],
    ['zh-TW', '不自動按張數分攤'],
  ]) {
    const translated = renderToStaticMarkup(
      createElement(LanguageProvider, { language }, createElement(LedgerOptionClose, props)),
    );
    assert(translated.includes(text));
    assert(translated.includes('DU1'));
    assert(!translated.includes('checked=""'));
  }
});
