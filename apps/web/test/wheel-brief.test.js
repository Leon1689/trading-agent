import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildWheelBrief } from '../../../packages/domain/src/wheel-brief.ts';
import { wheelFixture } from '../../../packages/trading/test/wheel-brief-fixture.js';
let vite;
let view;
let workbench;
let workspace;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  view = (await vite.ssrLoadModule('/src/features/positions/WheelHoldingsBrief.tsx'))
    .WheelHoldingsBrief;
  workbench = (await vite.ssrLoadModule('/src/features/chat/TaskWorkbench.tsx')).TaskWorkbench;
  workspace = (await vite.ssrLoadModule('/src/features/positions/PortfolioBrief.tsx'))
    .PortfolioBrief;
});
after(async () => {
  await vite?.close();
});
const client = {
  write: () => assert.fail('unexpected automatic request'),
  get: () => assert.fail('unexpected automatic request'),
};
test('Wheel summary displays cost and expiry separately, masks private values and offers read-only research actions', () => {
  const f = wheelFixture();
  const value = buildWheelBrief(f.snapshot, f.ledger);
  const html = renderToStaticMarkup(
    createElement(view, { value, hidden: false, onResearch: () => {} }),
  );
  for (const text of [
    '52.5',
    '4500',
    '2026-12-18',
    'CC滚动',
    'CSP',
    '快照可用覆盖股数',
    '账本业务时点未知',
  ])
    assert.ok(html.includes(text), text);
  const hidden = renderToStaticMarkup(
    createElement(view, { value, hidden: true, onResearch: () => {} }),
  );
  assert.doesNotMatch(hidden, /DU-WHEEL-SYNTHETIC|52\.5|4500|TEST-CALL|研究 TEST/);
});
test('position research fixes account, symbol and snapshot with no unrelated order picker or automatic requests', () => {
  const html = renderToStaticMarkup(
    createElement(workbench, {
      client,
      scopes: ['compute'],
      accountId: 'DU-WHEEL-SYNTHETIC',
      fixedWheelContext: {
        accountId: 'DU-WHEEL-SYNTHETIC',
        snapshotId: 'fixed-123',
        symbol: 'TEST',
        kind: 'cc',
      },
      onResult: () => {},
    }),
  );
  assert.match(html, /readOnly="" name="snapshotId" value="fixed-123"/);
  assert.match(html, /readOnly="" name="symbol" value="TEST"/);
  assert.doesNotMatch(html, /选择任务|拟定订单/);
});
test('portfolio brief asks for separate ledger permission and does not fetch on render', () => {
  const html = renderToStaticMarkup(
    createElement(workspace, {
      client,
      accountId: 'DU1',
      snapshot: '',
      hidden: false,
      onSnapshotRead: async () => {},
    }),
  );
  assert.match(html, /允许本次读取已绑定个人账本/);
  assert.doesNotMatch(html, /checked=""/);
});
