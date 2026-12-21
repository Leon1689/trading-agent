import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let OrderReplacement;
let replacementPlanInput;
let ErrorNotice;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ OrderReplacement } = await vite.ssrLoadModule('/src/features/inbox/OrderReplacement.tsx'));
  ({ replacementPlanInput } = await vite.ssrLoadModule('/src/features/inbox/replacement-input.ts'));
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, Component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(Component, props)));
const noAction = () => assert.fail('Rendering or language changes cannot send an order action');
const props = { client: { write: noAction }, onChange: noAction };
const source = {
  id: 'source-raw',
  revision: 7,
  status: 'ACKNOWLEDGED',
  state: { kind: 'PARTIALLY_FILLED', filledQuantity: 1, remainingQuantity: 2 },
  fields: { quantity: 3, limitPrice: '50.0100' },
  receipt: {
    orderId: '101',
    status: 'PartiallyFilled',
    snapshot: true,
    filledQuantity: 1,
    remainingQuantity: 2,
  },
};
test('replacement locales preserve whole-unit totals and raw prices with no spinner or implicit cancellation', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, OrderReplacement, { ...props, order: source });
    const quantity = html.match(/<input[^>]*name="targetTotalQuantity"[^>]*>/)?.[0];
    assert(quantity?.includes('type="text"'));
    assert(quantity.includes('inputMode="numeric"'));
    assert(html.includes('value="3"'));
    assert(html.includes('value="50.0100"'));
    assert(!html.includes('type="number"'));
    assert(!html.includes('checked=""'));
    assert(!html.includes('confirmationToken'));
    if (language === 'en') {
      assert(html.includes('including original fills'));
      assert(html.includes('does not cancel yet'));
      assert(!/[\u3400-\u9fff]/.test(html));
    }
    if (language === 'zh-TW') assert(html.includes('獨立') || html.includes('單獨預覽'));
  }
});
test('replacement state gates remain intact across locales and raw origin identity does not become confirmation', () => {
  const plan = { targetTotalQuantity: 5, limitPrice: '1.2300' };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const working = render(language, OrderReplacement, {
      ...props,
      order: { ...source, replacementPlan: plan },
    });
    assert.match(working, /<button type="button" disabled="">/);
    for (const receipt of [
      undefined,
      null,
      { ...source.receipt, status: 'PendingCancel' },
      { ...source.receipt, remainingQuantity: 0 },
    ]) {
      assert.equal(
        render(language, OrderReplacement, { ...props, order: { ...source, receipt } }),
        '',
      );
    }
    const cancelled = {
      ...source,
      state: { kind: 'CANCELLED' },
      receipt: { ...source.receipt, status: 'Cancelled', remainingQuantity: 0 },
      replacementPlan: plan,
      replacementDraftQuantity: 4,
    };
    for (const replacementDraftQuantity of [undefined, null, 0]) {
      const withheld = render(language, OrderReplacement, {
        ...props,
        order: { ...cancelled, replacementDraftQuantity },
      });
      assert.match(withheld, /<button type="button" disabled="">/);
    }
    const ready = render(language, OrderReplacement, { ...props, order: cancelled });
    assert(!ready.includes('<form'));
    assert(!ready.includes('disabled=""'));
    assert(ready.includes('1.2300'));
    assert(
      ready.includes(
        { zh: '剩余数量', en: 'Remaining quantity', 'zh-TW': '剩餘數量' }[language] + ' 4',
      ),
    );
    const readonly = render(language, OrderReplacement, {
      ...props,
      order: cancelled,
      readOnly: true,
    });
    assert(readonly.includes('disabled=""'));
    const awaiting = render(language, OrderReplacement, {
      ...props,
      order: {
        ...source,
        state: { kind: 'AWAITING_HUMAN', action: 'CANCEL', previous: source.state },
      },
    });
    assert.equal(awaiting, '');
    const linked = render(language, OrderReplacement, {
      ...props,
      order: { ...cancelled, replacementPlan: { ...plan, replacementOrderId: 'raw-new-id' } },
    });
    assert(linked.includes('raw-new-id'));
    assert(!linked.includes('<button'));
    const origin = render(language, OrderReplacement, {
      ...props,
      order: {
        ...source,
        status: 'READY',
        state: { kind: 'READY' },
        replacementOrigin: {
          sourceOrderId: 'RAW_原单 {source}',
          filledQuantity: 1,
          targetTotalQuantity: 5,
        },
      },
    });
    assert(origin.includes('RAW_原单 {source}'));
    assert(!origin.includes('<form'));
    assert(!origin.includes('<button'));
  }
});
test('quantity input rejects empty, exponent, fractional and rounded values without changing raw price or revision, and translates only typed local errors', () => {
  const form = (quantity, price = '1.2300') => {
    const f = new FormData();
    f.set('targetTotalQuantity', quantity);
    f.set('limitPrice', price);
    return f;
  };
  for (const value of ['1', '1000000', ' 5 ']) {
    const result = replacementPlanInput(form(value), 7);
    assert.equal(result.targetTotalQuantity, Number(value));
    assert.equal(result.limitPrice, '1.2300');
    assert.equal(result.revision, 7);
    assert.deepEqual(Object.keys(result).sort(), ['limitPrice', 'revision', 'targetTotalQuantity']);
  }
  for (const value of [
    '',
    ' ',
    '0',
    '-1',
    '1.0',
    '1.00000000000000001',
    '1e3',
    '0x10',
    '1,000',
    '1000001',
    '9007199254740993',
    '１２',
  ]) {
    let error;
    try {
      replacementPlanInput(form(value), 7);
    } catch (caught) {
      error = caught;
    }
    assert.equal(error?.name, 'UiInputError');
    const translated = render('en', ErrorNotice, { error });
    const raw = render('en', ErrorNotice, { error: new Error(error.message) });
    assert.notEqual(translated, raw);
    assert(raw.includes(error.message));
    assert(translated.includes('1000000'));
  }
  assert.throws(() => replacementPlanInput(form('1', 'NaN'), 7), { name: 'UiInputError' });
});
