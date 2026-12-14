import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let view;
let i18n;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  view = await vite.ssrLoadModule('/src/features/chat/MonitorPaperSession.tsx');
  i18n = await vite.ssrLoadModule('/src/shared/i18n.tsx');
});
after(async () => {
  await vite?.close();
});
function render(lang, name, props) {
  return renderToStaticMarkup(h(i18n.LanguageProvider, { language: lang }, h(view[name], props)));
}
const deny = () => assert.fail('No contact, approval or trading on mount');
const properties = {
  client: { get: deny, write: deny },
  accountId: 'DU1',
  selectedAccountId: 'DU1',
  id: 'monitor',
  revision: 1,
  selectionRevision: 2,
  scopes: ['trade', 'portfolio', 'broker'],
};
test('a monitor offers the read-only check only to the selected account with separate scopes in all three languages', () => {
  for (const lang of ['zh', 'en', 'zh-TW']) {
    const t = i18n.translator(lang);
    const show = (patch) => render(lang, 'MonitorPaperSession', { ...properties, ...patch });
    const allowed = show({});
    assert(allowed.includes(t('只读核验 PAPER 会话')));
    assert(allowed.includes(t('当前没有有效的网关核验记录。')));
    assert(!allowed.includes(t('网关报告已选中此 PAPER 账户')));
    for (const patch of [
      { selectedAccountId: 'DU2' },
      { selectionRevision: 0 },
      ...properties.scopes.map((scope) => ({
        scopes: properties.scopes.filter((s) => s !== scope),
      })),
    ]) {
      const v = show(patch);
      assert(!v.includes('<button'));
      assert(!v.includes('DU2'));
    }
  }
});
test('local and gateway reports distinguish all outcomes with time and no approval action', () => {
  const at = '2026-03-11T21:00:00.000Z';
  for (const language of ['zh', 'en', 'zh-TW']) {
    const text = new Set();
    for (const status of [
      'SYNTHETIC',
      'READ_UNCONFIGURED',
      'GATEWAY_MISMATCH',
      'PAPER_REPORTED',
      'NOT_PAPER',
      'NOT_SELECTED',
      'NOT_LISTED',
    ]) {
      const local = ['SYNTHETIC', 'READ_UNCONFIGURED', 'GATEWAY_MISMATCH'].includes(status);
      const html = render(language, 'MonitorObservationView', {
        report: {
          observation: {
            source: local ? 'LOCAL' : 'IBKR_ISERVER_ACCOUNTS',
            observedAt: local ? null : at,
            status,
          },
        },
      });
      assert.equal(html.includes(at), !local);
      assert.equal(html.includes('IBKR /iserver/accounts'), !local);
      assert(!html.includes('<button'));
      assert(
        html.includes(
          i18n.translator(language)('仅反映本次核验。监控仍只拟单，提交须逐笔人工确认。'),
        ),
      );
      text.add(html);
    }
    assert.equal(text.size, 7);
  }
});

test('monitor notices keep failure codes, locale guidance and a matching local ID on the unsubmitted inbox draft', async () => {
  const { RequestFailure } = await vite.ssrLoadModule('/src/shared/api.ts');
  const { MonitorFailureNotice } = await vite.ssrLoadModule(
    '/src/features/chat/MonitorFailureNotice.tsx',
  );
  const { OrderCard } = await vite.ssrLoadModule('/src/features/inbox/OrderCard.tsx');
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = i18n.translator(language);
    const draw = (component, props) =>
      renderToStaticMarkup(h(i18n.LanguageProvider, { language }, h(component, props)));
    for (const [code, key] of [
      ['MONITOR_QUOTA', '监控名额已满。请先暂停或结束其他监控，等待数据的监控也占用名额。'],
      ['PAPER_EXECUTION_DENIED', '模拟账户授权已失效，请核对后人工恢复。'],
      ['UPSTREAM_SCHEMA', '网关返回的账户信息缺失或互相矛盾，无法确认 PAPER 会话。'],
      ['UPSTREAM_HTTP', '无法读取网关，请检查只读连接和网关登录状态后重新核验。'],
    ]) {
      const page = draw(MonitorFailureNotice, {
        error: new RequestFailure(code, 'server text', 'observation-id'),
      });
      assert(
        page.includes(code) &&
          page.includes('observation-id') &&
          page.includes(t(key)) &&
          page.includes('server text'),
      );
    }
    const card = draw(OrderCard, {
      order: {
        id: 'monitor-draft-01',
        revision: 1,
        status: 'NEEDS_INPUT',
        state: { kind: 'NEEDS_INPUT' },
        fields: { symbol: 'AAA', accountId: 'DU1', side: 'BUY' },
        missing: [{ field: 'quantity', question: 'Confirm the share count' }],
      },
      client: properties.client,
      onChange: deny,
    });
    assert(card.includes(t('本地草案编号')) && card.includes('monitor-draft-01'));
    assert(card.includes('Confirm the share count'));
    assert(!card.includes('Human in the loop'));
  }
});
