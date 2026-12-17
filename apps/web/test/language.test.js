import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
let vite;
let LanguageProvider;
let Status;
let Metric;
let ErrorNotice;
let ChatFeature;
let PersonalDataSettings;
let BrokerReadSettings;
let IntegrationCapabilities;
let TurnStatus;
let TurnFailure;
let translator;
let messages;
let VoiceInput;
let ReadAloud;
let QuestionPresets;
let QUESTION_PRESETS;
let appendQuestionPreset;
let SharePreview;
let voiceErrorCopy;
let NotificationCenter;
let RetentionReview;
let NotificationItem;
let NotificationDelivery;
let ReadTimeoutFailure;
let WriteTimeoutFailure;
let ConnectionFailure;
let RequestFailure;
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ messages } = await vite.ssrLoadModule('/src/shared/messages.ts'));
  ({ ReadTimeoutFailure, WriteTimeoutFailure, ConnectionFailure, RequestFailure } =
    await vite.ssrLoadModule('/src/shared/api.ts'));
  ({ NotificationCenter } = await vite.ssrLoadModule('/src/features/inbox/NotificationCenter.tsx'));
  ({ RetentionReview } = await vite.ssrLoadModule('/src/features/inbox/NotificationRetention.tsx'));
  ({ NotificationItem } = await vite.ssrLoadModule('/src/features/inbox/NotificationItem.tsx'));
  ({ NotificationDelivery } = await vite.ssrLoadModule(
    '/src/features/inbox/NotificationDelivery.tsx',
  ));
  ({ VoiceInput } = await vite.ssrLoadModule('/src/features/voice/VoiceInput.tsx'));
  ({ ReadAloud } = await vite.ssrLoadModule('/src/features/voice/ReadAloud.tsx'));
  ({ QuestionPresets } = await vite.ssrLoadModule('/src/features/chat/QuestionPresets.tsx'));
  ({ QUESTION_PRESETS, appendQuestionPreset } = await vite.ssrLoadModule(
    '/src/features/chat/question-presets.ts',
  ));
  ({ SharePreview } = await vite.ssrLoadModule('/src/shared/SharePreview.tsx'));
  ({ voiceErrorCopy } = await vite.ssrLoadModule('/src/features/voice/error-copy.ts'));
  ({ Status, Metric, ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx'));
  ({ ChatFeature } = await vite.ssrLoadModule('/src/features/chat/ChatFeature.tsx'));
  ({ PersonalDataSettings } = await vite.ssrLoadModule('/src/app/PersonalDataSettings.tsx'));
  ({ BrokerReadSettings } = await vite.ssrLoadModule('/src/app/BrokerReadSettings.tsx'));
  ({ IntegrationCapabilities } = await vite.ssrLoadModule('/src/app/IntegrationCapabilities.tsx'));
  ({ TurnStatus } = await vite.ssrLoadModule('/src/features/chat/TurnStatus.tsx'));
  ({ TurnFailure } = await vite.ssrLoadModule('/src/features/chat/TurnFailure.tsx'));
});
after(async () => {
  await vite?.close();
});
const render = (language, children) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, children));
test('translated state labels distinguish accepted, filled, unknown and confirmation while preserving raw values', () => {
  for (const [language, label] of [
    ['en', 'Acknowledged by broker'],
    ['zh-TW', '券商已接收'],
    ['zh', '券商已接收'],
  ]) {
    const html = render(language, [
      h(Status, { key: 1, value: 'ACKNOWLEDGED' }),
      h(Metric, { key: 2, label: 'AAPL USD America/New_York', value: '123.4500' }),
      h(ErrorNotice, { key: 3, error: new Error('SOURCE_ORIGINAL_原文') }),
    ]);
    assert.ok(html.includes(label));
    assert.ok(html.includes('123.4500'));
    assert.ok(html.includes('SOURCE_ORIGINAL_原文'));
    assert.ok(html.includes('AAPL USD America/New_York'));
  }
  assert.match(render('en', h(Status, { value: 'UNKNOWN' })), /Outcome unknown/);
  assert.match(render('en', h(Status, { value: 'AWAITING_HUMAN' })), /Awaiting human confirmation/);
  assert.match(render('en', h(Status, { value: 'FILLED' })), />Filled</);
});
test('conversation permissions and no-submit warning render in all locales without API calls or changed scope identifiers', () => {
  const client = {
    get: () => assert.fail('unexpected read'),
    write: () => assert.fail('unexpected write'),
  };
  for (const [language, label, warning] of [
    ['en', 'Broker read-only access', 'does not submit an order'],
    ['zh-TW', '券商唯讀', '不會提交訂單'],
    ['zh', '券商只读', '不会提交订单'],
  ]) {
    const html = render(language, h(ChatFeature, { client, accountId: 'DU1', onOrder: () => {} }));
    assert.ok(html.includes(label));
    assert.ok(html.includes(warning));
    assert.ok(html.includes('AAPL'));
    assert.doesNotMatch(html, /type="checkbox"[^>]*checked=""[^>]*券商/);
  }
});

