import test from 'node:test';
import assert from 'node:assert/strict';
import {
  correctionCents,
  correctionFromForm,
} from '../src/features/positions/ledger-correction-input.ts';
// UI behavior is exercised in the real browser; these tests cover exact boundary conversion.
const context = {
  symbol: 'AAA',
  revision: 7,
  position: null,
  trades: [{ id: 'existing' }],
  total: 1,
  nextOffset: null,
};
function form(values) {
  const result = new FormData();
  for (const [key, value] of Object.entries(values)) result.set(key, String(value));
  return result;
}
test('typed correction input converts exact cents once, preserves signed opening values and refuses ambiguous formats', () => {
  assert.equal(correctionCents('0.01'), 1);
  assert.equal(correctionCents('-0.01', true), -1);
  assert.equal(correctionCents('90071992547409.91'), Number.MAX_SAFE_INTEGER);
  for (const text of ['', '1e3', '1,000', '0.001', '-1', '90071992547409.92'])
    assert.throws(() => correctionCents(text));
  const input = correctionFromForm(
    form({
      reason: ' corrected ',
      sourceRef: ' source ',
      shares: '100.000001',
      nominalCost: '5000.01',
      openingNet: '-0.01',
      asOf: '2026-12-08',
      note: 'note',
    }),
    context,
    'POSITION',
  );
  assert.equal(input.correction.nominalCostCents, 500001);
  assert.equal(input.correction.openingNetCents, -1);
  assert.equal(input.correction.shares, 100.000001);
  assert.equal(input.revision, 7);
});
test('cash corrections require an existing selected trade and never infer status, quantity or broker approval', () => {
  const values = form({
    reason: 'fees',
    sourceRef: 'statement',
    gross: '1.01',
    buyback: '0.01',
    fees: '0.02',
    date: '2026-12-08',
    note: '',
  });
  const input = correctionFromForm(values, context, 'TRADE:existing');
  assert.deepEqual(input.correction, {
    kind: 'OPTION_CASH_FLOW',
    tradeId: 'existing',
    grossCents: 101,
    buybackCents: 1,
    feesCents: 2,
    date: '2026-12-08',
    note: '',
  });
  assert.throws(() => correctionFromForm(values, context, 'TRADE:unknown'));
});

test('correction workspace renders no private data or save action before explicit permission; hidden mode removes controls', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { LedgerCorrections } = await vite.ssrLoadModule(
      '/src/features/positions/LedgerCorrections.tsx',
    );
    const props = {
      symbol: 'AAA',
      client: {
        write() {
          throw Error('Render must not load data');
        },
      },
      onSaved: async () => {},
    };
    const html = renderToStaticMarkup(createElement(LedgerCorrections, props));
    assert.match(html, /允许本次读取并核对/);
    assert.doesNotMatch(html, /人工确认保存账本更正|name="nominalCost"|name="gross"/);
    const hidden = renderToStaticMarkup(
      createElement(LedgerCorrections, { ...props, hidden: true }),
    );
    assert.doesNotMatch(hidden, /<input|<button|<form/);
    assert.match(hidden, /金额隐藏/);
  } finally {
    await vite.close();
  }
});

test('reversal workspace discloses latest-change restriction and never reads, restores or confirms on render', async () => {
  const { createServer } = await import('vite');
  const { fileURLToPath } = await import('node:url');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  try {
    const { LedgerCorrectionReversal } = await vite.ssrLoadModule(
      '/src/features/positions/LedgerCorrectionReversal.tsx',
    );
    const html = renderToStaticMarkup(
      createElement(LedgerCorrectionReversal, {
        symbol: 'AAA',
        client: { write: () => assert.fail('no request') },
        onSaved: async () => assert.fail('no save'),
      }),
    );
    assert.match(html, /当前账本最新变更/);
    assert.match(html, /不会恢复整库或删除原事件/);
    assert.match(html, /读取可撤销的最近更正/);
    assert.doesNotMatch(html, /<form|name="reviewed"|人工确认撤销最近更正/);
  } finally {
    await vite.close();
  }
});
