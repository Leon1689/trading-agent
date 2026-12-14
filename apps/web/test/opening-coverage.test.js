import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Notice;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  Notice = (await vite.ssrLoadModule('/src/features/positions/OpeningCoverageNotice.tsx'))
    .OpeningCoverageNotice;
});
after(async () => {
  await vite?.close();
});
test('legacy and declared coverage are visibly distinct without claiming verified broker history', () => {
  const old = renderToStaticMarkup(createElement(Notice, { hidden: false }));
  assert.match(old, /覆盖范围未确认/);
  assert.match(old, /零净额也不代表/);
  const declared = renderToStaticMarkup(
    createElement(Notice, {
      hidden: false,
      coverage: { throughDate: '2026-10-10', sourceRef: 'statement-1' },
      audit: { status: 'DECLARED_NO_RECORDED_OVERLAP', overlappingTradeIds: [] },
    }),
  );
  assert.match(declared, /2026-10-10/);
  assert.match(declared, /statement-1/);
  assert.match(declared, /不证明券商历史完整/);
  assert.doesNotMatch(declared, /<button|<form/);
});
test('a persisted conflict is visible but hidden mode does not expose source or event identities', () => {
  const props = {
    coverage: { throughDate: '2026-10-10', sourceRef: 'private-source-ref' },
    audit: { status: 'RECORDED_OVERLAP', overlappingTradeIds: ['private-event-1'] },
  };
  const hidden = renderToStaticMarkup(createElement(Notice, { ...props, hidden: true }));
  assert.match(hidden, /role="alert"/);
  assert.doesNotMatch(hidden, /private-source-ref|private-event-1/);
  const visible = renderToStaticMarkup(createElement(Notice, { ...props, hidden: false }));
  assert.match(visible, /private-event-1/);
  assert.match(visible, /未自动删改或过账/);
});
