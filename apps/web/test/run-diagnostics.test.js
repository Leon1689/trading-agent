import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let View;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  View = (await vite.ssrLoadModule('/src/shared/RunDiagnosticsView.tsx')).RunDiagnosticsView;
});
after(async () => {
  await vite?.close();
});
test('worker diagnostic view shows actual correlation and explicitly unknown account evidence without confirmation controls', () => {
  const html = renderToStaticMarkup(
    createElement(View, {
      value: {
        traceId: 'http-trace',
        taskId: 'run-id',
        startedAt: '2026-12-11T00:00:00.000Z',
        trigger: 'SCHEDULED',
        accounts: [{ accountId: 'DU1', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
      },
    }),
  );
  for (const text of [
    'http-trace',
    'run-id',
    '计划任务',
    'UNKNOWN',
    '尚未核验环境',
    '不代表交易授权',
  ])
    assert(html.includes(text), text);
  assert.doesNotMatch(html, /Human in the loop|<button|<input/);
});
test('legacy and corrupt worker diagnostics do not fabricate or reflect raw metadata', () => {
  assert.equal(renderToStaticMarkup(createElement(View, { value: undefined })), '');
  const html = renderToStaticMarkup(
    createElement(View, { value: { traceId: 'private-malformed-token' } }),
  );
  assert.match(html, /格式无法核对/);
  assert.doesNotMatch(html, /private-malformed-token/);
});
