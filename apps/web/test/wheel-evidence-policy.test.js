import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { wheelTimingInput } from '../src/shared/wheel-timing-input.ts';
import {
  buildWheelEvidence,
  buildOrderResourceLinks,
} from '../src/features/inbox/wheel-evidence.ts';
import { buildWheelScenario } from '../src/features/chat/wheel-scenario.ts';
let vite;
let Evidence;
let Fields;
let LocalResources;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ WheelDecisionEvidence: Evidence } = await vite.ssrLoadModule(
    '/src/shared/WheelDecisionEvidence.tsx',
  ));
  ({ LocalOrderResources: LocalResources } = await vite.ssrLoadModule(
    '/src/features/inbox/LocalOrderResources.tsx',
  ));
  ({ WheelEvidenceTimingFields: Fields } = await vite.ssrLoadModule(
    '/src/shared/WheelEvidenceTimingFields.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
function form(values) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}
test('timing input retains explicit source zone and exact age, with no implicit clock or default policy', () => {
  assert.deepEqual(wheelTimingInput(form({})), {});
  assert.deepEqual(
    wheelTimingInput(
      form({
        wheelAsOf: '2026-12-09T08:30:00+08:00',
        wheelMaxAgeMinutes: '0.01',
        checkedAt: '2099-01-01T00:00:00Z',
      }),
    ),
    { asOf: '2026-12-09T08:30:00+08:00', maxAgeMs: 600 },
  );
  for (const values of [
    { wheelAsOf: '2026-12-09T08:30:00' },
    { wheelMaxAgeMinutes: '0' },
    { wheelMaxAgeMinutes: '-1' },
    { wheelMaxAgeMinutes: '1e3' },
    { wheelMaxAgeMinutes: '0.00000001' },
  ])
    assert.throws(() => wheelTimingInput(form(values)));
});
test('CC and CSP forms preserve exact fee text and absent fees remain unknown', () => {
  const values = {
    wheelCurrency: 'USD',
    nominalCost: '10000',
    netPremium: '100',
    shares: '100',
    wheelAsOf: '2026-12-09T00:00:00Z',
    wheelMaxAgeMinutes: '5',
    estimatedFees: '0.000001',
  };
  const scenario = buildWheelScenario(form(values));
  assert.equal(scenario.estimatedFees, '0.000001');
  assert.equal(scenario.dataQuality.maxAgeMs, 300000);
  const order = {
    id: 'option',
    fields: {
      assetClass: 'OPTION',
      side: 'SELL',
      positionEffect: 'OPEN',
      symbol: 'AAA',
      currency: 'USD',
      quantity: 1,
      multiplier: 100,
      strike: '100',
      right: 'CALL',
    },
  };
  const evidence = buildWheelEvidence(order, form(values));
  assert.equal(evidence.estimatedFees, '0.000001');
  assert.equal(evidence.dataQuality.asOf, values.wheelAsOf);
  delete values.estimatedFees;
  assert.equal(buildWheelEvidence(order, form(values)).estimatedFees, undefined);
  const put = buildWheelEvidence(
    { ...order, fields: { ...order.fields, right: 'PUT' } },
    form({
      ...values,
      cash: '10000',
      basis: 'GROSS_SETTLED',
      cashBuffer: '0.000001',
      estimatedFees: '1.000001',
    }),
  );
  assert.equal(put.cashBuffer, '0.000001');
  assert.equal(put.estimatedFees, '1.000001');
});
test('decision evidence displays known failures alongside unknowns, source age, no-action and human state', () => {
  const value = {
    decision: 'BLOCK',
    checks: { data_fresh: 'FAIL', estimated_fees: 'UNKNOWN' },
    freshness: {
      asOf: '2026-12-09T00:00:00Z',
      checkedAt: '2026-12-09T00:01:00Z',
      maxAgeMs: 1000,
      ageMs: 60000,
    },
    blockingReasons: ['expired observation'],
    reviewReasons: ['unknown fees'],
  };
  const html = renderToStaticMarkup(createElement(Evidence, { value }));
  for (const text of [
    '已知失败',
    '未知待核对',
    'expired observation',
    'unknown fees',
    '60,000',
    '1,000',
    '不操作方案',
    '不授权下单',
    'data_fresh',
    'estimated_fees',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<button|confirmationToken/);
  const allowed = renderToStaticMarkup(
    createElement(Evidence, { value: { ...value, decision: 'ALLOW' } }),
  );
  assert.match(allowed, /另行人工确认订单/);
});
test('timing and fee inputs offer examples but no prefilled evidence or checkbox authority', () => {
  const html = renderToStaticMarkup(createElement(Fields, {}));
  assert.match(html, /wheelAsOf/);
  assert.match(html, /estimatedFees/);
  assert.doesNotMatch(html, /value=|checked|<button/);
});

test('research and human order forms preserve exact named cash reserves only after explicit scope acknowledgement', () => {
  const values = {
    wheelCurrency: 'USD',
    cash: '10000',
    cashBasis: 'AVAILABLE',
    basis: 'AVAILABLE',
    cashBuffer: '1',
    cashConfirmed: 'on',
    settledOnlyConfirmed: 'on',
    deductedReservesComplete: 'on',
    deductedReserves: 'old USD 9999.000001',
    obligations: 'old CSP BBB 1 100 100',
    obligationsComplete: 'on',
  };
  const order = {
    id: 'new',
    fields: {
      assetClass: 'OPTION',
      side: 'SELL',
      positionEffect: 'OPEN',
      symbol: 'AAA',
      currency: 'USD',
      quantity: 1,
      multiplier: 100,
      strike: '90',
      right: 'PUT',
    },
  };
  const scenario = buildWheelScenario(form(values));
  const evidence = buildWheelEvidence(order, form(values));
  assert.deepEqual(scenario.cash, evidence.cash);
  assert.deepEqual(evidence.cash.deductedReserves, [
    { obligationId: 'old', currency: 'USD', amount: '9999.000001' },
  ]);
  assert.equal(evidence.existingObligations[0].id, 'old');
  assert.equal(evidence.cash.settledOnlyConfirmed, true);
  assert.equal(
    buildWheelScenario(form({ ...values, deductedReservesComplete: '' })).cash.deductedReserves,
    undefined,
  );
  assert.deepEqual(
    buildWheelScenario(form({ ...values, deductedReserves: '' })).cash.deductedReserves,
    [],
  );
  assert.equal(
    buildWheelEvidence(order, form({ ...values, basis: 'GROSS_SETTLED' })).cash.deductedReserves,
    undefined,
  );
  for (const bad of [
    'old USD -1',
    'old USD 1e3',
    'old USD 0.0000001',
    'old USD 1 extra',
    'old HK 1',
  ])
    assert.throws(() => buildWheelScenario(form({ ...values, deductedReserves: bad })));
});

test('human form preserves named stock reservations and strict explicit local order links', () => {
  const order = {
    id: 'new',
    fields: {
      assetClass: 'OPTION',
      side: 'SELL',
      positionEffect: 'OPEN',
      symbol: 'AAA',
      currency: 'USD',
      quantity: 1,
      multiplier: 100,
      strike: '110',
      right: 'CALL',
    },
  };
  const f = form({
    nominalCost: '20000',
    netPremium: '0',
    shares: '200',
    reservations: 'held AAA 50',
    reservationsComplete: 'on',
  });
  assert.deepEqual(buildWheelEvidence(order, f).stockReservations, [
    { id: 'held', symbol: 'AAA', shares: '50' },
  ]);
  assert.deepEqual(buildOrderResourceLinks(f), []);
  f.append('wheelLocalOrder', JSON.stringify({ orderId: 'active', orderRevision: 3 }));
  assert.throws(() => buildOrderResourceLinks(f));
  f.set('wheelResource:active', 'held');
  assert.deepEqual(buildOrderResourceLinks(f), [
    { orderId: 'active', orderRevision: 3, resourceId: 'held' },
  ]);
  f.set('wheelLocalOrder', JSON.stringify({ orderId: 'active', orderRevision: 3, actor: 'human' }));
  assert.throws(() => buildOrderResourceLinks(f));
  f.set('reservations', 'AAA 50');
  assert.equal(buildWheelEvidence(order, f).stockReservations[0].id, 'review-reservation-0');
});
test('local resource UI requests an explicit read and offers no automatic association or submit', () => {
  const html = renderToStaticMarkup(
    createElement(LocalResources, {
      order: { id: 'new', revision: 2 },
      client: {
        write() {
          throw new Error('unexpected read');
        },
      },
    }),
  );
  assert.match(html, /读取本地活动订单占用/);
  assert.match(html, /不能代替券商完整快照/);
  assert.doesNotMatch(html, /type="submit"|type="hidden"|checked|confirmationToken/);
});
