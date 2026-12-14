import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createTaskRuntime } from '../task-composition.js';
import { TradingStore } from '../storage.js';
import { resolveConfig } from '../config.js';
import {
  archiveHash,
  SqliteTradingLibraryRepository,
} from '../../infrastructure/src/trading-library-adapters.ts';

const now = Date.parse('2026-12-06T04:00:00.000Z');
const context = (...allowedScopes) => ({ allowedScopes });
const answers = {
  name: 'Portfolio',
  objective: 'Maintain allocation',
  budget: 1000,
  currency: 'USD',
  riskTolerance: 'CONSERVATIVE',
  horizonMonths: 12,
  maxPositionWeight: 1,
  weights: { AAPL: 1 },
};
const reviewedCreate = {
  intent: 'Create',
  answers,
  parameterSources: Object.fromEntries(Object.keys(answers).map((k) => [k, 'USER'])),
  previewOnly: false,
};
const input = {
  weights: { AAPL: 1 },
  capital: 1000,
  range: { from: '2026-01-01', to: '2026-01-05' },
  costs: { costBps: 0, annualRiskFreeRate: 0, periodsPerYear: 252 },
  rebalance: 'NONE',
  series: {
    AAPL: [
      { date: '2026-01-02', adjustedClose: 100 },
      { date: '2026-01-05', adjustedClose: 110 },
    ],
  },
};
function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'trading-library-'));
  const store = new TradingStore(join(directory, 'library.sqlite'));
  const runtime = createTaskRuntime({ store, now: () => now, limits: resolveConfig().limits });
  t.after(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });
  return { store, runtime, library: runtime.library };
}

test('backtest stays computation-only by default; explicit archive requires portfolio authorization', async (t) => {
  const { store, runtime } = setup(t);
  const computed = await runtime.tasks.backtest_strategy(input, context('compute'));
  assert.equal(computed.data.executed, true);
  assert.equal(computed.data.runSaved, false);
  assert.equal(computed.data.runId, null);
  assert.deepEqual(computed.effects, []);
  assert.equal(store.list('taskBacktestRun').length, 0);
  const denied = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'researchWrite'),
  );
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(denied.data, null);
  assert.equal(store.list('taskBacktestRun').length, 0);
});

test('immutable archive stores exact requested dates, actual inputs, output, scopes and reproducible price hashes', async (t) => {
  const { store, runtime, library } = setup(t);
  const result = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'portfolio', 'ledger', 'researchWrite'),
  );
  assert.equal(result.status, 'COMPLETE');
  assert.equal(result.data.runSaved, true);
  assert.deepEqual(result.effects, ['SAVED_BACKTEST']);
  const saved = library.backtests.get({ id: result.data.runId }, context('portfolio', 'ledger'));
  assert.equal(saved.immutable, true);
  assert.equal(saved.input.initialCapital, 1000);
  assert.deepEqual(saved.input.requested.range, input.range);
  assert.deepEqual(saved.input.series, input.series);
  assert.equal(saved.manifest.inputHash, archiveHash(saved.input));
  assert.equal(saved.manifest.outputHash, archiveHash(saved.result));
  assert.deepEqual(saved.manifest.series[0], {
    symbol: 'AAPL',
    observations: 2,
    from: '2026-01-02',
    to: '2026-01-05',
    hash: archiveHash(input.series.AAPL),
  });
  assert.equal(saved.dataAuthority, 'USER_SUPPLIED_SERIES');
  assert.deepEqual(saved.requiredScopes, ['portfolio', 'ledger']);
  const rows = library.backtests.list({}, context('portfolio', 'ledger'));
  assert.equal(rows[0].id, result.data.runId);
  assert.equal(rows[0].capital, 1000);
  assert.equal(rows[0].input, undefined, 'list avoids returning all historical price observations');
  assert.equal(store.list('taskBacktestRun').length, 1);
});

test('archive private scopes filter before paging and direct ID reads cannot bypass them', async (t) => {
  const { runtime, library } = setup(t);
  const privateRun = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'portfolio', 'files', 'researchWrite'),
  );
  const publicRun = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'portfolio', 'researchWrite'),
  );
  assert.throws(() => library.backtests.get({ id: privateRun.data.runId }, context('portfolio')), {
    code: 'SCOPE_DENIED',
  });
  assert.deepEqual(
    library.backtests.list({ limit: 1 }, context('portfolio')).map((row) => row.id),
    [publicRun.data.runId],
  );
  assert.throws(() => library.backtests.list({}, context('compute')), { code: 'SCOPE_DENIED' });
});

