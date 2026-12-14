import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Card;
let Reader;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const module = await vite.ssrLoadModule('/src/features/positions/HoldingsReport.tsx');
  Card = module.HoldingsReportCard;
  Reader = module.HoldingsReportReader;
});
after(async () => {
  await vite?.close();
});
test('brief shows fixed source evidence, missing daily returns and safe research links without order controls', () => {
  const report = {
    id: 'r',
    revision: 1,
    requiredScopes: ['broker', 'portfolio', 'market'],
    accountId: 'DU1',
    snapshotId: 's',
    holdings: {
      source: 'fixture',
      mode: 'synthetic',
      asOf: null,
      receivedAt: '2026-12-07T00:00:00Z',
      currencies: [{ currency: 'USD', reportedCash: 5, netPositionValue: 10 }],
      missing: ['pnl'],
    },
    dailyContribution: { status: 'UNAVAILABLE', reason: 'Missing daily PnL period' },
    delivery: {
      trigger: 'SCHEDULED',
      scheduledFor: '2026-12-07T01:30:00Z',
      schedule: { kind: 'DAILY', localTime: '09:30', timeZone: 'Asia/Shanghai' },
    },
    research: {
      results: [
        {
          symbol: 'TEST',
          sections: {
            news: { source: 'fixture', data: [{ title: 'Bad link', url: 'javascript:alert(1)' }] },
          },
        },
      ],
    },
    nextActions: ['Review evidence'],
    orderSubmitted: false,
  };
  const html = renderToStaticMarkup(createElement(Card, { report }));
  assert.match(html, /DU1/);
  assert.match(html, /Missing daily PnL period/);
  assert.match(html, /Asia\/Shanghai/);
  assert.match(html, /synthetic/);
  assert.match(html, /Review evidence/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.doesNotMatch(html, /<button/);
});
test('reading a private report begins with an unchecked permission and disabled request', () => {
  const html = renderToStaticMarkup(
    createElement(Reader, { client: {}, accountId: 'DU1', reportId: 'r' }),
  );
  assert.match(html, /type="checkbox"/);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /disabled=""/);
  assert.doesNotMatch(html, /固定快照持仓简报/);
});

test('imported contribution displays exact source cents, unknown rows and residual without declaring verified returns', () => {
  const html = renderToStaticMarkup(
    createElement(Card, {
      report: {
        id: 'derived',
        revision: 1,
        requiredScopes: ['broker', 'portfolio', 'market'],
        accountId: 'DU1',
        snapshotId: 's',
        importedContribution: {
          authority: 'HUMAN_IMPORTED_UNVERIFIED',
          sourceReportId: 'original',
          sourceReportRevision: 1,
          snapshotRevision: 1,
          evidenceSha256: 'a'.repeat(64),
          importedAt: '2025-01-03T00:00:00Z',
          evidence: {
            sourceId: 'csv-source',
            sourceDescription: '<script>not executed</script>',
            periodStartAt: '2025-01-01T00:00:00Z',
            periodEndAt: '2025-01-02T00:00:00Z',
            sourceObservedAt: '2025-01-02T01:00:00Z',
            timeZone: 'UTC',
            rows: [
              {
                instrumentId: '1',
                symbol: 'TEST',
                currency: 'USD',
                positionStatus: 'HELD_AT_SNAPSHOT',
                netPnlCents: '999999999999999999',
              },
              {
                instrumentId: '2',
                symbol: 'OLD',
                currency: 'USD',
                positionStatus: 'CLOSED_DURING_PERIOD',
                netPnlCents: null,
              },
            ],
          },
        },
        contributionSummary: [
          {
            currency: 'USD',
            knownPositionPnlCents: '999999999999999999',
            reportedTotalPnlCents: null,
            unallocatedPnlCents: null,
            unknownRows: 1,
            missingPositionIds: ['missing-3'],
            arithmeticMatched: false,
          },
        ],
      },
    }),
  );
  assert.match(html, /9999999999999999\.99/);
  assert.match(html, /尚未经券商独立核实/);
  assert.match(html, /归因不完整/);
  assert.match(html, /missing-3/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