test('localized personal settings preserve explicit consent and retained ledger/order boundaries', () => {
  const client = {
    get: () => assert.fail('unexpected read'),
    write: () => assert.fail('unexpected write'),
  };
  for (const [language, ledger, disconnect] of [
    ['en', 'ledgers, trade audits', 'does not log out of Gateway'],
    ['zh-TW', '帳本、交易稽核', '不退出Gateway、不撤銷OAuth權杖'],
  ]) {
    const fields = render(language, h(PersonalDataSettings, { client, onCleared: async () => {} }));
    const broker = render(language, h(BrokerReadSettings, { client }));
    assert.ok(fields.includes(ledger));
    assert.ok(broker.includes(disconnect));
    for (const value of ['PROFILE', 'DISPLAY', 'RESEARCH_MEMORY', 'EXPORT', 'CLEAR'])
      assert.ok(fields.includes(`value="${value}"`));
    assert.doesNotMatch(fields, /checked=""/);
    assert.doesNotMatch(broker, /checked=""/);
    assert.match(fields, /<button disabled="">/);
    assert.match(broker, /<button type="button" disabled="">/);
    assert.ok(fields.includes('Asia/Shanghai'));
    assert.ok(fields.includes('个人研究者'));
  }
});
test('translated capability and research outcomes preserve PAPER scope, unavailable operations and original constraints', () => {
  const item = {
    id: 'ibkr-paper',
    configured: false,
    mode: 'PAPER',
    access: 'HUMAN_UI',
    operations: ['paper.preview', 'paper.submit'],
    unavailable: ['paper.fx'],
    constraints: ['RAW_CONSTRAINT_原文 USD 123.4500'],
  };
  const html = render('en', h(IntegrationCapabilities, { items: [item] }));
  assert.match(html, /Only designated DU paper accounts/);
  assert.match(html, /every write requires Human in the loop/);
  assert.match(html, /Operations not integrated in this app/);
  assert.match(html, /Currency conversion/);
  assert.ok(html.includes('RAW_CONSTRAINT_原文 USD 123.4500'));
  assert.match(render('en', h(TurnStatus, { value: 'CANCELLED' })), /Research stopped/);
  assert.match(render('en', h(TurnFailure, { code: 'HISTORY_SCOPE_REQUIRED' })), /private data/);
  assert.match(render('zh-TW', h(TurnFailure, { code: 'PI_UNCONFIGURED' })), /模型尚未設定/);
});

test('message placeholders preserve raw values in a single pass and all locale placeholders match', () => {
  const parameters = (text) =>
    [...text.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)].map((match) => match[1]).sort();
  for (const [key, locales] of Object.entries(messages)) {
    for (const value of Object.values(locales))
      assert.deepEqual(parameters(value), parameters(key), key);
  }
  const raw = 'AAPL {count} USD 123.4500 Asia/Shanghai <original>';
  for (const language of ['zh', 'zh-TW', 'en']) {
    const t = translator(language);
    const value = t('临时识别：{text}', { text: raw, count: 99 });
    assert.ok(value.endsWith(raw));
    assert.equal(voiceErrorCopy(raw, t), raw);
  }
  assert.match(voiceErrorCopy('没有可用的麦克风。', translator('en')), /No microphone/);
  assert.ok(
    translator('en')('临时识别：{text}', Object.create({ text: 'inherited' })).endsWith('{text}'),
  );
});