test('strategy library preserves old versions and a backtest binds an exact version rather than a mutable head', async (t) => {
  const { runtime, library } = setup(t);
  const first = await runtime.tasks.design_strategy(
    reviewedCreate,
    context('portfolio', 'researchWrite'),
  );
  assert.equal(first.status, 'COMPLETE');
  assert.equal(first.data.strategy.status, 'READY');
  const version1 = first.data.strategy.id;
  const head = first.data.strategy.strategyId;
  const run = await runtime.tasks.backtest_strategy(
    { ...input, strategyVersionId: version1, saveRun: true },
    context('compute', 'portfolio', 'researchWrite'),
  );
  const second = await runtime.tasks.design_strategy(
    {
      intent: 'Change',
      strategyId: head,
      expectedVersion: 1,
      answers: { budget: 5000 },
      parameterSources: { budget: 'USER' },
      previewOnly: false,
    },
    context('portfolio', 'researchWrite'),
  );
  const overview = library.strategies.list({}, context('portfolio'));
  assert.equal(overview[0].id, head);
  assert.equal(overview[0].versionId, second.data.strategy.id);
  const original = library.strategies.get({ id: version1 }, context('portfolio'));
  assert.equal(original.fields.budget, 1000);
  assert.equal(original.isLatest, false);
  assert.deepEqual(
    original.versions.map((row) => row.version),
    [2, 1],
  );
  assert.equal(library.strategies.get({ id: head }, context('portfolio')).fields.budget, 5000);
  const archive = library.backtests.get({ id: run.data.runId }, context('portfolio'));
  assert.equal(archive.strategyVersionId, version1);
  assert.equal(archive.input.initialCapital, 1000);
  const alias = await runtime.tasks.backtest_strategy(
    { ...input, strategyVersionId: head, saveRun: true },
    context('compute', 'portfolio', 'researchWrite'),
  );
  assert.equal(alias.status, 'BLOCKED');
  assert.ok(alias.missing.some((row) => row.field === 'VERSION_REQUIRED'));
});

test('an older public strategy version remains readable without disclosing later private versions', async (t) => {
  const { runtime, library } = setup(t);
  const first = await runtime.tasks.design_strategy(
    { intent: 'Create', answers, previewOnly: false },
    context('portfolio', 'researchWrite'),
  );
  await runtime.tasks.design_strategy(
    {
      intent: 'Personal update',
      strategyId: first.data.strategy.strategyId,
      expectedVersion: 1,
      answers: { budget: 4000 },
      previewOnly: false,
    },
    context('portfolio', 'ledger', 'researchWrite'),
  );
  assert.deepEqual(library.strategies.list({}, context('portfolio')), []);
  const old = library.strategies.get({ id: first.data.strategy.id }, context('portfolio'));
  assert.equal(old.headVersionId, null);
  assert.equal(old.isLatest, null);
  assert.deepEqual(
    old.versions.map((row) => row.version),
    [1],
  );
  assert.throws(
    () => library.strategies.get({ id: first.data.strategy.strategyId }, context('portfolio')),
    { code: 'SCOPE_DENIED' },
  );
});

test('library has no update capability, duplicate archive IDs fail, and altered price data fails integrity checks', async (t) => {
  const { runtime, store, library } = setup(t);
  const result = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'portfolio', 'researchWrite'),
  );
  const record = store.require('taskBacktestRun', result.data.runId);
  const repository = new SqliteTradingLibraryRepository(store);
  assert.throws(() => repository.saveBacktest(record), { code: 'VERSION_CONFLICT' });
  assert.equal(library.backtests.update, undefined);
  store.put(
    'taskBacktestRun',
    record.id,
    { ...record, input: { ...record.input, initialCapital: 999999 } },
    record.revision,
  );
  assert.throws(
    () => library.backtests.get({ id: record.id }, context('portfolio')),
    /integrity check failed/,
  );
});

test('per-series manifest corruption is detected even if the input and output hashes remain unchanged', async (t) => {
  const { runtime, store, library } = setup(t);
  const result = await runtime.tasks.backtest_strategy(
    { ...input, saveRun: true },
    context('compute', 'portfolio', 'researchWrite'),
  );
  const record = store.require('taskBacktestRun', result.data.runId);
  store.put(
    'taskBacktestRun',
    record.id,
    {
      ...record,
      manifest: { ...record.manifest, series: [{ ...record.manifest.series[0], observations: 3 }] },
    },
    record.revision,
  );
  assert.throws(
    () => library.backtests.get({ id: record.id }, context('portfolio')),
    /manifest does not match/,
  );
});

