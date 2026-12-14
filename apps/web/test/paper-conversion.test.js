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
  view = await vite.ssrLoadModule('/src/features/inbox/PaperConversion.tsx');
  cards = await vite.ssrLoadModule('/src/features/inbox/ConversionReview.tsx');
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

import {
  setupFx,
  question,
  filled,
} from '../../../packages/trading/test/paper-conversion-fixture.js';
test('currency conversion does not authorize itself or request account facts when the inbox renders', () => {
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    const show = (accountId, selectionRevision = 1) =>
      render(lang, 'PaperConversion', {
        accountId,
        selectionRevision,
        client: { get: deny, write: deny },
      });
    for (const name of ['', 'U1', 'local']) assert(!show(name).includes('conversionAccess'));
    assert(!show('DU1', 0).includes('conversionAccess'));
    const html = show('DU1');
    assert(html.includes('conversionAccess') && html.includes(tr('读取换汇状态')));
    assert(html.includes('disabled=""'));
    assert(!html.includes('Human in the loop') && !html.includes('conversionAmount'));
  }
});
test('the frozen review shows a fixed debit, a non-guaranteed credit, quote, protected cash and one broker warning at a time', async (t) => {
  const f = setupFx(t);
  const c = await f.review();
  f.state.first = question;
  await f.confirm(c);
  const reply = await f.decide('ACCEPT');
  const decline = await f.decide('DECLINE');
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    for (const card of [c, reply, decline]) {
      const html = render(lang, 'ConversionReview', { card });
      for (const value of [
        'DU1',
        'IBKR PAPER',
        '100.00',
        '80.00',
        'EUR.USD',
        '1.24',
        '1.25',
        '2.00',
        '302.50',
        '18000.12',
        '17500.98',
        '12087792',
        'MKT',
        'DAY',
        c.clientOrderId,
      ])
        assert(html.includes(value), value);
      assert(
        html.includes(tr('按卖价估算，换入金额按分向下取整。市价成交可能偏离报价，费用也会变化。')),
      );
      assert(
        html.includes(
          tr(
            card === decline
              ? '仅拒绝这条警告，之后请核对原始记录。'
              : '本次操作可能立即或随后成交，不会在成交前再次询问。',
          ),
        ),
      );
      assert.equal(html.includes('Review first question'), card !== c);
      assert(!html.includes(card.challengeId) && !html.includes('private-message'));
    }
  }
  assert.equal(f.state.actions.length, 1);
});
test('verified broker fills show raw quantities and do not claim a settled balance or a repeatable confirmation', async (t) => {
  const f = setupFx(t);
  const draft = await f.review();
  await f.confirm(draft);
  f.state.observed = filled;
  const info = await f.reconcile();
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    const html = render(lang, 'ConversionHistory', { info });
    assert(
      html.includes(tr('换汇订单已成交，资金结算未核实。')) &&
        html.includes(tr('以上数量按原始回报展示，未核实换入币种的结算余额。')),
    );
    assert(html.includes('191') && html.includes('1.25'));
    assert(!html.includes('Human in the loop') && !html.includes(draft.challengeId));
  }
});
