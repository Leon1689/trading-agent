import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createResearchService } from '../research-services.js';
import { TradingService } from '../service.js';
import { TradingError } from '../errors.js';

function researchFixture(overrides = {}) {
  const calls = [];
  const read = (section) => async (symbol, signal) => {
    calls.push({ section, symbol, signal });
    return { source: 'fixture', data: [{ symbol }], mode: 'synthetic', missing: ['test_only'] };
  };
  const service = createResearchService({
    market: {
      quote: read('quote'),
      profile: read('profile'),
      financials: read('financials'),
      analysts: read('analysts'),
      news: read('news'),
      history: async () => ({
        source: 'fixture',
        data: [{ date: '2026-01-02', adjustedClose: '100' }],
        priceBasis: 'split_and_dividend_adjusted_eod',
      }),
      ...overrides,
    },
    now: () => Date.parse('2026-12-06T00:00:00Z'),
    technicals: (input) => ({ observations: input.series.length, close: input.series[0].close }),
    createError: (code, message, status) => new TradingError(code, message, status),
  });
  return { service, calls };
}

test('typed comparison uses fixed reader methods, deduplicates sections and keeps source metadata', async () => {
  const f = researchFixture();
  const result = await f.service.compare({
    symbols: ['TEST', 'TEST'],
    sections: ['quote', 'news', 'quote'],
  });
  assert.equal(f.calls.length, 2);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].sections.quote.source, 'fixture');
  assert.deepEqual(result.results[0].sections.quote.missing, ['test_only']);
  assert.equal(result.recommendation, null);
});

test('invalid task input cannot turn a research reader into arbitrary operation access', () => {
  const f = researchFixture();
  for (const args of [
    { symbols: ['TEST'], sections: ['broker.snapshot'] },
    { symbols: ['TEST'], sections: ['quote'], operation: 'trade.confirm' },
    { symbols: [], sections: ['quote'] },
    { symbols: ['https://example.com'], sections: ['quote'] },
  ]) {
    assert.throws(() => f.service.compare(args), { code: 'INVALID_INPUT' });
  }
  assert.equal(f.calls.length, 0);
});

test('malformed provider data and provider failures remain explicit without leaking error messages', async () => {
  const f = researchFixture({
    quote: async () => ({ source: 'fixture' }),
    news: async () => {
      throw Object.assign(new Error('secret-provider-header'), { code: 'RATE_LIMIT' });
    },
  });
  const result = await f.service.brief({ symbols: ['TEST'] });
  assert.equal(result.results[0].sections.quote.code, 'INVALID_MARKET_DATA');
  assert.equal(result.results[0].sections.news.code, 'RATE_LIMIT');
  assert(!JSON.stringify(result).includes('secret-provider-header'));
});

test('aborted readers cannot become a successful missing-data report or trigger subsequent reads', async () => {
  const controller = new AbortController();
  const f = researchFixture({
    quote: async () => {
      controller.abort(new DOMException('stopped', 'AbortError'));
      return { data: [] };
    },
  });
  await assert.rejects(f.service.brief({ symbols: ['TEST'] }, controller.signal), {
    name: 'AbortError',
  });
  assert.equal(f.calls.length, 0);
});

test('unknown historical adjustment or invalid numeric prices cannot enter technical calculation', async () => {
  for (const history of [
    { data: [{ date: '2026-01-02', adjustedClose: 100 }], priceBasis: 'raw' },
    {
      data: [{ date: '2026-01-02', adjustedClose: 'NaN' }],
      priceBasis: 'split_and_dividend_adjusted_eod',
    },
  ]) {
    const f = researchFixture({ history: async () => history });
    const result = await f.service.stock({ symbol: 'TEST', from: '2026-01-01', to: '2026-12-01' });
    assert.equal(result.technical.unavailable, true);
    assert.equal(result.orderSubmissionEnabled, false);
  }
});

test('legacy module capabilities are limited and direct research avoids the dispatch compatibility path', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'research-boundaries-'));
  const service = new TradingService({
    path: join(directory, 'data.sqlite'),
    config: {
      providers: { mode: 'synthetic', fixtures: { 'market.quote': [], 'market.news': [] } },
    },
  });
  t.after(() => {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  });
  for (const module of [
    service.assistant,
    service.assistantJobs,
    service.reconciliation,
    service.workspace,
  ]) {
    assert.equal(module.service, undefined);
    assert.equal(module.store?.db, undefined);
    assert.equal(module.store?.close, undefined);
    if (module.store) {
      assert.throws(() => module.store.require('tradeIntent', 'arbitrary'), {
        code: 'REPOSITORY_SCOPE',
      });
    } else {
      assert(Object.isFrozen(module));
      assert.equal(module.ports, undefined);
    }
  }
  assert.equal(service.assistantJobs.conditions, undefined);
  assert.equal(service.assistantJobs.holdings, undefined);
  assert.equal(service.workspace.sessions, undefined);
  assert.equal(service.workspace.execute, undefined);
  service.dispatch = () => {
    throw new Error('Legacy dispatch must not run.');
  };
  const result = await service.research.brief({ symbols: ['TEST'] });
  assert.equal(result.results[0].sections.quote.mode, 'synthetic');
  const holdings = { researchSymbols: ['TEST'], positions: [] };
  const brief = await service.assistant.researchHoldings(holdings, { actor: 'human' });
  assert.equal(brief.orderSubmitted, false);
});