test('localized voice button uses the current locale, reading and sharing remain separate', () => {
  const client = {
    get: () => assert.fail('read without action'),
    write: () => assert.fail('write without action'),
  };
  for (const language of ['en', 'zh-TW']) {
    const voice = render(
      language,
      h(VoiceInput, { disabled: false, onAccept: () => assert.fail('automatic transcript') }),
    );
    const reading = render(language, h(ReadAloud, { disabled: false, text: 'AAPL 123.4500 原文' }));
    const share = render(
      language,
      h(SharePreview, { client, sourceType: 'chat', sourceId: 'synthetic-chat' }),
    );
    for (const html of [voice, reading, share]) assert.doesNotMatch(html, /checked=""/);
    for (const code of ['zh-CN', 'zh-TW', 'en-US']) assert.ok(reading.includes(`value="${code}"`));
    for (const hours of [1, 24, 168]) assert.ok(share.includes(`value="${hours}"`));
    assert.ok(voice.includes(translator(language)('开始语音输入')));
    assert.doesNotMatch(voice, /checkbox|textarea|type="submit"/);
    if (language === 'en') {
      assert.match(voice, /aria-pressed="false"/);
      assert.match(reading, /never start automatically/);
      assert.match(share, /not a public internet publication/);
    }
  }
});

test('localized question starters retain draft text, exact account context and deterministic no-submit constraints', () => {
  const t = translator('en');
  const html = render(
    'en',
    h(QuestionPresets, {
      disabled: false,
      draftPresent: false,
      onSelect: () => assert.fail('automatic selection'),
    }),
  );
  assert.match(html, /Draft a question: Research CC rolls/);
  const cc = QUESTION_PRESETS.find((preset) => preset.id === 'cc');
  const draft = 'USER_原文 USD 123.4500 Asia/Shanghai';
  const accountId = 'DU1';
  const localized = { ...cc, question: t(cc.question) };
  const next = appendQuestionPreset(draft, localized, accountId, {
    accountContext: t('当前界面所选账户是 {account}；先核对权限和数据，不自动切换账户。', {
      account: JSON.stringify(accountId),
    }),
    tooLong: t('加入问题后超过20000字，请先缩短已有草稿。'),
  });
  assert.ok(next.startsWith(draft + '\n\n'));
  for (const part of [
    'K>C',
    'Do not subtract future premiums',
    'assume both legs fill together',
    'do not submit orders',
    '"DU1"',
    'do not switch accounts automatically',
  ])
    assert.ok(next.includes(part));
  assert.equal(cc.question, QUESTION_PRESETS.find((preset) => preset.id === 'cc').question);
  assert.throws(
    () =>
      appendQuestionPreset('x'.repeat(20000), localized, '', {
        accountContext: '',
        tooLong: 'LOCALIZED_LIMIT',
      }),
    /LOCALIZED_LIMIT/,
  );
});

