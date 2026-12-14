import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let view;
let i18n;
let cards;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  view = await vite.ssrLoadModule('/src/features/inbox/PaperAmendment.tsx');
  cards = await vite.ssrLoadModule('/src/features/inbox/AmendmentReview.tsx');
  i18n = await vite.ssrLoadModule('/src/shared/i18n.tsx');
});
after(async () => {
  await vite?.close();
});
function render(lang, name, props) {
  return renderToStaticMarkup(
    h(i18n.LanguageProvider, { language: lang }, h(view[name] ?? cards[name], props)),
  );
}
const deny = () => assert.fail('No contact, approval or trading on mount');

import { setupPaper } from '../../../packages/trading/test/paper-amendment-fixture.js';
test('existing order controls require a selected paper order and never request or accept anything on mount', async (t) => {
  const f = await setupPaper(t);
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    const show = (patch = {}, selectionRevision = 1) =>
      render(lang, 'PaperAmendment', {
        client: { write: deny, get: deny },
        order: { ...f.row(), ...patch },
        selectionRevision,
        blocked: false,
        onReview: deny,
        onChange: deny,
      });
    const safe = show();
    assert(safe.includes(tr('检查改价条件')));
    assert(!safe.includes('Human in the loop'));
    assert(!safe.includes('newLimit'));
    assert.equal(show({ mode: 'LIVE' }), '');
    assert.equal(show({ fields: { ...f.row().fields, accountId: 'U1' } }), '');
    assert.equal(show({ status: 'READY' }), '');
    assert.equal(show({}, 0), '');
  }
  assert.equal(f.state.writes.length, 0);
});
test('the human card distinguishes price, commission, quantity and the remaining risk in every language', async (t) => {
  const f = await setupPaper(t, { budget: true });
  const draft = await f.review('99.99');
  f.state.response = [{ id: 'private-reply', message: ['Check <warning>'] }];
  const state = (await f.confirm(draft)).amendment;
  const accept = await f.review(null, 'ACCEPT');
  const decline = await f.review(null, 'DECLINE');
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    for (const card of [draft, accept, decline]) {
      const html = render(lang, 'AmendmentReview', { card });
      for (const term of [
        '100.00',
        '99.99',
        '901',
        'DU1',
        'TEST',
        '1001',
        '299.97',
        'PAPER',
        'BUY',
        'OPEN',
        'DAY',
      ])
        assert(html.includes(term), term);
      assert(
        html.includes(
          tr(
            card.action === 'DECLINE'
              ? '拒绝仅针对这次改价警告，原单可能继续成交。'
              : '改价后原订单可能继续挂单并成交，后续成交不会再次提示。',
          ),
        ),
      );
      assert.equal(html.includes('Check &lt;warning&gt;'), card !== draft);
      assert(!html.includes(card.challengeId));
      assert(!html.includes('private-reply'));
    }
    const html = render(lang, 'AmendmentRecord', { state });
    assert(html.includes(tr('改价有待处理的券商警告。')));
    assert(html.includes('Check &lt;warning&gt;'));
    assert(!html.includes('private-reply'));
  }
  assert.equal(f.state.reply.length, 0);
});
