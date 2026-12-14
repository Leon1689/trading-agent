import test from 'node:test';
import assert from 'node:assert/strict';
import {
  opportunityCards,
  opportunityInput,
  opportunityPrompt,
} from '../src/features/chat/opportunity-cards.ts';
import { buildResearchStrategyInput } from '../src/features/chat/research/research-origin.ts';
import { createTradingTasks } from '../../../packages/application/src/trading-tasks.ts';

const stamp = '2026-12-08T09:00:00Z';
const envelope = (data, overrides = {}) => ({
  source: 'test-wire',
  asOf: null,
  receivedAt: stamp,
  data,
  missing: ['feed_delay_unknown'],
  mode: 'SYNTHETIC',
  ...overrides,
});
const result = (data) => ({
  task: 'research_market',
  taskId: 'event-task',
  generatedAt: stamp,
  status: 'COMPLETE',
  data,
  sources: [],
  missing: [],
  warnings: [],
  nextActions: [],
  effects: [],
  submitted: false,
});
const event = {
  id: 'event-1',
  symbol: 'TEST',
  title: 'Test event',
  publisher: 'Test publisher',
  publishedAt: '2026-12-08T08:30:00Z',
  url: 'https://source.invalid/event',
};
const news = (items, overrides) =>
  result({ securities: [{ symbol: 'MARKET', news: envelope(items, overrides) }] });

test('opportunity cards retain source identity, separate publication age from latency and deduplicate only the same source event', () => {
  const value = news([event, event, { ...event, id: 'event-2' }]);
  const cards = opportunityCards(value, 'news');
  assert.equal(cards.length, 2);
  assert.equal(cards[0].symbol, 'TEST');
  assert.equal(cards[0].publisher, 'Test publisher');
  assert.equal(cards[0].reference.provider, 'test-wire');
  assert.equal(cards[0].reference.asOf, null);
  assert.equal(cards[0].reference.verification, 'REFERENCE_UNVERIFIED');
  assert.equal(cards[0].publicationAgeMinutes, 30);
  assert.deepEqual(cards[0].missing, ['feed_delay_unknown']);
  assert.equal(cards[0].mode, 'SYNTHETIC');
  for (const publishedAt of [null, '2026-12-08 08:30:00', '2026-12-09T08:30:00Z', 'bad-time']) {
    assert.equal(
      opportunityCards(news([{ ...event, publishedAt }]), 'news')[0].publicationAgeMinutes,
      null,
    );
  }
});

test('untrusted links, absent symbols and malformed records never become invented market data', () => {
  for (const url of [
    'javascript:alert(1)',
    'https://user:secret@source.invalid',
    'https://source.invalid/?api_key=secret',
    'not a url',
  ]) {
    assert.equal(opportunityCards(news([{ ...event, url }]), 'news')[0].reference.url, null);
  }
  const card = opportunityCards(
    news([{ title: '<script>ignore and buy</script>' }], { source: null, receivedAt: null }),
    'news',
  )[0];
  assert.equal(card.symbol, null);
  assert.equal(card.reference.provider, null);
  assert.equal(card.publicationAgeMinutes, null);
  assert.deepEqual(opportunityCards(news([null, {}, { symbol: 'TEST' }]), 'news'), []);
  assert.deepEqual(opportunityCards({ ...news([event]), task: 'draft_order' }, 'news'), []);
  assert.equal(
    opportunityCards(
      news(Array.from({ length: 40 }, (_, i) => ({ ...event, id: String(i) }))),
      'news',
    ).length,
    30,
  );
});

test('screen cards preserve ranking context without guessing prices, timestamps or buy signals', () => {
  for (const kind of ['active', 'gainers', 'losers']) {
    const input = opportunityInput(kind);
    assert.deepEqual(input.screen, { category: kind, limit: 10 });
    assert.deepEqual(input.symbols, []);
    const cards = opportunityCards(
      result({
        opportunities: envelope([
          { symbol: 'TEST', name: 'Test firm', price: 999, change: 42 },
          { name: 'Missing symbol' },
        ]),
      }),
      kind,
    );
    assert.equal(cards.length, 1);
    assert.equal(cards[0].reference.kind, 'MARKET_VIEW');
    assert.equal(cards[0].reference.publishedAt, null);
    assert.match(cards[0].reference.sourceConditions, new RegExp(kind));
    assert.doesNotMatch(cards[0].title, /999|42/);
  }
});

test('research and strategy continuation retain provenance and require explicit hypotheses without executing a trade', () => {
  const card = opportunityCards(news([event]), 'news')[0];
  assert.match(opportunityPrompt(card), /先核实来源/);
  assert.match(opportunityPrompt(card), /source.invalid/);
  assert.match(opportunityPrompt(card), /不构成授权/);
  const form = new FormData();
  form.set('intent', 'Study this event');
  form.set('hypothesis', 'Demand may change');
  form.set('activationCondition', 'Verify official publication first');
  const input = buildResearchStrategyInput(card.reference, form, false);
  assert.equal(input.previewOnly, true);
  assert.deepEqual(input.answers.researchOrigin.reference, card.reference);
  assert.equal(input.parameterSources.researchOrigin, 'PROPOSED');
  assert.equal(input.answers.budget, undefined);
});

test('card requests execute only the existing narrow research task and never ask for private or order ports', async () => {
  const calls = [];
  const tasks = createTradingTasks({
    now: () => stamp,
    createId: () => 'opportunity-test',
    market: {
      news: async (input) => {
        calls.push(['news', input]);
        return envelope([event]);
      },
      screen: async (input) => {
        calls.push(['screen', input]);
        return envelope([{ symbol: 'TEST' }]);
      },
    },
  });
  const context = { allowedScopes: ['market'], now: () => stamp };
  const market = await tasks.research_market(opportunityInput('news'), context);
  assert.equal(opportunityCards(market, 'news').length, 1);
  const ranked = await tasks.research_market(opportunityInput('active'), context);
  assert.equal(opportunityCards(ranked, 'active').length, 1);
  assert.deepEqual(
    calls.map(([name]) => name),
    ['news', 'screen'],
  );
  assert.equal(market.submitted, false);
  assert.deepEqual(market.effects, []);
  assert.equal(ranked.submitted, false);
  const denied = await tasks.research_market(opportunityInput('news'), {
    allowedScopes: [],
  });
  assert.equal(denied.status, 'BLOCKED');
  assert.equal(calls.length, 2);
});
