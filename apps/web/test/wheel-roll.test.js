import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Summary;
let Panel;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const m = await vite.ssrLoadModule('/src/features/inbox/WheelRolls.tsx');
  Summary = m.WheelRollSummary;
  Panel = m.WheelRolls;
});
after(async () => {
  await vite?.close();
});
test('roll UI separates forecast from actual and preserves unknown/partial/cancel states', () => {
  const leg = {
    id: 'order<script>',
    revision: 2,
    fields: { expiration: '2027-01-15', strike: '100', quantity: 2, multiplier: 100 },
    state: 'CANCEL_PENDING',
    brokerStatus: 'Submitted',
    filledQuantity: 1,
    remainingQuantity: 1,
    completeSnapshot: true,
    terminal: false,
  };
  const html = renderToStaticMarkup(
    createElement(Summary, {
      view: {
        record: { id: 'roll', revision: 1, symbol: 'SYN', reviewedAt: '2026-12-11T00:00Z' },
        current: {
          close: leg,
          open: { ...leg, filledQuantity: null, remainingQuantity: null, completeSnapshot: false },
          ledgerRevision: 1,
        },
        observationHash: 'a'.repeat(64),
        needsRecheck: true,
        identityValid: true,
        changes: ['LEDGER'],
        progress: 'UNRESOLVED',
        estimate: {
          closeDebitCents: '25000',
          openCreditCents: '50000',
          feesCents: '250',
          netCreditCents: '24750',
        },
      },
      onRecheck: () => {},
    }),
  );
  assert.match(html, /247.50 USD/);
  assert.match(html, /实际费用和实际净额未知/);
  assert.match(html, /未知.*未知/);
  assert.match(html, /撤单处理中/);
  assert.match(html, /订单或成本已变化/);
  assert.match(html, /不保证同时成交/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /order&lt;script&gt;/);
  const form = renderToStaticMarkup(
    createElement(Panel, { client: {}, accountId: 'DU1', orders: [] }),
  );
  assert.match(form, /保存双腿关联/);
  assert.equal((form.match(/value=""/g) || []).length, 4);
  assert.match(form, /disabled=""/);
});
