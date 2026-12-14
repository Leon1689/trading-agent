import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { calculateCompounding } from '../../../packages/domain/src/compounding.ts';
import { backtestPortfolio } from '../../../packages/trading/quant.js';
import { backtestTradesCsv } from '../src/features/chat/research/backtest-export.ts';
let vite;
let LanguageProvider;
let buildCompoundingInput;
const components = {};
before(async () => {
  vite = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    logLevel: 'silent',
  });
  ({ LanguageProvider } = await vite.ssrLoadModule('/src/shared/i18n.tsx'));
  ({ buildCompoundingInput } = await vite.ssrLoadModule('/src/features/chat/compounding-input.ts'));
  for (const [name, path] of Object.entries({
    CompoundingWorkbench: 'features/chat/CompoundingWorkbench',
    CompoundingResult: 'features/chat/research/CompoundingResult',
    PortfolioBacktestDetails: 'features/chat/research/PortfolioBacktestDetails',
    RuleBacktestDetails: 'features/chat/research/RuleBacktestDetails',
    ErrorNotice: 'shared/ui',
  }))
    components[name] = (await vite.ssrLoadModule('/src/' + path + '.tsx'))[name];
});
after(async () => {
  await vite?.close();
});
const render = (language, name, props) =>
  renderToStaticMarkup(h(LanguageProvider, { language }, h(components[name], props)));
