import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
import { budget } from '../../../packages/trading/test/execution-protection-fixture.js';
let Fields;
let Review;
let Details;
let i18n;
let inputModule;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const module = await vite.ssrLoadModule('/src/features/inbox/ExecutionProtection.tsx');
  Fields = module.ProtectionFields;
  Review = module.ExecutionProtectionReview;
  Details = module.ProtectionDetails;
  i18n = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  inputModule = await vite.ssrLoadModule('/src/features/inbox/execution-budget-input.ts');
});
after(async () => {
  await vite?.close();
});

test('execution protection form converts exact dollars and basis points and never supplies default investing limits', () => {
  const data = {
    cash: '7000',
    fee: '1',
    shares: 'TEST 300',
    frequency: '5',
    minutes: '1',
    ack: 'on',
    status: 'ACTIVE',
    protect: 'on',
    pauseNav: '8000',
    maxGross: '3000',
    minCash: '1000',
    maxDrawdownBps: '1000',
    maxAgeSeconds: '300',
    ackProtect: 'on',
  };
  const parse = (patch = {}) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ ...data, ...patch })) if (v !== undefined) f.set(k, v);
    return inputModule.executionBudgetInput(f, 'DU1', 0);
  };
  assert.deepEqual(parse(), budget);
  assert.equal(parse({ minCash: '0.01' }).protection.minCashMinor, '1');
  for (const patch of [
    { maxDrawdownBps: '1e3' },
    { maxDrawdownBps: '0' },
    { maxAgeSeconds: '3601' },
    { maxGross: '0' },
    { minCash: '0.001' },
    { ackProtect: undefined },
    { guardAction: 'REMOVE' },
    { pauseNav: '-80' },
  ])
    assert.throws(() => parse(patch));
  const removed = parse({ guardAction: 'REMOVE', status: 'PAUSED' });
  assert.equal(removed.removeProtection, true);
  assert.equal(removed.protection, undefined);
  const reset = parse({ guardAction: 'RESET', status: 'PAUSED' });
  assert.equal(reset.resetProtection, true);
  assert.equal(parse({ protect: undefined, ackProtect: undefined }).protection, undefined);
});
test('execution protection review renders exact amounts, elapsed risk and synthetic disclaimers in all three languages without granting consent', () => {
  const policy = { ...budget, id: 'DU1', revision: 2, status: 'PAUSED' };
  for (const [language, word] of [
    ['zh', '合成快照'],
    ['en', 'Synthetic snapshot'],
    ['zh-TW', '合成快照'],
  ]) {
    const render = (component, props) =>
      renderToStaticMarkup(
        createElement(i18n.LanguageProvider, { language }, createElement(component, props)),
      );
    const html = render(Fields, { policy });
    assert.match(html, /guardAction/);
    assert.match(html, /8000.00/);
    const gate = render(Review, { policy, client: {}, selectionRevision: 3 });
    assert.equal((gate.match(/disabled/g) ?? []).length, 2);
    assert.doesNotMatch(gate, /checked=|1000000|PRIVATE-/);
    const report = {
      source: 'SYNTHETIC_FIXTURE',
      revision: 12,
      expiresAt: '2031-12-15T10:20:00Z',
      positionCount: 1,
      status: 'BLOCKED',
      issues: ['DRAWDOWN', 'CASH', 'OPEN_ORDERS'],
      netMinor: '-33',
      peakMinor: '900719925474099301',
      grossMinor: '19',
      cashMinor: '0',
      settledMinor: '0',
      availableMinor: '0',
      freeMinor: '-2201',
    };
    const body = render(Details, { report });
    assert(body.includes(word));
    assert.match(body, /-0\.33/);
    assert.match(body, /9007199254740993\.01/);
    assert.match(body, /-22\.01/);
    assert.doesNotMatch(body, /Human in the loop|<button/);
    if (language === 'en') assert.doesNotMatch(body, /[\u4e00-\u9fff]/);
  }
});