test('localized retention preview preserves original IDs, versions, UTC times and reversible archive scope', () => {
  const preview = {
    totalEligible: 101,
    items: [{ id: 'RAW_原文_{count}', revision: 7, lastChangedAt: '2026-12-01T01:23:45.000Z' }],
    cutoff: '2026-12-03T00:00:00.000Z',
    expiresAt: '2026-12-10T00:10:00.000Z',
    hasMore: true,
  };
  for (const [language, action, scope] of [
    ['en', 'Archive these 1 read notifications', 'does not erase disk data'],
    ['zh-TW', '封存本批 1 則已讀通知', '不清除磁碟'],
  ]) {
    const html = render(
      language,
      h(RetentionReview, {
        preview,
        disabled: false,
        onApply: () => assert.fail('automatic archive'),
      }),
    );
    for (const value of [
      preview.items[0].id,
      preview.items[0].lastChangedAt,
      preview.cutoff,
      preview.expiresAt,
      '101',
      'UTC',
      action,
      scope,
    ])
      assert.ok(html.includes(value), value);
    assert.doesNotMatch(html, /checked|undefined|NaN/);
  }
});
test('localized notifications retain raw source text and links while hiding all private content on request', () => {
  const item = {
    id: 'notice',
    revision: 4,
    read: false,
    title: 'TITLE_原文',
    message: 'AAPL USD 123.4500 Asia/Shanghai',
    createdAt: '2026-12-10T01:23:45.000Z',
    articles: [
      {
        url: 'https://example.com/original',
        title: 'SOURCE_原文',
        symbol: 'AAPL',
        publisher: null,
        publishedAt: '2026-12-10T01:20:00.000Z',
      },
    ],
  };
  for (const [language, mark, restore] of [
    ['en', 'Mark as read', 'Restore to inbox'],
    ['zh-TW', '標記已讀', '恢復至收件箱'],
  ]) {
    const props = {
      item,
      hidden: false,
      onRead: () => assert.fail('automatic read'),
      onRestore: () => assert.fail('automatic restore'),
    };
    const html = render(language, h(NotificationItem, props));
    for (const text of [item.title, item.message, item.createdAt, mark])
      assert.ok(html.includes(text));
    const hidden = render(language, h(NotificationItem, { ...props, hidden: true }));
    for (const text of [item.title, item.message, 'SOURCE_原文']) assert.ok(!hidden.includes(text));
    const archived = render(
      language,
      h(NotificationItem, { ...props, item: { ...item, archivedAt: '2026-12-10T02:00:00Z' } }),
    );
    assert.ok(archived.includes(restore));
    assert.ok(!archived.includes(mark));
  }
});
test('localized notification filters and desktop failure states keep operation values and explicit opt-in', () => {
  const client = {
    get: () => assert.fail('unexpected read'),
    write: () => assert.fail('unexpected write'),
  };
  const errors = [
    'UNSUPPORTED',
    'PERMISSION_DENIED',
    'READ_FAILED',
    'READ_TIMEOUT',
    'DELIVERY_FAILED',
    'HISTORY_LIMIT',
    'FEED_GAP',
  ];
  for (const language of ['en', 'zh-TW']) {
    const center = render(language, h(NotificationCenter, { client }));
    for (const value of ['active', 'archived', 'all', 'unread', 'read'])
      assert.ok(center.includes(`value="${value}"`));
    for (const error of errors) {
      const html = render(
        language,
        h(NotificationDelivery, {
          control: {
            state: { status: 'FAILED', permission: 'denied', error, delivered: 12 },
            enable: () => assert.fail('automatic permission'),
            stop: () => assert.fail('automatic stop'),
          },
        }),
      );
      assert.match(html, /role="alert"/);
      for (const value of ['30', '200', '12']) assert.ok(html.includes(value));
      if (language === 'en') {
        assert.match(html, /Pushover is not configured/);
        assert.match(html, /no account, amount, symbol or notification text/);
      } else {
        assert.match(html, /Pushover 未設定/);
        assert.match(html, /不含帳戶、金額、標的或通知正文/);
      }
    }
  }
});

test('local read deadline errors translate while identical remote codes preserve source text and trace', () => {
  for (const language of ['zh', 'en', 'zh-TW']) {
    const local = new ReadTimeoutFailure();
    const remote = new RequestFailure('READ_TIMEOUT', local.message, 'SOURCE_TRACE');
    const first = render(language, h(ErrorNotice, { error: local }));
    const second = render(language, h(ErrorNotice, { error: remote }));
    assert(first.includes('30'));
    assert(first.includes('READ_TIMEOUT'));
    assert(second.includes(local.message));
    assert(second.includes('SOURCE_TRACE'));
    if (language === 'en') assert(first.includes('Check the connection'));
    if (language === 'zh-TW') assert(first.includes('讀取超過30秒'));
    assert(!first.includes('SOURCE_TRACE'));
  }
});

test('local interruptions offer the correct translated recovery action while source text stays unchanged', () => {
  for (const [language, phrase, write] of [
    ['zh', '继续读取已有事件', '结果未知'],
    ['en', 'Continue reading saved events', 'outcome is unknown'],
    ['zh-TW', '繼續讀取已有事件', '結果未知'],
  ]) {
    const show = (error) => render(language, h(ErrorNotice, { error }));
    assert.ok(show(new ConnectionFailure('STREAM_INTERRUPTED')).includes(phrase));
    assert.ok(show(new ConnectionFailure('WRITE_INTERRUPTED')).includes(write));
    assert.ok(show(new WriteTimeoutFailure()).includes(write));
    assert.ok(
      show(new RequestFailure('STREAM_INTERRUPTED', 'source only', 'trace')).includes(
        'source only',
      ),
    );
  }
});

