import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let module;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  module = await vite.ssrLoadModule('/src/features/positions/OpeningCoverageEditor.tsx');
});
after(async () => {
  await vite?.close();
});
const props = {
  symbol: 'AAA',
  revision: 1,
  client: {
    write() {
      throw Error('No request during render');
    },
  },
  onSaved: async () => {},
  coverage: {
    throughDate: '2026-10-10',
    scope: 'ALL_OPTION_CASH_FLOWS_THROUGH_DATE',
    sourceRef: 'private-source-reference',
  },
};
test('opening editor requires explicit preview before confirmation and makes the accounting boundary visible', () => {
  const html = renderToStaticMarkup(createElement(module.OpeningCoverageEditor, props));
  assert.match(html, /预览期初范围差异/);
  assert.match(html, /不修改金额/);
  assert.match(html, /不能缩短/);
  assert.doesNotMatch(html, /人工确认保存期初范围/);
  assert.match(html, /private-source-reference/);
});
test('hiding values removes the entire opening editor including private source references', () => {
  const html = renderToStaticMarkup(
    createElement(module.OpeningCoverageEditor, { ...props, hidden: true }),
  );
  assert.doesNotMatch(html, /private-source-reference|<form|type="date"/);
});
test('cent display preserves exact signed and large integer amounts without floating point rounding', () => {
  assert.equal(module.ledgerCents(-1), '-0.01');
  assert.equal(module.ledgerCents(1000001), '10000.01');
  assert.equal(module.ledgerCents(Number.MAX_SAFE_INTEGER), '90071992547409.91');
});
