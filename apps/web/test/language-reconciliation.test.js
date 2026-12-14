import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let ErrorNotice;
let components;
let readCashMovementCsv;
let reconciliationInput;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
  components = {};
  for (const name of [
    'ReconciliationCenter',
    'ReconciliationDetails',
    'CashReconciliationDetails',
    'ExecutionObservationInput',
    'ExecutionObservationDetails',
    'ExecutionResolutionControl',
    'CashEvidenceInput',
  ])
    Object.assign(components, await vite.ssrLoadModule('/src/features/inbox/' + name + '.tsx'));
  ({ readCashMovementCsv } = await vite.ssrLoadModule('/src/features/inbox/cash-csv-input.ts'));
  ({ reconciliationInput } = await vite.ssrLoadModule(
    '/src/features/inbox/reconciliation-input.ts',
  ));
});
after(async () => {
  await vite?.close();
});
const render = (language, Component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(Component, props)));
const noAction = () => assert.fail('Presentation must not trigger data access or confirmation');
const controls = {
  client: { get: noAction, write: noAction },
  disabled: false,
  onApplied: noAction,
};
const item = {
  key: 'a'.repeat(64),
  revision: 3,
  status: 'CONFLICT',
  identity: { executionId: 'exec-raw', accountId: 'DU1234', source: 'RAW_SOURCE' },
  variants: [
    {
      fingerprint: 'b'.repeat(64),
      facts: { price: '50.01000001', commission: null, raw: '<script>RAW_原文 {row}</script>' },
      references: [
        { snapshotId: 'fixed-raw', snapshotRevision: 7, rowIndex: 2, firstReportId: 'first-raw' },
      ],
    },
  ],
  resolution: {
    revision: 2,
    observationRevision: 2,
    action: 'SELECT',
    selectedFingerprint: 'b'.repeat(64),
    note: 'RAW_本人意见 {row}',
  },
};
const observations = {
  namespace: { provider: 'IBKR', environment: 'LOCAL_SIM', namespace: 'fixture' },
  summary: { uniqueKeys: 1, conflicts: 1, unresolved: 1 },
  items: [item],
  unresolved: [{ rowIndex: 7, reason: 'RAW_REASON', facts: { price: null } }],
};
const movement = {
  eventId: 'event-raw',
  accountId: 'DU1234',
  currency: 'USD',
  at: '2026-12-12T01:23:45.123+08:00',
  netAmount: '-0.00000001',
  kind: 'FEE',
  sourceRef: 'RAW_现金来源 {row}',
};
const cash = {
  currency: 'USD',
  status: 'DIFFERENCE_DECLARED',
  opening: { balance: '0.00000001', asOf: '2026-12-12T00:00:00+08:00', sourceRef: 'RAW_OPENING' },
  closingAt: '2026-12-12T02:00:00+08:00',
  declaredComplete: false,
  observedCash: '0.00000001',
  netMovements: '-0.00000001',
  expectedCash: '0',
  difference: '0.00000001',
  inputCount: 2,
  uniqueCount: 1,
  duplicateCount: 1,
  issues: ['CASH_HISTORY_NOT_DECLARED_COMPLETE', 'RAW_CASH_REASON'],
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
const report = {
  id: 'report-raw',
  revision: 2,
  accountId: 'DU1234',
  snapshotId: 'fixed-raw',
  snapshotRevision: 7,
  ledgerRevision: 8,
  source: 'RAW_SOURCE',
  inputAuthority: 'SYNTHETIC_FIXTURE',
  asOf: '2026-12-12T02:00:00+08:00',
  receivedAt: null,
  stale: true,
  status: 'REVIEWED',
  summary: { positionDifferences: 1, positionUnresolved: 1, executionIssues: 1 },
  positions: [
    { symbol: 'AAA', difference: '-0.000001', status: 'DIFFERENCE', reason: 'RAW_POSITION_REASON' },
  ],
  executions: [{ executionId: 'exec-raw', status: 'CONFLICTING_DUPLICATES', price: '50.01000001' }],
  orderFills: [],
  limitations: ['NO_AUTOMATIC_LEDGER_POSTING', 'EXECUTIONS_UNAVAILABLE', 'RAW_LIMIT'],
  missing: ['RAW_MISSING'],
  review: { note: 'RAW_复核 <b>意见</b> {row}', at: '2026-12-12T02:00:00+08:00' },
  cash: [cash],
  executionObservations: observations,
};
test('reconciliation languages preserve precise money, source timestamps, conflicts and raw notes while localizing limits without offering stale decisions', () => {
  const before = JSON.stringify(report);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.ReconciliationDetails, {
      report,
      resolutionControls: controls,
    });
    for (const raw of [
      '50.01000001',
      '-0.00000001',
      '0.00000001',
      '-0.000001',
      '2026-12-12T01:23:45.123+08:00',
      'DU1234',
      'RAW_REASON',
      'RAW_LIMIT',
      'RAW_本人意见 {row}',
      'RAW_现金来源 {row}',
      'RAW_复核 &lt;b&gt;意见&lt;/b&gt; {row}',
      '&lt;script&gt;RAW_原文 {row}&lt;/script&gt;',
    ])
      assert(html.includes(raw), raw);
    assert(!html.includes('<script>'));
    assert(!html.includes('name="selected"'));
    assert(!html.includes('confirmationToken'));
    if (language === 'en')
      for (const text of [
        'This report is stale',
        'New observations invalidated the selection',
        'does not prove complete broker history',
        'Counted once (2 observations)',
        'cannot treat it as zero executions',
      ])
        assert(html.includes(text), text);
    if (language === 'zh-TW') assert(html.includes('現金核對'));
  }
  assert.equal(JSON.stringify(report), before);
});
test('localized permission gates and resolution selectors retain empty opt-in defaults and exact fingerprints without reading or writing', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const center = render(language, components.ReconciliationCenter, {
      client: controls.client,
      summaries: [{ id: 'private', accountId: 'DU1234' }],
      onChange: noAction,
    });
    assert(!center.includes('private'));
    assert(!center.includes('DU1234'));
    assert(!center.includes('<form'));
    for (const Component of [components.CashEvidenceInput, components.ExecutionObservationInput]) {
      const html = render(language, Component, { disabled: false, onChange: noAction });
      assert(!html.includes('checked=""'));
      assert(!html.includes('type="file"'));
      assert(!html.includes('executionProvider'));
    }
    const decision = render(language, components.ExecutionResolutionControl, {
      item,
      reportId: 'report-raw',
      reportRevision: 2,
      controls,
    });
    assert(decision.includes('value="" selected=""'));
    assert(decision.includes('value="REVOKE"'));
    assert(decision.includes('b'.repeat(64)));
    assert(!decision.includes('checked=""'));
    assert(!decision.includes('Human in the loop'));
    if (language === 'en')
      assert(decision.includes('New observations invalidate the old selection'));
  }
});
test('localized pagination does not expose hidden rows or erase unknown evidence codes', () => {
  const paged = {
    ...report,
    cash: [],
    executionObservations: undefined,
    positions: Array.from({ length: 51 }, (_, i) => ({
      symbol: 'ROW' + i,
      status: 'RAW_UNKNOWN_STATUS',
    })),
    executions: [],
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, components.ReconciliationDetails, { report: paged });
    assert(html.includes('ROW49'));
    assert(!html.includes('ROW50'));
    assert(html.includes('RAW_UNKNOWN_STATUS'));
    if (language === 'en') {
      assert(html.includes('Previous page'));
      assert(html.includes('Next page'));
      assert(
        !/[\u3400-\u9fff]/.test(html.replace('RAW_复核 &lt;b&gt;意见&lt;/b&gt; {row}', '')),
        html,
      );
    }
  }
});
test('cash CSV parser failures translate by structured type and row while raw server text, exact values and schema validation stay intact', () => {
  const header = 'eventId,accountId,currency,at,netAmount,kind,sourceRef\n';
  const bytes = (text) => new TextEncoder().encode(text).buffer;
  const bad = [
    new Uint8Array([0xff]).buffer,
    bytes(''),
    bytes('bad\n'),
    bytes(header + 'a,b\n'),
    bytes(header + 'e,DU1234,USD,2026-12-12T00:00:00Z,=1,FEE,source\n'),
    bytes(header + '"unclosed'),
    bytes(header + 'a"b'),
    bytes(header + '"a"x'),
  ];
  for (const source of bad) {
    let error;
    try {
      readCashMovementCsv(source);
    } catch (caught) {
      error = caught;
    }
    assert.equal(error?.name, 'UiInputError');
    for (const language of ['zh', 'en', 'zh-TW']) {
      const local = render(language, ErrorNotice, { error });
      const raw = render(language, ErrorNotice, { error: new Error(error.message) });
      assert(raw.includes(error.message));
      if (language === 'en') assert.notEqual(local, raw);
    }
  }
  assert.throws(
    () => readCashMovementCsv(bad[3]),
    (error) => error.values.row === 2,
  );
  const exact = readCashMovementCsv(
    bytes(header + 'raw,DU1234,USD,2026-12-12T01:23:45.123+08:00,-0.00000001,FEE,RAW_原文 {row}\n'),
  );
  assert.equal(exact[0].netAmount, '-0.00000001');
  assert.equal(exact[0].at, '2026-12-12T01:23:45.123+08:00');
  assert.equal(exact[0].sourceRef, 'RAW_原文 {row}');
  const f = new FormData();
  f.set('accountId', 'DU1234');
  f.set('snapshotId', 'snap');
  f.set('bindings', 'AAA 101 USD');
  f.set('accountScopeConfirmed', 'on');
  const result = reconciliationInput(f, 8, [{ id: 'snap', accountId: 'DU1234' }]);
  assert.equal(result.ledgerRevision, 8);
  assert.deepEqual(result.allowedScopes, ['broker', 'ledger']);
  f.delete('accountScopeConfirmed');
  let error;
  try {
    reconciliationInput(f, 8, [{ id: 'snap', accountId: 'DU1234' }]);
  } catch (caught) {
    error = caught;
  }
  assert.equal(error?.name, 'UiInputError');
  assert.match(render('en', ErrorNotice, { error }), /Review the selected account/);
});

