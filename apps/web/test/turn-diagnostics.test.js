import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let Card;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  Card = (await vite.ssrLoadModule('/src/features/chat/TurnDiagnostics.tsx')).TurnDiagnostics;
});
after(async () => {
  await vite?.close();
});
const job = {
  revision: 1,
  turnId: 'turn-original',
  traceId: 'request-original',
  chatId: 'chat-1',
  status: 'COMPLETED',
  lastEventId: 7,
  leaseUntil: 0,
  failureCode: null,
};
test('turn diagnostics explains stable original correlation and legacy absence without executing or approving', () => {
  const html = renderToStaticMarkup(createElement(Card, { job }));
  for (const value of [
    'turn-original',
    'request-original',
    '不重新运行模型或授权交易',
    '独立任务 ID',
  ])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /<button|confirmationToken/);
  const old = renderToStaticMarkup(createElement(Card, { job: { ...job, traceId: undefined } }));
  assert.match(old, /此处未提供关联/);
  assert.doesNotMatch(old, /request-original/);
});
