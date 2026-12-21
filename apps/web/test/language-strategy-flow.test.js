import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
test('flow disclosures preserve exact large cents and raw source strings in all languages, with bounded accessible pagination', async (t) => {
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  t.after(() => vite.close());
  const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const { StrategyFlowDetails } = await vite.ssrLoadModule(
    '/src/features/chat/StrategyFlowDetails.tsx',
  );
  const adjustment = {
    timing: 'BEFORE_END_VALUATION',
    complete: true,
    sourceRef: '原始来源 {count} <script>not-code</script>',
    flows: Array.from({ length: 21 }, (_, i) => ({
      id: 'raw-flow-' + i,
      date: '2026-01-02',
      amountCents: -9007199254740991,
    })),
  };
  const { missingCopy } = await vite.ssrLoadModule('/src/features/chat/StrategyArena.tsx');
  const before = structuredClone(adjustment);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const tr = translator(language);
    const missing = '所选区间估值边界不完整、存在非正区间起点或计算超限；现金流调整收益保持未知。';
    assert.equal(missingCopy(missing, tr), tr(missing));
    assert.equal(missingCopy('Raw provider {count}', tr), 'Raw provider {count}');
    const html = renderToStaticMarkup(
      h(LanguageProvider, { language }, h(StrategyFlowDetails, { adjustment, currency: 'USD' })),
    );
    assert(html.includes(tr('外部现金流与计算口径')));
    assert(html.includes('-1891511843495608.11 USD'));
    assert(html.includes('-90071992547409.91 USD'));
    assert(html.includes('原始来源 {count} &lt;script&gt;not-code&lt;/script&gt;'));
    assert.equal((html.match(/<li>/g) || []).length, 20);
    assert(html.includes('<button type="button" disabled="">' + tr('上一页')));
    assert(html.includes('<button type="button">' + tr('下一页')));
    if (language === 'en') assert(html.includes('not broker-verified'));
  }
  assert.deepEqual(adjustment, before);
});

test('fixed record reconciliation renders explicit units, exact money and plain source text in three languages', async (t) => {
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  t.after(() => vite.close());
  const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const { StrategySettlementDetails, exactMinor, StrategyHistory } = await vite.ssrLoadModule(
    '/src/features/chat/StrategyHistory.tsx',
  );
  const { StrategyLocalCapture } = await vite.ssrLoadModule(
    '/src/features/chat/StrategyLocalCapture.tsx',
  );
  assert.equal(exactMinor(-9007199254740991), '-90071992547409.91');
  const detail = {
    row: { currency: 'USD' },
    trades: [{ feeCents: 15 }, { feeCents: 5 }],
    reconciliation: {
      sourceRef: '文档 <em>TEST</em>',
      accountLabel: 'A',
      otherCash: [{ id: 'fee', kind: 'FEE', date: '2026-03-22', amountCents: -9 }],
      instruments: [
        {
          symbol: 'ABC123',
          assetClass: 'OPTION',
          underlying: 'ABC',
          right: 'CALL',
          expiration: '2027-01-11',
          strike: '12.30',
          multiplier: 100,
        },
      ],
      balances: [{ cashCents: 1 }, { cashCents: 9007199254740991 }],
    },
  };
  const client = {
    write: () => assert.fail('unexpected write'),
    get: () => assert.fail('unexpected read'),
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const html = renderToStaticMarkup(
      h(
        LanguageProvider,
        { language },
        h(StrategySettlementDetails, { detail }),
        h(StrategyHistory, {
          client,
          row: {},
          scopes: [],
          select: () => assert.fail(),
          disabled: false,
        }),
        h(StrategyLocalCapture, { client, scopes: [], versionId: 'v1' }),
      ),
    );
    for (const fragment of [
      t('记录内收支与持仓已核对'),
      t('查看同类历史记录'),
      t('从专用本地模拟账户复核此版本'),
      '0.01 USD',
      '90071992547409.91 USD',
      '0.20 USD',
      '-0.09 USD',
      'ABC123',
      'ABC 2027-01-11 CALL 12.30 × 100',
      '&lt;em&gt;TEST&lt;/em&gt;',
    ])
      assert.ok(html.includes(fragment), fragment);
    assert.doesNotMatch(html, /name="dedicated"|name="arenaLocalAccount"|checked=""/);
  }
});