const form = (values) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const values = {
  principal: '1000.00',
  annualRate: '0.1000',
  years: '2',
  annualContribution: '100.00',
  currency: 'usd',
  contributionTiming: 'END_OF_YEAR',
  priorResult: '1400.00',
};
test('compounding requires explicit finite decimal inputs, retains zero and rate units, and localizes only trusted input errors', () => {
  const valid = buildCompoundingInput(form(values)).calculation.compounding;
  assert.equal(valid.annualRate, 0.1);
  assert.equal(valid.priorResult, 1400);
  assert.equal(valid.currency, 'USD');
  assert.equal(
    buildCompoundingInput(form({ ...values, annualRate: '10' })).calculation.compounding.annualRate,
    10,
  );
  const zero = buildCompoundingInput(
    form({
      ...values,
      principal: '0',
      annualRate: '-1',
      years: '0',
      annualContribution: '0',
      priorResult: '0',
    }),
  ).calculation.compounding;
  assert.equal(zero.priorResult, 0);
  assert.equal(zero.years, 0);
  for (const patch of [
    { principal: '' },
    { annualRate: '1e-1' },
    { principal: '0x10' },
    { years: '1.00000000000000001' },
    { years: '101' },
    { principal: '1,000' },
    { priorResult: 'Infinity' },
    { annualRate: '-1.01' },
    { annualContribution: '-1' },
    { contributionTiming: '' },
  ]) {
    let error;
    try {
      buildCompoundingInput(form({ ...values, ...patch }));
    } catch (e) {
      error = e;
    }
    assert.equal(error?.name, 'UiInputError');
    assert(!/[\u3400-\u9fff]/.test(render('en', 'ErrorNotice', { error })));
    assert(
      render('en', 'ErrorNotice', { error: new Error(error.message) }).includes(error.message),
    );
  }
  for (const language of ['zh', 'en', 'zh-TW']) {
    const noAction = () => assert.fail('No calculation on render');
    const html = render(language, 'CompoundingWorkbench', {
      client: { write: noAction },
      scopes: [],
      onResult: noAction,
    });
    assert(!html.includes('type="number"'));
    assert(!html.includes('checked=""'));
    assert.match(html, /<button type="submit" disabled="">/);
    if (language === 'en') assert(!/[\u3400-\u9fff]/.test(html));
  }
});
test('compounding locales retain independent recalculation, formulas, raw reasons and currency while translating cash-flow timing', () => {
  for (const contributionTiming of ['END_OF_YEAR', 'START_OF_YEAR']) {
    const result = calculateCompounding({
      ...buildCompoundingInput(form(values)).calculation.compounding,
      contributionTiming,
    });
    const before = structuredClone(result);
    for (const language of ['zh', 'en', 'zh-TW']) {
      const html = render(language, 'CompoundingResult', { value: result });
      assert(html.includes('USD'));
      assert(html.includes(result.formula));
      assert(html.includes(result.comparison.reason));
      assert(html.includes('1400'));
      assert(html.includes(contributionTiming === 'END_OF_YEAR' ? '1,420' : '1,441'));
      if (language === 'en') {
        assert(html.includes('prior result differs'));
        assert(html.includes('Year 2'));
        assert(
          html.includes(
            contributionTiming === 'END_OF_YEAR'
              ? 'year-end contribution'
              : 'starts with a contribution',
          ),
        );
      }
    }
    assert.deepEqual(result, before);
  }
  const legacy = render('en', 'CompoundingResult', { value: { principal: 1000, result: 1210 } });
  assert(legacy.includes('currency not declared'));
  assert(legacy.includes('without recalculating'));
  assert(!legacy.includes('1,420'));
});
test('portfolio report translation retains raw source and full-precision export, with thirty-trade pages and malformed-data refusal', () => {
  const dates = Array.from(
    { length: 33 },
    (_, index) => new Date(Date.parse('2025-01-30T00:00:00Z') + index * 86400000),
  )
    .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
    .map((date) => date.toISOString().slice(0, 10));
  const symbols = Array.from({ length: 12 }, (_, i) => 'SYN' + i);
  const weights = Object.fromEntries(symbols.map((s, i) => [s, i === 11 ? 1 - 11 / 12 : 1 / 12]));
  const series = Object.fromEntries(
    symbols.map((s, i) => [
      s,
      dates.map((date, n) => ({ date, adjustedClose: 100 + (i + 1) * n })),
    ]),
  );
  const report = backtestPortfolio({
    initialCapital: 12345.67,
    weights,
    costBps: 10,
    annualRiskFreeRate: 0,
    periodsPerYear: 252,
    rebalance: 'MONTHLY',
    seriesKind: 'ADJUSTED_TOTAL_RETURN',
    dataFrequency: 'DAILY',
    series,
  });
  assert(report.trades.length > 30);
  const requested = {
    range: { from: dates[0], to: dates.at(-1) },
    seriesDeclaration: { source: 'RAW_来源 {page} <b>原文</b>', currency: 'USD' },
  };
  const csv = backtestTradesCsv(report, requested, 'USER_SUPPLIED_SERIES');
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'PortfolioBacktestDetails', {
      value: report,
      requested,
      authority: 'USER_SUPPLIED_SERIES',
    });
    assert.equal((html.match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<tr>/g) ?? []).length, 30);
    assert(html.includes('RAW_来源 {page}'));
    assert(!html.includes('<b>原文</b>'));
    assert(html.includes('USER_SUPPLIED_SERIES'));
    assert(html.includes(report.assumptions.executionTiming));
    if (language === 'en') {
      assert(html.includes('Monthly rebalance'));
      assert(html.includes('Page 1'));
      assert(html.includes('no actual orders'));
    }
    const invalid = render(language, 'PortfolioBacktestDetails', {
      value: { ...report, trades: [{ ...report.trades[0], fee: NaN }] },
      requested,
      authority: 'RAW',
    });
    assert(!invalid.includes('<table'));
    assert(!invalid.includes('<button'));
  }
  assert.equal(backtestTradesCsv(report, requested, 'USER_SUPPLIED_SERIES'), csv);
});
test('rule replay locales retain source timestamps, execution windows and reasons without inventing fill times or current approvals', () => {
  const fill = {
    date: '2026-12-09',
    signalAt: '2026-12-08T16:00:00-05:00',
    executedAt: null,
    executionWindow: { from: '2026-12-09T09:30:00-05:00', to: '2026-12-09T16:00:00-05:00' },
    action: 'BUY',
    positionEffect: 'OPEN',
    symbol: 'SYN',
    quantity: 1,
    price: 1.23456789,
    notional: 1.23456789,
    fee: 0.00000001,
    reason: 'RAW_来源 {page}',
    eventIds: [],
  };
  const report = {
    mode: 'HISTORICAL_RULE_REPLAY',
    submitted: false,
    range: { from: '2026-12-08', to: '2026-12-09' },
    metrics: {},
    fills: Array.from({ length: 21 }, () => ({ ...fill })),
    trades: [],
    assumptions: {
      priceBasis: 'RAW_BASIS',
      calendar: 'XNYS',
      timezone: 'America/New_York',
      shareMode: 'WHOLE',
      endPosition: 'KEEP',
      costs: 'RAW_COST',
      sourceAuthority: 'RAW_AUTHORITY',
      intrabarTiming: 'WINDOW',
      entryTiming: 'NEXT_SESSION_OPEN',
      signalFrequency: 'WEEKLY',
    },
  };
  for (const language of ['zh', 'en', 'zh-TW']) {
    const html = render(language, 'RuleBacktestDetails', {
      value: report,
      requested: {
        strategyVersionId: 'RAW:v3',
        capital: '1.23000001',
        costs: { costBps: '10.0000' },
      },
    });
    for (const raw of [
      'RAW:v3',
      '1.23000001',
      '10.0000',
      'RAW_来源 {page}',
      'America/New_York',
      fill.signalAt,
      fill.executionWindow.from,
      fill.executionWindow.to,
    ])
      assert(html.includes(raw), raw);
    assert.equal((html.match(/<tr>/g) ?? []).length, 21);
    if (language === 'en') {
      assert(html.includes('Page 1 / 2'));
      assert(html.includes('fill window'));
      assert(html.includes('not actual broker fills'));
    }
  }
});