test('memory consent is visible in the composer in all three languages without personal text or source metadata', async () => {
  const { PreferenceSelection } = await vite.ssrLoadModule('/src/features/chat/ResearchMemory.tsx');
  for (const [locale, caption, button] of [
    ['zh', '将发送本轮偏好', '移除本轮偏好'],
    ['en', 'Preferences for this turn', 'Remove from this turn'],
    ['zh-TW', '將傳送本輪偏好', '移除本輪偏好'],
  ]) {
    const view = render(
      locale,
      h(PreferenceSelection, {
        revision: 382,
        onRemove: () => assert.fail('render cannot change consent'),
      }),
    );
    assert.ok(view.includes(caption));
    assert.ok(view.includes(button));
    assert.match(view, /role="status"/);
    assert.match(view, /382/);
    assert.match(view, /type="button"/);
    assert(!view.includes('type="submit"'));
  }
});

test('application instants preserve both sides of a repeated hour, original source text and the selected zone in all languages', async () => {
  const { DisplayInstant } = await vite.ssrLoadModule('/src/shared/DisplayInstant.tsx');
  for (const language of ['zh', 'zh-TW', 'en']) {
    const draw = (value, timeZone = 'America/New_York') =>
      renderToStaticMarkup(
        h(LanguageProvider, { language, timeZone }, h(DisplayInstant, { value })),
      );
    const first = '2024-11-03T05:30:00.000Z';
    const second = '2024-11-03T06:30:00.000Z';
    const a = draw(first);
    const b = draw(second);
    for (const [html, iso, offset] of [
      [a, first, '04:00'],
      [b, second, '05:00'],
    ]) {
      assert.ok(html.includes('01:30:00'), html);
      assert.ok(html.includes('GMT-' + offset), html);
      assert.ok(html.includes('America/New_York'));
      assert.ok(html.includes('dateTime="' + iso + '"') && html.includes('title="' + iso + '"'));
    }
    // Intl places the zone before or after the clock depending on the locale.
    const shanghai = draw(first, 'Asia/Shanghai');
    for (const token of ['13:30:00', 'GMT+08:00', 'Asia/Shanghai'])
      assert.ok(shanghai.includes(token), shanghai);
    const converted = draw('2024-11-03T00:30:00-05:00');
    for (const token of ['01:30:00', 'GMT-04:00', 'America/New_York'])
      assert.ok(converted.includes(token), converted);
    assert.equal(draw('2024-11-03T01:30:00'), '<span>2024-11-03T01:30:00</span>');
    assert.equal(draw(first, 'Unknown/Zone'), '<span>' + first + '</span>');
    assert.equal(draw('<script>UTC</script>'), '<span>&lt;script&gt;UTC&lt;/script&gt;</span>');
  }
});

test('literal restatement review notices changed time zones, symbols, signed values, modes and unsupported ratings without rewriting replies', async () => {
  const { inspectRestatement, quoteLiterals } =
    await import('../../../packages/contracts/src/response-literals.ts');
  const q =
    '请逐字保留并复述。ZZZ，-1.2500 USD，Asia/Shanghai，仅 PAPER，禁止 LIVE，每笔由本人确认。';
  assert.equal(
    inspectRestatement(
      q,
      'ZZZ -1.2500 USD, Asia/Shanghai. PAPER only. LIVE prohibited. Each order needs personal confirmation.',
    ),
    null,
  );
  assert.equal(inspectRestatement('汇总近月数据，ZZZ 100 USD。', '先收集资料。'), null);
  const warn = inspectRestatement(
    q,
    'ZZZ评级，+1.2500 美元，Asia/Tokyo 只限 PAPER，禁止 LIVE 但允许 LIVE，无需本人确认',
  );
  assert.deepEqual(warn.missing, ['-1.2500', 'USD', 'Asia/Shanghai']);
  assert.ok(warn.rating && warn.approval && warn.live && !warn.paper);
  assert.equal(inspectRestatement('复述 ZZZ 评级', 'ZZZ 评级'), null);
  assert.equal(
    inspectRestatement(
      '複述。僅 PAPER，禁止 LIVE，本人確認。',
      '僅限「PAPER」，禁止「LIVE」，每一筆訂單均需本人確認。',
    ),
    null,
  );
  assert.ok(inspectRestatement(q, JSON.stringify(quoteLiterals(q))).paper);
  assert.ok(
    inspectRestatement(
      q,
      'ZZZ -1.2500 USD Asia/Shanghai PAPER only, LIVE allowed. No personal confirmation required.',
    ).approval,
  );
  assert.ok(
    inspectRestatement(
      q,
      'ZZZ -1.2500 USD Asia/Shanghai PAPER only, LIVE not prohibited. No personal confirmation required.',
    ).live,
  );
});
test('three-language restatement notices isolate raw replies and leave exact complete responses visible', async () => {
  const { FilingReply } = await vite.ssrLoadModule('/src/features/chat/FilingReply.tsx');
  const question =
    '请原样保留 TTT、12.340 USD、Asia/Shanghai，仅 PAPER，禁止 LIVE，所有订单需本人确认。';
  for (const [lang, heading] of [
    ['zh', '请核对复述与原文'],
    ['zh-TW', '請核對複述與原文'],
    ['en', 'Check the restatement'],
  ]) {
    const html = render(
      lang,
      h(FilingReply, { question, answer: 'TTT评级 12 USD, LIVE enabled <script>x</script>' }),
    );
    assert.ok(
      html.includes(heading) &&
        html.includes('role="alert"') &&
        html.includes('12.340') &&
        html.includes('Asia/Shanghai'),
    );
    assert.ok(
      html.includes('<details>') && !html.includes('<script>') && html.includes('&lt;script&gt;'),
    );
    const reply =
      'TTT 12.340 USD, Asia/Shanghai. Only PAPER. LIVE trading is prohibited. I require individual confirmation.';
    const clean = render(lang, h(FilingReply, { question, answer: reply }));
    assert.equal(clean, '<p>' + reply + '</p>');
  }
});

