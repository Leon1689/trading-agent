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
  Card = (await vite.ssrLoadModule('/src/shared/task-cards.tsx')).TaskCard;
});
after(async () => {
  await vite?.close();
});
const result = {
  task: 'assess_position',
  taskId: 'private-task-id',
  generatedAt: '2026-12-09T00:00:00Z',
  status: 'NEEDS_INPUT',
  data: null,
  sources: [],
  missing: [],
  warnings: [],
  nextActions: [],
  effects: [],
  submitted: false,
  diagnostics: {
    traceId: 'private-trace-id',
    accounts: [{ accountId: 'DU_PRIVATE', environment: 'UNKNOWN', evidence: 'REQUEST_ONLY' }],
  },
};
test('task card explains diagnostic identity and unknown account evidence without an execution affordance', () => {
  const html = renderToStaticMarkup(createElement(Card, { result }));
  for (const value of [
    '任务诊断与账户环境',
    'private-task-id',
    'private-trace-id',
    'DU_PRIVATE',
    'UNKNOWN',
    '尚未读取有效快照',
    '不代表连接已验证',
  ])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /Human in the loop|confirmationToken/);
});
test('privacy hidden and legacy cards do not fabricate request or account verification', () => {
  const hidden = renderToStaticMarkup(createElement(Card, { result, hidden: true }));
  assert.doesNotMatch(hidden, /private-task-id|private-trace-id|DU_PRIVATE|任务诊断与账户环境/);
  const legacy = renderToStaticMarkup(
    createElement(Card, { result: { ...result, diagnostics: undefined } }),
  );
  assert.match(legacy, /旧记录未保存请求关联/);
  assert.doesNotMatch(legacy, /DU_PRIVATE/);
  const omitted = renderToStaticMarkup(
    createElement(Card, {
      result: { ...result, diagnostics: { traceId: 'trace', accounts: null } },
    }),
  );
  assert.match(omitted, /账户环境信息未保留/);
});
