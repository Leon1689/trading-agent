import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

let vite;
let ToolActivity;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ ToolActivity } = await vite.ssrLoadModule('/src/shared/ToolActivity.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (steps, running = false) =>
  renderToStaticMarkup(createElement(ToolActivity, { steps, running }));
const headline = (html) => html.slice(0, html.indexOf('</summary>'));
const act = (state, task = 'research_market') => ({ state, task });

test('conversation with no observed tool call has no fabricated progress', () => {
  assert.equal(render([], true), '');
  assert.equal(render([]), '');
});
test('a finished message cannot turn an unfinished call into a success', () => {
  const pending = act('STARTED');
  assert.match(headline(render([pending], true)), /工具正在运行/);
  for (const item of [pending, act('UNKNOWN')]) {
    const left = render([item]);
    assert.match(headline(left), /工具状态待核实/);
    assert.doesNotMatch(left, /工具已完成|工具正在运行/);
  }
});
test('multi-tool summary keeps failure visible and details preserve order', () => {
  const ok = act('DONE');
  const fail = act('FAILED', 'assess_position');
  const html = render([ok, fail, act('STARTED')], true);
  assert.match(headline(html), /本轮工具共 3 次.*工具调用未成功/);
  assert.match(html, /research_market.*assess_position.*research_market/);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(headline(render([ok, ok])), /已完成 2\/2/);
  assert.match(headline(render([ok, act('STARTED')])), /工具状态待核实/);
});
test('order tool makes a draft only and an unfamiliar tool is rendered as inert text', () => {
  const draft = render([act('DONE', 'draft_order')]);
  assert.match(headline(draft), /准备订单草案/);
  assert.doesNotMatch(draft, /<button|<form|已提交|已成交|提交订单/);
  const unknown = render([act('UNKNOWN', '<img src=x>')]);
  assert.match(unknown, /其他工具/);
  assert.match(unknown, /&lt;img src=x&gt;/);
  assert.doesNotMatch(unknown, /<img/);
});