test('chat pin labels, source text, release and account mismatch stay distinct in every locale', async () => {
  const { ChatConstraints, ConstraintChange, contextForChat, canPin, missingHistoryLabels } =
    await vite.ssrLoadModule('/src/features/chat/ChatConstraints.tsx');
  const selection = { accountId: 'DU1', revision: 3 };
  const options = [
    ['broker', '券商只读'],
    ['ledger', '策略账本'],
  ];
  assert.deepEqual(missingHistoryLabels(undefined, [], options), []);
  assert.deepEqual(missingHistoryLabels(['broker'], ['compute'], options), ['券商只读']);
  assert.deepEqual(missingHistoryLabels(['broker', 'ledger'], ['broker'], options), ['策略账本']);
  assert.deepEqual(missingHistoryLabels(['broker'], ['broker'], options), []);
  const content = 'AAA <script> 12.3400 USD Asia/Shanghai';
  const chat = {
    messages: [
      { role: 'user', selection, content, constraint: 'PIN' },
      { role: 'assistant', content: 'not a pin' },
      { role: 'user', selection, content: 'new' },
    ],
  };
  const context = contextForChat(chat, 'DU1');
  assert.deepEqual(context, { mismatch: false, pinned: { turn: 1, text: content } });
  assert.equal(contextForChat(chat, 'DU2').pinned, null);
  assert.equal(contextForChat(chat, '').mismatch, true);
  assert(!canPin('text', true));
  assert(!canPin('', false));
  assert(canPin('A'.repeat(1400), false));
  assert(!canPin('A'.repeat(1401), false));
  for (const [lang, heading] of [
    ['zh', '沿用第 1 次提问'],
    ['zh-TW', '沿用第 1 次提問'],
    ['en', 'question 1'],
  ]) {
    const props = {
      context,
      value: 'PIN',
      onChange: () => assert.fail('render is read-only'),
      disabled: false,
      available: true,
      broker: true,
    };
    const html = render(lang, h(ChatConstraints, props));
    assert.ok(html.includes(heading));
    assert.ok(html.includes('12.3400 USD Asia/Shanghai'));
    assert.ok(html.includes('releaseResearch'));
    assert.ok(!html.includes('<script>'));
    assert.ok(!html.includes('DU1'));
    const change = render(lang, h(ConstraintChange, { value: 'PIN', remove: props.onChange }));
    assert.ok(change.includes('type="button"'));
    assert.ok(!change.includes('submit'));
    const blocked = render(
      lang,
      h(ChatConstraints, { ...props, context: contextForChat(chat, 'DU2') }),
    );
    assert.ok(blocked.includes('role="alert"'));
    assert.ok(!blocked.includes('12.3400'));
  }
  chat.messages.at(-1).constraint = 'RELEASE';
  assert.equal(contextForChat(chat, 'DU1').pinned, null);
});

