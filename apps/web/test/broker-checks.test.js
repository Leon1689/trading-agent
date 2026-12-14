import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { brokerProbe } from '../../../packages/domain/src/broker-probe.ts';
let vite;
let BrokerCheckList;
let LanguageProvider;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ BrokerCheckList } = await vite.ssrLoadModule('/src/shared/BrokerChecks.tsx'));
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
});
after(async () => {
  await vite?.close();
});
const rows = [
  brokerProbe('ibkr', 2, 1),
  brokerProbe('moomoo', 1, 0),
  brokerProbe('rockflow', 1, 0, 'ACCOUNT_IDENTITY'),
  brokerProbe('webull', 1, 1),
];
function view(language, history, checks) {
  return renderToStaticMarkup(
    createElement(
      LanguageProvider,
      { language },
      createElement(BrokerCheckList, { history, checks }),
    ),
  );
}
test('broker checks render distinct current and historical evidence in all three languages', () => {
  for (const [lang, now, past, reason] of [
    ['zh', '本次读取的券商账户', '上次人工核对的券商账户', '请核对账户身份和环境'],
    [
      'en',
      'Broker accounts in this read',
      'last manual check',
      'Check the account identity and environment',
    ],
    ['zh-TW', '本次讀取的券商帳戶', '上次人工核對的券商帳戶', '請核對帳戶身分和環境'],
  ]) {
    const current = view(lang, false, rows);
    const history = view(lang, true, rows);
    for (const word of ['IBKR', 'moomoo', 'Webull', 'RockFlow', reason])
      assert(current.includes(word) && history.includes(word));
    assert(current.includes(now) && !current.includes(past));
    assert(history.includes(past) && !history.includes(now));
    assert.doesNotMatch(
      current + history,
      /\{matched\}|\{total\}|<input|<button|UNAVAILABLE|IDENTITY/,
    );
  }
});
test('broker checks display counts only, including failures, and omit historical placeholders without evidence', () => {
  assert.equal(view('en', false, undefined), '');
  const html = view('zh', true, rows);
  assert.match(html, /已匹配 1 个，白名单共 2 个/);
  for (const word of ['未找到白名单账户', '未能读取', '全部匹配', '部分匹配', '只核对账户列表'])
    assert(html.includes(word));
  assert.doesNotMatch(html, /已连接|交易已获准|ROCKFLOW-S-|DU1/);
});