test('a stale runtime guard prevents a completed calculation from being archived', async (t) => {
  const { library, store } = setup(t);
  let checks = 0;
  assert.throws(
    () =>
      library.saveRun(
        {
          strategyVersionId: null,
          input: { initialCapital: 1000, series: input.series },
          output: { metrics: {} },
          sources: [],
          dataAuthority: 'USER_SUPPLIED_SERIES',
          requiredScopes: ['portfolio'],
        },
        {
          allowedScopes: ['portfolio'],
          assertCurrent: () => {
            checks++;
            if (checks >= 3) throw Object.assign(new Error('stale'), { code: 'STALE_RUN' });
          },
        },
      ),
    { code: 'STALE_RUN' },
  );
  assert.equal(store.list('taskBacktestRun').length, 0);
});

const earlierGrants = [
  'compute',
  'market',
  'portfolio',
  'files',
  'ledger',
  'broker',
  'trade',
  'predict',
  'localRead',
  'localWrite',
  'shell',
  'resources',
];
for (const [task, request, storage, readScopes] of [
  [
    'research_market',
    { question: 'Explicit report', saveReport: { name: 'research.md', content: 'Local fixture' } },
    'file',
    ['files'],
  ],
  ['design_strategy', reviewedCreate, 'taskStrategyVersion', ['portfolio']],
  ['backtest_strategy', { ...input, saveRun: true }, 'taskBacktestRun', ['compute', 'portfolio']],
]) {
  test(
    task +
      ' requires researchWrite separately and cannot gain access from broker, trade or workspace grants',
    async (t) => {
      const { runtime, store } = setup(t);
      const invoke = (...scopes) => runtime.tasks[task](request, context(...scopes));
      const denied = await invoke(...earlierGrants);
      assert.equal(denied.status, 'BLOCKED');
      assert.equal(denied.missing[0].field, 'SCOPE_DENIED');
      assert.match(
        denied.missing[0].reason ?? denied.missing[0].message ?? denied.summary,
        /researchWrite/,
      );
      assert.deepEqual(denied.effects, []);
      for (const missing of readScopes) {
        const blocked = await invoke('researchWrite', ...readScopes.filter((s) => s !== missing));
        assert.equal(blocked.status, 'BLOCKED');
        assert.equal(blocked.missing[0].field, 'SCOPE_DENIED');
      }
      assert.equal(store.list(storage).length, 0);
      const permitted = await invoke(...readScopes, 'researchWrite');
      assert.equal(permitted.status, 'COMPLETE');
      assert.equal(store.list(storage).length, 1);
      assert.equal((await invoke(...readScopes)).status, 'BLOCKED');
      assert.equal(store.list(storage).length, 1);
      assert.equal(store.list('tradeIntent').length, 0);
      assert.equal(store.list('snapshot').length, 0);
    },
  );
}
test('the model tool captures the grants of its own invocation before any research write', async (t) => {
  const { runtime, store } = setup(t);
  const grants = ['portfolio'];
  const tool = runtime
    .modelTools({ allowedScopes: grants })
    .find((t) => t.name === 'design_strategy');
  grants.push('researchWrite');
  const denied = await tool.execute('write-late', {
    intent: 'Create',
    answers,
    previewOnly: false,
  });
  assert.equal(denied.isError, true);
  assert.equal(denied.details.missing[0].field, 'SCOPE_DENIED');
  assert.equal(store.list('taskStrategyVersion').length, 0);
  const allowed = runtime
    .modelTools({ allowedScopes: grants })
    .find((t) => t.name === 'design_strategy');
  const record = await allowed.execute('write-now', {
    intent: 'Create',
    answers,
    previewOnly: false,
  });
  assert.equal(record.details.status, 'NEEDS_INPUT');
  assert.equal(record.details.data.strategy.status, 'NEEDS_INPUT');
  assert.equal(record.details.data.strategy.persisted, true);
  assert.equal(record.details.data.strategy.running, false);
  assert.deepEqual(record.details.effects, ['SAVED_STRATEGY']);
  assert.deepEqual(
    record.details.data.questions.map((q) => q.field),
    ['acceptance'],
  );
  assert.equal(store.list('taskStrategyVersion').length, 1);
  assert.deepEqual(
    Object.values(record.details.data.strategy.parameterSources),
    Object.keys(answers).map(() => 'PROPOSED'),
  );
  const id = record.details.data.strategy.id;
  assert.deepEqual(runtime.library.strategies.get({ id }, context('portfolio')).requiredScopes, [
    'portfolio',
  ]);
  assert.throws(() => runtime.library.strategies.get({ id }, context('researchWrite')), {
    code: 'SCOPE_DENIED',
  });
  assert.equal(store.list('tradeIntent').length, 0);
});