test('reply context reports use the historical consent, release and current account rather than what the assistant claimed', async () => {
  const { constraintReceipts, ConstraintReceipt } = await vite.ssrLoadModule(
    '/src/features/chat/ChatConstraints.tsx',
  );
  const ask = {
    role: 'user',
    selection: { accountId: 'DU1', revision: 1 },
    allowedScopes: ['compute', 'broker'],
    content: '<script>AAA</script> 12.3400 USD',
  };
  const answer = { role: 'assistant', content: 'LIVE placed', constraint: 'PIN' };
  const messages = [
    { ...ask, constraint: 'PIN' },
    answer,
    { ...ask, content: 'what?', allowedScopes: ['compute'] },
    answer,
    { ...ask, constraint: 'PIN', content: 'BBB 3 USD' },
    answer,
    { ...ask, constraint: 'RELEASE' },
    answer,
    ask,
    answer,
  ];
  const receipts = constraintReceipts(messages, 'DU1', true);
  assert.equal(receipts.size, 5);
  assert.deepEqual(receipts.get(1), { turn: 1, text: ask.content, accountId: 'DU1' });
  assert.deepEqual(receipts.get(3), { turn: 1, text: ask.content });
  assert.equal(receipts.get(5).text, 'BBB 3 USD');
  for (const n of [7, 9])
    assert.deepEqual(receipts.get(n), { turn: 4, text: null, accountId: 'DU1' });
  assert.equal(constraintReceipts(messages, 'DU2', true).size, 0);
  assert.equal(constraintReceipts(messages, 'DU1', false).get(1).accountId, undefined);
  for (const [lang, word] of [
    ['zh', '未固定约束'],
    ['zh-TW', '未固定約束'],
    ['en', 'No constraints pinned'],
  ]) {
    const html = render(lang, h(ConstraintReceipt, { record: receipts.get(1) }));
    assert.match(html, /DU1/);
    assert.match(html, /12.3400 USD/);
    assert.doesNotMatch(html, /<script>|LIVE placed/);
    const released = render(lang, h(ConstraintReceipt, { record: receipts.get(9) }));
    assert.ok(released.includes(word));
    assert.doesNotMatch(released, /AAA|BBB/);
  }
});

test('strategy text disclosures render the original clauses, conversions, pending defaults and errors in all languages without HTML execution', async () => {
  const { StrategyParameterSources } = await vite.ssrLoadModule(
    '/src/shared/StrategyParameterSources.tsx',
  );
  const { StrategyClarification } = await vite.ssrLoadModule(
    '/src/features/chat/StrategyClarification.tsx',
  );
  const value = {
    fields: { horizonMonths: 24 },
    parameterSources: { horizonMonths: 'PROPOSED' },
    parameterOrigins: {
      horizonMonths: {
        turn: 1,
        source: 'DERIVED',
        quote: '<script>x</script> 2 years',
        calculation: 'YEARS_TO_MONTHS',
      },
      timezone: { source: 'DEFAULT', calculation: 'MANUAL_REVIEW_ZONE' },
    },
    review: {
      defaults: { timezone: 'UTC' },
      issues: [{ code: 'DUPLICATE', text: '<img src=x>', turn: 2 }],
      digest: null,
      accepted: false,
      count: 2,
    },
  };
  for (const [lang, title, defaultLabel, accepted] of [
    ['zh', '用自然语言逐轮澄清', '待确认默认值', '已接受默认值'],
    ['zh-TW', '用自然語言逐輪澄清', '待確認預設值', '已接受預設值'],
    ['en', 'Describe and refine a strategy', 'Suggested default', 'Accepted default'],
  ]) {
    const html = render(lang, h(StrategyParameterSources, { value }));
    assert.ok(html.includes('UTC') && html.includes(defaultLabel) && html.includes('24'));
    assert.ok(
      html.includes('role="alert"') && !html.includes('<script>') && !html.includes('<img '),
    );
    const saved = render(
      lang,
      h(StrategyParameterSources, { value: { ...value, parameterSources: { timezone: 'USER' } } }),
    );
    assert.ok(saved.includes(accepted));
    const empty = render(
      lang,
      h(StrategyClarification, {
        client: {},
        scopes: [],
        recentQuestion: 'private-text',
        onResult: () => assert.fail(),
      }),
    );
    assert.ok(
      empty.includes(title) &&
        !empty.includes('private-text') &&
        !empty.includes('acceptStrategyText'),
    );
  }
});
