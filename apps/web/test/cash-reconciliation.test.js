import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let details;
let input;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  details = (await vite.ssrLoadModule('/src/features/inbox/CashReconciliationDetails.tsx'))
    .CashReconciliationDetails;
  input = (await vite.ssrLoadModule('/src/features/inbox/CashEvidenceInput.tsx')).CashEvidenceInput;
});
after(async () => {
  await vite?.close();
});
const movement = {
  eventId: '<script>source</script>',
  accountId: 'DU1',
  currency: 'USD',
  at: '2026-12-08T09:00:00Z',
  netAmount: '99.99',
  kind: 'DEPOSIT',
  sourceRef: 'statement & source',
};
const row = {
  currency: 'USD',
  status: 'DIFFERENCE_DECLARED',
  authority: 'USER_DECLARED_EVIDENCE',
  basis: 'SEPARATELY_BOOKED_NET_CASH_MOVEMENTS',
  opening: { balance: '1000', asOf: '2026-12-08T00:00:00Z', sourceRef: 'fixture' },
  closingAt: '2026-12-08T10:00:00Z',
  declaredComplete: true,
  observedCash: '1100',
  expectedCash: '1099.99',
  netMovements: '99.99',
  difference: '0.01',
  inputCount: 2,
  uniqueCount: 1,
  duplicateCount: 1,
  issues: [],
  events: [
    {
      ...movement,
      occurrences: 2,
      status: 'INCLUDED',
      issues: [],
      observations: [movement, movement],
    },
  ],
};
test('cash report displays exact difference, explicit evidence authority and every original observation safely', () => {
  const html = renderToStaticMarkup(createElement(details, { rows: [row] }));
  for (const value of [
    '1099.99',
    '0.01',
    '按声明范围存在差额',
    '不证明券商历史完整',
    '重复观测',
    'statement &amp; source',
  ])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /<script>/);
  assert.equal((html.match(/&lt;script&gt;source/g) || []).length, 2);
});
test('zero observed cash is not missing and unresolved calculations are not presented as zero', () => {
  const html = renderToStaticMarkup(
    createElement(details, {
      rows: [
        {
          ...row,
          status: 'UNRESOLVED',
          observedCash: '0',
          expectedCash: null,
          netMovements: null,
          difference: null,
          issues: ['CASH_EVENT_ID_CONFLICT'],
        },
      ],
    }),
  );
  assert.match(html, /现金核对未决/);
  assert.match(html, /相同事件ID内容冲突/);
  assert.match(html, />0 USD</);
  assert.match(html, /未决 USD/);
});
test('cash evidence is opt-in with no template data, file reads or implicit completion during render', () => {
  let calls = 0;
  const html = renderToStaticMarkup(
    createElement(input, {
      disabled: false,
      onChange() {
        calls++;
      },
    }),
  );
  assert.equal(calls, 0);
  assert.doesNotMatch(html, /type="file"|value="USD"|checked=""/);
  assert.match(html, /期初余额与逐笔已入账净现金流由我提供/);
});
