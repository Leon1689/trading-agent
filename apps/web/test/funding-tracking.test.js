import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let view;
let i18n;
let cards;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  view = await vite.ssrLoadModule('/src/features/inbox/FundingTracking.tsx');
  cards = await vite.ssrLoadModule('/src/features/inbox/FundingReview.tsx');
  i18n = await vite.ssrLoadModule('/src/shared/i18n.tsx');
});
after(async () => {
  await vite?.close();
});
function render(lang, name, props) {
  return renderToStaticMarkup(
    h(i18n.LanguageProvider, { language: lang }, h(view[name] ?? cards[name], props)),
  );
}
const deny = () => assert.fail('No contact, approval or trading on mount');

import { trackingWork } from '../../../packages/trading/test/funding-tracking-fixture.js';

test('capital tracking is opt-in, selection-bound and inactive on mount in all three languages', () => {
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const t = i18n.translator(lang);
    const show = (accountId, selectionRevision = 1) =>
      render(lang, 'FundingTracking', {
        accountId,
        selectionRevision,
        client: { get: deny, write: deny },
        onSaved: deny,
      });
    for (const content of [show('U1'), show('DU1', 0), show('')]) {
      assert(content.includes(t('请先选择一个 DU 模拟账户。')));
      assert(!content.includes('<input'));
    }
    const v = show('DU1');
    assert(v.includes(t('允许本次读取策略计划、账户和订单，计算可用资金')));
    assert(!/checked|<button|trackingAmount|challengeId|Human in the loop/.test(v));
  }
});
test('frozen tracking cards show exact signed cents, read sources, costs, plan changes and no confirmation secret', async (t) => {
  const f = trackingWork(t);
  f.save();
  await f.approve();
  const card = await f.review('99999');
  const pause = await f.review(null);
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const translate = i18n.translator(lang);
    const content = render(lang, 'FundingReview', { value: card.decision });
    for (const text of [
      '999.99',
      '-0.01',
      '499.99',
      'v1',
      'v2',
      'AAA',
      'BBB',
      '10000.00',
      '8950.00',
      '7000.00',
      'DU1',
      'PAPER',
      'USD',
    ])
      assert(content.includes(text), text);
    for (const label of [
      '策略分配与目标权重',
      '调整后计划将暂停，旧快照与上次清单解除关联。请重新提供快照并单独恢复。',
      '合成快照，仅供本地演练',
      '含费用与预留的现金需求',
      '括号内为较上次同来源核对的变化，可能包括资金进出，不能据此计算收益。',
    ])
      assert(content.includes(translate(label)), label);
    assert(!content.includes(card.challengeId));
    assert.doesNotMatch(content, /PRIVATE|<button|challengeId/);
    const paused = render(lang, 'FundingReview', { value: pause.decision });
    assert(paused.includes(translate('暂停会阻止关联计划的新提交，不会撤单或停止计划计算。')));
    assert(!paused.includes('8950.00'));
  }
});
test('tracking history distinguishes source expiry, no plan, paused plan and current records', async (t) => {
  const f = trackingWork(t);
  const empty = await f.status();
  f.save();
  const enabled = await f.approve();
  const paused = await f.approve('70000');
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const t = i18n.translator(lang);
    const content = (value, expired = false) => render(lang, 'FundingHistory', { value, expired });
    assert(content(empty).includes(t('尚未复核，请重新读取。')));
    assert(
      content({ ...empty, plan: null, phase: 'NO_PLAN' }).includes(
        t('请在持仓简报的「跨策略资金与再平衡」中创建计划并核对快照。'),
      ),
    );
    assert(content(enabled, true).includes(t('来源已过期，请刷新。')));
    assert(content(enabled, true).includes(t('跟踪依据待复核')));
    assert(!content(enabled, true).includes(t('跟踪中')));
    assert(content(enabled).includes(t('资金跟踪记录')));
    assert(content(paused).includes(t('资金计划已暂停，更新快照后请在持仓简报单独恢复。')));
  }
});

test('only a current protection offer exposes the explicit local reuse action, with source, deadline and per-order approval', async (t) => {
  const f = trackingWork(t);
  await f.status(true);
  const { budget, check } =
    await import('../../../packages/trading/test/execution-protection-fixture.js');
  const { actor } = await import('../../../packages/trading/test/funding-tracking-fixture.js');
  f.budgets.save(budget, 'HUMAN_UI');
  await f.budgets.reviewProtection(check, 'HUMAN_UI', actor.signal, actor.humanSessionId);
  const value = await f.status();
  const offer = value.protectionOffer;
  assert.ok(offer);
  for (const lang of ['zh', 'zh-TW', 'en']) {
    const tr = i18n.translator(lang);
    const title = tr('使用已复核的账户保护快照');
    const show = (expired, busy) =>
      render(lang, 'FundingHistory', { value, expired, busy, onAdopt: deny });
    const available = show(false, false);
    assert(available.includes(title));
    assert(available.includes(tr('合成快照，仅供本地演练')));
    assert(
      available.includes(
        tr('整户保护已复核 {time} 的快照，有效至 {end}。使用后仍需逐笔审批。', {
          time: offer.receivedAt,
          end: offer.expiresAt,
        }),
      ),
    );
    assert(!available.includes(offer.fingerprint));
    assert(!available.includes('disabled'));
    assert(show(false, true).includes('disabled'));
    assert(!show(true, false).includes(title));
  }
  assert.equal(f.state.read, 2);
  assert.equal(f.calls.submit, 0);
});
