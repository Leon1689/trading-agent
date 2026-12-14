import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { reconciliationInput } from '../src/features/inbox/reconciliation-input.ts';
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
  details = (await vite.ssrLoadModule('/src/features/inbox/ExecutionObservationDetails.tsx'))
    .ExecutionObservationDetails;
  input = (await vite.ssrLoadModule('/src/features/inbox/ExecutionObservationInput.tsx'))
    .ExecutionObservationInput;
});
after(async () => {
  await vite?.close();
});
test('registry form defaults off and has no preset source or environment authorization', () => {
  const html = renderToStaticMarkup(createElement(input, { disabled: false }));
  assert.match(html, /跨快照成交登记/);
  assert.doesNotMatch(html, /checked=""|executionEnvironment|executionNamespace|executionProvider/);
});
test('source declaration requires explicit original namespace, environment and human acknowledgment', () => {
  const form = new FormData();
  for (const [k, v] of Object.entries({
    accountId: 'DU1',
    snapshotId: 's1',
    accountScopeConfirmed: 'on',
    bindings: '',
    observeExecutions: 'on',
    executionProvider: 'IBKR',
    executionEnvironment: 'LOCAL_SIM',
    executionNamespace: 'source-a',
  }))
    form.set(k, v);
  const snapshots = [{ id: 's1', accountId: 'DU1' }];
  assert.throws(() => reconciliationInput(form, 1, snapshots));
  form.set('executionConfirmed', 'on');
  assert.equal(reconciliationInput(form, 1, snapshots).executionNamespace.namespace, 'source-a');
  form.delete('executionEnvironment');
  assert.throws(() => reconciliationInput(form, 1, snapshots));
  form.delete('observeExecutions');
  assert.equal(reconciliationInput(form, 1, snapshots).executionNamespace, undefined);
});
test('conflict details retain exact original values and source references without approval controls', () => {
  const report = {
    namespace: { provider: 'IBKR', environment: 'LOCAL_SIM', namespace: 'fixture' },
    summary: { uniqueKeys: 1, conflicts: 1, unresolved: 1 },
    items: [
      {
        key: 'key',
        revision: 2,
        status: 'CONFLICT',
        identity: { executionId: 'e1', accountId: 'DU1', source: '<script>unsafe</script>' },
        variants: [
          {
            fingerprint: 'a',
            facts: { price: '50.010', commission: null },
            references: [
              {
                snapshotId: 'fixed',
                snapshotRevision: 1,
                rowIndex: 0,
                firstReportId: 'report-original',
              },
            ],
          },
          { fingerprint: 'b', facts: { price: '51.01' }, references: [] },
        ],
      },
    ],
    unresolved: [{ rowIndex: 1, reason: 'ACCOUNT_MISMATCH', facts: { accountId: 'different' } }],
  };
  const html = renderToStaticMarkup(createElement(details, { report }));
  for (const text of [
    '50.010',
    '51.01',
    'report-original',
    'USER_DECLARED',
    '内容冲突',
    'ACCOUNT_MISMATCH',
    '&lt;script&gt;',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script>|Human in the loop|确认下单|自动过账/);
});

test('human resolution starts without a selection or consent and keeps exact fingerprints separate from order approval', async () => {
  const { ExecutionResolutionControl } = await vite.ssrLoadModule(
    '/src/features/inbox/ExecutionResolutionControl.tsx',
  );
  const item = {
    key: 'a'.repeat(64),
    revision: 2,
    status: 'CONFLICT',
    variants: [{ fingerprint: 'b'.repeat(64) }, { fingerprint: 'c'.repeat(64) }],
  };
  const html = renderToStaticMarkup(
    createElement(ExecutionResolutionControl, {
      item,
      reportId: 'report',
      reportRevision: 1,
      controls: {
        client: {
          get: () => assert.fail('automatic read'),
          write: () => assert.fail('automatic write'),
        },
        disabled: false,
        onApplied: () => assert.fail('automatic apply'),
      },
    }),
  );
  assert.match(html, /value="" selected=""/);
  assert.match(html, /原始版本或撤销/);
  assert.match(html, /新增观测使旧选择失效/);
  assert.ok(html.includes('b'.repeat(64)));
  assert.doesNotMatch(html, /checked=""|本人确认保存裁决|Human in the loop|value="REVOKE"/);
  const withdrawal = renderToStaticMarkup(
    createElement(ExecutionResolutionControl, {
      item: { ...item, resolution: { action: 'SELECT', revision: 1 } },
      reportId: 'report',
      reportRevision: 1,
      controls: { client: {}, disabled: true, onApplied() {} },
    }),
  );
  assert.match(withdrawal, /value="REVOKE"/);
  assert.match(withdrawal, /fieldset disabled=""/);
  assert.doesNotMatch(withdrawal, /checked=""/);
});
test('old observation versions retain the human decision and clearly disclose when a later observation invalidates it', () => {
  const report = {
    namespace: { provider: 'IBKR', environment: 'LOCAL_SIM', namespace: 'fixture' },
    summary: { uniqueKeys: 1, conflicts: 1, unresolved: 0 },
    items: [
      {
        key: 'key',
        revision: 3,
        status: 'CONFLICT',
        identity: { executionId: 'e1', accountId: 'DU1', source: 'RAW_原文' },
        variants: [
          {
            fingerprint: 'a',
            facts: { quantity: '2.00000001', commission: '0.01' },
            references: [],
          },
        ],
        resolution: {
          revision: 1,
          observationRevision: 2,
          action: 'SELECT',
          selectedFingerprint: 'a',
          note: 'RAW_人工依据',
        },
      },
    ],
    unresolved: [],
  };
  const html = renderToStaticMarkup(createElement(details, { report }));
  for (const text of ['新观测已使选择失效', 'RAW_原文', 'RAW_人工依据', '2.00000001', '0.01'])
    assert.ok(html.includes(text));
  assert.doesNotMatch(html, /本人确认保存裁决/);
});
