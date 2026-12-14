import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
let vite;
let component;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  component = (await vite.ssrLoadModule('/src/shared/TaskReportExport.tsx')).TaskReportExport;
});
after(async () => {
  await vite?.close();
});
const result = {
  task: 'research_market',
  taskId: 'synthetic-private-id',
  generatedAt: '2026-12-08T00:00:00Z',
  status: 'NEEDS_INPUT',
  data: null,
  sources: [],
  missing: [],
  warnings: ['private-text'],
  nextActions: [],
  effects: [],
  submitted: false,
};
test('three export choices explain private data and do not initiate a fetch or download on render', () => {
  const html = renderToStaticMarkup(createElement(component, { result }));
  for (const value of [
    '导出结果 JSON',
    '导出结果 CSV',
    '导出结果 Markdown',
    '不授予Agent文件/Shell权限',
    '核对已导出的任务报告',
  ])
    assert.ok(html.includes(value), value);
  assert.doesNotMatch(html, /private-text|synthetic-private-id|href=/);
});
test('hidden report disables every export and removes file selection and private verification content', () => {
  const html = renderToStaticMarkup(createElement(component, { result, hidden: true }));
  assert.equal((html.match(/disabled=""/g) ?? []).length, 3);
  assert.doesNotMatch(html, /type="file"|private-text|<details/);
});

test('bounded task delivery keeps omissions visible instead of claiming a complete upstream record', () => {
  const html = renderToStaticMarkup(
    createElement(component, {
      result: {
        ...result,
        delivery: {
          elapsedMs: 1,
          fullResultBytes: 10000,
          omittedPaths: ['data.rows'],
          fullResultLocation: 'task_details',
        },
      },
    }),
  );
  assert.match(html, /当前结果已省略部分字段/);
});
