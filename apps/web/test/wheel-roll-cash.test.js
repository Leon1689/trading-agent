import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Result;
let Form;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const m = await vite.ssrLoadModule('/src/features/inbox/WheelRollCash.tsx');
  LanguageProvider = (await vite.ssrLoadModule('/src/shared/i18n.tsx')).LanguageProvider;
  Result = m.WheelRollCashResult;
  Form = m.WheelRollCash;
});
after(async () => {
  await vite?.close();
});
test('fixed roll cash UI keeps exact values, raw provenance and observed-only semantics', () => {
  const leg = {
    status: 'MATCHED_OBSERVED_FILLS',
    matchedQuantity: 1,
    observedQuantity: 1,
    grossCents: '90071992547409930001',
    feesCents: '65',
    netCashCents: '-90071992547409930066',
    issues: [],
    rows: [
      {
        executionId: '<source>',
        rowIndexes: [0, 2],
        quantity: '1',
        price: '9007199254740993.0001',
        asOf: '2026-12-11T00:00:00+08:00',
        feesCents: '65',
        netCashCents: '-90071992547409930066',
        sourceNetAmount: 'UNKNOWN_RAW',
      },
    ],
  };
  const html = renderToStaticMarkup(
    createElement(Result, {
      report: {
        observedFeesCents: null,
        observedNetCashCents: null,
        snapshot: {
          id: 's',
          revision: 1,
          hash: 'a'.repeat(64),
          source: 'raw<script>',
          mode: 'synthetic',
          inputAuthority: 'SYNTHETIC_FIXTURE',
          asOf: null,
          receivedAt: '2026-12-11T00:00:00Z',
        },
        close: leg,
        open: {
          ...leg,
          status: 'UNRESOLVED',
          issues: ['EXECUTION_VALUE_UNKNOWN'],
          feesCents: null,
        },
      },
    }),
  );
  assert.match(html, /900719925474099300.66 USD/);
  assert.match(html, /9007199254740993.0001/);
  assert.match(html, /UNKNOWN_RAW/);
  assert.match(html, /合成数据/);
  assert.match(html, /未证明最终费用/);
  assert.match(html, /总费用 未知/);
  assert.match(html, /数量、单价、费用或乘数缺失或无效/);
  assert.match(html, /tabindex="0"/);
  assert.doesNotMatch(html, /<script>/);
});
test('roll cash form requires explicit source units and never preselects a snapshot or consent', () => {
  const html = renderToStaticMarkup(
    createElement(Form, { client: {}, view: { record: { id: 'r' }, identityValid: true } }),
  );
  assert.match(html, /固定快照标识/);
  assert.match(html, /固定快照版本/);
  assert.match(html, /commission 是每笔成交的 USD 总费用/);
  assert.equal((html.match(/value=""/g) || []).length, 2);
  assert.match(html, /disabled=""/);
  assert.doesNotMatch(html, /checked=""/);
});

test('roll history explains conflicts, limits and human provenance in all languages while retaining raw evidence', () => {
  const report = {
    observedFeesCents: null,
    observedNetCashCents: null,
    snapshot: {
      source: 'synthetic<script>',
      mode: 'synthetic',
      inputAuthority: 'SYNTHETIC_FIXTURE',
      asOf: null,
      receivedAt: '2026-12-12T01:00:00Z',
      id: 's',
      revision: 1,
      hash: 'a'.repeat(64),
    },
  };
  const leg = {
    status: 'UNRESOLVED',
    matchedQuantity: 1,
    observedQuantity: 1,
    grossCents: null,
    feesCents: null,
    netCashCents: null,
    rows: [],
    issues: ['EXECUTION_HISTORY_UNRESOLVED'],
    history: {
      scope: 'REGISTERED_SAME_SOURCE',
      checkedAt: '2026-12-12T01:00:00Z',
      items: [
        {
          executionId: 'fill<script>',
          status: 'UNRESOLVED',
          reason: 'CONFLICT_WITHOUT_CURRENT_SELECTION',
          observations: [
            {
              key: 'b'.repeat(64),
              revision: 3,
              namespace: 'IBKR/LOCAL_SIM/raw',
              variants: 2,
              resolutionRevision: 1,
              selectedFingerprint: null,
            },
          ],
        },
      ],
    },
  };
  report.close = leg;
  report.open = {
    ...leg,
    history: {
      ...leg.history,
      items: [
        { ...leg.history.items[0], reason: 'CURRENT_HUMAN_SELECTION', status: 'HUMAN_SELECTED' },
      ],
    },
  };
  const before = structuredClone(report);
  for (const [language, header, conflict, human] of [
    ['zh', '同源跨快照核对', '已撤销或已过期', '人工选择不代表券商确认'],
    [
      'en',
      'Same-source snapshot history',
      'revoked or stale',
      'human selection is not broker confirmation',
    ],
    ['zh-TW', '同源跨快照核對', '已撤銷或已過期', '人工選擇不代表券商確認'],
  ]) {
    const html = renderToStaticMarkup(
      createElement(LanguageProvider, { language }, createElement(Result, { report })),
    );
    for (const text of [
      header,
      conflict,
      human,
      'IBKR/LOCAL_SIM/raw',
      'b'.repeat(64),
      'fill&lt;script&gt;',
    ])
      assert.ok(html.includes(text), text);
    assert.doesNotMatch(html, /<script>/);
  }
  assert.deepEqual(report, before);
});
