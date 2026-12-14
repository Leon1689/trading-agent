import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createProviders } from '../../../packages/trading/providers.js';
import {
  overviewRequest,
  overviewResponse,
} from '../../../packages/trading/test/market-overview-fixture.js';
let vite;
let view;
let label;
let workspace;
let report;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  const mod = await vite.ssrLoadModule('/src/features/chat/research/MarketOverviewView.tsx');
  view = mod.MarketOverviewView;
  label = mod.observationLabel;
  workspace = (await vite.ssrLoadModule('/src/features/chat/MarketOverview.tsx')).MarketOverview;
  report = await createProviders(
    { fmp: { apiKeyEnv: 'OVERVIEW_TEST_KEY' }, limits: { minIntervalMs: 0 } },
    {
      env: { OVERVIEW_TEST_KEY: 'synthetic' },
      fetchImpl: async (url) => Response.json(overviewResponse(url)),
    },
  ).request('market.overview', overviewRequest);
});
after(async () => {
  await vite?.close();
});
test('delay labels keep 15-minute feeds, observation age, missing times and future clocks distinct', () => {
  const timing = {
    receivedAt: '2026-12-08T12:00:00Z',
    asOf: '2026-12-08T11:45:00Z',
    feedDelaySeconds: 900,
  };
  assert.match(label(timing), /来源声明延迟 900 秒/);
  assert.match(label(timing), /数据到获取间隔 900 秒/);
  assert.doesNotMatch(label(timing), /实时/);
  assert.match(label({ ...timing, feedDelaySeconds: null }), /延迟未知，不保证实时/);
  assert.match(label({ ...timing, asOf: null }), /未提供数据时点/);
  assert.match(label({ ...timing, asOf: '2026-12-08T12:01:00Z' }), /晚于获取时间/);
  assert.match(label({ ...timing, receivedAt: 'bad' }), /无法核验/);
});
test('overview shows unknown status/time and native yield values, not fabricated percentages, and rejects invalid records', () => {
  const html = renderToStaticMarkup(createElement(view, { value: report }));
  for (const text of [
    '闭市',
    'America/New_York',
    '6000.25',
    '数据源延迟未知',
    '2026-12-04',
    '供应商原始利率值',
    '原始值，未换算',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /4\.2%|实时行情/);
  const bad = renderToStaticMarkup(
    createElement(view, {
      value: { ...report, data: { ...report.data, indices: [{ symbol: 'SECRET' }] } },
    }),
  );
  assert.match(bad, /无法核验/);
  assert.doesNotMatch(bad, /SECRET/);
});
test('market overview stays collapsed and makes no requests until explicit user action', () => {
  const client = {
    get: () => assert.fail('automatic request'),
    write: () => assert.fail('automatic request'),
  };
  const html = renderToStaticMarkup(
    createElement(workspace, { client, scopes: [], disabled: false }),
  );
  assert.match(html, /打开市场总览/);
  assert.doesNotMatch(html, /<form|6000/);
});