test('one-to-one confirmation keeps opaque event IDs and rejects any reused entry before submission', () => {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    accountId: 'DU1',
    snapshotId: 'fixed',
    bindings: 'TEST 101 USD',
    accountScopeConfirmed: 'on',
    ledgerEventId: 'entry A',
    cashEventId: 'cash A',
    linkedExecutionId: '',
    linkedInstrumentId: '101',
  }))
    form.append(key, value);
  const parse = () => reconciliationInput(form, 3, [{ accountId: 'DU1', id: 'fixed' }]);
  assert.throws(parse, { name: 'UiInputError' });
  form.append('confirmLinks', 'on');
  const data = parse();
  assert.deepEqual(data.statementLinks, {
    confirmed: true,
    items: [
      { ledgerEventId: 'entry A', cashEventId: 'cash A', instrumentId: '101', executionId: null },
    ],
  });
  assert.equal(data.observeCash, undefined);
  for (const [key, value] of Object.entries({
    ledgerEventId: 'entry B',
    cashEventId: 'cash A',
    linkedExecutionId: 'foo',
    linkedInstrumentId: '202',
  }))
    form.append(key, value);
  assert.throws(parse, { name: 'UiInputError' });
});
test('cash decisions are scoped, never preselected, hidden on stale reports, and preserve original text in three languages', async () => {
  const movement = {
    accountId: 'DU1',
    eventId: 'cash-id',
    currency: 'USD',
    at: '2026-12-09T01:00:00.000Z',
    kind: 'CORPORATE_ACTION',
    sourceRef: '<script>synthetic reference</script>',
    netAmount: '0.00000001',
  };
  const observation = {
    key: 'c'.repeat(64),
    revision: 2,
    identity: {
      accountId: 'DU1',
      currency: 'USD',
      eventId: 'cash-id',
      provider: 'IBKR',
      namespace: 'fixture',
      environment: 'LOCAL_SIM',
      source: 'human',
    },
    submitted: [movement],
    variants: ['0.00000001', '0.00000002'].map((netAmount, i) => ({
      facts: { ...movement, netAmount },
      snapshotId: 'fixed',
      firstReportId: 'report-' + i,
      snapshotRevision: 1,
      fingerprint: String(i).repeat(64),
    })),
  };
  const fixed = {
    brokerOrders: [],
    orderCoverage: 'UNAVAILABLE',
    openings: [],
    events: [],
    cashCoverage: [],
    observations: [observation],
    conflicts: 1,
  };
  const value = { ...report, executionObservations: undefined, fixed, stale: false };
  const { NotificationItem } = await vite.ssrLoadModule('/src/features/inbox/NotificationItem.tsx');
  for (const language of ['zh', 'zh-TW', 'en']) {
    const html = render(language, components.ReconciliationDetails, {
      report: value,
      resolutionControls: controls,
    });
    for (const text of [
      'cash-id',
      '0.00000001',
      '0.00000002',
      'report-0',
      'report-1',
      'name="selected"',
      'value="" selected=""',
      '&lt;script&gt;synthetic reference',
    ])
      assert(html.includes(text), text);
    assert(!html.includes('<script>'));
    for (const props of [
      { report: { ...value, stale: true }, resolutionControls: controls },
      { report: value },
    ]) {
      assert(
        !render(language, components.ReconciliationDetails, props).includes('name="selected"'),
      );
    }
    const props = {
      item: {
        id: 'notice',
        kind: 'RECONCILIATION_CONFLICT',
        reportId: 'report-1',
        title: 'synthetic title',
        message: 'private synthetic movement',
      },
      hidden: false,
      onReconciliation: noAction,
      onRead: noAction,
    };
    const visible = render(language, NotificationItem, props);
    assert(visible.includes('synthetic title'));
    assert(visible.includes('<button'));
    const hidden = render(language, NotificationItem, { ...props, hidden: true });
    assert(!hidden.includes('private synthetic movement'));
    assert(!hidden.includes('<button'));
    const denied = render(language, components.ReconciliationCenter, {
      client: controls.client,
      summaries: [],
      summariesAvailable: false,
      reportHint: { id: 'private-id' },
      onChange: noAction,
    });
    assert(!denied.includes('private-id'));
    assert(!denied.includes('0份固定报告'));
  }
});
