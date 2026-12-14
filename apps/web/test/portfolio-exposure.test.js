import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { analyzePortfolioExposure } from '../../../packages/application/src/portfolio-exposure.ts';
import { exposureFixture } from '../../../packages/trading/test/portfolio-exposure-fixture.js';
let vite;
let View;
let Workbench;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  View = (await vite.ssrLoadModule('/src/features/positions/PortfolioExposureReport.tsx'))
    .PortfolioExposureReport;
  Workbench = (await vite.ssrLoadModule('/src/features/positions/PortfolioExposureWorkbench.tsx'))
    .PortfolioExposureWorkbench;
});
after(async () => {
  await vite?.close();
});
test('exposure view discloses source, FX direction, private references and unknown denominator with safe text', () => {
  const input = exposureFixture();
  input.inputSource = '<script>alert(1)</script>';
  input.positions[1].composition.components.pop();
  const report = analyzePortfolioExposure(input, Date.parse('2026-12-11T11:00:00Z'));
  const html = renderToStaticMarkup(createElement(View, { value: report }));
  for (const text of [
    '存在重复敞口',
    '输入覆盖不完整',
    '1 EUR = 1.1 USD',
    'SYNTH-A',
    'ETF成分权重未覆盖全部净值',
    '2026-12-11T10:00:00Z',
    '155',
    '55',
    '输入声明未独立核实',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /73\.8095%/);
  assert.match(renderToStaticMarkup(createElement(View, { value: {} })), /格式无法核对/);
});
test('workbench starts with no implicit values or grants, explains explicit metadata and does not fetch on render', () => {
  const html = renderToStaticMarkup(
    createElement(Workbench, {
      client: {
        get() {
          throw new Error('No read');
        },
        write() {
          throw new Error('No write');
        },
      },
    }),
  );
  assert.match(html, /计算重复敞口/);
  assert.match(html, /disabled=""/);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /<textarea[^>]*><\/textarea>/);
  assert.match(html, /LONG_ONLY_EQUITY_NAV_WEIGHTS/);
  assert.match(html, /不自动读取所选账户/);
});