test('record errors localize known codes only and preserve trace IDs and unknown upstream messages', async (t) => {
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  t.after(() => vite.close());
  const { LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx');
  const { RequestFailure } = await vite.ssrLoadModule('/src/shared/api.ts');
  const { ErrorNotice } = await vite.ssrLoadModule('/src/shared/ui.tsx');
  for (const language of ['zh', 'en', 'zh-TW']) {
    const show = (code) =>
      renderToStaticMarkup(
        h(
          LanguageProvider,
          { language },
          h(ErrorNotice, {
            error: new RequestFailure(code, 'upstream text 012.300', 'S236-test-trace'),
          }),
        ),
      );
    for (const [code, label] of [
      [
        'INVALID_STRATEGY_RECORD',
        '策略记录无法核对。请检查估值日期、成交单价、数量、期权乘数、费用和现金变动。',
      ],
      [
        'LOCAL_HISTORY_MISMATCH',
        '本地账户、成交或估值不一致。请核对起始日、每个持仓的收盘价和账户版本。',
      ],
      ['LOCAL_HISTORY_ASSIGNED', '这个模拟账户已经绑定另一策略版本，不能重复归属。'],
      ['LOCAL_HISTORY_CHANGED', '账户记录或收盘价已变化，请重新预览。'],
      ['LOCAL_ACCOUNT_MISSING', '找不到可核对的本地模拟账户，请刷新账户列表。'],
      ['ARENA_CHANGED', '榜单或历史记录已变化，请重新读取后翻页。'],
      ['RECORD_CONFLICT', '该来源编号已用于不同内容，请保留原记录并另选来源版本。'],
      ['STRATEGY_RESEARCH_NOT_FOUND', '请核对固定策略版本和已授权的读取范围。'],
      ['PERSONAL_RECORD_INVALID', '个人记录的内容或校验值无效，已保留原记录。'],
      ['PERSONAL_RECORD_STALE', '记录、引用或登录已变化，请刷新列表并重新预览。'],
      ['PERSONAL_RECORD_SCOPE_REQUIRED', '请先允许本人查看本地记录。'],
      ['PERSONAL_DATA_PREVIEW_STALE', '个人字段、登录或确认已变化，请重新预览。'],
    ]) {
      const html = show(code);
      assert.ok(html.includes(translator(language)(label)), code);
      assert.ok(html.includes(code) && html.includes('S236-test-trace'));
    }
    assert.match(show('UNKNOWN_SOURCE'), /upstream text 012\.300/);
  }
});

test('personal strategy preview preserves exact JSON decimals or reports loss before any write', async (t) => {
  const vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  t.after(() => vite.close());
  const { previewStrategyRecord } = await vite.ssrLoadModule(
    '/src/features/chat/StrategyRecordImport.tsx',
  );
  const { observedFixture } =
    await import('../../../packages/trading/test/strategy-record-fixture.js');
  const record = observedFixture('v1');
  record.trades[0].reason = 'raw text 10.000000000000000001 and 1e-400';
  function source(quantity, fee = '5') {
    const trade = {
      ...record.trades[0],
      quantity: JSON.rawJSON(quantity),
      feeCents: JSON.rawJSON(fee),
    };
    return JSON.stringify({ ...record, trades: [trade] });
  }
  assert.deepEqual(previewStrategyRecord(source('1.00E+1', '50.00e-1')), record);
  for (const raw of ['1e-8', '-0.0000000100', '0.1', '9007199254740991.0']) {
    assert.equal(previewStrategyRecord(source(raw)).trades[0].quantity, Number(raw));
  }
  for (const raw of [
    source('10.000000000000000001'),
    source('-9.9999999999999999999e-1'),
    source('9007199254740993'),
    source('10', '1e-400'),
    source('10', '-1.0e-999'),
    source('10', '5.000000000000000001'),
  ]) {
    assert.throws(() => previewStrategyRecord(raw), { name: 'UiInputError', message: /数字精度/ });
  }
  assert.throws(() => previewStrategyRecord(source('10', '0.5')), /记录格式/);
  assert.throws(
    () => previewStrategyRecord(source('10').replace('"feeCents":5', '"feeCents":5,"feeCents":5')),
    /记录格式/,
  );
});
