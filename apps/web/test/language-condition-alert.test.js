import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let translator;
let components;
let inputs;
let ErrorNotice;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  components = {
    ...(await vite.ssrLoadModule('/src/features/positions/ConditionalWorkspace.tsx')),
    ...(await vite.ssrLoadModule('/src/features/inbox/PredictionPriceAlert.tsx')),
    ...(await vite.ssrLoadModule('/src/features/inbox/MonitoringPanel.tsx')),
  };
  inputs = {
    ...(await vite.ssrLoadModule('/src/features/positions/conditional-input.ts')),
    ...(await vite.ssrLoadModule('/src/features/inbox/prediction-alert-input.ts')),
    ...(await vite.ssrLoadModule('/src/features/inbox/market-alert-input.ts')),
  };
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, Component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(Component, props)));
const noAction = () => assert.fail('Rendering never authorizes an operation');
const client = { get: noAction, write: noAction };
const form = (values) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};
test('conditional locales preserve fixed option identity, USD units, explicit fees and raw quote authority without operations', () => {
  const contract = {
    underlying: 'AAA',
    right: 'CALL',
    expiration: '2026-12-18',
    strike: '100.00',
    multiplier: 10,
    standardDeliverableVerified: true,
  };
  const order = {
    accountId: null,
    symbol: 'AAA-OPTION',
    assetClass: 'OPTION',
    side: 'SELL',
    positionEffect: 'CLOSE',
    quantity: 2,
    type: 'LIMIT',
    limitPrice: '1.23',
    currency: 'USD',
    timeInForce: 'GTC',
    session: 'REGULAR',
    estimatedFees: '0.00',
    contract,
  };
  const quote = {
    symbol: order.symbol,
    assetClass: 'OPTION',
    currency: 'USD',
    priceUnit: 'USD_PER_UNDERLYING_UNIT',
    contract,
    price: '1.25',
    asOf: '2026-12-12T00:00:00.000Z',
    source: '原始source {id}',
    synthetic: false,
  };
  const record = {
    id: 'original-condition',
    name: '原始规则 {seconds}',
    revision: 2,
    kind: 'SINGLE',
    status: 'ARMED',
    accountId: null,
    symbol: order.symbol,
    assetClass: 'OPTION',
    currency: 'USD',
    priceUnit: quote.priceUnit,
    maxAgeMs: 300000,
    expiresAt: '2026-12-13T00:00:00.000Z',
    createdAt: quote.asOf,
    mode: 'LOCAL_CONDITIONAL_PREVIEW',
    reservesResources: false,
    submitsOrder: false,
    requiresHumanConfirmation: true,
    lastQuote: quote,
    legs: [{ id: 'leg-1', type: 'STOP_LIMIT', triggerPrice: '1.00', status: 'ARMED', order }],
  };
  const before = structuredClone(record);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.ConditionalRecord, {
      record,
      disabled: false,
      onCancel: noAction,
      onEvaluate: noAction,
    });
    for (const raw of [
      '原始规则 {seconds}',
      '原始source {id}',
      'AAA-OPTION',
      'USD_PER_UNDERLYING_UNIT',
      '100.00',
      '1.23',
      '0.00',
      '2026-12-18',
      'tabindex="0"',
      'name="acknowledged"',
    ])
      assert(html.includes(raw), raw);
    const create = render(language, components.ConditionalCreate, {
      accounts: [],
      disabled: false,
      onCreate: noAction,
    });
    for (const key of [
      'quantity',
      'timeInForce',
      'expiresAt',
      'maxAgeSeconds',
      'trigger-0',
      'limit-0',
      'fees-0',
    ])
      assert(create.includes('name="' + key + '"'));
    assert(create.includes('value="SELL"'));
    assert(!create.includes('confirmationToken'));
  }
  assert.match(
    render('en', components.ConditionalRecord, {
      record,
      disabled: false,
      onCancel: noAction,
      onEvaluate: noAction,
    }),
    /without authorizing trading/,
  );
  assert.match(
    render('zh-TW', components.ConditionalRecord, {
      record,
      disabled: false,
      onCancel: noAction,
      onEvaluate: noAction,
    }),
    /本人材料未獨立核實/,
  );
  assert.match(
    render('en', components.ConditionalCreate, {
      accounts: [],
      disabled: false,
      onCreate: noAction,
    }),
    /enter 0 for no fees/,
  );
  assert.deepEqual(record, before);
});
test('prediction and monitoring translations preserve source outcomes, numeric action values, dedup limits and per-order approval', () => {
  const value = {
    platform: 'kalshi',
    id: 'SOURCE-ID',
    title: '原文',
    outcomes: [{ label: '原始 Yes {field}' }, { label: '原始 No' }],
  };
  const before = structuredClone(value);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.PredictionPriceAlert, { value, client });
    for (const raw of [
      'SOURCE-ID',
      '原始 Yes {field}',
      'value="price"',
      'value="bid"',
      'value="ask"',
      'value="gte"',
      'value="lte"',
      'inputMode="decimal"',
    ])
      assert(html.includes(raw), raw);
    const monitoring = render(language, components.MonitoringPanel, { client });
    assert(monitoring.includes('10000'));
    assert(monitoring.includes('Human in the loop'));
  }
  assert.match(
    render('en', components.PredictionPriceAlert, { value, client }),
    /not 60 percentage points/,
  );
  assert.match(render('en', components.MonitoringPanel, { client }), /not automatically forgotten/);
  assert.match(render('zh-TW', components.MonitoringPanel, { client }), /不保證涵蓋所有新聞/);
  assert.match(
    render('en', components.PredictionPriceAlert, { value: {}, client }),
    /cannot be configured/,
  );
  assert.match(
    render('en', components.PredictionPriceAlert, { value, client }),
    /Comparison direction/,
  );
  assert.deepEqual(value, before);
});
test('alert times localize only explicit instants across DST while typed local form errors cannot translate raw server text', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const locale = language === 'zh' ? 'zh-CN' : language;
    for (const at of ['2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z']) {
      const expected = new Intl.DateTimeFormat(locale, {
        timeZone: 'America/New_York',
        dateStyle: 'medium',
        timeStyle: 'long',
      }).format(new Date(at));
      assert.equal(
        inputs.alertLocalTime(at, 'America/New_York', locale, t),
        expected + ' · America/New_York',
      );
    }
    assert.equal(inputs.alertLocalTime(null, 'UTC', locale, t), t('未知'));
    assert(
      inputs
        .alertLocalTime('2026-12-12T00:00:00Z', 'Invalid/Zone', locale, t)
        .includes('2026-12-12T00:00:00Z'),
    );
    const errors = [];
    for (const action of [
      () => inputs.conditionalCreateInput(form({ quantity: '1e2' })),
      () =>
        inputs.buildPredictionAlertInput(
          { id: 'x', platform: 'kalshi', outcomes: [{ label: 'Yes' }] },
          form({ outcome: '0', quote: 'price' }),
        ),
      () => inputs.stockAlertInput(form({ interval: 'NaN' })),
    ])
      try {
        action();
        assert.fail('Must reject');
      } catch (error) {
        errors.push(error);
      }
    for (const error of errors) {
      assert.equal(error.name, 'UiInputError');
      const local = render(language, ErrorNotice, { error });
      const raw = render(language, ErrorNotice, { error: new Error(error.message) });
      if (language !== 'zh') assert.notEqual(local, raw);
      assert(raw.includes(error.message));
    }
  }
  assert.match(
    inputs.alertLocalTime('2026-12-12T00:00:00Z', undefined, 'en', translator('en')),
    /not configured/,
  );
});
