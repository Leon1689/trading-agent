import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { reconciliationInput } from '../src/features/inbox/reconciliation-input.ts';
let vite;
let details;
let center;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  details = (await vite.ssrLoadModule('/src/features/inbox/ReconciliationDetails.tsx'))
    .ReconciliationDetails;
  center = (await vite.ssrLoadModule('/src/features/inbox/ReconciliationCenter.tsx'))
    .ReconciliationCenter;
});
after(async () => {
  await vite?.close();
});
function form() {
  return new FormData();
}
test('create input preserves explicit identity and refuses swapped snapshots, duplicate maps and inferred consent', () => {
  const f = form();
  f.set('accountId', 'DU1');
  f.set('snapshotId', 's1');
  f.set('bindings', 'TEST 101 USD');
  f.set('accountScopeConfirmed', 'on');
  const snapshots = [{ id: 's1', accountId: 'DU1' }];
  const result = reconciliationInput(f, 7, snapshots);
  assert.equal(result.ledgerRevision, 7);
  assert.deepEqual(result.bindings, [{ symbol: 'TEST', instrumentId: '101', currency: 'USD' }]);
  assert.throws(() => reconciliationInput(f, 7, [{ id: 's1', accountId: 'DU2' }]));
  f.delete('accountScopeConfirmed');
  assert.throws(() => reconciliationInput(f, 7, snapshots));
  f.set('accountScopeConfirmed', 'on');
  f.set('bindings', 'TEST 101 USD\nTEST 102 USD');
  assert.throws(() => reconciliationInput(f, 7, snapshots));
  f.set('bindings', 'TEST 101 CAD');
  assert.throws(() => reconciliationInput(f, 7, snapshots));
});
test('detail renders differences, unknown executions, stale provenance and preserved human note without order or posting actions', () => {
  const report = {
    id: 'r1',
    revision: 2,
    accountId: 'DU1',
    snapshotId: 's1',
    snapshotRevision: 1,
    ledgerRevision: 7,
    source: 'synthetic',
    inputAuthority: 'SYNTHETIC_FIXTURE',
    receivedAt: null,
    stale: true,
    status: 'REVIEWED',
    summary: { positionDifferences: 1, positionUnresolved: 1, executionIssues: 1 },
    positions: [{ symbol: 'TEST', difference: '-0.000001', status: 'DIFFERENCE' }],
    executions: [{ executionId: 'bad-id', status: 'CONFLICTING_DUPLICATES' }],
    orderFills: [],
    limitations: [
      'CASH_TAX_COST_OPTIONS_AND_CORPORATE_ACTIONS_NOT_RECONCILED',
      'EXECUTIONS_UNAVAILABLE',
    ],
    missing: ['asOf'],
    review: { note: '<script>private note</script>', at: '2026-12-08T12:00:00Z' },
  };
  const html = renderToStaticMarkup(createElement(details, { report }));
  for (const text of [
    '-0.000001',
    '重复成交记录冲突',
    '报告已过期',
    '数据时点：未知',
    '不能按零成交处理',
    '&lt;script&gt;',
    '不修改账本',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script>|Human in the loop|确认下单/);
});
test('reconciliation center begins closed and reads no report or source until separately authorized', () => {
  const client = {
    get: () => assert.fail('automatic read'),
    write: () => assert.fail('automatic write'),
  };
  const html = renderToStaticMarkup(
    createElement(center, {
      client,
      summaries: [{ id: 'private-report', accountId: 'DU1' }],
      onChange: async () => {},
    }),
  );
  assert.match(html, /打开对账工作区/);
  assert.doesNotMatch(html, /private-report|DU1|<form/);
});
