import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { publicAlertInput } from '../src/features/inbox/public-alert-input.ts';
import { buildPredictionAlertInput } from '../src/features/inbox/prediction-alert-input.ts';
import {
  alertHarness,
  bookTarget,
  stockTarget,
  secTarget,
  rule,
  sampleRead,
} from '../../../packages/trading/test/public-alert-fixture.js';

let server;
let LanguageProvider;
let NotificationItem;
let PublicAlertDetails;
let PublicAlertForm;
before(async () => {
  server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await server.ssrLoadModule('/src/shared/i18n.tsx'));

  ({ NotificationItem } = await server.ssrLoadModule('/src/features/inbox/NotificationItem.tsx'));
  ({ PublicAlertDetails } = await server.ssrLoadModule(
    '/src/features/inbox/PublicAlertDetails.tsx',
  ));
  ({ PublicAlertForm } = await server.ssrLoadModule('/src/features/inbox/PublicAlertForm.tsx'));
});
after(async () => {
  await server?.close();
});
const form = (p = {}) => {
  const v = new FormData();
  for (const [k, value] of Object.entries({
    name: 'Example',
    timezone: 'Europe/London',
    interval: '1',
    maxAge: '1.25',
    comparator: 'lte',
    publicKind: 'CLOB',
    threshold: '0.5000000000000000000000000001',
    marketId: '531',
    outcomeIndex: '0',
    outcomeLabel: 'Yes',
    side: 'ask',
    ...p,
  }))
    v.set(k, value);
  return v;
};
const render = (component, props, language = 'zh') =>
  renderToStaticMarkup(
    createElement(LanguageProvider, { language }, createElement(component, props)),
  );
const preview = async (t, target) => {
  const h = alertHarness(t, await sampleRead(target));
  return h.service.evaluate(h.service.create(rule(target)).id);
};
test('public alert form parses source-specific fields and exact values without inferred identifiers', () => {
  const v = publicAlertInput(form());
  assert.equal(v.publicTarget.thresholdText, '0.5000000000000000000000000001');
  assert.equal(v.maxAgeMs, 75000);
  assert.equal(v.publicTarget.side, 'ask');
  const sec = publicAlertInput(
    form({
      publicKind: 'COMPANY',
      cik: '0000000123',
      symbol: 'aaa',
      since: secTarget.since,
      lookback: '24',
      threshold: '2',
    }),
  );
  assert.deepEqual(sec.sourceArgs, secTarget.requested);
  assert.equal(sec.comparator, 'gte');
  const stock = publicAlertInput(
    form({ publicKind: 'TWSE_CLOSE', threshold: '104.00', code: '1102', maxLagDays: '2' }),
  );
  assert.deepEqual(stock.publicTarget, stockTarget);
  assert.deepEqual(stock.sourceArgs, { transient: true });
  for (const patch of [
    { marketId: '' },
    { outcomeIndex: '-1' },
    { outcomeLabel: ' ' },
    { threshold: '1e-2' },
    { threshold: '-1' },
    { threshold: '1.2' },
    { maxAge: '10.00001' },
    { timezone: 'invalid' },
    { publicKind: 'TWSE_CLOSE', code: '1101', maxLagDays: '' },
    { publicKind: 'MACRO', lookback: '168', since: '2026-01-01', threshold: '1' },
  ])
    assert.throws(() => publicAlertInput(form(patch)));
});
test('prediction detail panel binds both CLOB sides to its selection and keeps untimed legacy details separate', () => {
  const context = {
    platform: 'polymarket',
    id: '831',
    outcomes: [{ label: 'No' }, { label: 'Actual yes' }],
  };
  for (const quote of ['bookBid', 'bookAsk']) {
    const v = buildPredictionAlertInput(context, form({ outcome: '1', quote, threshold: '.3500' }));
    assert.equal(v.sourceOperation, 'predict.orderbook');
    assert.deepEqual(v.sourceArgs, { platform: 'polymarket', id: '831', outcomeIndex: 1 });
    assert.equal(v.publicTarget.outcomeLabel, 'Actual yes');
    assert.equal(v.publicTarget.side, quote === 'bookBid' ? 'bid' : 'ask');
    assert.equal(v.publicTarget.thresholdText, '0.3500');
  }
  assert.throws(() =>
    buildPredictionAlertInput(
      { ...context, platform: 'kalshi' },
      form({ quote: 'bookAsk', outcome: '0' }),
    ),
  );
  assert.equal(
    buildPredictionAlertInput(context, form({ quote: 'price', outcome: '0' })).sourceOperation,
    'predict.detail',
  );
});
test('three locales show prices, timezone, verified outcome, source links and retained dates only when content is visible', async (t) => {
  for (const target of [stockTarget, bookTarget, secTarget]) {
    const { alert, notification: item } = await preview(t, target);
    for (const lang of ['zh', 'en', 'zh-TW']) {
      const form = render(PublicAlertForm, { busy: false, save: () => {} }, lang);
      assert.match(form, /TWSE/);
      assert.match(form, /Polymarket/);
      const summary = render(PublicAlertDetails, { entry: alert }, lang);
      assert.match(summary, /America\/New_York/);
      const content = render(NotificationItem, { item, hidden: false, onRead: () => {} }, lang);
      assert.match(content, /America\/New_York/);
      assert.doesNotMatch(content, /undefined/);
      if (target === secTarget) {
        assert.match(content, /0000000123-24-000099/);
        assert.match(content, /www.sec.gov/);
      }
      if (target === stockTarget) {
        assert.match(content, /2024-05-08/);
        assert.match(content, /data.gov.tw\/license/);
      }
      if (target === bookTarget) {
        assert.match(content, /0.5/);
        assert.match(content, /#0 Yes/);
      }
      const hidden = render(NotificationItem, { item, hidden: true, onRead: () => {} }, lang);
      assert.doesNotMatch(
        hidden,
        /Alert example|New_York|1102|0000000123|Polymarket|0xaaaa|www.sec.gov|data.gov.tw/,
      );
    }
  }
});
test('earlier event notices still verify count and evidence while contradictory or arbitrary links remain hidden', async (t) => {
  const { notification: item } = await preview(t, secTarget);
  delete item.exactValue;
  const show = () => render(NotificationItem, { item, hidden: false, onRead: () => {} });
  assert.match(show(), /查看 2 条触发记录/);
  assert.match(show(), /受理/);
  item.value = 3;
  assert.doesNotMatch(show(), /www.sec.gov/);
  item.value = 2;
  item.events[0].url = 'https://other.invalid/';
  assert.doesNotMatch(show(), /www.sec.gov|other.invalid/);
  assert.match(show(), /身份无法核实/);
});
