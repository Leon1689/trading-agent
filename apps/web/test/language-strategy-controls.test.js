import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import {
  revisionAnswers,
  revisionSources,
  revisionRuleData,
} from '../../../packages/trading/test/strategy-revision-fixture.js';
let vite;
let LanguageProvider;
let translator;
let UiInputError;
let researchFollowInput;
let buildRuleBacktestInput;
let readRuleBacktestFile;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider, translator } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ UiInputError } = await vite.ssrLoadModule('/src/shared/input-error.ts'));
  ({ researchFollowInput } = await vite.ssrLoadModule(
    '/src/features/chat/research-follow-input.ts',
  ));
  ({ buildRuleBacktestInput, readRuleBacktestFile } = await vite.ssrLoadModule(
    '/src/features/chat/rule-backtest-input.ts',
  ));
  for (const name of ['ResearchFollow', 'StrategyMonitoring', 'RuleBacktest', 'StrategyArena'])
    components[name] = (await vite.ssrLoadModule('/src/features/chat/' + name + '.tsx'))[name];
  components.ErrorNotice = (await vite.ssrLoadModule('/src/shared/ui.tsx')).ErrorNotice;
});
after(async () => {
  await vite?.close();
});
const noAction = () => assert.fail('Rendering cannot read, start, archive, save or trade');
const client = { get: noAction, write: noAction };
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const source = { kind: 'PORTFOLIO', id: 'synthetic-source', version: 1 };
function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}
function assertLocalized(error) {
  assert(error instanceof UiInputError);
  for (const language of ['zh', 'en', 'zh-TW'])
    assert(
      render(language, 'ErrorNotice', { error }).includes(
        translator(language)(error.key, error.values),
      ),
    );
}
const followValues = {
  capital: '90071992547409.93',
  participation: '50.07',
  reserve: '100.01',
  fee: '0.01',
  minimum: '1.01',
  cash: '8000.01',
  maxAge: '3600',
  asOf: '2026-12-08T00:00:00Z',
  source: '原始来源 {field} <b>',
  positions: 'AAA,40,100.01\nBBB,0,200',
  currencyReviewed: 'on',
  complete: 'on',
  obligations: 'on',
};
const replayValues = {
  from: '2026-01-02',
  to: '2026-01-30',
  capital: '12345.01',
  costBps: '0',
  annualRiskFreeRate: '0',
  periodsPerYear: '252',
  benchmark: 'NONE',
  acknowledged: 'on',
  saveRun: 'on',
};
test('research controls translate without reading data, accepting proposals or weakening independent scope and version guards', () => {
  const value = {
    id: 'raw:v2',
    strategyId: 'raw',
    version: 2,
    fields: structuredClone(revisionAnswers),
    parameterSources: revisionSources,
    requiredScopes: ['portfolio', 'files'],
    status: 'READY',
    running: false,
    isLatest: true,
    archivedAt: null,
  };
  const original = structuredClone(value);
  for (const language of ['zh', 'en', 'zh-TW']) {
    const t = translator(language);
    const countLabel = t('{kind} · {from} 至 {to} · 共 {count} 项策略', {
      kind: '原始 {count}',
      from: '2026-11-02',
      to: '2026-12-02',
      count: 7,
    });
    assert(countLabel.includes('原始 {count}'));
    assert(countLabel.includes('2026-11-02'));
    assert(countLabel.includes('2026-12-02'));
    assert(countLabel.includes('7'));
    if (language === 'en') assert(countLabel.endsWith('7 strategies'));
    assert(
      render(language, 'ResearchFollow', { source, scopes: [], client }).includes(
        t('研究分享和跟踪需要私人策略资料授权。'),
      ),
    );
    assert(
      !render(language, 'ResearchFollow', { source: {}, scopes: ['portfolio'], client }).includes(
        '<button',
      ),
    );
    const follow = render(language, 'ResearchFollow', {
      source,
      scopes: ['portfolio', 'compute'],
      client,
    });
    assert(follow.includes('aria-expanded="false"'));
    assert(!follow.includes('<form'));
    const arena = render(language, 'StrategyArena', { scopes: ['portfolio'], client });
    assert(arena.includes(t('打开策略研究榜单')));
    assert(!arena.includes('<form'));
    const denied = render(language, 'RuleBacktest', {
      value,
      scopes: ['portfolio', 'compute'],
      client,
    });
    assert(denied.includes(t('规则回测需要确定性计算、私人研究及此版本的原权限范围。')));
    assert(!denied.includes('<button'));
    const ready = render(language, 'RuleBacktest', {
      value,
      scopes: ['portfolio', 'compute', 'files'],
      client,
    });
    assert(ready.includes(t('回测此固定规则版本')));
    assert(!ready.includes('<form'));
    assert(
      !render(language, 'RuleBacktest', {
        value: { ...value, status: 'NEEDS_INPUT' },
        scopes: ['portfolio', 'compute', 'files'],
        client,
      }).includes('<button'),
    );
  }
  assert.deepEqual(value, original);
});
test('monitor setup translates with identical explicit inputs and disabled start until a saved snapshot and enabled deployment are known', () => {
  let expected;
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'StrategyMonitoring', {
      client,
      scopes: ['portfolio'],
      strategyId: 's1',
      versionId: 's1:v3',
      version: 3,
      archived: false,
      onArchived: noAction,
    });
    const controls = [...html.matchAll(/<(?:input|select|option)\b[^>]*>/g)].map(([tag]) => tag);
    expected ??= controls;
    assert.deepEqual(controls, expected);
    assert(!html.includes('checked=""'));
    assert(!html.includes('value="300"'));
    assert(
      html.includes(
        '<button type="submit" disabled="">' + translator(language)('启动此版本的监控'),
      ),
    );
    assert(html.includes('value="PAPER_DRAFT_ONLY"'));
    assert(html.includes('Human in the loop'));
    assert(!html.includes('name="accountId"'));
    const archived = render(language, 'StrategyMonitoring', {
      client,
      scopes: ['portfolio'],
      strategyId: 's1',
      versionId: 's1:v3',
      version: 3,
      archived: true,
      onArchived: noAction,
    });
    assert(!archived.includes('<form'));
    assert(archived.includes(translator(language)('已归档；历史资料仍可读取。')));
  }
});
test('follow validation preserves exact cents beyond safe integer range and raw provenance while translating trusted local failures', () => {
  const input = researchFollowInput(form(followValues), source, ['portfolio', 'compute']);
  assert.equal(input.capitalMinor, '9007199254740993');
  assert.equal(input.snapshot.source, followValues.source);
  assert.equal(input.participationBps, 5007);
  assert.equal(input.snapshot.positions[0].priceMinor, '10001');
  assert.equal(input.feePerOrderMinor, '1');
  assert.equal(input.snapshot.accountId, undefined);
  for (const patch of [
    { capital: '' },
    { capital: '1e5' },
    { positions: 'AAA,1.5,100' },
    { participation: '100.01' },
    { maxAge: '0' },
    { complete: '' },
  ]) {
    let failure;
    try {
      researchFollowInput(form({ ...followValues, ...patch }), source, ['portfolio', 'compute']);
    } catch (error) {
      failure = error;
    }
    assertLocalized(failure);
  }
  for (const language of ['zh', 'en', 'zh-TW'])
    assert(
      render(language, 'ErrorNotice', { error: new Error('外部原文 {field} <b>') }).includes(
        '外部原文 {field} &lt;b&gt;',
      ),
    );
});
test('rule replay preserves fixed version, raw data, explicit zeros and save choice while translating only trusted validation failures', () => {
  const data = revisionRuleData();
  data.source = '原始来源 {field} <b>';
  const input = buildRuleBacktestInput('raw:v2', form(replayValues), data);
  assert.equal(input.strategyVersionId, 'raw:v2');
  assert.equal(input.capital, 12345.01);
  assert.equal(input.costs.costBps, 0);
  assert.equal(input.costs.annualRiskFreeRate, 0);
  assert.equal(input.saveRun, true);
  assert.equal(input.benchmark, undefined);
  assert.deepEqual(input.ruleData, data);
  for (const patch of [
    { capital: '' },
    { capital: 'Infinity' },
    { acknowledged: '' },
    { from: '2026-02-01' },
  ]) {
    let failure;
    try {
      buildRuleBacktestInput('raw:v2', form({ ...replayValues, ...patch }), data);
    } catch (error) {
      failure = error;
    }
    assertLocalized(failure);
  }
});
test('shared monitor and replay file reader rejects replacement-decoded JSON and late canceled reads without altering provenance', async () => {
  const data = revisionRuleData();
  data.source = '原始来源 {field} <script>';
  const text = JSON.stringify(data);
  assert.deepEqual(
    await readRuleBacktestFile(new File([text], 'DATA.JSON'), new AbortController().signal),
    data,
  );
  const damaged = new File(
    [
      text.replace(data.source, 'MARKER').split('MARKER')[0],
      new Uint8Array([255]),
      text.replace(data.source, 'MARKER').split('MARKER')[1],
    ],
    'bad.json',
  );
  assert.doesNotThrow(() =>
    JSON.parse(
      new TextDecoder().decode(
        new Uint8Array(
          Buffer.concat([
            Buffer.from(text.split(data.source)[0]),
            Buffer.from([255]),
            Buffer.from(text.split(data.source)[1]),
          ]),
        ),
      ),
    ),
  );
  for (const file of [
    damaged,
    new File(['{'], 'bad.json'),
    new File(['{}'], 'missing.json'),
    new File([text], 'data.txt'),
    new File([], 'empty.json'),
    new File([new Uint8Array(3 * 1024 * 1024 + 1)], 'large.json'),
  ]) {
    let failure;
    try {
      await readRuleBacktestFile(file, new AbortController().signal);
    } catch (error) {
      failure = error;
    }
    assertLocalized(failure);
  }
  const controller = new AbortController();
  const reason = new Error('Canceled exact identity');
  class DelayedFile extends File {
    async arrayBuffer() {
      controller.abort(reason);
      return super.arrayBuffer();
    }
  }
  await assert.rejects(
    readRuleBacktestFile(new DelayedFile([text], 'data.json'), controller.signal),
    (error) => error === reason,
  );
  await assert.rejects(
    readRuleBacktestFile(new File([text], 'data.json'), AbortSignal.abort(reason)),
    (error) => error === reason,
  );
});
