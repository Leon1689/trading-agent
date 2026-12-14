import {
  dailySnapshot,
  dailyProof,
  observation,
  syntheticNews,
} from '../../../packages/trading/test/daily-attribution-fixture.js';
import { dailyAttribution } from '../../../packages/application/src/daily-attribution.ts';
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { accountActivity } from '../../../packages/application/src/account-activity.ts';
import {
  syntheticActivity,
  readActivity,
  observedTime,
} from '../../../packages/trading/test/account-activity-fixture.js';
let vite;
let LanguageProvider;
let translator;
let AccountActivityView;
let AccountActivityPanel;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ AccountActivityView, AccountActivityPanel } = await vite.ssrLoadModule(
    '/src/features/positions/AccountActivity.tsx',
  ));
});
after(async () => {
  await vite?.close();
});
const render = (language, component, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(component, props)));
const languages = ['zh', 'en', 'zh-TW'];
const policy = { configuredIBKR: true, executionPolicy: 'IBKR_PAPER_CONFIGURED' };
test('three locales separate reported trading access from application policy and keep identifiers and source amounts unchanged', () => {
  const s = syntheticActivity();
  s.data.summary.availablefunds.amount = '10000000000000000.1234';
  s.data.orders = Array.from({ length: 11 }, (_, i) => ({
    accountId: 'DU1',
    orderId: 'synthetic-' + i,
    price: '8.5000',
  }));
  s.data.executions = null;
  const a = accountActivity(s, readActivity, policy, observedTime);
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, AccountActivityView, { activity: a });
    for (const item of [
      'PAPER',
      'READ_ONLY',
      'DU1',
      '10000000000000000.1234',
      '8.5000',
      'synthetic-9',
      'IBKR_ISERVER_ACCOUNTS',
      t('券商接口读取'),
      t('券商会话列为可交易'),
      t('未取得该部分资料'),
      t('只读资金摘要'),
      t('各部分独立获取，无法证明账户在同一时点的总额。'),
      t('另有 IBKR PAPER 配置，执行时须独立复核并逐笔确认'),
    ])
      assert.ok(html.includes(item), item);
    assert.doesNotMatch(html, /synthetic-10|submit|<form|Human in the loop| · live · /);
  }
});
test('unknown session, local simulation and fixed data remain explicit, no reads or execution controls are mounted by default', () => {
  const s = syntheticActivity({ mode: 'synthetic', environment: 'LOCAL_SIM' });
  const a = accountActivity(s, { ...readActivity, snapshotId: s.id }, policy, observedTime);
  for (const lang of languages) {
    const t = translator(lang);
    const html = render(lang, AccountActivityView, { activity: a });
    assert.match(html, /LOCAL_SIM/);
    assert.doesNotMatch(html, /IBKR_ISERVER_ACCOUNTS|IBKR PAPER/);
    assert.ok(html.includes(t('合成资料，仅供验证')));
    assert.ok(html.includes(t('固定快照回读')));
    const panel = render(lang, AccountActivityPanel, {
      accountId: 'DU1',
      selectionRevision: 1,
      client: { write: () => assert.fail('no automatic requests') },
      snapshot: s.id,
    });
    assert.ok(panel.includes(t('查看固定快照的资金与成交')));
    assert.doesNotMatch(panel, /503.24|IBKR_ISERVER_ACCOUNTS|Human in the loop/);
  }
});

test('new reads require a listed account even without a probe report, fixed snapshots remain scoped', async () => {
  const { accountReadAvailable, PositionsFeature } = await vite.ssrLoadModule(
    '/src/features/positions/PositionsFeature.tsx',
  );
  const data = {
    accounts: [{ accountId: 'DU1' }],
    snapshots: [
      { id: 'one', accountId: 'DU1' },
      { id: 'two', accountId: 'DU2' },
    ],
    unavailable: null,
  };
  const offline = {
    ...data,
    accounts: [],
    unavailable: { code: 'AUTH_REQUIRED', message: 'offline' },
  };
  assert.equal(accountReadAvailable(null, 'DU1', ''), false);
  assert.equal(accountReadAvailable(data, '', ''), false);
  assert.equal(accountReadAvailable(data, 'DU1', ''), true);
  assert.equal(accountReadAvailable(data, 'DU2', ''), false);
  assert.equal(accountReadAvailable(offline, 'DU1', ''), false);
  assert.equal(accountReadAvailable(offline, 'DU1', 'one'), true);
  assert.equal(accountReadAvailable(offline, 'DU1', 'two'), false);
  assert.equal(accountReadAvailable(data, 'DU1', 'missing'), false);
  const loading = render('zh', PositionsFeature, {
    client: {},
    accountId: 'DU1',
    selectionRevision: 1,
    onAccount: () => assert.fail('no automatic changes'),
  });
  assert.match(loading, /<input type="checkbox" disabled=""\/>允许本次券商只读查询/);
  assert(!loading.includes('读取新快照并查看资金与成交'));
});
